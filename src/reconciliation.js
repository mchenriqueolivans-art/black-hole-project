"use strict";

/*
 * Conciliação (auditoria 2026-12-06): antes pegava as 50 primeiras por id no banco inteiro. Checkout
 * abandonado vira 'expired' para sempre, então com 50 dessas paradas a rede de segurança (pagamento cujo
 * aviso do Mercado Pago se perdeu) nunca mais chegava nas inscrições novas. Agora entra só o que ainda
 * pode mudar, e a fila gira:
 *  - 'pending': sem reserva (expires_at vazio) entra sempre; com reserva, só até RECHECK_DAYS dias depois
 *    de ela vencer (normalmente o expirePending já a passou para 'expired' antes disso);
 *  - 'expired': só com a reserva vencida há até RECHECK_DAYS dias. O checkout de inscrição aceita boleto
 *    e Pix, que podem ser aprovados dias depois (boleto vence em ~3 dias e compensa em até 3 dias úteis);
 *    pago depois de vencer, applyVerifiedPayment manda para 'review' e a staff é avisada;
 *  - 'review': o applyVerifiedPayment nunca tira uma inscrição de 'review' (quem resolve é o dono), mas
 *    reconsultar atualiza payment_events (ex.: o dono estornou o pagamento atrasado e o aviso se perdeu,
 *    e o relatório financeiro mostraria "aprovado"). Entra com a reserva vencida há até REVIEW_DAYS dias:
 *    o estorno de um Pix aprovado em revisão pode chegar semanas depois;
 *  - ordem: reserva ainda aberta primeiro; depois a conferida há mais tempo (nunca conferida = primeiro).
 *    A hora da última conferência fica numa tabela própria criada aqui (não é migração numerada).
 * Com tournamentId (conferência pedida para um campeonato só) vale tudo que está pendente nele, sem janela.
 */
const RECHECK_DAYS=10;   // 'pending' com reserva e 'expired'
const REVIEW_DAYS=30;    // 'review'
const DAY_MS=86400000;

/** Quem ainda está na janela da fila. A mesma regra escolhe as inscrições e limpa a tabela de conferências. */
function inWindow(now) {
  return {sql:`((r.status IN ('pending','expired') AND r.expires_at>=?)
      OR (r.status='pending' AND r.expires_at IS NULL)
      OR (r.status='review' AND r.expires_at>=?))`,
    args:[now-RECHECK_DAYS*DAY_MS,now-REVIEW_DAYS*DAY_MS]};
}

/**
 * Garante a tabela no banco desta loja. Roda a cada rodada (uma a cada 5 min, custo desprezível) em vez de
 * uma marca do módulo: a marca valia para o processo inteiro, e outro banco (ou a tabela apagada numa
 * restauração de backup) ficava sem ela e a conferência quebrava.
 */
function ensure(store) {
  // Sem chave estrangeira: apagar inscrição (limpeza de campeonato encerrado) nunca esbarra nesta tabela.
  store.run(`CREATE TABLE IF NOT EXISTS reconciliation_checks(
    registration_id INTEGER PRIMARY KEY,
    checked_at INTEGER NOT NULL,
    checks INTEGER NOT NULL DEFAULT 0)`);
}
let lastStamp=0;
/** Hora da conferência sempre crescente (duas no mesmo milissegundo continuam em ordem). */
const stamp=()=>(lastStamp=Math.max(Date.now(),lastStamp+1));

function pickRegistrations(store,{tournamentId,limit,now}) {
  const filter=tournamentId!==null?{sql:"r.tournament_id=?",args:[Number(tournamentId)]}:inWindow(now);
  return store.all(`SELECT r.* FROM registrations r LEFT JOIN reconciliation_checks c ON c.registration_id=r.id
    WHERE r.status IN ('pending','expired','review') AND ${filter.sql}
    ORDER BY CASE WHEN r.status='pending' AND (r.expires_at IS NULL OR r.expires_at>=?) THEN 0 ELSE 1 END,
      COALESCE(c.checked_at,0),r.id
    LIMIT ?`,...filter.args,now,limit);
}

function createReconciler({store,mp,notify=async()=>{}}) {
  let running=false;
  // Loja de teste sem run(): só consulta, sem anotar a hora da conferência.
  const tracked=typeof store.run==="function";
  const statusOf=id=>typeof store.registration==="function"?store.registration(id)?.status:undefined;
  function markChecked(id) {
    store.run(`INSERT INTO reconciliation_checks(registration_id,checked_at,checks) VALUES(?,?,1)
      ON CONFLICT(registration_id) DO UPDATE SET checked_at=excluded.checked_at,checks=reconciliation_checks.checks+1`,id,stamp());
  }
  async function run({tournamentId=null,limit=50}={}) {
    if(running) return {skipped:true,reason:"already-running"};
    running=true;
    const summary={registrations:0,payments:0,confirmed:0,review:0,errors:0};
    try {
      const now=Date.now();
      limit=Math.max(1,Math.min(200,Number(limit)||50));
      if(tracked) {
        ensure(store);
        // Tira da tabela o que saiu da fila (confirmada, apagada, fora da janela): ela não cresce sem fim.
        if(tournamentId===null) {
          const keep=inWindow(now);
          store.run(`DELETE FROM reconciliation_checks WHERE registration_id NOT IN
            (SELECT r.id FROM registrations r WHERE ${keep.sql})`,...keep.args);
        }
      }
      const registrations=pickRegistrations(store,{tournamentId,limit,now});
      summary.registrations=registrations.length;
      for(const registration of registrations) {
        // Anota antes de consultar: a que der erro também vai para o fim da fila.
        if(tracked) markChecked(registration.id);
        try {
          const matches=await mp.searchByReference(`wc-reg-${registration.id}`);
          let known=registration.status;
          for(const candidate of matches) {
            const payment=await mp.payment(candidate.id);
            // Status logo antes de aplicar (o webhook pode ter mexido nela enquanto o Mercado Pago respondia).
            const before=statusOf(registration.id)??known;
            const result=store.applyVerifiedPayment(payment);
            summary.payments++;
            if(result.kind==="confirmed") {summary.confirmed++;await notify(result);}
            else if(result.kind==="review") {
              summary.review++;
              // Avisa a staff (como o webhook) só quando ESTA conferência levou a inscrição para 'review':
              // a que já estava em revisão volta na fila a cada rodada e não pode gerar aviso toda vez.
              const after=result.registration;
              if(before!=="review"&&after?.id===registration.id&&after.status==="review") await notify(result);
            }
            if(result.registration?.id===registration.id) known=result.registration.status;
          }
        } catch(error) {
          summary.errors++;
          store.audit?.("reconciliation.error",registration.id,"system",String(error.message||error).slice(0,500));
        }
      }
      return summary;
    } finally { running=false; }
  }
  return {run};
}

