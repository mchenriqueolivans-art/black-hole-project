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

const {assetUrl}=require("../../src/static-assets");
const num=value=>Number(value||0).toLocaleString("pt-BR");

/*
 * Seletor de jogo em CARROSSEL: os mesmos cards grandes da aba Jogos (capa inteira,
 * nome e chamada), 3 por vez, com setas para os lados e busca por nome ou sigla.
 * O jogo escolhido ganha borda roxa e o selo "✓ Selecionado"; ao abrir a página o
 * carrossel já mostra o escolhido. Tudo é link (funciona sem JS). No celular os
 * cards deslizam com o dedo, um e pouco por vez.
 */
function gamePicker(kind,game){
  const link=id=>"/ranking?tipo="+kind+(id?"&jogo="+encodeURIComponent(id):"")+"#ranking-jogos";
  const card=g=>{
    const on=game===g.id,art=c.GAME_ART[g.id];
    return `<li${c.gameSearchAttrs(g)}><a class="bh-game${art?" bh-game--art":""} bh-rk-card${on?" is-on":""}" href="${h(link(g.id))}"${on?' aria-current="page"':""} data-tag="${h(g.tag)}" data-game="${h(g.id)}">
      ${art?`<img class="bh-game-art" src="${h(assetUrl(art.src))}" alt="" width="${art.w}" height="${art.h}" loading="lazy" decoding="async">`:""}
      ${on?'<span class="bh-rk-selected"><span aria-hidden="true">✓</span> Selecionado</span>':""}
      <span class="bh-rk-card-tag">${h(g.tag)}</span><h3>${h(g.name)}</h3><p class="bh-muted">${h(g.intro)}</p></a></li>`;
  };
  const arrow=(dir,label,d)=>`<button type="button" class="bh-rk-arrow" data-carousel-${dir}="#ranking-carrossel" aria-label="${label}" aria-controls="ranking-carrossel"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="${d}"/></svg></button>`;
  // "Geral" (todos os jogos) foi removido do seletor a pedido do dono (2026-11-23): mostra só
  // os jogos. A visão geral ainda é o padrão ao abrir /ranking (nenhum jogo escolhido).
  return `<section class="bh-rk-picker" id="ranking-jogos" aria-labelledby="ranking-jogo-titulo">
    <div class="bh-rk-picker-head"><h2 id="ranking-jogo-titulo">Escolha o jogo</h2>
      <div class="bh-rk-picker-tools">${c.gameSearch({scope:"#ranking-jogos",id:"busca-jogo-ranking",label:"Buscar jogo no ranking",placeholder:"Buscar jogo…",total:GAMES.length})}
        <div class="bh-rk-arrows">${arrow("prev","Jogos anteriores","M15 5l-7 7 7 7")}${arrow("next","Próximos jogos","M9 5l7 7-7 7")}</div></div></div>
    <ul class="bh-rk-carousel" id="ranking-carrossel" role="list" data-carousel data-scroll-selected>${GAMES.map(card).join("")}</ul>
    ${c.gameSearchEmpty()}</section>`;
}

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

