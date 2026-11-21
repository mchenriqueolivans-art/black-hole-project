"use strict";
/**
 * BLACK HOLE — Ranking de jogadores (/ranking). Pedido do dono em 2026-11-20:
 * "um ranking de vidro e lindo de jogadores que têm conta no site".
 *
 * Entra quem tem conta. A ordem vem dos campeonatos homologados (arquivo leve em
 * tournament_archive_players, que sobrevive à limpeza dos 7 dias): abates, depois
 * títulos, depois campeonatos jogados; quem ainda não jogou aparece no fim, por
 * ordem de chegada. Página de vitrine: abre para visitante e não tem formulário.
 */
const c=require("./index");
const {GAMES,findGame}=require("../../src/games");
const community=require("../../src/community");
const {html:h}=require("../../src/security");
const {verifiedBadge}=require("./identity");

const num=value=>Number(value||0).toLocaleString("pt-BR");

function playerRow(p){
  const tag=p.guild_tag?`<a class="bh-rk-tag" href="/guilda/${Number(p.guild_id)}">${h(p.guild_tag)}</a>`:`<span class="bh-rk-tag bh-rk-tag--none">Sem guilda</span>`;
  return `<li class="bh-rk-row${p.rank<=3&&p.tournaments>0?" bh-rk-row--top":""}" data-rank="${p.rank}">
    <span class="bh-rk-pos" aria-label="Posição ${p.rank}">${p.rank}</span>
    <a class="bh-rk-who" href="/perfil/${h(p.discord_id)}">
      <img class="bh-rk-avatar" src="${h(community.avatarUrl(p))}" alt="" width="44" height="44" loading="lazy" referrerpolicy="no-referrer">
      <span class="bh-rk-name"><b>${h(p.display_name)}${verifiedBadge(p)}</b><small>@${h(p.username)}</small></span></a>
    ${tag}
    <span class="bh-rk-num"><b>${num(p.tournaments)}</b><small>campeonatos</small></span>
    <span class="bh-rk-num"><b>${num(p.titles)}</b><small>títulos</small></span>
    <span class="bh-rk-num bh-rk-num--main"><b>${num(p.kills)}</b><small>abates</small></span>
  </li>`;
}

function podiumCard(p){
  const label=["Primeiro lugar","Segundo lugar","Terceiro lugar"][p.rank-1];
  return `<a class="bh-rk-podium-card" data-rank="${p.rank}" href="/perfil/${h(p.discord_id)}" aria-label="${label}: ${h(p.display_name)}">
    <span class="bh-rk-medal" aria-hidden="true">${p.rank}</span>
    <img class="bh-rk-podium-avatar" src="${h(community.avatarUrl(p))}" alt="" width="96" height="96" loading="lazy" referrerpolicy="no-referrer">
    <b class="bh-rk-podium-name">${h(p.display_name)}${verifiedBadge(p)}</b>
    <span class="bh-rk-podium-guild">${p.guild_tag?h(p.guild_tag):"Sem guilda"}</span>
    <span class="bh-rk-podium-stats"><span><b>${num(p.kills)}</b> abates</span><span><b>${num(p.titles)}</b> títulos</span></span>
  </a>`;
}

function rankingPage(selectedGame=""){
  const game=findGame(selectedGame)?.id||"";
  const players=community.playerRanking({game,limit:100});
  const ranked=players.filter(p=>p.tournaments>0);
  const filters=`<nav class="bh-rk-filters" aria-label="Filtrar ranking por jogo"><a href="/ranking"${!game?' aria-current="page"':""}>Geral</a>${
    GAMES.map(g=>`<a href="/ranking?jogo=${h(g.id)}"${game===g.id?' aria-current="page"':""}>${h(g.name)}</a>`).join("")}</nav>`;
  const podium=ranked.length>=3?`<div class="bh-rk-podium">${ranked.slice(0,3).map(podiumCard).join("")}</div>`:"";
  const list=players.length
    ?`<ol class="bh-rk-list">${players.map(playerRow).join("")}</ol>`
    :`<p class="bh-rk-empty">Ninguém por aqui ainda. Crie a sua conta e seja o primeiro nome do ranking.</p>`;
  const note=ranked.length
    ?"A posição vem dos campeonatos homologados: abates, depois títulos e campeonatos jogados."
    :"Ainda não há campeonato homologado"+(game?" neste jogo":"")+". Por enquanto os jogadores aparecem por ordem de chegada.";
  const body=`<div class="bh-rk"><div class="bh-rk-glow" aria-hidden="true"></div><div class="bh-wrap">
    <header class="bh-rk-head">
      <span class="bh-rk-eyebrow">BLACK HOLE ESPORTS</span>
      <h1>Ranking de jogadores</h1>
      <p>${h(note)}</p>
      ${filters}
    </header>
    ${podium}
    <section class="bh-rk-panel" aria-label="Classificação">${list}</section>
  </div></div>`;
  return c.page({title:"Ranking",description:"Ranking de jogadores da BLACK HOLE ESPORTS.",body,styles:["identity.css","ranking.css"]});
}
module.exports={rankingPage};
