"use strict";
/*
 * Carteira (dono, 2026-12-03): saldo no menu do topo, depositar por Pix, sacar por Pix e o
 * histórico das partidas (inscrição paga −, prêmio ganho +).
 *
 * Dinheiro:
 * - Depósito: cria um pedido 'pending' e abre o checkout do Mercado Pago (só Pix). O saldo só
 *   sobe quando o webhook confirma o pagamento com valor, moeda, modo e recebedor conferidos
 *   (applyVerifiedDeposit). Estorno/contestação depois de aprovado tira o valor de novo.
 * - Saque: a mesma fila dos afiliados (referrals.requestWithdrawal → /admin/afiliados), paga à
 *   mão pela organização. Saldo único: referrals.balance soma ganhos + depósitos − saques.
 * - No teste local (BH_PAGAMENTO_SIMULADO=1, fora de produção) o depósito entra na hora.
 * Pr\u00eamio de campeonato: a organiza\u00e7\u00e3o libera pelo painel (senha do Cofre) e ele cai no saldo (src/premios.js).
 */
const store=require("./store");
const referrals=require("./referrals");
const games=require("./games");
const {config,paymentReadiness}=require("./config");

const MIN_DEPOSIT_CENTS=500;      // R$ 5
const MAX_DEPOSIT_CENTS=100000;   // R$ 1.000 por depósito
const MAX_OPEN_DEPOSITS=5;        // pedidos 'pending' na última hora
const DEP_REF=/^wc-dep-(\d+)$/;

/*
 * Quem pode depositar e sacar: WALLET_PIX_IDS="*" abre para todas as contas (dono, 2026-12-12).
 * WALLET_PIX_IDS (IDs do Discord, vírgula) troca a lista sem deploy; vazio = a lista de admins
 * (ADMIN_DISCORD_IDS + dono). Os outros veem o saldo e o histórico, mas não movimentam.
 */
