"use strict";
/**
 * Painel do campeonato criado pelo jogador (dono, 18 Dez 2026), dentro do Painel Hidra Controle.
 * Depois de publicar, o organizador faz tudo aqui: iniciar o campeonato e cada queda, lançar e corrigir
 * resultados, pontuação, cronograma, dados do campeonato, times e a chave (mata-mata). O anti-cheat
 * (Ao vivo, Telas...) continua em src/hidra-painel.js, ligado à sala do mesmo campeonato.
 *
 * Segurança: toda ação começa em dono(), que só acha campeonato de campeonato_jogador com owner_id = conta
 * logada. As regras de cada passo são as mesmas do store (as do painel da organização); aqui só entram as
 * travas a mais de quem não é da staff (ex.: na Eliminatória, corrigir só a última queda).
 */
const store=require("./store");
const C=require("./criar-campeonato");
const F=require("./formatos");

class PainelCampError extends Error{constructor(message,status=400){super(message);this.name="PainelCampError";this.status=status;}}
const fail=(msg,status)=>{throw new PainelCampError(msg,status);};
const ator=userId=>"jogador:"+String(userId);
const CORRIGIR_FINAL_MS=48*3600*1000; // depois do pódio, a última queda ainda pode ser corrigida por 48 h
const limpa=(v,max)=>String(v==null?"":v).replace(/[\u0000-\u001f\u007f]/g," ").replace(/\s+/g," ").trim().slice(0,max);

const ehChave=t=>t.format==="mata-mata";
const CP=()=>require("./camp-pagamentos");
const PAGO="Prêmio já pago: o resultado ficou definitivo.";
const temChaveFinal=t=>!ehChave(t)&&F.kindOf(t)==="profissional";
/** Campeonato acabou: pódio publicado ou, no mata-mata, final da chave decidida. */
function encerrado(t){
  if(store.officialState(t.id).published)return true;
  if(ehChave(t)&&t.status==="closed"){try{return Boolean(require("./brackets").build(t.id).champion);}catch{return false;}}
  return false;
}
/** Campeonato publicado e ainda rodando: trava CRIAR CAMPEONATO no launcher. */
function temAtivo(userId){
  return C.meus(userId).some(t=>(t.status==="open"||t.status==="closed")&&!encerrado(t));
}
/** O campeonato que o painel mostra: o que está rodando; senão o rascunho; senão o último que acabou. */
function atual(userId){
  const lista=C.meus(userId).filter(t=>t.status!=="cancelled");
  return lista.find(t=>(t.status==="open"||t.status==="closed")&&!encerrado(t))||lista.find(t=>t.status==="draft")||lista[0]||null;
}
function dono(userId,id){
  const t=C.meu(userId,Number(id));
  if(!t||t.status==="cancelled")fail("Campeonato não encontrado.",404);
  return t;
}
const naoEncerrado=t=>{if(encerrado(t))fail("Este campeonato já terminou.");};

// ---- leitura para a tela ----------------------------------------------------------------------------
function fase(t){
  if(t.status==="draft")return "rascunho";
  if(encerrado(t))return "encerrado";
  return t.status==="open"?"inscricoes":"andamento";
}
const ordemImporta=t=>["eliminatoria","profissional"].includes(F.kindOf(t));
/** Profissional: a chave final já tem algum vencedor marcado? (aí as quedas travam) */
function chaveComecou(t){
  if(!temChaveFinal(t))return false;
  try{const b=require("./brackets").build(t.id);return Boolean(b&&b.rounds&&b.rounds.some(r=>r.matches.some(m=>m.winner&&!m.bye)));}catch{return false;}
}
/**
 * Pódio publicado há menos de 48 h (ainda dá para corrigir; o pódio volta a ser provisório e sai de novo).
 * Conta da PRIMEIRA vez que o pódio saiu (auditoria), para uma correção não renovar o prazo (revisão, 18 Dez 2026).
 */
function podioEm(t){
  const r=store.row("SELECT MIN(created_at) at FROM audit_logs WHERE event='official.final.published' AND entity_id=?",Number(t.id));
  if(r&&r.at)return r.at;
  const pub=store.officialState(t.id).published;
  return pub?pub.published_at:"";
}
function podioRecente(t){
  const raw=String(podioEm(t)||"");
  const at=Date.parse(raw.replace(" ","T")+(/Z$|[+-]\d\d:?\d\d$/.test(raw)?"":"Z"));
  return Number.isFinite(at)&&Date.now()-at<=CORRIGIR_FINAL_MS;
}
/**
 * Pode lançar (ou corrigir) a queda n? {ok, lancada, motivo}. Sem limite a mais do que o necessário (dono, 18 Dez 2026):
 * qualquer queda já lançada pode ser corrigida, menos nos formatos em que a queda decide quem segue
 * (Eliminatória e Profissional: só a última). Antes de começar, lançar a 1ª queda já começa o campeonato.
 */
