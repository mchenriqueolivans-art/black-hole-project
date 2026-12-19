"use strict";
/**
 * Campeonato que anda sozinho (dono, 18 Dez 2026). Vale para os campeonatos criados pelo jogador (/criar).
 *
 *  1. Na hora do Dia 1: as inscrições fecham e o campeonato começa (precisa de pelo menos 1 time confirmado).
 *  2. A queda da vez fica "Ao vivo" quando chega o horário do dia dela (round_settings.scheduled_at).
 *  3. A queda fecha quando o resultado chega: pela API (o jogo envia) ou pelo organizador no lançamento rápido.
 *     O site não vê o jogo, então nunca fecha uma queda sem resultado.
 *  4. Fechou a queda: a próxima do mesmo dia abre sozinha; a do dia seguinte espera o horário daquele dia.
 *  5. Última queda (ou alguém bateu a meta do Match Point): o campeonato encerra e o pódio é publicado.
 *
 * Nada aqui inventa resultado: só muda estados, pelas mesmas funções do store que o painel usa.
 */
const store=require("./store");
const F=require("./formatos");

const ATOR="auto";
const msDe=s=>{if(!s)return NaN;const v=String(s);return /T\d\d:\d\d$/.test(v)?Date.parse(v+":00-03:00"):Date.parse(v);};

// Erro ao encerrar (ex.: queda lançada e não confirmada): vai para o log, sem repetir a cada 20 s. Teto de 500.
const avisados=new Map();
function avisar(id,error){
  const now=Date.now(),last=avisados.get(id)||0;
  if(now-last<10*60*1000)return;
  avisados.delete(id);avisados.set(id,now);
  if(avisados.size>500)avisados.delete(avisados.keys().next().value);
  console.error("[auto] encerrar",id,String(error&&error.message||error).slice(0,200));
}
const FINALIZA_SOZINHO_MS=24*3600*1000;
/** Um passo de um campeonato. Devolve o que fez ("iniciou", "queda:N", "encerrou") ou "" quando nada mudou. */
function passo(id,agora=Date.now()){
  let t=store.tournament(Number(id));
  if(!t||t.status==="cancelled"||t.status==="draft")return "";
  const official=store.officialState(t.id);
  if(official.published)return "";
  if(t.status==="open"){
    if(!(msDe(t.starts_at)<=agora))return "";
    // Time no meio do pagamento: expira as reservas vencidas e espera as que ainda valem (senão a queda não publica).
    try{store.expirePending();}catch{/* segue */}
    const c=store.counts(t.id);
    // Sozinho, o relógio só larga com pelo menos 2 times (rodada 19 Dez 2026: com a data vencida, o 1º time que
    // entrava fechava as inscrições na hora e virava campeonato de 1 time). Com 1 só, o organizador inicia no painel.
    if(!(c.confirmed>=2)||c.pending>0)return "";
    store.updateStatus(t.id,"closed",ATOR);
    t=store.tournament(t.id);
    var feito="iniciou";
  }
  if(t.status!=="closed"||t.format==="mata-mata")return feito||"";
  const done=new Set(store.officialState(t.id).rounds.map(r=>r.round_no));
  let next=1;while(done.has(next)&&next<=t.rounds)next++;
  const kind=F.kindOf(t);
  const bateuMeta=kind==="matchpoint"&&done.size>0&&F.matchPointReached(t).size>0;
  if(next>t.rounds||bateuMeta){
    // Todas as quedas lançadas (dono, 18 Dez 2026), ou meta do Match Point batida (rodada 19 Dez 2026: um número
    // errado encerrava no mesmo clique): quem finaliza é o organizador, no botão "Finalizar campeonato".
    // Esqueceu? 24 h depois da última queda o relógio finaliza, para os prêmios não ficarem presos.
    // Conta também da última reabertura pelo suporte (rodada 19 Dez 2026: o relógio refazia o pódio em 20 s).
    const ult=store.row(`SELECT MAX(v) v FROM (SELECT MAX(published_at) v FROM official_rounds WHERE tournament_id=?
      UNION ALL SELECT MAX(created_at) v FROM audit_logs WHERE event='tournament.reopened' AND entity_id=?)`,t.id,t.id);
    const desde=ult&&ult.v?Date.parse(String(ult.v).replace(" ","T")+"Z"):NaN;
    if(!(Number.isFinite(desde)&&agora-desde>=FINALIZA_SOZINHO_MS))return feito||"";
  }
  if(next>t.rounds||bateuMeta){
    // Queda com resultado lançado e ainda não confirmado, ou chave final do Profissional: espera.
    try{store.finishTournament(t.id,ATOR);return "encerrou";}
    catch(error){avisar(t.id,error);return feito||"";}
  }
  const meta=store.roundsForTournament(t.id)[next-1];
  if(meta.status!=="scheduled")return feito||"";
  // Queda cancelada pelo organizador fica parada até ele marcar um horário novo (rodada 19 Dez 2026: o relógio a
  // reabria em 20 s porque o horário antigo já tinha passado).
  if(!meta.scheduled_at&&store.row("SELECT 1 x FROM audit_logs WHERE event='campeonato.jogador.queda-cancelada' AND entity_id=? AND metadata=? LIMIT 1",t.id,String(next)))
    return feito||"";
  if(meta.scheduled_at&&!(msDe(meta.scheduled_at)<=agora))return feito||"";
  store.editRound(t.id,next,{label:meta.label,mapName:meta.map_name,status:"live",scheduledAt:meta.scheduled_at||""},ATOR);
  return feito?feito+",queda:"+next:"queda:"+next;
}