function pixIds(){
  const raw=String(process.env.WALLET_PIX_IDS||"").trim().replace(/^(['"])(.*)\1$/,"$2").trim();
  // "*" = todas as contas (dono, 2026-12-12: carteira aberta para todos).
  if(raw==="*")return null;
  const own=raw.split(",").map(x=>x.trim()).filter(x=>/^\d{16,22}$/.test(x));
  return own.length?new Set(own):config.adminIds;
}
function canMove(discordId){
  const id=String(discordId||"");
  if(!/^\d{16,22}$/.test(id))return false;
  const ids=pixIds();
  return ids===null||ids.has(id);
}
function requireMove(discordId){if(!canMove(discordId))fail("Depósito e saque ainda não estão liberados para a sua conta.",403);}

function fail(message,status=400){const e=new Error(message);e.expose=true;e.status=status;throw e;}
function cents(amount){
  // "10.50" é dez e cinquenta (rodada 19 Dez 2026: virava R$ 1.050,00). Ponto só é milhar com vírgula no valor
  // ("1.000,50") ou em grupos de 3 ("1.000", "12.500"); sem vírgula, ponto com 1 ou 2 casas no fim é centavo.
  let v=String(amount??"").trim().replace(/^R\$\s*/i,"").replace(/\s+/g,"");
  if(v.includes(","))v=v.replace(/\./g,"").replace(",",".");
  else if(/^\d{1,3}(?:\.\d{3})+$/.test(v))v=v.replace(/\./g,"");
  const reais=v;
  if(!/^\d{1,6}(?:\.\d{1,2})?$/.test(reais))fail("Valor inválido. Use reais, por exemplo 25 ou 25,50.");
  return Math.round(Number(reais)*100);
}

/** Cria o pedido de depósito. Devolve {url} do checkout, ou {simulated:true} no teste local. */
async function startDeposit(discordId,amount,{mp=null,roomId=null,donateTo=null,planGuildId=null,campId=null,valendoId=null,valendoLado=null,minCents=MIN_DEPOSIT_CENTS}={}){
  const value=typeof amount==="number"?amount:cents(amount);
  if(!Number.isSafeInteger(value)||value<minCents)fail(`O depósito mínimo é ${referrals.money(minCents)}.`);
  if(value>MAX_DEPOSIT_CENTS)fail(`O depósito máximo é ${referrals.money(MAX_DEPOSIT_CENTS)} por vez.`);
  const open=Number(store.row("SELECT COUNT(*) n FROM wallet_deposits WHERE discord_id=? AND status='pending' AND created_at>=datetime('now','-1 hour')",discordId).n);
  if(open>=MAX_OPEN_DEPOSITS)fail("Você abriu muitos depósitos agora. Pague um deles ou espere um pouco.");
  const simulated=config.simulatedPayments&&!paymentReadiness().ready;
  const id=Number(store.run("INSERT INTO wallet_deposits(discord_id,amount_cents,room_id,donate_to,plan_guild_id,camp_id,valendo_id,valendo_lado) VALUES(?,?,?,?,?,?,?,?)",discordId,value,roomId?Number(roomId):null,donateTo?String(donateTo):null,planGuildId?Number(planGuildId):null,campId?Number(campId):null,valendoId?Number(valendoId):null,valendoLado?Number(valendoLado):null).lastInsertRowid);
  store.audit("wallet.deposit.created",null,discordId,JSON.stringify({id,amount_cents:value,simulated}));
  if(simulated){
    store.run("UPDATE wallet_deposits SET status='approved',payment_id=?,approved_at=CURRENT_TIMESTAMP WHERE id=?","sim-"+id,id);
    if(roomId)payRoomAfterDeposit({id,discord_id:discordId,room_id:Number(roomId)});
    if(donateTo)donateAfterDeposit({id,discord_id:discordId,donate_to:String(donateTo),amount_cents:value});
    if(planGuildId)payPlanAfterDeposit({id,discord_id:discordId,plan_guild_id:Number(planGuildId)});
    if(campId)fundCampAfterDeposit({id,discord_id:discordId,camp_id:Number(campId),amount_cents:value});
    if(valendoId)payValendoAfterDeposit({id,discord_id:discordId,valendo_id:Number(valendoId),valendo_lado:Number(valendoLado)||1});
    return {simulated:true,id};
  }
  const dep={id,amount_cents:value,room_id:roomId?Number(roomId):null,donate_to:donateTo?String(donateTo):null};
  // Todo depósito entra pelo Asaas quando ligado (dono, 29 Dez 2026). Se o Asaas não gerar o Pix, vai pelo Mercado Pago.
  const asaas=require("./asaas-carteira");
  let checkout=null;
  if(!mp&&asaas.ligado())try{checkout=await asaas.checkoutDeposit(dep);}
    catch(error){console.error("[Asaas] Pix do depósito",id,String(error&&error.message||error).slice(0,120));}
  if(!checkout)checkout=await (mp||require("./mp-pix")).checkoutDeposit(dep);
  store.run("UPDATE wallet_deposits SET preference_id=? WHERE id=?",checkout.preferenceId,id);
  return {url:checkout.url,id,...(checkout.pix?{pix:checkout.pix,cents:value}:{})};
}

/*
 * Estorno de depósito já gasto na loja (segurança, 2026-12-06): se o saldo fica negativo, os pedidos
 * pagos com a carteira DEPOIS da confirmação desse depósito são revogados, do mais novo para o mais
 * antigo, até o saldo voltar a 0 ou mais (a licença sai junto e o gasto volta ao saldo). Roda dentro
 * da transação do estorno. Se ainda faltar saldo, fica registrado na auditoria para o dono ver.
 */
function revokeSpentDeposit(dep){
  const licensing=require("./licensing");
  const revoked=[];
  if(referrals.balance(dep.discord_id).available>=0)return revoked;
  const spends=store.all(`SELECT order_id FROM wallet_spends WHERE discord_id=? AND reverted_at IS NULL
    AND created_at>=COALESCE(?,created_at) ORDER BY id DESC`,String(dep.discord_id),dep.approved_at||null);
  for(const s of spends){
    if(referrals.balance(dep.discord_id).available>=0)break;
    licensing.revokeForOrder(s.order_id,`estorno do depósito #${dep.id}`);
    revoked.push(Number(s.order_id));
  }
  // Ainda negativo: inscri\u00e7\u00f5es de campeonato pagas depois desse dep\u00f3sito (12 Dez 2026) saem: a parte volta a
  // ficar em aberto e, com as inscri\u00e7\u00f5es ainda abertas, o time sai da lista e volta a montar.
  if(referrals.balance(dep.discord_id).available<0){
    const pays=store.all(`SELECT * FROM squad_payments WHERE discord_id=? AND status='approved' AND vale_id IS NULL AND created_at>=COALESCE(?,created_at) ORDER BY id DESC`,String(dep.discord_id),dep.approved_at||null);
    for(const p of pays){
      if(referrals.balance(dep.discord_id).available>=0)break;
      const room0=store.row("SELECT r.status,t.status tstatus FROM squad_rooms r JOIN tournaments t ON t.id=r.tournament_id WHERE r.id=?",p.room_id);
      // Campeonato j\u00e1 fechado: o time joga, ent\u00e3o a d\u00edvida fica (saldo negativo) e o ADM revisa.
      if(room0&&room0.status==="confirmed"&&room0.tstatus!=="open"){store.audit("squad.chargeback_after_close",p.room_id,p.discord_id,JSON.stringify({amount_cents:p.amount_cents,deposit:dep.id}));continue;}
      store.run("UPDATE squad_payments SET status='refunded',refunded_at=CURRENT_TIMESTAMP,refund_reason=? WHERE id=?","estorno do dep\u00f3sito #"+dep.id,p.id);
      store.run("UPDATE squad_members SET paid_at=NULL WHERE room_id=? AND discord_id=?",p.room_id,p.discord_id);
      const room=store.row("SELECT r.*,t.status tstatus FROM squad_rooms r JOIN tournaments t ON t.id=r.tournament_id WHERE r.id=?",p.room_id);
      if(room&&room.status==="confirmed"&&room.tstatus==="open"&&room.registration_id){
        store.run("UPDATE registrations SET status='cancelled' WHERE id=? AND status IN ('pending','confirmed')",Number(room.registration_id));
        store.run("UPDATE squad_rooms SET status='open',registration_id=NULL WHERE id=?",room.id);
      }
      store.audit("squad.payment_chargeback",p.room_id,p.discord_id,JSON.stringify({amount_cents:p.amount_cents,deposit:dep.id,room_status:room&&room.status,tournament_status:room&&room.tstatus}));
      revoked.push("inscricao-"+p.id);
    }
  }
  // Ainda negativo: doa\u00e7\u00f5es feitas depois desse dep\u00f3sito voltam (sai do saldo de quem recebeu).
  if(referrals.balance(dep.discord_id).available<0){
    const dons=store.all("SELECT id,to_id,amount_cents FROM wallet_donations WHERE from_id=? AND status='approved' AND created_at>=COALESCE(?,created_at) ORDER BY id DESC",String(dep.discord_id),dep.approved_at||null);
    for(const d of dons){
      if(referrals.balance(dep.discord_id).available>=0)break;
      store.run("UPDATE wallet_donations SET status='reversed',reversed_at=CURRENT_TIMESTAMP WHERE id=? AND status='approved'",d.id);
      // S\u00f3 recusa os saques de quem recebeu se o saldo dele n\u00e3o cobre mais (sem isso, doar e estornar travava saques alheios).
      if(referrals.balance(d.to_id).available<0)referrals.rejectOpenWithdrawals(d.to_id,"sistema:estorno","doa\u00e7\u00e3o #"+d.id+" estornada");
      store.audit("wallet.donation.reversed",d.id,dep.discord_id,JSON.stringify({to:d.to_id,amount_cents:d.amount_cents,deposit:dep.id}));
      revoked.push("doacao-"+d.id);
    }
  }
  // Ainda negativo: parte paga numa Partida Valendo que ainda não começou volta (sai da sala ou cancela a da fila).
  if(referrals.balance(dep.discord_id).available<0){
    const pv=require("./partida-valendo");
    const pays=store.all(`SELECT j.partida_id FROM pv_jogadores j JOIN pv_partidas p ON p.id=j.partida_id WHERE j.discord_id=? AND j.pago_em IS NOT NULL
      AND j.devolvido_em IS NULL AND j.vale_id IS NULL AND j.saiu_em IS NULL AND p.status IN ('aberta','pagando') AND j.pago_em>=COALESCE(?,j.pago_em) ORDER BY j.id DESC`,String(dep.discord_id),dep.approved_at||null);
    for(const x of pays){
      if(referrals.balance(dep.discord_id).available>=0)break;
      try{pv.sair(dep.discord_id,x.partida_id,{estorno:true});revoked.push("valendo-"+x.partida_id);}catch(error){store.audit("valendo.chargeback_kept",x.partida_id,dep.discord_id,String(error&&error.message||"").slice(0,120));}
    }
  }
  // Ainda negativo: partida valendo JÁ PAGA que ele perdeu com esse dinheiro: a parte dele volta de quem ganhou (22 Dez 2026).
  if(referrals.balance(dep.discord_id).available<0)
    for(const e of require("./partida-valendo").estornarPremios(dep,()=>referrals.balance(dep.discord_id).available>=0))
      revoked.push(`valendo-premio-${e.partida}-${e.quem}`);
  // Ainda negativo: aluguel de membro (15 Dez 2026). Pedido esperando resposta \u00e9 cancelado; aceito volta (sai de
  // quem recebeu, como na doa\u00e7\u00e3o) e o saque aberto de quem ficou sem saldo \u00e9 recusado.
  if(referrals.balance(dep.discord_id).available<0)
    for(const r of require("./guild-loans").reverseForChargeback(dep,()=>referrals.balance(dep.discord_id).available>=0))revoked.push("aluguel-"+r);
  // Ainda negativo: plano Pro da guilda pago depois desse depósito volta e perde os dias.
  if(referrals.balance(dep.discord_id).available<0)
    for(const r of require("./guild-teams").reverseProForChargeback(dep,()=>referrals.balance(dep.discord_id).available>=0))revoked.push("plano-"+r);
  // Ainda negativo: as Box pagas com o saldo depois desse depósito voltam, e o que saiu delas sai da conta (2 Jan 2027).
  if(referrals.balance(dep.discord_id).available<0)
    for(const b of require("./boxes").estornarCompras(dep,()=>referrals.balance(dep.discord_id).available>=0))revoked.push("box-"+b);
  // Ainda negativo: o Passe Elite comprado depois desse depósito também volta (um mês por vez; o Elite some).
  while(referrals.balance(dep.discord_id).available<0){
    const e=require("./missions").estornarElite(dep.discord_id,dep.approved_at||null);
    if(!e)break;
    revoked.push("elite-"+e);
  }
  const left=referrals.balance(dep.discord_id).available;
  if(revoked.length||left<0)
    store.audit("wallet.deposit.reversed.spent",dep.id,dep.discord_id,JSON.stringify({orders:revoked,available_cents:left}));
  return revoked;
}

/** Pagamento de referência wc-dep-N já buscado na API oficial (Mercado Pago; asaas:true vem de src/asaas-carteira.js). */
function applyVerifiedDeposit(payment,{asaas=false}={}){
  const match=DEP_REF.exec(String(payment&&payment.external_reference||""));
  if(!match)return {kind:"ignored",reason:"unknown-reference"};
  const dep=store.row("SELECT * FROM wallet_deposits WHERE id=?",Number(match[1]));
  if(!dep)return {kind:"review",reason:"unknown-deposit"};
  const paymentId=String(payment.id||"").trim();
  if(!(asaas?/^asaas-pay_[A-Za-z0-9_-]{4,64}$/:/^\d{1,32}$/).test(paymentId)){store.audit("wallet.deposit.review",dep.id,paymentId,"bad-payment-id");return {kind:"review",reason:"bad-payment-id"};}
  const paid=typeof payment.transaction_amount==="number"&&Number.isFinite(payment.transaction_amount)?Math.round(payment.transaction_amount*100):null;
  const receiverId=String(payment.collector_id??(payment.collector&&payment.collector.id)??payment.user_id??"");
  // Estorno/contestação do pagamento que creditou este depósito: tira o valor sempre, mesmo que o
  // depósito tenha sido aceito à mão no Cofre com valor diferente. Na mesma transação, os saques
  // abertos da pessoa (ainda não travados para pagamento) são recusados.
  if(["refunded","charged_back"].includes(payment.status)&&dep.status==="approved"&&dep.payment_id===paymentId){
    const out=store.tx(()=>{
      const done=store.run("UPDATE wallet_deposits SET status='reversed',mp_status=? WHERE id=? AND status='approved'",payment.status,dep.id);
      if(!done.changes)return null;
      store.audit("wallet.deposit.reversed",dep.id,dep.discord_id,payment.status);
      const rejected=referrals.rejectOpenWithdrawals(dep.discord_id,"sistema:estorno",`estorno do depósito #${dep.id}`);
      // Auditoria 2026-12-12: o bônus de convite que esse depósito gerou sai junto, se o total caiu abaixo do gatilho.
      // Só os bônus da regra antiga (depositar R$ 20); os da regra nova (gastar R$ 20, 21 Dez 2026) saem no syncPlayer abaixo.
      if(referrals.approvedDeposits(dep.discord_id)<referrals.DEPOSIT_TRIGGER_CENTS){
        const gone=store.run("DELETE FROM referral_rewards WHERE kind='deposit' AND source_discord_id=? AND regra_gasto=0",String(dep.discord_id));
        if(gone.changes)store.audit("referral.deposit-reward.reverted",dep.id,dep.discord_id,"estorno do depósito");
      }
      // Pix do prêmio do campeonato estornado: sai do caixa se nenhum prêmio foi pago ainda (senão vira dívida).
      if(dep.camp_id)try{require("./camp-pagamentos").estornoFundo(dep);}catch(error){store.audit("camp.fundo.estorno-falhou",dep.id,dep.discord_id,String(error&&error.message||"").slice(0,160));}
      const revoked=revokeSpentDeposit(dep);
      // Compra desfeita pelo estorno: se o gasto no site caiu abaixo de R$ 20, o bônus de quem convidou sai.
      referrals.syncPlayer(dep.discord_id);
      return {rejected,revoked};
    });
    if(out===null)return {kind:"unchanged"};
    return {kind:"deposit-reversed",deposit:dep.id,discordId:dep.discord_id,amountCents:dep.amount_cents,
      rejectedWithdrawals:out.rejected,revokedOrders:out.revoked};
  }
  const receiverMismatch=!asaas&&Boolean(config.mpCollectorId)&&receiverId!==config.mpCollectorId;
  const financialMismatch=paid!==dep.amount_cents||payment.currency_id!=="BRL"||(!asaas&&payment.live_mode!==(config.mpCredentialMode==="production"));
  if(receiverMismatch||financialMismatch){
    const reason=receiverMismatch?"receiver-mismatch":"amount-currency-or-mode";
    store.audit("wallet.deposit.review",dep.id,paymentId,JSON.stringify({receiverMismatch,financialMismatch,paid,status:String(payment.status||"").slice(0,20)}));
    // Só pagamento APROVADO vai para análise no Cofre, guardando o que o Mercado Pago informou
    // (id, valor pago, situação e motivo). Pix ainda não pago ou recusado fica só na auditoria.
    const mpStatus=String(payment.status||"").slice(0,20);
    if(payment.status==="approved"&&dep.status==="pending"){
      const free=!dep.payment_id&&!store.row("SELECT 1 x FROM wallet_deposits WHERE payment_id=? AND id<>?",paymentId,dep.id);
      store.run("UPDATE wallet_deposits SET status='review',payment_id=COALESCE(payment_id,?),paid_cents=?,mp_status=?,review_reason=? WHERE id=? AND status='pending'",
        free?paymentId:null,paid,mpStatus,reason,dep.id);
    }else if(dep.status==="review"&&dep.payment_id===paymentId){
      store.run("UPDATE wallet_deposits SET mp_status=?,paid_cents=? WHERE id=? AND status='review'",mpStatus,paid,dep.id);
    }
    return {kind:"review",reason};
  }
  if(payment.status==="approved"){
    if(dep.payment_id&&dep.payment_id!==paymentId){store.audit("wallet.deposit.review",dep.id,paymentId,"second-payment");return {kind:"review",reason:"second-payment"};}
    const done=store.run("UPDATE wallet_deposits SET status='approved',payment_id=?,approved_at=CURRENT_TIMESTAMP WHERE id=? AND status='pending'",paymentId,dep.id);
    // Taxa REAL que o Mercado Pago cobrou nesse Pix (Financeiro, 22 Dez 2026): o lucro do dashboard desconta ela.
    if(done.changes){const taxa=require("./fin-taxas").taxaReal(payment);if(taxa!=null)store.run("UPDATE wallet_deposits SET taxa_cents=? WHERE id=?",taxa,dep.id);}
    if(done.changes){store.audit("wallet.deposit.approved",dep.id,dep.discord_id,JSON.stringify({payment_id:paymentId,amount_cents:dep.amount_cents}));
      try{referrals.syncPlayer(dep.discord_id);}catch(error){console.error("[afiliados] depósito",error?.message);}
      if(dep.room_id)payRoomAfterDeposit(dep);
      if(dep.donate_to)donateAfterDeposit(dep);
      if(dep.plan_guild_id)payPlanAfterDeposit(dep);
      if(dep.camp_id)fundCampAfterDeposit(dep);
      if(dep.valendo_id)payValendoAfterDeposit(dep);
      return {kind:"deposit-credited",deposit:dep.id};}
    return {kind:"unchanged"};
  }
  return {kind:"unchanged"};
}

/**
 * Pix da inscri\u00e7\u00e3o (dono, 12 Dez 2026): o dep\u00f3sito caiu no saldo; agora paga a parte da sala com ele.
 * Se n\u00e3o der (sala fechou, j\u00e1 pagou, valor mudou), o dinheiro fica na carteira e nada se perde.
 */
function payRoomAfterDeposit(dep){
  try{const out=require("./squads").payWithWallet(dep.discord_id,dep.room_id,{depositId:dep.id});
    store.audit("wallet.deposit.room-paid",dep.id,dep.discord_id,JSON.stringify({room:dep.room_id,status:out.status}));}
  catch(error){store.audit("wallet.deposit.room-kept",dep.id,dep.discord_id,String(error&&error.message||"").slice(0,160));}
}

/** Pix do plano Pro da guilda (15 Dez 2026): caiu no saldo; agora paga o Pro. Se não der, fica na carteira. */
function payPlanAfterDeposit(dep){
  try{const out=require("./guild-teams").payPro(dep.plan_guild_id,dep.discord_id,{depositId:dep.id});
    store.audit("wallet.deposit.plan-paid",dep.id,dep.discord_id,JSON.stringify({guild:dep.plan_guild_id,payment:out.payment}));}
  catch(error){store.audit("wallet.deposit.plan-kept",dep.id,dep.discord_id,String(error&&error.message||"").slice(0,160));}
}

/** Pix do prêmio do campeonato (dono, 18 Dez 2026): caiu no saldo do organizador; agora vai para o caixa do prêmio. */
function fundCampAfterDeposit(dep){
  try{require("./camp-pagamentos").fundoDoDeposito(dep);store.audit("wallet.deposit.camp-funded",dep.id,dep.discord_id,String(dep.camp_id));}
  catch(error){store.audit("wallet.deposit.camp-kept",dep.id,dep.discord_id,String(error&&error.message||"").slice(0,160));}
}

/** Pix da parte na Partida Valendo (dono, 20 Dez 2026): caiu no saldo; entra na sala ou paga a parte. Se não der, fica na carteira. */
function payValendoAfterDeposit(dep){
  try{require("./partida-valendo").pagarDoDeposito(dep);store.audit("wallet.deposit.valendo-paid",dep.id,dep.discord_id,String(dep.valendo_id));}
  catch(error){store.audit("wallet.deposit.valendo-kept",dep.id,dep.discord_id,String(error&&error.message||"").slice(0,160));}
}

/** Pix da doa\u00e7\u00e3o caiu no saldo de quem doou: agora passa para quem recebe. Se n\u00e3o der, fica na carteira. */
function donateAfterDeposit(dep){
  try{const out=require("./doacoes").give(dep.discord_id,dep.donate_to,Number(dep.amount_cents),{depositId:dep.id});
    store.audit("wallet.deposit.donated",dep.id,dep.discord_id,JSON.stringify({to:dep.donate_to,donation:out.id}));}
  catch(error){store.audit("wallet.deposit.donation-kept",dep.id,dep.discord_id,String(error&&error.message||"").slice(0,160));}
}

/** Valor do pr\u00eamio (texto livre "R$ 1.500,00") em centavos; sem número → null. */
function prizeCents(text){
  const m=/(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?/.exec(String(text||""));
  if(!m||!/\d/.test(String(text||"")))return null;
  return Number(m[1].replace(/\./g,""))*100+Number((m[2]||"0").padEnd(2,"0"));
}
/** Parte do jogador no prêmio do time (% da divisão escolhida na sala). */
function sharePct(room,me,titulares){
  const mode=room.prize_mode||"equal",n=Math.max(1,titulares);
  if(mode==="captain")return room.captain_id===me?100:0;
  if(mode==="advanced"){const rest=100-Number(room.owner_pct||0);return rest/n+(room.captain_id===me?Number(room.owner_pct||0):0);}
  return 100/n;
}
const gameName=id=>{const g=games.findGame?games.findGame(id):null;return g?g.name:String(id||"");};

/** Campeonatos em que a pessoa jogou (time inscrito), do mais novo para o mais antigo. */
function matches(discordId,limit=40){
  const rows=store.all(`SELECT r.id room_id,r.captain_id,r.prize_mode,r.owner_pct,r.registration_id,m.reserve,m.pay_cents,m.paid_at,
      t.id tid,t.title,t.game_id,t.status,t.starts_at,t.prize_first,t.prize_second,t.prize_third,t.players_per_team,reg.status reg_status
    FROM squad_members m JOIN squad_rooms r ON r.id=m.room_id JOIN tournaments t ON t.id=r.tournament_id
    LEFT JOIN registrations reg ON reg.id=r.registration_id
    WHERE m.discord_id=? AND r.registration_id IS NOT NULL
    ORDER BY t.starts_at DESC,t.id DESC LIMIT ?`,String(discordId),Number(limit));
  return rows.map(x=>{
    const fee=x.paid_at?Number(x.pay_cents)||0:0;
    let result="Inscrito",tone="wait",prize=0,place=null,paidPrize=false;
    if(x.status==="cancelled"||x.reg_status==="cancelled"||x.reg_status==="refused"){result="Cancelado";tone="off";}
    else{
      const table=store.standings(x.tid);
      const idx=table.findIndex(s=>s.registration_id===x.registration_id);
      const played=idx>=0&&Number(table[idx].rounds_played)>0;
      const final=Boolean(store.officialState(x.tid).published);
      if(played)place=idx+1;
      if(final&&place){
        result=`${place}º lugar`;
        tone=place===1?"gold":place===2?"silver":place===3?"bronze":"lost";
        const p=prizeCents([x.prize_first,x.prize_second,x.prize_third][place-1]);
        if(p&&!x.reserve){
          const tits=Number(store.row("SELECT COUNT(*) n FROM squad_members WHERE room_id=? AND reserve=0",x.room_id).n);
          prize=Math.round(p*sharePct(x,String(discordId),tits)/100);
        }
        // Pr\u00eamio j\u00e1 pago pela carteira: mostra o valor que caiu de verdade.
        const credited=require("./premios").paidFor(discordId,x.tid);
        if(credited){prize=credited;paidPrize=true;}
      }else if(played){result=`Em andamento · ${place}º agora`;tone="live";}
      else if(final){result="Sem resultado";tone="lost";}
    }
    return {tournamentId:x.tid,title:x.title,game:gameName(x.game_id),startsAt:x.starts_at,result,tone,place,
      fee,prize,paidPrize,net:prize-fee};
  });
}

/** Tudo o que a janela da carteira mostra. */
function summary(discordId){
  const b=referrals.balance(discordId);
  const open=store.row("SELECT id,amount_cents,fee_cents,created_at,paying_at,cancelar_em FROM referral_withdrawals WHERE discord_id=? AND status='requested' ORDER BY id DESC LIMIT 1",discordId)||null;
  const pending=open&&{amount_cents:open.amount_cents,fee_cents:Number(open.fee_cents||0),created_at:open.created_at,paying:Boolean(open.paying_at),
    // Cancelar (27 Dez 2026): na hora se o Cofre não travou; travado vira pedido; Pix automático saindo, não dá.
    id:Number(open.id),cancelar:Boolean(open.cancelar_em),saindo:Boolean(open.paying_at)&&referrals.pixSaindo(open.id)};
  // Saque na hora (22 Dez 2026): o jogador pode pedir o que não é comissão/bônus; até o limite do dia cai na hora.
  // Saque sem espera (dono, 27 Dez 2026): automatico = o Pix sai sozinho até o limite do dia (Mercado Pago pronto).
  const naHora=(()=>{try{const s=require("./saque-na-hora");return s.ligado()?{limiteDia:s.limiteDia(),automatico:s.automatico()}:null;}catch{return null;}})();
  return {canMove:canMove(discordId),available:b.available,withdrawable:naHora?b.requestable:b.withdrawable,naHora,holdDays:referrals.holdDays(),pendingWithdrawal:pending,cpf:referrals.maskCpf(referrals.boundCpf(discordId)),senhaSaque:require("./senha-saque").estado(discordId),
    minDeposit:MIN_DEPOSIT_CENTS,maxDeposit:MAX_DEPOSIT_CENTS,minWithdrawal:referrals.MIN_WITHDRAWAL_CENTS,withdrawalFeePct:referrals.withdrawalFeePct(),payoutDays:referrals.PAYOUT_DAYS,
    matches:matches(discordId),
    withdrawals:store.all("SELECT id,amount_cents,fee_cents,pix_key,status,created_at,decided_at,paying_at,cancelar_em FROM referral_withdrawals WHERE discord_id=? ORDER BY id DESC LIMIT 30",discordId)
      .map(({paying_at,cancelar_em,...w})=>({...w,paying:Boolean(paying_at),cancelar:Boolean(cancelar_em),pix_key:maskPix(w.pix_key)}))};
}

/** Chave Pix mostrada no histórico: só o começo e o fim. */
function maskPix(key){const d=String(key||"").replace(/\D/g,"");return d.length===11?referrals.maskCpf(d):String(key||"").slice(0,3)+"•••";}
function cancelWithdrawal(discordId,id){referrals.cancelWithdrawal(discordId,id);return {cancelled:true};}
/** Botão "Cancelar saque" da carteira: cancela na hora ou, se o Cofre já travou, vira um pedido de cancelamento. */
const pedirCancelamento=(discordId,id)=>referrals.pedirCancelamento(discordId,id);
function withdraw(discordId,{amount,pixKey,senha}){
  const id=referrals.requestWithdrawal(discordId,{amount,pixKey,senha});
  store.audit("wallet.withdrawal.requested",id,discordId,"");
  return {id};
}

/**
 * Compra paga com o saldo da carteira (dono, 2026-12-03: "Pagar com a carteira" na loja). Tudo numa transação:
 * confere o saldo, cria o pedido, desconta e marca pago (a licença do Hermes sai dos pedidos pagos).
 */
function buyWithWallet(discordId,slug,{allowed=()=>true,code=""}={}){
  const licensing=require("./licensing");
  const hh=require("./afiliados-hh");
  const product=licensing.product(String(slug||""));
  // Produto de graça ou com preço inválido nunca libera licença pela carteira (segurança, 2026-12-06).
  if(!product||!product.active||!allowed(product.slug)||!Number.isSafeInteger(Number(product.price_cents))||Number(product.price_cents)<=0)
    fail("Produto indisponível para compra com a carteira.");
  return store.tx(()=>{
    // Código de afiliado HH (dono, 2026-12-06): desconto calculado aqui, nunca vindo do navegador.
    const q=hh.quote(discordId,product.slug,code);
    if(q.error)fail(q.error);
    if(referrals.balance(discordId).available<q.price)
      fail(`Saldo insuficiente: este plano custa ${referrals.money(q.price)}. Deposite pela carteira e tente de novo.`);
    // Clique duplo, duas abas ou formul\u00e1rio reenviado (2026-12-19): a mesma compra pela carteira em 30 s n\u00e3o desconta de novo.
    if(store.row("SELECT 1 FROM orders WHERE discord_id=? AND product_id=? AND status='paid' AND payment_id LIKE 'carteira-%' AND paid_at>=datetime('now','-30 seconds') LIMIT 1",String(discordId),product.id))
      fail("Esta compra j\u00e1 foi feita agora h\u00e1 pouco. Confira seus planos antes de comprar de novo.");
    const order=licensing.createOrder(discordId,product.slug,{discountCents:q.discount,affiliateId:q.affiliate});
    if(q.cupom)hh.usarCupom(q.code,discordId,order.id); // cupom do suporte: 1 uso por conta
    const spend=Number(store.run("INSERT INTO wallet_spends(discord_id,amount_cents,order_id) VALUES(?,?,?)",String(discordId),order.price_cents,order.id).lastInsertRowid);
    licensing.confirmOrderPayment(order.id,"carteira-"+spend);
    hh.recordSale(order,{buyerId:discordId,affiliateId:q.affiliate,slug:product.slug});
    store.audit("wallet.spend",order.id,discordId,JSON.stringify({spend,slug:product.slug,amount_cents:order.price_cents,desconto:q.discount,codigo:q.code||null}));
    return {order:order.id,product:product.name,amount:order.price_cents,discount:q.discount,code:q.code};
  });
}

module.exports={buyWithWallet,canMove,requireMove,MIN_DEPOSIT_CENTS,MAX_DEPOSIT_CENTS,cents,startDeposit,applyVerifiedDeposit,prizeCents,sharePct,matches,summary,withdraw,cancelWithdrawal,pedirCancelamento,maskPix};