function editavel(t,n){
  if(ehChave(t))return {ok:false,motivo:"Mata-mata não tem quedas: os resultados vão na chave."};
  if(t.status==="draft")return {ok:false,motivo:"Publique o campeonato para lançar pontos."};
  if(t.status!=="open"&&t.status!=="closed")return {ok:false,motivo:"Campeonato indisponível."};
  if(CP().algumPago(t.id))return {ok:false,motivo:PAGO};
  const off=store.officialState(t.id);
  if(off.published){
    if(temChaveFinal(t))return {ok:false,motivo:"O pódio já saiu: o resultado ficou definitivo."};
    if(!podioRecente(t))return {ok:false,motivo:"O pódio saiu há mais de 48 h: o resultado ficou definitivo."};
  }
  const done=new Set(off.rounds.map(r=>r.round_no));
  if(done.has(n)){
    if(chaveComecou(t))return {ok:false,motivo:"A chave final já começou: as quedas travaram."};
    if(ordemImporta(t)&&n!==Math.max(...done))return {ok:false,motivo:"Neste formato só dá para corrigir a última queda lançada, porque ela decide quem segue."};
    return {ok:true,lancada:true};
  }
  if(off.published)return {ok:false,motivo:"Campeonato encerrado."};
  let next=1;while(done.has(next)&&next<=Number(t.rounds))next++;
  if(n!==next)return {ok:false,motivo:"Lance primeiro a Queda "+next+"."};
  return {ok:true,lancada:false};
}
/** Tabela de uma queda para a tela Pontuação: times que jogam e o que já foi lançado. */
// W.O. (rodada de testes, 19 Dez 2026): o time que não jogou a queda fica com 0 ponto, sem colocação inventada
// (vai depois do último que jogou) e aparece como W.O.
const WO_NOTA="W.O. (não jogou)";
function quadro(t,n){
  const full=store.tournament(t.id);
  n=Math.max(1,Math.min(Number(full.rounds)||1,Number(n)||1));
  const meta=store.roundsForTournament(full.id)[n-1];
  const ed=editavel(full,n);
  const times=full.status==="draft"||ehChave(full)?[]:F.aliveTeams(full,n);
  const ms=new Map(store.all("SELECT registration_id,placement,kills,bonus,manual_score,score,note FROM matches WHERE tournament_id=? AND round_no=?",full.id,n).map(m=>[Number(m.registration_id),m]));
  return {n,meta,editavel:ed,lancada:store.officialState(full.id).rounds.some(r=>r.round_no===n),
    times:times.map(x=>{const m=ms.get(Number(x.id));return {id:Number(x.id),team_name:x.team_name,
      placement:m?Number(m.placement):null,kills:m?Number(m.kills):null,bonus:m?Number(m.bonus):0,
      manual:m&&m.manual_score!==null&&m.manual_score!==undefined?Number(m.manual_score):null,score:m?Number(m.score):null,
      wo:!!(m&&m.note===WO_NOTA)};})};
}
/** Classificação geral com os pontos de cada queda. */
function geral(t){
  const full=store.tournament(t.id);
  const pts=new Map(store.all("SELECT registration_id,round_no,score FROM matches WHERE tournament_id=?",full.id).map(m=>[m.registration_id+":"+m.round_no,Number(m.score)]));
  const rounds=Number(full.rounds)||0;
  return {rounds,rows:store.standings(full.id).map(r=>({...r,porQueda:Array.from({length:rounds},(_,i)=>pts.has(r.registration_id+":"+(i+1))?pts.get(r.registration_id+":"+(i+1)):null)}))};
}
function situacao(t){
  const full=store.tournament(t.id);
  const c=store.counts(t.id);
  let quedas=null,chave=null;
  if(!ehChave(full)){try{quedas=C.quedas(full);}catch(error){console.error("[painel-camp] quedas",String(error&&error.message||error).slice(0,200));}}
  if(ehChave(full)||temChaveFinal(full)){try{chave=require("./brackets").build(full.id);}catch{chave=null;}}
  let regras=null;
  try{const S=require("./scoring");const r=S.scoringRules(full);regras={...r,texto:S.formatPlacement(r.placements)};}catch{regras=null;}
  return {t:{...t,...full},fase:fase(full),counts:c,quedas,chave,
    tabela:ehChave(full)?[]:store.standings(full.id),
    times:(()=>{const fora=desclassificados(full.id);return store.registrations(full.id).map(r=>fora.has(Number(r.id))?{...r,status:"desclassificado",motivo:fora.get(Number(r.id))}:r);})(),
    regras:regras,
    podioRecente:Boolean(store.officialState(full.id).published)&&podioRecente(full),
    caixa:(()=>{try{return CP().caixa(full);}catch(error){console.error("[painel-camp] caixa",String(error&&error.message||error).slice(0,200));return null;}})(),
    modoId:(C.MODOS.find(m=>m.mode===full.mode&&m.size===Number(full.players_per_team))||{}).id||"",
    inscritos:Number(store.row("SELECT COUNT(*) n FROM squad_rooms WHERE tournament_id=? AND status!='cancelled'",full.id).n)+Number(store.row("SELECT COUNT(*) n FROM registrations WHERE tournament_id=? AND status IN ('pending','confirmed')",full.id).n),
    temResultado:Boolean(store.row("SELECT 1 x FROM matches WHERE tournament_id=? LIMIT 1",full.id)||store.row("SELECT 1 x FROM bracket_matches WHERE tournament_id=? LIMIT 1",full.id)),
    regrasTrava:ehChave(full)?"Mata-mata não tem pontuação: quem vence o jogo avança.":encerrado(full)?"Campeonato encerrado: a pontuação não muda mais."
      :store.officialState(full.id).rounds.length&&ordemImporta(full)?"Neste formato a pontuação trava depois da primeira queda, porque ela decide quem segue.":"",
    lancadas:ehChave(full)?[]:store.officialState(full.id).rounds.map(r=>r.round_no).sort((a,b)=>a-b),
    metaBatida:(()=>{try{return !ehChave(full)&&F.kindOf(full)==="matchpoint"&&store.officialState(full.id).rounds.length>0&&F.matchPointReached(full).size>0;}catch{return false;}})()};
}
/** Resultado de uma queda já lançada (tabela por time). */
function queda(userId,id,round){
  const t=dono(userId,id);
  const n=Number(round);
  if(!Number.isInteger(n)||n<1||n>Number(t.rounds))fail("Queda inválida.");
  return store.roundReport(t.id,n);
}

// ---- ações ------------------------------------------------------------------------------------------
/** Começa o campeonato agora (fecha as inscrições), antes do horário do Dia 1. */
function iniciar(userId,id){
  const t=dono(userId,id);
  if(t.status==="draft")fail("Publique o campeonato antes de iniciar.");
  if(t.status!=="open")fail("O campeonato já começou.");
  try{store.expirePending();}catch{/* segue */}
  const c=store.counts(t.id);
  if(!(c.confirmed>=1))fail("Precisa de pelo menos 1 time confirmado para começar.");
  if(ehChave(t)&&c.confirmed<2)fail("O mata-mata precisa de pelo menos 2 times confirmados para ter um jogo.");
  if(c.pending>0)fail("Tem time no meio do pagamento. Espere ele confirmar ou a reserva vencer (alguns minutos).");
  store.updateStatus(t.id,"closed",ator(userId));
  try{require("./campeonato-auto").passo(t.id);}catch{/* o relógio faz na próxima volta */}
  return "Campeonato iniciado. As inscrições fecharam.";
}
/** Começa a queda da vez agora (fica Ao vivo para os jogadores), sem esperar o horário. */
function comecarQueda(userId,id,round){
  const t=dono(userId,id);
  if(ehChave(t))fail("Mata-mata não tem quedas: os resultados vão na chave.");
  if(t.status!=="closed")fail("Inicie o campeonato antes de começar uma queda.");
  naoEncerrado(t);
  const s=C.quedas(t);
  if(!s.vez)fail("Todas as quedas já foram lançadas.");
  if(Number(round)!==s.vez.round_no)fail("A queda da vez mudou. Abra o painel de novo.");
  if(s.vez.status==="live")return "A Queda "+s.vez.round_no+" já está ao vivo.";
  if(s.vez.status==="finished")fail("Esta queda já foi jogada: lance o resultado dela.");
  store.editRound(t.id,s.vez.round_no,{label:s.vez.label,mapName:s.vez.map_name,status:"live",scheduledAt:s.vez.scheduled_at||""},ator(userId));
  return s.vez.label+" começou: está ao vivo para os jogadores.";
}
const inteiro=(v,min,max)=>{const x=Number(v);return Number.isInteger(x)&&x>=min&&x<=max?x:null;};
/**
 * Lança ou corrige uma queda de uma vez: colocação, abates, ajuste (+/-) e, se quiser, os pontos na mão.
 * Com inscrições abertas, lançar já começa o campeonato. Queda lançada: reabre e publica de novo, numa transação só.
 */
