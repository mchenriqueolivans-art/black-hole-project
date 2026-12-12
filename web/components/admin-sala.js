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

function prizeCard(t){
  const P=[["1º lugar",t.prize_first,"1"],["2º lugar",t.prize_second,"2"],["3º lugar",t.prize_third,"3"],["MVP",t.prize_mvp,"mvp"]];
  const val=v=>{const s=String(v||"").trim();return s&&s!=="-"?s:"A definir";};
  return '<section class="bh-sala bh-sala--prize"><div class="bh-sala-head"><div><span class="bh-flow-kicker">Premiação</span><h3>O que cada colocação leva</h3></div>'
    +'<a class="bh-adm-link" href="/admin/torneio/'+Number(t.id)+'?aba=editar">Editar prêmios →</a></div>'
    +'<ul class="bh-sala-prizes">'+P.map(([l,v,k])=>'<li data-p="'+k+'"><span>'+l+'</span><b>'+h(val(v))+'</b></li>').join("")+'</ul>'
    +'<p class="bh-hint">Pagamento do prêmio pela carteira do site: em preparação. Por enquanto o pagamento continua por fora.</p></section>';
}

module.exports={roundsTimeline,prizeCard};
