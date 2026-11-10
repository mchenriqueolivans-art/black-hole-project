"use strict";
/*
 * Área de um jogo — PROTÓTIPO (Plano Mestre, Fase 7).
 * /admin/preview/jogo/:slug. Reúne, por jogo e sem misturar com outros:
 * visão geral, campeonatos, guildas e um ranking de jogadores (perfis).
 * Dados reais; rascunhos nunca aparecem.
 */
const c=require("./index");
const {findGame}=require("../../src/games");
const store=require("../../src/store");
const community=require("../../src/community");
const profiles=require("../../src/profiles");
const {html:h}=require("../../src/security");

function section(id,label,title,inner){
  return `<section class="bh-section" id="${id}"><div class="bh-wrap">
    <div class="bh-stack" data-reveal><span class="bh-label">${h(label)}</span><h2>${h(title)}</h2></div>
    <div data-reveal-group>${inner}</div></div></section>`;
}

function gameArea(gameId,{preview=false}={}){
  const game=findGame(gameId);
  if(!game)return c.page({title:"Jogo",body:`<section class="bh-section"><div class="bh-wrap">${
    c.emptyState({title:"Jogo não encontrado",text:"Escolha um dos jogos da BLACK HOLE.",action:c.button({label:"Ver jogos",variant:"gold",href:"/#jogos"})})}</div></section>`});

  const tournaments=store.tournamentsByGame(game.id).filter(t=>t.status!=="draft"&&t.status!=="cancelled");
  const open=tournaments.filter(t=>t.status==="open").length;
  const guilds=community.guildsByGame(game.id);
  const players=profiles.profilesByGame(game.id,24);

  const hero=`<section class="bh-bh-hero bh-game-area-hero"><div class="bh-game-area-mark" data-tag="${h(game.tag)}" aria-hidden="true"></div>
    <div class="bh-wrap bh-bh-hero-inner" data-reveal="fade">
      <nav class="bh-breadcrumb" aria-label="Você está em"><a href="/">BLACK HOLE</a> <span aria-hidden="true">/</span> <a href="/#jogos">Jogos</a> <span aria-hidden="true">/</span> ${h(game.name)}</nav>
      <span class="bh-eyebrow">${h(game.type)}</span>
      <h1>${h(game.name)}</h1>
      <p class="bh-lead">${h(game.intro)} Campeonatos, guildas e jogadores deste universo, em um só lugar.</p>
      <div class="bh-stats" data-reveal-group>
        <div class="bh-stat"><b class="bh-num">${tournaments.length}</b><span>campeonatos</span></div>
        <div class="bh-stat"><b class="bh-num">${open}</b><span>inscrições abertas</span></div>
        <div class="bh-stat"><b class="bh-num">${guilds.length}</b><span>guildas</span></div>
        <div class="bh-stat"><b class="bh-num">${players.length}</b><span>jogadores</span></div>
      </div>
    </div></section>`;

  const campeonatos=tournaments.length
    ? `<div class="bh-grid">${tournaments.map(t=>c.tournamentCard(t,store.counts(t.id))).join("")}</div>`
    : c.emptyState({title:"Nenhum campeonato publicado",text:`Ainda não há campeonatos de ${game.name}. Quando a organização publicar um, ele aparece aqui.`,
        action:c.button({label:"Criar guilda para competir",variant:"ghost",href:"/guildas?game="+game.id})});

  const guildas=guilds.length
    ? `<div class="bh-grid">${guilds.map(c.guildCard).join("")}</div>`
    : c.emptyState({title:"Nenhuma guilda ainda",text:`Seja a primeira guilda de ${game.name} e convide sua equipe pelo Discord.`,
        action:c.button({label:"Criar guilda",variant:"gold",href:"/guildas?game="+game.id})});

  const ranking=players.length
    ? `<div class="bh-grid bh-players-grid">${players.map(p=>`<a class="bh-card bh-player-card" href="/perfil/${h(p.discord_id)}">
        <img class="bh-member-avatar" loading="lazy" referrerpolicy="no-referrer" alt="Foto de ${h(p.display_name)}"
          src="${h(community.avatarUrl({discord_id:p.discord_id,avatar_hash:p.avatar_hash}))}">
        <div><h4>${h(p.nickname)}</h4><p class="bh-muted">${h(p.display_name)}${p.region?" · "+h(p.region):""}</p></div></a>`).join("")}</div>`
    : c.emptyState({title:"Ainda sem jogadores",text:`Crie seu perfil de ${game.name} para aparecer aqui e ser encontrado por guildas.`,
        action:c.button({label:"Minha conta",variant:"ghost",href:"/minha-conta"})});

  const body=`${preview?'<div class="bh-preview-flag">Pré-visualização da área de jogo — ainda não publicada</div>':""}
    ${hero}
    ${section("campeonatos","Competição","Campeonatos",campeonatos)}
    ${section("guildas","Comunidade","Guildas",guildas)}
    ${section("jogadores","Ranking","Jogadores",ranking)}`;
  return c.page({title:game.name,description:`${game.name} na BLACK HOLE: campeonatos, guildas e jogadores.`,
    body,modules:["motion/blackhole.js"]});
}
module.exports={gameArea};