function salvarQueda(userId,id,form){
  const t=dono(userId,id);
  const n=Number(form.get("round"));
  if(!Number.isInteger(n)||n<1||n>Number(t.rounds))fail("Queda inválida.");
  const ed=editavel(t,n);
  if(!ed.ok)fail(ed.motivo);
  if(t.status==="open"){
    try{store.expirePending();}catch{/* segue */}
    const c=store.counts(t.id);
    if(!(c.confirmed>=1))fail("Ainda não tem time confirmado para lançar pontos.");
    if(c.pending>0)fail("Tem time no meio do pagamento. Espere ele confirmar ou a reserva vencer (alguns minutos) e lance de novo.");
  }
  const times=F.aliveTeams(t,n);
  if(!times.length)fail("Nenhum time confirmado joga esta queda.");
  const usada=new Map(),rows=[];
  const wo=times.filter(x=>form.get("wo_"+x.id)==="1");
  const jogaram=times.length-wo.length;
  if(!jogaram)fail("Pelo menos um time precisa ter jogado a queda. Se ninguém jogou, deixe a queda para outro horário no Cronograma.");
  wo.forEach((x,i)=>rows.push({registrationId:x.id,placement:jogaram+1+i,kills:0,bonus:0,manualScore:0,note:WO_NOTA}));
  for(const x of times){
    if(wo.includes(x))continue;
    const nome=x.team_name;
    const pos=String(form.get("pos_"+x.id)||"").trim();
    if(!pos)fail("Falta a colocação de "+nome+".");
    const p=inteiro(pos,1,jogaram);
    if(p===null)fail("Colocação de "+nome+": use um número de 1 a "+jogaram+(wo.length?" (os times com W.O. ficam depois)":"")+".");
    if(usada.has(p))fail(usada.get(p)+" e "+nome+" ficaram em "+p+"º. Cada colocação só aparece uma vez.");
    usada.set(p,nome);
    const k=inteiro(String(form.get("kills_"+x.id)||"").trim()||"0",0,999);
    if(k===null)fail("Abates de "+nome+": use um número de 0 a 999.");
    const b=inteiro(String(form.get("ajuste_"+x.id)||"").trim().replace(/^\+/,"")||"0",-1000,1000);
    if(b===null)fail("Ajuste de "+nome+": use um número de -1000 a 1000 (negativo tira pontos).");
    const mRaw=String(form.get("pontos_"+x.id)||"").trim();
    const m=mRaw===""?null:inteiro(mRaw,-10000,100000);
    if(mRaw!==""&&m===null)fail("Pontos de "+nome+": use um número inteiro, ou deixe vazio para calcular sozinho.");
    const row={registrationId:x.id,placement:p,kills:k,bonus:b,manualScore:m};
    // Correção: abates por jogador (API do jogo ou staff) continuam se o total do time não mudou.
    if(ed.lancada){
      const old=store.row("SELECT kills,stats_source FROM matches WHERE tournament_id=? AND round_no=? AND registration_id=?",t.id,n,x.id);
      if(old&&old.stats_source==="players"&&Number(old.kills)===k){
        const players=store.playerRoundStats(t.id,x.id,n).map(pl=>({playerId:pl.player_id,kills:Number(pl.kills)}));
        if(players.length&&players.reduce((a,pl)=>a+pl.kills,0)===k)row.players=players;
      }
    }
    rows.push(row);
  }
  const off=store.officialState(t.id);
  if(!off.rounds.some(r=>r.round_no===n)&&!off.published&&F.kindOf(t)==="matchpoint"&&off.rounds.length&&F.matchPointReached(t).size>0)
    fail("Um time já bateu a meta de pontos: confira a classificação e finalize o campeonato (ou corrija a última queda).");
  try{
    store.tx(()=>{
      if(t.status==="open")store.updateStatus(t.id,"closed",ator(userId));
      if(off.published)store.reopenFinal(t.id,ator(userId));
      if(ed.lancada)store.reopenRound(t.id,n,ator(userId));
      store.saveRound(t.id,n,rows,ator(userId));
      // Match Point já decidido: a correção não pode tirar o campeão da meta (as quedas que sobraram já saíram).
      if(off.published&&F.kindOf(t)==="matchpoint"&&F.matchPointReached(store.tournament(t.id)).size===0)
        fail("Com essa correção ninguém chega à meta de pontos, mas o campeonato já terminou nessa queda. Corrija sem tirar o campeão da meta.");
    });
  }catch(error){if(error instanceof PainelCampError)throw error;fail(String(error&&error.message||"Não foi possível salvar a queda.").slice(0,200));}
  try{require("./campeonato-auto").passo(t.id);}catch{/* o relógio faz na próxima volta */}
  return (t.status==="open"?"Campeonato iniciado. ":"")+"Queda "+n+(ed.lancada?" corrigida":" lançada")+". A classificação já foi atualizada.";
}
/** Encerrar agora com as quedas já lançadas (as que faltam saem) e publicar o pódio. */
function encerrar(userId,id,form){
  const t=dono(userId,id);
  if(form.get("ack")!=="yes")fail("Marque a confirmação para encerrar o campeonato.");
  if(ehChave(t))fail("No mata-mata o campeonato termina quando você marca o vencedor da final.");
  naoEncerrado(t);
  try{store.finishTournament(t.id,ator(userId));}
  catch(error){fail(String(error&&error.message||"Não foi possível encerrar agora.").slice(0,200));}
  try{require("./referrals").syncTournament(t.id);}catch{/* segue */}
  return "Campeonato finalizado. O pódio foi publicado: agora é só pagar os vencedores.";
}
/** Regras de pontos. Depois de quedas lançadas, recalcula todas elas (menos nos formatos em que a queda decide quem segue). */
function valeDinheiro(t){
  if(Number(t.fee_cents)>0)return true;
  try{
    const cj=store.row("SELECT * FROM campeonato_jogador WHERE tournament_id=?",t.id);
    return Object.values(CP().premiosDe(t,cj)).some(p=>p&&Number(p.cents)>0);
  }catch{return false;}
}
function regras(userId,id,form){
  const t=dono(userId,id);
  if(ehChave(t))fail("Mata-mata não tem pontuação: quem vence o jogo avança.");
  if(encerrado(t))fail("Campeonato encerrado: a pontuação não muda mais.");
  if(CP().algumPago(t.id))fail(PAGO);
  const feitas=store.officialState(t.id).rounds.map(r=>r.round_no);
  if(feitas.length&&ordemImporta(t))fail("Neste formato a pontuação trava depois da primeira queda, porque ela decide quem segue.");
  // Vale dinheiro (inscrição paga ou prêmio em R$): trocar a tabela no meio invertia o líder (rodada de testes, 19 Dez 2026).
  if(feitas.length&&valeDinheiro(t))fail("Este campeonato vale dinheiro: a pontuação trava depois da primeira queda, para ninguém mudar o líder no meio.");
  const linhas=[];
  for(let i=1;i<=100;i++){
    if(!form.has("p_"+i))break;
    const v=String(form.get("p_"+i)||"").trim();
    if(v==="")break;
    linhas.push(i+":"+v);
  }
  if(!linhas.length)fail("Preencha os pontos de pelo menos a 1ª colocação.");
  try{
    store.tx(()=>{
      for(const n of feitas)store.reopenRound(t.id,n,ator(userId));
      store.editScoring(t.id,{killPoints:String(form.get("abate")||"0").trim(),deathPenalty:"0",placements:linhas.join("\n")},ator(userId));
      for(const n of feitas)store.publishRound(t.id,n,ator(userId));
    });
  }catch(error){fail(String(error&&error.message||"Pontuação inválida.").slice(0,200));}
  try{require("./campeonato-auto").passo(t.id);}catch{/* segue */}
  return feitas.length?"Pontuação salva. "+(feitas.length===1?"A queda lançada foi recalculada.":"As "+feitas.length+" quedas lançadas foram recalculadas."):"Pontuação salva.";
}
/** Cronograma: nome, mapa e horário das quedas que ainda não foram jogadas. */
function cronograma(userId,id,form){
  const t=dono(userId,id);
  if(ehChave(t))fail("Mata-mata não tem cronograma de quedas.");
  naoEncerrado(t);
  const locked=new Set(store.officialState(t.id).rounds.map(r=>r.round_no));
  const same=(a,b)=>limpa(a,80)===limpa(b,80);
  let mudou=0;
  store.tx(()=>{
    for(const meta of store.roundsForTournament(t.id)){
      const n=meta.round_no;
      if(locked.has(n)||meta.status!=="scheduled")continue;
      const label=form.has("label_"+n)?(limpa(form.get("label_"+n),50)||meta.label):meta.label;
      const mapName=form.has("map_"+n)?(limpa(form.get("map_"+n),50)||"Livre"):(meta.map_name||"Livre");
      const scheduledAt=form.has("when_"+n)?String(form.get("when_"+n)||"").trim():(meta.scheduled_at||"");
      if(same(label,meta.label)&&same(mapName,meta.map_name||"Livre")&&same(scheduledAt,meta.scheduled_at||""))continue;
      // Queda 1 com as inscrições abertas: é o início do campeonato (o relógio fecha as inscrições nessa hora).
      // Data nova no passado não entra (rodada 19 Dez 2026: aceitava queda marcada para ontem).
      if(scheduledAt&&!same(scheduledAt,meta.scheduled_at||"")){
        const d=quandoValido(scheduledAt);
        if(!d)fail(meta.label+": data e hora inválidas.");
        if(d.getTime()<=Date.now())fail(meta.label+": escolha uma data e hora que ainda não passaram.");
      }
      // Rascunho também: a Queda 1 é o início (antes, no rascunho, mudar a Queda 1 não movia o início).
      if(n===1&&(t.status==="open"||t.status==="draft")&&scheduledAt&&!same(scheduledAt,meta.scheduled_at||"")){
        const d=quandoValido(scheduledAt);
        if(!d)fail(meta.label+": data e hora inválidas.");
        if(d.getTime()<=Date.now())fail("A Queda 1 é o início do campeonato: com as inscrições abertas, ela precisa ficar no futuro.");
        cabePresenca(t,d);
        store.run("UPDATE tournaments SET starts_at=? WHERE id=?",d.toISOString(),t.id);
      }
      try{store.editRound(t.id,n,{label,mapName,status:meta.status,scheduledAt},ator(userId));mudou++;}
      catch(error){fail(meta.label+": "+String(error&&error.message||"dado inválido").slice(0,160));}
    }
    // As quedas ficam em ordem: a Queda 3 não pode vir antes da Queda 2.
    let antes=null;
    for(const r of store.roundsForTournament(t.id)){
      const d=r.scheduled_at?quandoValido(String(r.scheduled_at)):null;
      if(!d)continue;
      if(antes&&d.getTime()<antes.at)fail(`${r.label||"Queda "+r.round_no} ficou antes de ${antes.label}: as quedas precisam estar em ordem.`);
      antes={at:d.getTime(),label:r.label||"Queda "+r.round_no};
    }
  });
  return mudou?"Cronograma salvo.":"Nada mudou no cronograma.";
}
/** Nome e premiação. Valem até o fim do campeonato. */
function dados(userId,id,form){
  const t=dono(userId,id);
  naoEncerrado(t);
  const title=limpa(form.get("titulo"),80);
  if(title.length<3)fail("O nome do campeonato precisa de pelo menos 3 letras.");
  // Dinheiro (R$, só número) e item (texto) em campos separados: o caixa só paga o dinheiro.
  const pr={"1":CP().lerPremio(form,"premio1","1º lugar"),"2":CP().lerPremio(form,"premio2","2º lugar"),"3":CP().lerPremio(form,"premio3","3º lugar"),
    "4":CP().lerPremio(form,"premio4","4º lugar"),mvp:CP().lerPremio(form,"premiomvp","MVP")};
  if(!pr["1"].text)fail("O 1º lugar precisa de um prêmio: dinheiro, item ou os dois.");
  const p={first:pr["1"].text,second:pr["2"].text||"A definir",third:pr["3"].text||"A definir",mvp:pr.mvp.text||"A definir"};
  const quarto=pr["4"].text;
  const premiosJson=JSON.stringify(Object.fromEntries(Object.entries(pr).map(([k,v])=>[k,{c:v.cents||0,i:v.item}])));
  {const cjx=store.row("SELECT resultado FROM campeonato_jogador WHERE tournament_id=?",t.id)||{};
   const novos=Object.entries(pr).filter(([k,v])=>Number(v.cents||0)>Number((CP().premiosDe(t,store.row("SELECT * FROM campeonato_jogador WHERE tournament_id=?",t.id))[k]||{}).cents||0));
   if(novos.length)require("./criar-campeonato").premioPagavel({chave:ehChave(t)?"mata-mata":"quedas",resultado:cjx.resultado,tamanho:t.players_per_team},Object.fromEntries(novos));}
  // Com inscrição paga, o prêmio em dinheiro anunciado só pode subir (rodada 19 Dez 2026: o organizador baixava o
  // prêmio depois de receber e ficava com o caixa como sobra).
  if(store.row("SELECT 1 x FROM squad_payments WHERE tournament_id=? AND status='approved' LIMIT 1",t.id)){
    const antes=CP().premiosDe(t,store.row("SELECT * FROM campeonato_jogador WHERE tournament_id=?",t.id));
    for(const [k,label] of CP().PLACES)if(Number(pr[k]&&pr[k].cents||0)<Number(antes[k]&&antes[k].cents||0))
      fail(`Já tem time que pagou a inscrição: o prêmio em dinheiro do ${label} só pode aumentar.`);
  }
  // Prêmio já pago não muda mais o dinheiro (o valor pago é o que valia na hora).
  if(CP().algumPago(t.id)){
    const pagos=new Set(store.all("SELECT DISTINCT place FROM camp_dinheiro WHERE tournament_id=? AND kind='premio' AND reverted_at IS NULL",t.id).map(r=>r.place));
    const antes=CP().premiosDe(t,store.row("SELECT * FROM campeonato_jogador WHERE tournament_id=?",t.id));
    for(const k of pagos)if(Number(antes[k]&&antes[k].cents||0)!==Number(pr[k].cents||0))fail("Esse prêmio já foi pago: o valor dele não muda mais.");
  }
  // Mata-mata não tem cronograma: a data de início muda aqui, enquanto as inscrições estão abertas.
  let inicio=null;
  if(ehChave(t)&&t.status==="open"&&String(form.get("inicio")||"").trim()){
    inicio=quandoValido(String(form.get("inicio")).trim());
    if(!inicio)fail("Data e hora do início inválidas.");
    if(inicio.getTime()<=Date.now())fail("O início precisa ficar no futuro.");
    cabePresenca(t,inicio);
  }
  store.tx(()=>{
    store.run("UPDATE tournaments SET title=?,prize_first=?,prize_second=?,prize_third=?,prize_mvp=? WHERE id=?",title,p.first,p.second,p.third,p.mvp,t.id);
    if(inicio)store.run("UPDATE tournaments SET starts_at=? WHERE id=?",inicio.toISOString(),t.id);
    store.run("UPDATE campeonato_jogador SET premio4=?,premios_json=? WHERE tournament_id=?",quarto||null,premiosJson,t.id);
  });
  store.audit("campeonato.jogador.dados",t.id,ator(userId),JSON.stringify({title,...p}));
  return "Dados do campeonato salvos.";
}
/** Recusar um time antes de começar (o que ele pagou volta, pelas regras de squads.adminRefuse). */
function recusarTime(userId,id,regId){
  const t=dono(userId,id);
  if(t.status!=="open")fail("Só dá para recusar time antes de o campeonato começar.");
  const reg=store.row("SELECT id FROM registrations WHERE id=? AND tournament_id=?",Number(regId)||0,t.id);
  if(!reg)fail("Time não encontrado neste campeonato.");
  try{require("./squads").adminRefuse({registrationId:reg.id},ator(userId));}
  catch(error){fail(String(error&&error.message||"Não foi possível recusar agora.").slice(0,200));}
  return "Time recusado.";
}
/**
 * Desclassificar (rodada de testes, 19 Dez 2026): depois de começar, um time pego em teaming ou cheat sai da
 * classificação, da chave (perde por W.O.) e do pódio. Sem devolução da inscrição. Só antes do pódio e de qualquer
 * prêmio pago; motivo obrigatório (fica registrado na auditoria e na aba Times).
 */
