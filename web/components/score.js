"use strict";
/*
 * Placar público por quedas (/torneio/:id/pontuacao) — tema VOID (roxo e preto).
 * Só leitura: classificação por queda, resumo das partidas, regras e ranking
 * individual. Substitui a tela antiga (web/scoreboard.js publicContent), com os
 * mesmos dados de store/scoring.
 */
const c=require("./index");
const store=require("../../src/store");
const {findGame}=require("../../src/games");
const {scoringRules}=require("../../src/scoring");
const {html:h,fmtDayTime,fmtRoundTime}=require("../../src/security");

const num=n=>Number(n||0).toLocaleString("pt-BR");
const STATE={scheduled:"Agendada",live:"Em andamento",finished:"Encerrada"};

function publicScore(t){
  const game=findGame(t.game_id,{includeLegacy:true});
  const ranking=store.standings(t.id),games=store.matchResults(t.id),rules=scoringRules(t);
  const official=store.officialState(t.id);
  const playedRounds=new Set(games.map(g=>g.round_no)).size;
  const kills=games.reduce((n,g)=>n+g.kills,0),deaths=games.reduce((n,g)=>n+g.deaths,0);
  const base="/torneio/"+t.id;

  // Resultados oficiais já homologados (links para as páginas de pódio).
  const links=[
    official.published?`<a class="bh-sc-official bh-sc-official--final" href="${base}/resultado-final">Resultado final homologado</a>`:"",
    ...official.rounds.map(r=>`<a class="bh-sc-official" href="${base}/queda/${Number(r.round_no)}/resultado">Resultado oficial · Queda ${Number(r.round_no)}</a>`),
  ].filter(Boolean).join("");
  const notice=links?`<div class="bh-sc-officials">${links}</div>`
    :`<p class="bh-sc-notice">Classificação em atualização. Os resultados oficiais são publicados depois da revisão da organização.</p>`;

  // Tabela: uma coluna por queda.
  const matrix=new Map(games.map(m=>[m.registration_id+":"+m.round_no,m]));
  const heads=Array.from({length:t.rounds},(_,i)=>`<th scope="col" class="is-num">Q${i+1}</th>`).join("");
  const rows=ranking.map((r,i)=>`<tr data-rank="${i+1}"><td class="is-rank">${i+1}</td>
    <td><b>${h(r.team_name)}</b><div class="bh-hint">${h(r.captain_name)}</div></td>
    <td class="is-num">${Number(r.rounds_played)}</td><td class="is-num">${Number(r.wins)}</td><td class="is-num">${Number(r.kills)}</td><td class="is-num">${Number(r.deaths)}</td>
    ${Array.from({length:t.rounds},(_,j)=>{const m=matrix.get(r.registration_id+":"+(j+1));
      return m?`<td class="is-num bh-sc-round" title="Queda ${j+1}: ${Number(m.placement)}º, ${Number(m.kills)} abates, ${Number(m.deaths)} mortes"><b>${Number(m.score)}</b><small>${Number(m.placement)}º · ${Number(m.kills)}K</small></td>`:'<td class="is-num bh-sc-round is-empty">—</td>';}).join("")}
    <td class="is-num is-points">${Number(r.points)}</td></tr>`).join("");
  const table=ranking.length?`<div class="bh-table-scroll" tabindex="0" role="region" aria-label="Classificação por quedas"><table class="bh-table bh-sc-table">
      <thead><tr><th scope="col">#</th><th scope="col">Equipe</th><th scope="col" class="is-num">Partidas</th><th scope="col" class="is-num">Vitórias</th><th scope="col" class="is-num">Abates</th><th scope="col" class="is-num">Mortes</th>${heads}<th scope="col" class="is-num">Total</th></tr></thead>
      <tbody>${rows}</tbody></table></div>`
    :c.emptyState({title:"Ainda sem resultados",text:"A classificação aparece aqui assim que a organização lançar a primeira partida."});

  // Resumo de cada queda.
  const rounds=store.roundsForTournament(t.id).map(meta=>{
    const items=games.filter(m=>m.round_no===meta.round_no);
    const leader=items.slice().sort((a,b)=>b.score-a.score)[0];
    const when=meta.scheduled_at?` · ${h(fmtRoundTime(meta.scheduled_at))}`:"";
    return `<article class="bh-sc-card" data-state="${h(meta.status)}"><span class="bh-sc-card-top">${h(meta.label)}<em>${h(STATE[meta.status]||meta.status)}</em></span>
      <strong>${leader?h(leader.team_name):"Sem resultado"}</strong>
      <small>${leader?`${items.length} equipes · ${Number(leader.score)} pts do líder · ${items.reduce((n,m)=>n+m.kills,0)} abates`:"Aguardando a partida"}</small>
      <small>Mapa: ${h(meta.map_name)}${when}</small></article>`;
  }).join("");

  // Ranking individual (só o que foi lançado por jogador).
  const players=store.playerResults(t.id).filter(r=>r.games>0).slice(0,30).map((r,i)=>`<tr><td class="is-rank">${i+1}</td>
    <td><b>${h(r.game_name)}</b><div class="bh-hint">${h(r.team_name)}</div></td><td class="is-num">${Number(r.games)}</td>
    <td class="is-num">${Number(r.kills)}</td><td class="is-num">${Number(r.deaths)}</td><td class="is-num">${r.deaths===0?Number(r.kills).toFixed(1):(r.kills/r.deaths).toFixed(2)}</td></tr>`).join("");
  const playerTable=players?`<div class="bh-table-scroll" tabindex="0" role="region" aria-label="Ranking individual"><table class="bh-table">
      <thead><tr><th scope="col">#</th><th scope="col">Jogador</th><th scope="col" class="is-num">Partidas</th><th scope="col" class="is-num">Abates</th><th scope="col" class="is-num">Mortes</th><th scope="col" class="is-num">K/D</th></tr></thead>
      <tbody>${players}</tbody></table></div>`
    :`<p class="bh-sc-notice">Nenhuma estatística individual foi registrada ainda.</p>`;

  const placements=Object.entries(rules.placements).sort((a,b)=>Number(a[0])-Number(b[0]))
    .map(([place,points])=>`<li><b>${h(place)}º</b>${h(String(points))} pts</li>`).join("");

  const body=`<div class="bh-sc">
  <section class="bh-sc-hero"><div class="bh-wrap">
    <nav class="bh-breadcrumb"><a href="/">BLACK HOLE</a> <span aria-hidden="true">/</span> <a href="/jogo/${h(game?.id||"")}">${h(game?.name||"Jogo")}</a> <span aria-hidden="true">/</span> <a href="${base}">${h(t.title)}</a> <span aria-hidden="true">/</span> Placar</nav>
    <div class="bh-sc-head"><div><span class="bh-sc-eyebrow">Placar por quedas</span><h1>${h(t.title)}</h1>
      <p class="bh-sc-lead">${h(game?.name||"Jogo")} · ${h(fmtDayTime(t.starts_at))} · ${Number(t.rounds)} quedas · ${Number(t.players_per_team)} ${Number(t.players_per_team)===1?"jogador":"jogadores"} por equipe</p></div>
      ${c.button({label:"Ver o campeonato",variant:"ghost",href:base})}</div>
    ${notice}
    <div class="bh-sc-stats">
      <div class="bh-sc-stat"><b class="bh-num">${playedRounds}<small>/${Number(t.rounds)}</small></b><span>quedas com resultado</span></div>
      <div class="bh-sc-stat"><b class="bh-num">${num(kills)}</b><span>abates registrados</span></div>
      <div class="bh-sc-stat"><b class="bh-num">${num(deaths)}</b><span>mortes registradas</span></div>
      <div class="bh-sc-stat bh-sc-stat--leader"><b>${ranking.length?h(ranking[0].team_name):"Aguardando"}</b><span>${ranking.length?`líder · ${Number(ranking[0].points)} pontos`:"líder atual"}</span></div>
    </div></div></section>
  <section class="bh-sc-section"><div class="bh-wrap">
    <div class="bh-sc-title"><h2>Classificação por quedas</h2><p>Desempate: vitórias, abates e menos mortes.</p></div>
    ${table}</div></section>
  <section class="bh-sc-section"><div class="bh-wrap">
    <div class="bh-sc-title"><h2>Resumo das partidas</h2><p>${Number(t.rounds)} quedas programadas.</p></div>
    <div class="bh-sc-cards">${rounds}</div></div></section>
  <section class="bh-sc-section"><div class="bh-wrap bh-sc-split">
    <div><div class="bh-sc-title"><h2>Ranking individual · MVP</h2><p>Conta só os abates e mortes lançados por jogador.</p></div>${playerTable}</div>
    <aside class="bh-sc-rules"><h2>Regras de pontuação</h2>
      <ul class="bh-sc-rule-list"><li><b>${h(String(rules.killPoints))}</b>pontos por abate</li><li><b>-${h(String(rules.deathPenalty))}</b>pontos por morte</li></ul>
      <h3>Pontos por colocação</h3><ul class="bh-sc-places">${placements||"<li>Não definido</li>"}</ul></aside>
  </div></section></div>`;
  return c.page({title:"Placar · "+t.title,description:`Placar por quedas de ${t.title} na BLACK HOLE.`,body,motion:false,styles:["score.css"]});
}
module.exports={publicScore};