function guildRow(g){
  const logo=community.guildLogo(g);
  const tag=String(g.tag||"").slice(0,6);
  return `<li class="bh-rk-row bh-rk-row--guild${g.rank<=3&&g.tournaments>0?" bh-rk-row--top":""}" data-rank="${g.rank}">
    <span class="bh-rk-pos" aria-label="Posição ${g.rank}">${g.rank}</span>
    <a class="bh-rk-who" href="/guilda/${Number(g.id)}">
      <span class="bh-rk-logo"><span aria-hidden="true">${h(tag.slice(0,3))}</span>${logo?`<img src="${h(logo)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-bh-img-fallback>`:""}</span>
      <span class="bh-rk-name"><b>${h(g.name)}</b><small>${h(findGame(g.game_id)?.name||"")} · líder ${h(g.owner_name||"a definir")}</small></span></a>
    <span class="bh-rk-tag">${h(tag)}</span>
    <span class="bh-rk-num"><b>${num(g.titles)}</b><small>títulos</small></span>
    <span class="bh-rk-num"><b>${num(g.kills)}</b><small>abates</small></span>
    <span class="bh-rk-num bh-rk-num--main"><b>${num(g.wins)}</b><small>vitórias</small></span>
  </li>`;
}
function guildPodiumCard(g){
  const logo=community.guildLogo(g),tag=String(g.tag||"").slice(0,6);
  const label=["Primeiro lugar","Segundo lugar","Terceiro lugar"][g.rank-1];
  return `<a class="bh-rk-podium-card" data-rank="${g.rank}" href="/guilda/${Number(g.id)}" aria-label="${label}: ${h(g.name)}">
    <span class="bh-rk-medal" aria-hidden="true">${g.rank}</span>
    <span class="bh-rk-logo bh-rk-logo--big"><span aria-hidden="true">${h(tag.slice(0,3))}</span>${logo?`<img src="${h(logo)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-bh-img-fallback>`:""}</span>
    <b class="bh-rk-podium-name">${h(g.name)}</b>
    <span class="bh-rk-podium-guild">${h(tag)}</span>
    <span class="bh-rk-podium-stats"><span><b>${num(g.wins)}</b> vitórias</span><span><b>${num(g.titles)}</b> títulos</span></span>
  </a>`;
}

const KINDS={jogadores:"jogadores",guildas:"guildas"};
const shell=(inner,title)=>c.page({title,description:"Ranking de jogadores e de guildas da BLACK HOLE ESPORTS.",
  body:`<div class="bh-rk"><div class="bh-rk-glow" aria-hidden="true"></div><div class="bh-wrap">${inner}</div></div>`,styles:["ranking.css"]});

function rankingPage(selectedGame="",selectedKind=""){
  // Sem tela de escolha (o dono tirou em 2026-11-20): /ranking abre direto nos jogadores e a troca fica no topo.
  const kind=KINDS[String(selectedKind||"").toLowerCase()]||"jogadores";
  const game=findGame(selectedGame)?.id||"";
  const isGuilds=kind==="guildas";
  const rows=isGuilds?community.guildRanking({game,limit:100}):community.playerRanking({game,limit:100});
  const ranked=rows.filter(r=>r.tournaments>0);
  const switcher=`<nav class="bh-rk-switch" aria-label="Tipo de ranking"><a href="/ranking?tipo=jogadores${game?"&amp;jogo="+h(game):""}"${!isGuilds?' aria-current="page"':""}>Jogadores</a><a href="/ranking?tipo=guildas${game?"&amp;jogo="+h(game):""}"${isGuilds?' aria-current="page"':""}>Guildas</a></nav>`;
  const podium=ranked.length>=3?`<div class="bh-rk-podium">${ranked.slice(0,3).map(isGuilds?guildPodiumCard:podiumCard).join("")}</div>`:"";
  const list=rows.length
    ?`<ol class="bh-rk-list">${rows.map(isGuilds?guildRow:playerRow).join("")}</ol>`
    :`<p class="bh-rk-empty">${isGuilds?"Nenhuma guilda por aqui ainda. Crie a sua e abra o ranking.":"Ninguém por aqui ainda. Crie a sua conta e seja o primeiro nome do ranking."}</p>`;
  const note=ranked.length
    ?(isGuilds?"A posição vem dos campeonatos homologados: vitórias, depois títulos e abates da guilda."
      :"A posição vem dos campeonatos homologados: abates, depois títulos e campeonatos jogados.")
    :"Ainda não há campeonato homologado"+(game?" neste jogo":"")+". Por enquanto "+(isGuilds?"as guildas aparecem por ordem de criação.":"os jogadores aparecem por ordem de chegada.");
  return shell(`<header class="bh-rk-head">
      <span class="bh-rk-eyebrow">Ranking · BLACK HOLE ESPORTS</span>
      <h1>${isGuilds?"Top 100 guildas":"Top 100 jogadores"}</h1>
      <p>${h(note)}</p>
      ${switcher}
    </header>
    ${gamePicker(kind,game)}
    <p class="bh-rk-showing">Mostrando <b>${h(findGame(game)?.name||"Geral")}</b> · ${isGuilds?"guildas":"jogadores"}</p>
    ${podium}
    <section class="bh-rk-panel" aria-label="Classificação">${list}</section>`,isGuilds?"Top 100 guildas":"Top 100 jogadores");
}
module.exports={rankingPage};