let tabelaDesc=false;
function desclassificados(tid){
  if(!tabelaDesc){store.db.exec("CREATE TABLE IF NOT EXISTS camp_desclassificados(tournament_id INTEGER NOT NULL,registration_id INTEGER NOT NULL,motivo TEXT NOT NULL,actor TEXT NOT NULL,created_at INTEGER NOT NULL,PRIMARY KEY(tournament_id,registration_id))");tabelaDesc=true;}
  return new Map(store.all("SELECT registration_id,motivo FROM camp_desclassificados WHERE tournament_id=?",Number(tid)).map(r=>[Number(r.registration_id),r.motivo]));
}
function desclassificar(userId,id,form){
  const t=dono(userId,id);
  if(t.status==="open")fail("O campeonato ainda não começou: use Recusar (o time recebe o que pagou de volta).");
  if(t.status!=="closed")fail("Este campeonato não está em andamento.");
  if(store.officialState(t.id).published)fail("O pódio já saiu: desclassificar só enquanto o campeonato está rolando.");
  if(CP().algumPago(t.id))fail(PAGO);
  const reg=store.row("SELECT id,team_name,status FROM registrations WHERE id=? AND tournament_id=?",Number(form.get("inscricao"))||0,t.id);
  if(!reg)fail("Time não encontrado neste campeonato.");
  if(reg.status!=="confirmed")fail("Esse time já está fora do campeonato.");
  const motivo=String(form.get("motivo")||"").replace(/\s+/g," ").trim();
  if(motivo.length<6)fail("Escreva o motivo da desclassificação (pelo menos 6 letras). Ele fica registrado.");
  if(motivo.length>300)fail("Motivo longo demais (máximo 300 letras).");
  if(form.get("ack")!=="yes")fail("Marque \"Confirmo a desclassificação\": o time sai do campeonato e não recebe a inscrição de volta.");
  desclassificados(t.id);
  store.tx(()=>{
    store.run("UPDATE registrations SET status='cancelled' WHERE id=?",reg.id);
    store.run("UPDATE squad_rooms SET status='cancelled' WHERE registration_id=? AND tournament_id=?",reg.id,t.id);
    store.run("INSERT OR REPLACE INTO camp_desclassificados(tournament_id,registration_id,motivo,actor,created_at) VALUES(?,?,?,?,?)",t.id,reg.id,motivo,ator(userId),Date.now());
    store.audit("campeonato.time.desclassificado",reg.id,ator(userId),JSON.stringify({tournament:t.id,time:reg.team_name,motivo}));
  });
  return reg.team_name+" foi desclassificado. Ele saiu da classificação e da chave.";
}
/** Chave (mata-mata e a final do Profissional): marcar ou limpar o vencedor de um jogo. */
function vencedor(userId,id,form){
  const t=dono(userId,id);
  if(!ehChave(t)&&!temChaveFinal(t))fail("Este campeonato não tem chave.");
  if(t.status!=="closed")fail("Inicie o campeonato antes de marcar resultados na chave.");
  if(CP().algumPago(t.id))fail(PAGO);
  const pub=store.officialState(t.id).published;
  if(pub&&!podioRecente(t))fail("O pódio saiu há mais de 48 h: o resultado ficou definitivo.");
  if(temChaveFinal(t)&&store.officialState(t.id).rounds.length<Number(t.rounds))fail("A chave final começa depois de todas as quedas.");
  const B=require("./brackets");
  const round=Number(form.get("rodada")),slot=Number(form.get("jogo"));
  if(!Number.isInteger(round)||round<1||!Number.isInteger(slot)||slot<0)fail("Jogo inválido.");
  // A final encerra o campeonato: um clique errado não pode decidir (rodada de testes, 19 Dez 2026).
  const rodadas=(B.build(t.id).rounds||[]);
  const ehFinal=rodadas.length&&round===Number(rodadas[rodadas.length-1].round);
  if(ehFinal&&form.get("limpar")!=="1"&&form.get("ack")!=="yes")fail("Marque \"Conferi o vencedor\" para decidir a final: ela encerra o campeonato.");
  try{
    store.tx(()=>{
      // Até 48 h depois do pódio dá para trocar o vencedor da final: o pódio volta a ser provisório e sai de novo.
      if(pub)store.reopenFinal(t.id,ator(userId));
      if(form.get("limpar")==="1")B.clearWinner(t.id,round,slot,ator(userId));
      else B.setWinner(t.id,round,slot,Number(form.get("vencedor")),ator(userId));
    });
  }catch(error){fail(String(error&&error.message||"Não foi possível salvar.").slice(0,200));}
  const b=B.build(t.id);
  if(b.champion&&temChaveFinal(t)){
    try{store.finishTournament(t.id,ator(userId));return "Final decidida: "+b.champion.name+" é o campeão. O pódio foi publicado.";}
    catch(error){return "Vencedor salvo. "+String(error&&error.message||"").slice(0,160);}
  }
  if(b.champion)try{store.publishBracket(t.id,ator(userId));}catch(error){console.error("[painel] final do mata-mata:",String(error&&error.message||error).slice(0,160));}
  return b.champion?"Final decidida: "+b.champion.name+" é o campeão. O resultado oficial foi publicado.":form.get("limpar")==="1"?"Resultado do jogo apagado.":"Vencedor salvo.";
}