async function drainBridge({bridge,store,processWebhook,limit=25}) {
  const summary={received:0,acknowledged:0,errors:0};
  const events=await bridge.list(limit);
  for(const remote of events) {
    summary.received++;
    try {
      if(!Number.isSafeInteger(remote.id)||remote.id<1||!["payment","order"].includes(remote.topic)||
          !/^[a-zA-Z0-9_-]{1,96}$/.test(String(remote.resource_id||""))||
          !String(remote.request_id||"").trim()) throw new Error("Evento remoto invalido");
      const local=store.enqueueWebhook({
        topic:remote.topic,resourceId:remote.resource_id,requestId:remote.request_id,
        payload:{type:remote.topic,data:{id:remote.resource_id}}
      });
      if(local.status!=="processed") await processWebhook(local.id);
      // Somente confirmar a entrega depois da verificacao financeira local.
      if(store.webhookEvent(local.id)?.status==="processed") {
        await bridge.ack(remote.id);
        summary.acknowledged++;
      }
    }catch(error) {
      summary.errors++;
      console.error("[cloudflare bridge] event processing:",String(error.message||error).slice(0,160));
    }
  }
  return summary;
}
// Pedidos do HIDRA pagos pelo Mercado Pago (2026-12-19, rodada de testes de pagamento): se o webhook
// do pagamento morrer (API do MP fora por mais de 1 h), o pedido ficava pendente para sempre, pago e
// sem licen\u00e7a. A cada ciclo, confere no MP os pedidos pendentes do \u00faltimo dia que t\u00eam link do MP.
async function reconcileMpOrders({store,mp,licensing,notify=async()=>{},limit=25}) {
  const summary={orders:0,payments:0,issued:0,errors:0};
  if(!licensing||typeof licensing.applyVerifiedOrderPayment!=="function") return summary;
  const pend=store.all(`SELECT id FROM orders WHERE status='pending' AND checkout_url LIKE 'https://%mercadopago.com%'
    AND created_at>=datetime('now','-1 day') ORDER BY id DESC LIMIT ?`,Math.max(1,Math.min(100,Number(limit)||25)));
  for(const o of pend) {
    summary.orders++;
    try {
      const matches=await mp.searchByReference("wc-order-"+Number(o.id));
      for(const candidate of matches) {
        if(!["approved","refunded","charged_back"].includes(candidate.status)) continue;
        const payment=await mp.payment(candidate.id);
        const result=licensing.applyVerifiedOrderPayment(payment);
        summary.payments++;
        // S\u00f3 avisa quando a licen\u00e7a sai agora: um pedido em revis\u00e3o continua pendente e voltaria
        // a cada ciclo (a revis\u00e3o j\u00e1 fica na auditoria pelo licensing).
        if(result&&result.kind==="code-issued") {
          summary.issued++;
          try {await notify(result);} catch(_) {}
        }
      }
    } catch(error) {
      summary.errors++;
      store.audit?.("reconciliation.order.error",o.id,"system",String(error.message||error).slice(0,500));
    }
  }
  return summary;
}
function startReconciliation({store,mp,bridge=null,notify,processWebhook,licensing=null,intervalMs=5*60*1000}) {
  const reconciler=createReconciler({store,mp,notify});
  let stopped=false,cycleRunning=false;
  async function cycle() {
    if(stopped||cycleRunning) return;
    cycleRunning=true;
    try {
      store.recoverStaleWebhooks();
      if(bridge) {
        try {await drainBridge({bridge,store,processWebhook});}
        catch(error){console.error("[cloudflare bridge]",String(error.message||error).slice(0,160));}
      }
      for(const event of store.webhooksDue(Date.now(),25)) await processWebhook(event.id);
      await reconciler.run();
      try {await reconcileMpOrders({store,mp,licensing,notify});}
      catch(error){console.error("[reconciliation orders]",String(error.message||error).slice(0,160));}
    } finally {cycleRunning=false;}
  }
  const first=setTimeout(()=>cycle().catch(error=>console.error("[reconciliation]",error.message)),15000);
  first.unref();
  const timer=setInterval(()=>cycle().catch(error=>console.error("[reconciliation]",error.message)),intervalMs);
  timer.unref();
  return {run:reconciler.run,stop(){stopped=true;clearTimeout(first);clearInterval(timer);}};
}

module.exports={createReconciler,drainBridge,startReconciliation,reconcileMpOrders};
