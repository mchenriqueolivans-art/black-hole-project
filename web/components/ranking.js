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
 * Seletor de jogo em FILEIRA (dono, 2026-12-01): a roda 3D ocupava a primeira tela inteira e a
 * lista só aparecia lá embaixo. Agora é uma fileira de botões com a miniatura de cada jogo;
 * no celular ela rola para o lado. Tudo é link (funciona sem JS).
 */
function gameStage(kind,game){
  const link=id=>"/ranking?tipo="+kind+(id?"&amp;jogo="+encodeURIComponent(id):"")+"#ranking-jogos";
  const chip=g=>{
    const on=game===g.id,art=c.GAME_ART[g.id],thumb=art?{src:"images/jogo-"+g.id+"-chip.webp"}:null;
    return `<a class="bh-rk-chip" data-game="${h(g.id)}" href="${link(g.id)}"${on?' aria-current="page"':""}>${thumb?`<img src="${assetUrl(thumb.src)}" alt="" width="32" height="32" loading="lazy" decoding="async">`:`<span class="bh-rk-chip-tag" aria-hidden="true">${h(g.tag)}</span>`}<span>${h(g.name)}</span></a>`;
  };
  return `<nav class="bh-rk-games" aria-label="Escolher jogo do ranking">${GAMES.map(chip).join("")}</nav>`;
}

const stat=(played,value)=>played?num(value):"—";
function playerRow(p){
  const played=Number(p.tournaments)>0;
  const tag=p.guild_tag?`<a class="bh-rk-tag" href="/guilda/${Number(p.guild_id)}">${h(p.guild_tag)}</a>`:`<span class="bh-rk-tag bh-rk-tag--none">Sem guilda</span>`;
  return `<li class="bh-rk-row${p.rank<=3&&p.tournaments>0?" bh-rk-row--top":""}" data-rank="${p.rank}">
    <span class="bh-rk-pos" aria-label="Posição ${p.rank}">${p.rank}</span>
    <a class="bh-rk-who" href="/perfil/${h(p.discord_id)}">
      <img class="bh-rk-avatar" src="${h(community.avatarUrl(p))}" alt="" width="44" height="44" loading="lazy" referrerpolicy="no-referrer">
      <span class="bh-rk-name"><b>${h(p.display_name)}${verifiedBadge(p)}</b><small>@${h(p.username)}</small></span></a>
    ${tag}
    <span class="bh-rk-num"><b>${stat(played,p.tournaments)}</b><small>campeonatos</small></span>
    <span class="bh-rk-num"><b>${stat(played,p.titles)}</b><small>títulos</small></span>
    <span class="bh-rk-num bh-rk-num--main"><b>${stat(played,p.kills)}</b><small>abates</small></span>
  </li>`;
}


function guildRow(g){
  const played=Number(g.tournaments)>0;
  const logo=community.guildLogo(g);
  const tag=String(g.tag||"").slice(0,6);
  return `<li class="bh-rk-row bh-rk-row--guild${g.rank<=3&&g.tournaments>0?" bh-rk-row--top":""}" data-rank="${g.rank}">
    <span class="bh-rk-pos" aria-label="Posição ${g.rank}">${g.rank}</span>
    <a class="bh-rk-who" href="/guilda/${Number(g.id)}">
      <span class="bh-rk-logo"><span aria-hidden="true">${h(tag.slice(0,3))}</span>${logo?`<img src="${h(logo)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-bh-img-fallback>`:""}</span>
      <span class="bh-rk-name"><b>${h(g.name)}</b><small>#${Number(g.id)} · ${h(findGame(g.game_id)?.name||"")} · líder ${h(g.owner_name||"a definir")}</small></span></a>
    <span class="bh-rk-tag">${h(tag)}</span>
    <span class="bh-rk-num"><b>${stat(played,g.titles)}</b><small>títulos</small></span>
    <span class="bh-rk-num"><b>${stat(played,g.kills)}</b><small>abates</small></span>
    <span class="bh-rk-num bh-rk-num--main"><b>${stat(played,g.wins)}</b><small>vitórias</small></span>
  </li>`;
}

const KINDS={jogadores:"jogadores",guildas:"guildas"};
const shell=(inner,title,game="")=>c.page({title,description:"Ranking de jogadores e de guildas da BLACK HOLE ESPORTS.",
  body:`<div class="bh-rk"${game?` data-game="${h(game)}"`:""}><div class="bh-rk-glow" aria-hidden="true"></div><div class="bh-wrap">${inner}</div></div>`,styles:["ranking.css"]});

function rankingPage(selectedGame="",selectedKind=""){
  // Sem tela de escolha (o dono tirou em 2026-11-20): /ranking abre direto nos jogadores e a troca fica no topo.
  const kind=KINDS[String(selectedKind||"").toLowerCase()]||"jogadores";
  const game=findGame(selectedGame)?.id||"";
  const isGuilds=kind==="guildas";
  const rows=isGuilds?community.guildRanking({game,limit:30}):community.playerRanking({game,limit:30});
  const ranked=rows.filter(r=>r.tournaments>0);
  const switcher=`<nav class="bh-rk-switch" aria-label="Tipo de ranking"><a href="/ranking?tipo=jogadores${game?"&amp;jogo="+h(game):""}"${!isGuilds?' aria-current="page"':""}>Jogadores</a><a href="/ranking?tipo=guildas${game?"&amp;jogo="+h(game):""}"${isGuilds?' aria-current="page"':""}>Guildas</a></nav>`;
  // Sem pódio (dono, 2026-11-24): jogadores e guildas na mesma lista; o top 3 ganha ouro, prata e bronze.
  const list=rows.length
    ?`<ol class="bh-rk-list">${rows.map(isGuilds?guildRow:playerRow).join("")}</ol>`
    :`<p class="bh-rk-empty">${isGuilds?"Nenhuma guilda por aqui ainda. Crie a sua e abra o ranking.":"Ninguém por aqui ainda. Crie a sua conta e seja o primeiro nome do ranking."}</p>`;
  const note=ranked.length
    ?(isGuilds?"A posição vem dos campeonatos homologados: vitórias, depois títulos e abates da guilda."
      :"A posição vem dos campeonatos homologados: abates, depois títulos e campeonatos jogados.")
    :"Ainda não há campeonato homologado"+(game?" neste jogo":"")+". Por enquanto "+(isGuilds?"as guildas aparecem por ordem de criação.":"os jogadores aparecem por ordem de chegada.");
  const gameName=findGame(game)?.name||"";
  return shell(`<section class="bh-rk-hero" id="ranking-jogos" aria-labelledby="ranking-titulo">
      <div class="bh-rk-intro">
        <span class="bh-rk-eyebrow">Ranking · BLACK HOLE ESPORTS</span>
        <h1 id="ranking-titulo">${isGuilds?"Top 30 guildas":"Top 30 jogadores"}</h1>
        <p>${h(note)}</p>
        ${switcher}
      </div>
      ${gameStage(kind,game)}
    </section>
    <p class="bh-rk-showing"><span class="bh-rk-showing-dot" aria-hidden="true"></span>Mostrando <b>${h(gameName||"Geral")}</b> · ${isGuilds?"guildas":"jogadores"}</p>
    <section class="bh-rk-panel" aria-label="Classificação">${list}</section>`,isGuilds?"Top 30 guildas":"Top 30 jogadores",game);
}
module.exports={rankingPage};