/** Liga o anti-cheat num campeonato criado sem ele (quem chama confere o plano). Usa a sala do Hidra Controle. */
function ligarAnticheat(userId,id){
  const t=dono(userId,id);
  naoEncerrado(t);
  // Ligado de verdade só se a sala dele ainda está aberta; se ela foi encerrada, liga de novo com uma sala nova
  // (rodada de testes, 19 Dez 2026: a sala encerrada deixava o anti-cheat preso, sem código).
  if(salaDe(userId,t))return "O anti-cheat já está ligado neste campeonato.";
  const P=require("./hidra-painel");
  // Sempre uma sala nova para este campeonato (a de um campeonato antigo não serve; criarSala encerra as velhas).
  const sala=P.criarSala(userId,t.title);
  store.run("UPDATE campeonato_jogador SET anticheat=1,sala_id=? WHERE tournament_id=? AND owner_id=?",sala.id,t.id,String(userId));
  store.audit("campeonato.jogador.anticheat",t.id,ator(userId),String(sala.id));
  return "Anti-cheat ligado. Gere um código para cada jogador.";
}

/** Sala do anti-cheat do campeonato (nunca a de outro campeonato). */
function salaDe(userId,t){
  if(!t||!t.anticheat||!t.sala_id)return null;
  return store.row("SELECT * FROM hidra_controle_salas WHERE id=? AND owner_id=? AND encerrada_em IS NULL",Number(t.sala_id),String(userId))||null;
}
const quandoValido=v=>{
  const m=/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(String(v||""));
  if(!m)return null;
  const d=new Date(v+":00-03:00");
  if(!Number.isFinite(d.getTime())||d.getTime()>Date.now()+365*86400000)return null; // no máximo 1 ano à frente
  return new Date(d.getTime()-3*3600000).toISOString().slice(0,16)===v?d:null;
};

