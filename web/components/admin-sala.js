"use strict";
/*
 * Sala de controle do campeonato (dono, 12 Dez 2026 — reforma do painel, Fase 1).
 * No Resumo, embaixo do passo a passo: a linha do tempo de TODAS as quedas (horário, mapa, status,
 * origem do resultado e o que fazer em cada uma) e o cartão da premiação.
 * Só lê do banco; as ações continuam nas rotas que já existem (lançar, cronograma, reabrir).
 */
const c=require("./index");
const store=require("../../src/store");
const {html:h,fmtRoundTime}=require("../../src/security");

const SRC={team:"Manual",players:"Manual",api:"API do jogo"};

function roundState(r,{official,launched,isNext}){
  if(official)return ["done","Publicada"];
  if(launched)return ["warn","Lançada, falta confirmar"];
  if(r.status==="live")return ["live","Ao vivo"];
  if(isNext)return ["now","Da vez"];
  return ["next","Agendada"];
}

function roundsTimeline(t,official){
  const base="/admin/torneio/"+Number(t.id)+"/pontuacao";
  const metas=store.roundsForTournament(t.id);
  const done=new Map(official.rounds.map(r=>[Number(r.round_no),r]));
  const counts=new Map(store.all("SELECT round_no,COUNT(*) n,MAX(stats_source) src FROM matches WHERE tournament_id=? GROUP BY round_no",t.id).map(r=>[Number(r.round_no),r]));
  const viaApi=require("../../src/resultados-api").apiOriginFor(t.id);
  const nextNo=(metas.find(r=>!done.has(Number(r.round_no)))||{}).round_no||0;
  const started=t.status==="closed",finished=Boolean(official.published);
  const cards=metas.map(r=>{
    const no=Number(r.round_no),pub=done.get(no),m=counts.get(no);
    const [state,label]=roundState(r,{official:Boolean(pub),launched:Boolean(m&&m.n),isNext:started&&no===nextNo});
    const when=r.scheduled_at?fmtRoundTime(r.scheduled_at):"Sem horário";
    const map=r.map_name&&r.map_name!=="Livre"?r.map_name:"Mapa livre";
    const src=m&&m.n?(viaApi.has(no)?"API do jogo":SRC[m.src]||"Manual"):"";
    let action="";
    if(finished)action=pub?c.button({label:"Ver placar",variant:"ghost",size:"sm",href:base+"?queda="+no}):"";
    else if(pub)action=c.button({label:"Ver ou corrigir",variant:"ghost",size:"sm",href:base+"?queda="+no});
    else if(started&&(no===nextNo||m&&m.n))action=c.button({label:m&&m.n?"Confirmar":"Lançar resultado",size:"sm",href:base+"?queda="+no});
    return '<li class="bh-sala-q" data-state="'+state+'"><span class="bh-sala-q-no" aria-hidden="true">'+String(no).padStart(2,"0")+'</span>'
      +'<div class="bh-sala-q-main"><b>'+h(r.label)+'</b><small>'+h(when)+' · '+h(map)+'</small></div>'
      +'<span class="bh-sala-q-state">'+h(label)+'</span>'
      +'<span class="bh-sala-q-src">'+(src?h(src)+(m.n?" · "+Number(m.n)+" times":""):"—")+'</span>'
      +'<div class="bh-sala-q-act">'+action+'</div></li>';
  }).join("");
  const head='<div class="bh-sala-head"><div><span class="bh-flow-kicker">Linha do tempo</span><h3>Quedas</h3></div>'
    +(finished?"":'<a class="bh-adm-link" href="'+base+'?secao=cronograma">Editar horários e mapas →</a>')+'</div>';
  return '<section class="bh-sala">'+head+'<ol class="bh-sala-list">'+cards+'</ol></section>';
}