/**
 * Campeonato do CRIAR abandonado (rodada de testes, 19 Dez 2026): o organizador sumiu e nenhuma queda foi lançada
 * até 7 dias depois do último dia marcado. O campeonato é cancelado: as inscrições pagas voltam para a carteira de
 * cada jogador (store.updateStatus) e o Pix que o organizador pôs no prêmio volta para o saldo dele. A taxa de
 * criação não volta (quem apaga no painel recebe; quem abandona, não).
 */
const ABANDONO_MS=7*24*3600*1000;
function abandonados(agora=Date.now()){
  const feitos=[];
  const lista=store.all(`SELECT t.id,t.starts_at,c.owner_id FROM campeonato_jogador c JOIN tournaments t ON t.id=c.tournament_id
    WHERE t.status IN ('open','closed')
      AND NOT EXISTS(SELECT 1 FROM official_tournaments o WHERE o.tournament_id=t.id)
      AND NOT EXISTS(SELECT 1 FROM official_rounds r WHERE r.tournament_id=t.id)
      AND NOT EXISTS(SELECT 1 FROM bracket_matches b WHERE b.tournament_id=t.id)`);
  for(const x of lista){
    try{
      const dias=store.roundsForTournament(x.id).map(r=>msDe(r.scheduled_at)).filter(Number.isFinite);
      const ultimo=Math.max(msDe(x.starts_at)||0,...dias);
      if(!(ultimo>0&&agora-ultimo>=ABANDONO_MS))continue;
      store.tx(()=>{
        store.run("UPDATE camp_dinheiro SET reverted_at=CURRENT_TIMESTAMP WHERE tournament_id=? AND kind='fundo' AND reverted_at IS NULL",x.id);
        store.updateStatus(x.id,"cancelled",ATOR);
      });
      store.audit("campeonato.jogador.abandonado",x.id,ATOR,"nenhuma queda lançada 7 dias depois do último dia");
      feitos.push({id:x.id,r:"cancelou"});
    }catch(error){console.error("[auto] abandonado",x.id,String(error&&error.message||error).slice(0,200));}
  }
  return feitos;
}

/** Passa por todos os campeonatos com "começar sozinho" ligado. Um erro num campeonato não para os outros. */
function tick(agora=Date.now()){
  const feitos=[];
  try{feitos.push(...abandonados(agora));}catch(error){console.error("[auto] abandonados",String(error&&error.message||error).slice(0,200));}
  try{feitos.push(...require("./camp-pagamentos").pagarAtrasados(agora).map(x=>({id:x.id,r:"pagou:"+x.place})));}
  catch(error){console.error("[auto] prêmios atrasados",String(error&&error.message||error).slice(0,200));}
  const ids=store.all(`SELECT c.tournament_id id FROM campeonato_jogador c JOIN tournaments t ON t.id=c.tournament_id
    WHERE c.auto_inicio=1 AND t.status IN ('open','closed')
      AND NOT EXISTS(SELECT 1 FROM official_tournaments o WHERE o.tournament_id=t.id)
      AND NOT (t.status='closed' AND t.format='mata-mata')`).map(r=>r.id);
  for(const id of ids){
    try{const r=passo(id,agora);if(r)feitos.push({id,r});}
    catch(error){console.error("[auto] campeonato",id,String(error&&error.message||error).slice(0,200));}
  }
  return feitos;
}

let timer=null;
function iniciar(ms=20000){
  if(timer)return timer;
  timer=setInterval(()=>{try{tick();}catch(error){console.error("[auto]",String(error&&error.message||error).slice(0,200));}},ms);
  timer.unref?.();
  return timer;
}
function parar(){if(timer){clearInterval(timer);timer=null;}}

module.exports={passo,tick,abandonados,ABANDONO_MS,iniciar,parar,msDe};