function publicar(userId,id){
  const t=dono(userId,id);
  try{const r=C.publicar(userId,t.id);return "Campeonato publicado: as inscrições estão abertas."+(r&&r.adiouMin?" O horário do Dia 1 já tinha passado, então todos os dias foram adiados "+Number(r.adiouMin)+" min.":"");}
  catch(error){if(error instanceof C.CriarError)fail(error.message,error.status||400);throw error;}
}

// ---- Início: reabrir, cancelar queda, apagar (dono, 18 Dez 2026) ----------------------------------------
const localMs=v=>{const d=quandoValido(v);return d?d.getTime():NaN;};
/**
 * Com confirmação de presença e times já inscritos, o novo início precisa deixar a janela de presença (30 min) inteira
 * (rodada de testes, 19 Dez 2026): antes, adiantar para daqui a 2 min tirava TODOS os times por "não confirmou presença".
 */
function cabePresenca(t,quando){
  if(Number(t.checkin)!==1)return;
  if(!store.row("SELECT 1 x FROM squad_rooms WHERE tournament_id=? AND status='confirmed' LIMIT 1",t.id))return;
  const min=require("./squads").CHECKIN_OPEN_MS+5*60000;
  if(quando.getTime()<Date.now()+min)
    fail(`Com times inscritos, o início precisa ficar a pelo menos ${Math.round(min/60000)} minutos daqui, para eles confirmarem presença. Para começar agora, use Iniciar campeonato.`);
}
const msLocal=ms=>new Date(ms-3*3600000).toISOString().slice(0,16);
/**
 * Reabre as inscrições (ou só adia o início, com elas abertas) para uma data nova. Só antes de qualquer resultado.
 * O cronograma inteiro anda junto (cada queda mantém a distância que tinha do início).
 */