function prizeCard(t,session=null){
  const P=[["1º lugar",t.prize_first,"1"],["2º lugar",t.prize_second,"2"],["3º lugar",t.prize_third,"3"],["MVP",t.prize_mvp,"mvp"]];
  const val=v=>{const s=String(v||"").trim();return s&&s!=="-"?s:"A definir";};
  return '<section class="bh-sala bh-sala--prize"><div class="bh-sala-head"><div><span class="bh-flow-kicker">Premiação</span><h3>O que cada colocação leva</h3></div>'
    +'<a class="bh-adm-link" href="/admin/torneio/'+Number(t.id)+'?aba=editar">Editar prêmios →</a></div>'
    +'<ul class="bh-sala-prizes">'+P.map(([l,v,k])=>'<li data-p="'+k+'"><span>'+l+'</span><b>'+h(val(v))+'</b></li>').join("")+'</ul>'
    +payout(t,session)+'</section>';
}
/* Pagamento pela carteira (Fase 3): pr\u00e9via da divis\u00e3o, liberar e reverter com a senha do Cofre. */
function payout(t,session){
  if(!session)return "";
  const P=require("../../src/premios"),money=require("../../src/referrals").money;
  const canPay=require("../../src/cofre").allowed(session.userId);
  const csrf='<input type="hidden" name="csrf" value="'+h(session.csrf)+'"><input type="hidden" name="id" value="'+Number(t.id)+'">';
  const pass='<label class="bh-field bh-prz-pass"><span>Senha do Cofre</span><input class="bh-input" type="password" name="senha" autocomplete="off" required maxlength="128"></label>';
  const who=x=>h(x.name||"Jogador")+'<small>'+h(x.team||"")+'</small>';
  const st=P.status(t.id);
  if(st.released){
    const r=st.release;
    const rows=st.payouts.map(x=>'<tr><td>'+(x.place==="mvp"?"MVP":x.place+"\u00ba")+'</td><td>'+h(nick(t.id,x.discord_id))+'</td><td>'+(x.share_bp/100).toLocaleString("pt-BR",{maximumFractionDigits:2})+'%</td><td><b>'+h(money(x.amount_cents))+'</b></td></tr>').join("");
    return '<div class="bh-prz is-paid"><p class="bh-prz-state">\u2713 Pago pela carteira em '+h(require("../../src/security").fmtDayTime(String(r.released_at).replace(" ","T")+"Z"))+' \u00b7 total <b>'+h(money(r.total_cents))+'</b></p>'
      +'<table class="bh-table bh-prz-table"><thead><tr><th>Lugar</th><th>Jogador</th><th>Parte</th><th>Valor</th></tr></thead><tbody>'+rows+'</tbody></table>'
      +(canPay?'<details class="bh-prz-undo"><summary>Reverter o pagamento</summary><form method="post" action="/admin/premio/reverter" class="bh-prz-form" data-bh-confirm="Tira o pr\u00eamio da carteira de todos os jogadores deste campeonato." data-bh-confirm-title="Reverter o pr\u00eamio?" data-bh-confirm-ok="Reverter">'+csrf
        +'<label class="bh-field"><span>Motivo</span><input class="bh-input" name="motivo" required minlength="5" maxlength="200"></label>'+pass+c.button({label:"Reverter",variant:"ghost",type:"submit"})+'</form><p class="bh-hint">S\u00f3 passa se ningu\u00e9m j\u00e1 usou ou pediu saque do pr\u00eamio.</p></details>':"")+'</div>';
  }
  const p=P.plan(t.id);
  const skipped=p.skipped.length?'<ul class="bh-prz-skip">'+p.skipped.map(s=>'<li><b>'+h(s.label)+'</b>: '+h(s.why)+'</li>').join("")+'</ul>':"";
  if(!p.ready)return '<div class="bh-prz"><p class="bh-prz-state">Pagamento pela carteira: '+h(p.reason)+'</p>'+skipped+'</div>';
  const rows=p.items.map(x=>'<tr><td>'+h(x.label)+'</td><td class="bh-prz-who">'+who(x)+'</td><td>'+(x.bp/100).toLocaleString("pt-BR",{maximumFractionDigits:2})+'%</td><td><b>'+h(money(x.amount))+'</b></td></tr>').join("");
  return '<div class="bh-prz"><p class="bh-prz-state">Divis\u00e3o pelo resultado final \u00b7 total <b>'+h(money(p.total))+'</b></p>'
    +'<table class="bh-table bh-prz-table"><thead><tr><th>Lugar</th><th>Jogador</th><th>Parte</th><th>Valor</th></tr></thead><tbody>'+rows+'</tbody></table>'+skipped
    +(canPay?'<form method="post" action="/admin/premio/liberar" class="bh-prz-form" data-bh-confirm="'+h("Credita "+money(p.total)+" na carteira de "+new Set(p.items.map(x=>x.discordId)).size+" jogador(es). S\u00f3 d\u00e1 para fazer uma vez.")+'" data-bh-confirm-title="Pagar o pr\u00eamio?" data-bh-confirm-ok="Pagar">'+csrf+pass+c.button({label:"Pagar pela carteira",type:"submit"})+'</form>'
      +'<p class="bh-hint">O valor cai na carteira de cada jogador e pode ser sacado na hora (sem a car\u00eancia do dep\u00f3sito).</p>'
      :'<p class="bh-hint">S\u00f3 quem abre o Cofre pode liberar o pagamento.</p>')+'</div>';
}
function nick(tid,discordId){
  const p=store.row("SELECT game_name FROM players WHERE discord_id=? AND registration_id IN (SELECT id FROM registrations WHERE tournament_id=?) LIMIT 1",String(discordId),Number(tid));
  return p?p.game_name:"Jogador";
}

module.exports={roundsTimeline,prizeCard};
