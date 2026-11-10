"use strict";
/*
 * Página pública de torneio — PROTÓTIPO (Plano Mestre, Fase 7).
 * /admin/preview/torneio/:id. Leitura: vagas, premiação, classificação e
 * equipes. Inscricao e resultados seguem o backend atual; rascunho nunca abre.
 */
const c=require("./index");
const {findGame}=require("../../src/games");
const store=require("../../src/store");
const {html:h,fmtDate,money}=require("../../src/security");

function tournamentPage(id,{preview=false}={}){
  const t=store.tournament(Number(id));
  if(!t||t.status==="draft")return c.page({title:"Campeonato",body:`<section class="bh-section"><div class="bh-wrap">${
    c.emptyState({title:"Campeonato indisponível",text:"Este campeonato não está publicado.",action:c.button({label:"Ver jogos",variant:"gold",href:"/#jogos"})})}</div></section>`});

  const game=findGame(t.game_id,{includeLegacy:true});
  const counts=store.counts(t.id);
  const taken=counts.confirmed+counts.pending;
  const standings=store.standings(t.id).map(r=>({team_name:r.team_name,rounds_played:r.rounds_played,wins:r.wins,kills:r.kills,deaths:r.deaths,points:r.points}));
  const teams=store.registrations(t.id,true);
  const official=store.officialState(t.id).published;
  const free=Number(t.fee_cents)===0;
  const canEnroll=free&&t.status==="open"&&Date.parse(t.starts_at)>Date.now();

  const teamCards=teams.length?`<div class="bh-grid" data-reveal-group>${teams.map(r=>c.glassCard(
    `<div class="bh-stack"><div class="bh-row"><h4>${h(r.team_name)}</h4></div>
     <p class="bh-muted">Capitão: ${h(r.captain_name)}</p>
     <div class="bh-row">${r.players.map((p,i)=>`<span class="bh-tag">${i===0?"★ ":""}${h(p.game_name)}</span>`).join("")}</div></div>`,{tone:"solid"})).join("")}</div>`
    : c.emptyState({title:"Nenhuma equipe confirmada",text:"As equipes aparecem aqui conforme confirmam a inscrição."});

  const body=`${preview?'<div class="bh-preview-flag">Pré-visualização do campeonato — ainda não publicada</div>':""}
  <section class="bh-section bh-profile-hero"><div class="bh-wrap">
    <nav class="bh-breadcrumb"><a href="/">BLACK HOLE</a> <span aria-hidden="true">/</span> <a href="/jogo/${h(game?.id||"")}">${h(game?.name||"Jogo")}</a> <span aria-hidden="true">/</span> Campeonato</nav>
    <div class="bh-stack" data-reveal>${c.status(t.status)}<h1>${h(t.title)}</h1>
      <p class="bh-lead">${h(game?.name||"Jogo")} · ${h(fmtDate(t.starts_at))} · ${h(String(t.mode).toUpperCase())} · ${t.players_per_team} jogadores</p>
      ${canEnroll?`<div class="bh-row">${c.button({label:"Inscrever equipe grátis",variant:"gold",size:"lg",href:"/inscricao/"+t.id})}</div>`
        :free?"":`<p class="bh-muted">Inscrições pagas dependem da verificação financeira oficial.</p>`}</div>
    <div class="bh-stats" data-reveal-group>
      <div class="bh-stat"><b class="bh-num">${taken}/${t.capacity}</b><span>vagas</span></div>
      <div class="bh-stat"><b class="bh-num">${counts.confirmed}</b><span>confirmadas</span></div>
      <div class="bh-stat"><b class="bh-num">${free?"Grátis":h(money(t.fee_cents))}</b><span>inscrição</span></div>
      <div class="bh-stat"><b class="bh-num">${t.rounds}</b><span>quedas</span></div>
    </div></div></section>
  <section class="bh-section"><div class="bh-wrap">
    <div class="bh-stack" data-reveal><span class="bh-label">Premiação</span><h2>O que está em jogo</h2></div>
    <div class="bh-grid" data-reveal-group>
      ${c.glassCard(`<span class="bh-label">1º lugar</span><h3>${h(t.prize_first)}</h3>`,{tone:"solid"})}
      ${c.glassCard(`<span class="bh-label">2º lugar</span><h3>${h(t.prize_second)}</h3>`,{tone:"solid"})}
      ${c.glassCard(`<span class="bh-label">MVP</span><h3>${h(t.prize_mvp)}</h3>`,{tone:"solid"})}</div>
  </div></section>
  <section class="bh-section"><div class="bh-wrap">
    <div class="bh-stack" data-reveal><span class="bh-label">${official?"Resultado oficial":"Parcial"}</span><h2>Classificação</h2>
      ${official?"":'<p class="bh-muted">Pódio provisório até a homologação oficial.</p>'}</div>
    <div data-reveal>${c.rankingTable(standings,{caption:t.title})}</div>
  </div></section>
  <section class="bh-section"><div class="bh-wrap">
    <div class="bh-stack" data-reveal><span class="bh-label">Equipes</span><h2>Quem está confirmado</h2></div>
    <div>${teamCards}</div></div></section>`;
  return c.page({title:t.title,description:`${t.title} — campeonato de ${game?.name||"esports"} na BLACK HOLE.`,body});
}
module.exports={tournamentPage};