function reabrir(userId,id,form){
  const t=dono(userId,id);
  if(t.status==="draft")fail("Publique o campeonato primeiro.");
  if(t.status!=="open"&&t.status!=="closed")fail("Campeonato indisponível.");
  naoEncerrado(t);
  const d=quandoValido(String(form.get("inicio")||"").trim());
  if(!d)fail("Escolha a nova data e hora de início.");
  if(d.getTime()<=Date.now()+60000)fail("A nova data de início precisa ficar no futuro.");
  cabePresenca(t,d);
  if(store.officialState(t.id).rounds.length)fail("Já tem queda lançada. Cancele as quedas lançadas antes de reabrir as inscrições.");
  if(store.row("SELECT 1 x FROM matches WHERE tournament_id=? LIMIT 1",t.id)||store.row("SELECT 1 x FROM bracket_matches WHERE tournament_id=? LIMIT 1",t.id))
    fail("Já tem resultado salvo. Cancele a queda (ou apague o jogo na chave) antes de reabrir as inscrições.");
  // O cronograma anda a partir da Queda 1 quando ela tem horário (rodada 19 Dez 2026: andava a partir do início e a
  // Queda 1 ficava horas depois do novo início, se ela tinha sido mudada no Cronograma).
  const q1=store.roundsForTournament(t.id)[0];
  const baseQ1=q1&&q1.scheduled_at?localMs(String(q1.scheduled_at)):NaN;
  const antes=Number.isFinite(baseQ1)?baseQ1:Date.parse(t.starts_at),delta=Number.isFinite(antes)?d.getTime()-antes:0;
  const anda=v=>{const ms=localMs(String(v||""));return Number.isFinite(ms)?msLocal(ms+delta):v;};
  store.tx(()=>{
    if(t.status==="closed")store.updateStatus(t.id,"open",ator(userId));
    store.run("UPDATE tournaments SET starts_at=? WHERE id=?",d.toISOString(),t.id);
    if(delta)for(const r of store.roundsForTournament(t.id))
      if(r.scheduled_at)store.run("UPDATE round_settings SET scheduled_at=?,status='scheduled',updated_at=CURRENT_TIMESTAMP WHERE tournament_id=? AND round_no=?",anda(r.scheduled_at),t.id,r.round_no);
    let dias=[];try{dias=JSON.parse(t.dias_json||"[]");}catch{dias=[];}
    if(delta&&Array.isArray(dias)&&dias.length)store.run("UPDATE campeonato_jogador SET dias_json=? WHERE tournament_id=?",JSON.stringify(dias.map(anda)),t.id);
  });
  store.audit("campeonato.jogador.reabrir",t.id,ator(userId),d.toISOString());
  const MES=["Jan","Fev","Mar","Abr","Mai","Jun","Jul","Ago","Set","Out","Nov","Dez"];
  const ml=msLocal(d.getTime());
  const quando=Number(ml.slice(8,10))+" "+MES[Number(ml.slice(5,7))-1]+" · "+ml.slice(11,16);
  return (t.status==="closed"?"Inscrições reabertas":"Inscrições continuam abertas")+" até "+quando+". O cronograma andou junto.";
}
/**
 * Cancela uma queda para refazer: a última lançada (o resultado sai e a classificação recalcula) ou a que está
 * ao vivo sem lançar (volta para Agendada). Depois do pódio, só nas 48 h e nunca com prêmio pago.
 */
function cancelarQueda(userId,id,form){
  const t=dono(userId,id);
  if(ehChave(t))fail("Mata-mata não tem quedas: para refazer um jogo, apague o resultado dele na chave.");
  if(form.get("ack")!=="yes")fail("Marque a confirmação para cancelar a queda.");
  if(CP().algumPago(t.id))fail(PAGO);
  const n=Number(form.get("round"));
  const meta=store.roundsForTournament(t.id).find(r=>r.round_no===n);
  if(!meta)fail("Queda inválida.");
  const off=store.officialState(t.id);
  const feitas=off.rounds.map(r=>r.round_no),ultima=feitas.length?Math.max(...feitas):0;
  const limpaResultado=()=>{
    store.run("DELETE FROM player_match_stats WHERE match_id IN (SELECT id FROM matches WHERE tournament_id=? AND round_no=?)",t.id,n);
    store.run("DELETE FROM matches WHERE tournament_id=? AND round_no=?",t.id,n);
    store.run("UPDATE round_settings SET status='scheduled',updated_at=CURRENT_TIMESTAMP WHERE tournament_id=? AND round_no=?",t.id,n);
  };
  if(!feitas.includes(n)){
    const solto=store.row("SELECT 1 x FROM matches WHERE tournament_id=? AND round_no=? LIMIT 1",t.id,n);
    if(meta.status!=="live"&&meta.status!=="finished"&&!solto)fail(meta.label+" ainda não foi jogada.");
    store.tx(()=>{limpaResultado();store.run("UPDATE round_settings SET scheduled_at=NULL WHERE tournament_id=? AND round_no=?",t.id,n);});
    store.audit("campeonato.jogador.queda-cancelada",t.id,ator(userId),String(n));
    return meta.label+" cancelada e parada: marque um horário novo no Cronograma ou lance o resultado em Pontuação.";
  }
  if(n!==ultima)fail("Cancele primeiro a Queda "+ultima+": é a última lançada.");
  if(chaveComecou(t))fail("A chave final já começou: as quedas travaram.");
  if(off.published){
    if(temChaveFinal(t))fail("O pódio já saiu: o resultado ficou definitivo.");
    if(!podioRecente(t))fail("O pódio saiu há mais de 48 h: o resultado ficou definitivo.");
  }
  try{
    store.tx(()=>{
      if(off.published)store.reopenFinal(t.id,ator(userId));
      store.reopenRound(t.id,n,ator(userId));
      limpaResultado();
    });
  }catch(error){if(error instanceof PainelCampError)throw error;fail(String(error&&error.message||"Não foi possível cancelar agora.").slice(0,200));}
  store.audit("campeonato.jogador.queda-cancelada",t.id,ator(userId),String(n));
  return meta.label+" cancelada. A classificação já foi atualizada; lance de novo quando a queda for refeita.";
}
/** Apaga o campeonato: inscrições voltam para a carteira dos jogadores, e a taxa de R$ 1,00 e o Pix do prêmio voltam para o organizador. */
function apagar(userId,id,form){
  const t=dono(userId,id);
  if(String(form.get("confirma")||"").trim().toUpperCase()!=="APAGAR")fail("Para apagar, escreva APAGAR no campo de confirmação.");
  if(encerrado(t))fail("O campeonato já terminou: ele fica no histórico e não pode ser apagado.");
  if(Number(store.sales(t.id).revenue)>0)fail("Tem inscrição paga direto no Mercado Pago: fale com o suporte para devolver antes de apagar.");
  let r;
  try{
    store.tx(()=>{
      r=CP().devolverAoApagar(t,userId);
      store.updateStatus(t.id,"cancelled",ator(userId));
    });
  }catch(error){if(error instanceof PainelCampError||error instanceof CP().CampPagError)throw error;fail(String(error&&error.message||"Não foi possível apagar agora.").slice(0,200));}
  const sala=salaDe(userId,t);
  if(sala)try{require("./hidra-painel").encerrarSala(userId,sala);}catch{/* a sala fecha com o próximo campeonato */}
  store.audit("campeonato.jogador.apagado",t.id,ator(userId),JSON.stringify(r));
  return "Campeonato apagado."+(r.taxa?" "+CP().money(r.taxa)+" da taxa de criação voltou para o seu saldo.":"")+
    " As inscrições pagas voltaram para a carteira de cada jogador."+(r.fundos?" O Pix que você pôs no prêmio também voltou para o seu saldo.":"");
}

// ---- Configurar: banner e modo de jogo -----------------------------------------------------------------
function banner(userId,id,form){
  const t=dono(userId,id);
  naoEncerrado(t);
  let url=null;
  if(String(form.get("banner_modo")||"oficial")==="meu"){
    url=limpa(form.get("banner"),1000);
    if(!/^https:\/\/[^\s"'<>]+$/i.test(url))fail("O banner precisa ser um link de imagem HTTPS (https://...).");
  }
  store.run("UPDATE tournaments SET banner_url=? WHERE id=?",url,t.id);
  store.audit("campeonato.jogador.banner",t.id,ator(userId),url||"oficial");
  return url?"Banner trocado.":"Voltou para a arte oficial do jogo.";
}
function modoJogo(userId,id,form){
  const t=dono(userId,id);
  naoEncerrado(t);
  if(t.status==="closed")fail("O campeonato já começou: o modo de jogo não muda mais.");
  const m=C.modoPorId(String(form.get("modo")||""));
  if(!m)fail("Escolha o modo de jogo.");
  const f=C.FORMATOS.find(x=>x.id===t.formato)||null;
  if(f&&f.solo&&m.id!=="solo")fail(f.nome+" é só Solo (1x1).");
  if(ehChave(t)&&!(f&&f.solo)&&m.size<2)fail("Squad vs Squad é de 2x2 a 5x5.");
  const n=Number(store.row("SELECT COUNT(*) n FROM squad_rooms WHERE tournament_id=? AND status!='cancelled'",t.id).n)+Number(store.row("SELECT COUNT(*) n FROM registrations WHERE tournament_id=? AND status IN ('pending','confirmed')",t.id).n);
  if(n)fail("Já tem time inscrito: o modo de jogo só muda antes do primeiro time entrar.");
  store.run("UPDATE tournaments SET mode=?,players_per_team=? WHERE id=?",m.mode,m.size,t.id);
  store.audit("campeonato.jogador.modo",t.id,ator(userId),m.id);
  return "Modo de jogo: "+m.nome+".";
}

// ---- Pagamentos ---------------------------------------------------------------------------------------
function liberarPremio(userId,id,form){
  const r=CP().liberar(userId,id,String(form.get("place")||""),form.get("ack"));
  return r.label+" pago: "+CP().money(r.amount)+(r.quem?" para "+r.quem:"")+(r.count>1?" (dividido entre "+r.count+" jogadores)":"")+". Já está no saldo deles.";
}
function formaPagar(userId,id,form){
  return "Forma de pagar: "+CP().escolherForma(userId,id,form.get("forma"))+".";
}
function usarSaldo(userId,id,form){
  try{return CP().money(CP().usarSaldo(userId,id,String(form.get("valor")||""),form.get("senha")))+" do seu saldo entrou no caixa do prêmio.";}
  catch(e){if(e&&e.expose&&!(e instanceof CP().CampPagError))fail(e.message);throw e;}
}
function receberSobra(userId,id,form){
  const r=CP().receberSobra(userId,id,form.get("ack"));
  return CP().money(r.amount)+" da sobra caiu no seu saldo.";
}

const ACOES={publicar:(u,id,f)=>publicar(u,id),iniciar:(u,id,f)=>iniciar(u,id),"comecar-queda":(u,id,f)=>comecarQueda(u,id,f.get("round")),
  lancar:(u,id,f)=>salvarQueda(u,id,f),encerrar:(u,id,f)=>encerrar(u,id,f),
  regras:(u,id,f)=>regras(u,id,f),cronograma:(u,id,f)=>cronograma(u,id,f),dados:(u,id,f)=>dados(u,id,f),
  "recusar-time":(u,id,f)=>recusarTime(u,id,f.get("inscricao")),"desclassificar":(u,id,f)=>desclassificar(u,id,f),vencedor:(u,id,f)=>vencedor(u,id,f),
  reabrir:(u,id,f)=>reabrir(u,id,f),"cancelar-queda":(u,id,f)=>cancelarQueda(u,id,f),apagar:(u,id,f)=>apagar(u,id,f),
  banner:(u,id,f)=>banner(u,id,f),modo:(u,id,f)=>modoJogo(u,id,f),
  liberar:(u,id,f)=>liberarPremio(u,id,f),sobra:(u,id,f)=>receberSobra(u,id,f),forma:(u,id,f)=>formaPagar(u,id,f),saldo:(u,id,f)=>usarSaldo(u,id,f)};
/** Executa "camp-<acao>" do formulário. Devolve a mensagem de sucesso. */
// Depois de finalizado, o organizador só mexe nos pagamentos (dono, 18 Dez 2026).
const SO_PAGAMENTOS=new Set(["liberar","sobra","forma","saldo"]);
function executar(userId,acao,form){
  const fn=Object.prototype.hasOwnProperty.call(ACOES,acao)?ACOES[acao]:null;
  if(!fn)fail("Ação inválida.");
  const id=Number(form.get("id"));
  if(!SO_PAGAMENTOS.has(acao)&&encerrado(dono(userId,id)))fail("Campeonato finalizado: agora só os pagamentos podem ser feitos.");
  return fn(userId,id,form);
}

module.exports={PainelCampError,encerrado,temAtivo,atual,dono,salaDe,situacao,queda,quadro,geral,fase,editavel,executar,
  ligarAnticheat,publicar,iniciar,comecarQueda,salvarQueda,encerrar,regras,cronograma,dados,recusarTime,vencedor,
  reabrir,cancelarQueda,apagar,banner,modoJogo,ACOES};
