"use strict";
/*
 * Home pública (/). Usa o design system e dados REAIS do banco.
 *
 * O buraco negro 3D é uma CENA FIXA que cobre a página inteira (data-bh-dock):
 * no topo aparece grande e centralizado atrás do "Boas-Vindas"; ao rolar, ancora
 * no canto direito mostrando ~metade e fica girando ali enquanto a pessoa lê o
 * resto. Visual específico em web/home.css.
 */
const c=require("./index");
const {GAMES}=require("../../src/games");
const store=require("../../src/store");
const community=require("../../src/community");
const {html:h}=require("../../src/security");

function gameStats(id){
  const events=store.tournamentsByGame(id).filter(e=>e.status!=="draft"&&e.status!=="cancelled");
  return {tournaments:events.length,guilds:community.guildsByGame(id).length,
    open:events.filter(e=>e.status==="open").length};
}

// Banner de membros: nomes reais em destaque ou um estado vazio honesto.
function membersBanner(){
  const members=community.featuredBhlMembers();
  if(!members.length){
    return c.emptyState({title:"Os nomes por trás do VOID",
      text:"Em breve, os integrantes da guilda BLACK HOLE aparecem aqui. Por enquanto, conheça as guildas da comunidade.",
      action:c.button({label:"Explorar guildas",variant:"ghost",href:"/guildas"})});
  }
  const cards=members.map(u=>`<a class="bh-card bh-member-card" href="/perfil/${h(u.discord_id)}">
    <img class="bh-member-avatar" loading="lazy" src="${h(community.avatarUrl(u))}" alt="Foto de ${h(u.display_name)}" referrerpolicy="no-referrer">
    <span class="bh-label">${u.role==="owner"?"Liderança":"Integrante"}</span>
    <h4>${h(u.game_name||u.display_name)}</h4></a>`).join("");
  return `<div class="bh-grid" data-reveal-group>${cards}</div>`;
}

function statRow(items){
  return `<div class="bh-stats" data-reveal-group>${items.map(([value,label])=>
    `<div class="bh-stat"><b class="bh-num">${h(value)}</b><span>${h(label)}</span></div>`).join("")}</div>`;
}

function home({preview=false}={}){
  const published=store.tournaments().filter(t=>t.status!=="draft"&&t.status!=="cancelled");
  const openNow=published.filter(t=>t.status==="open").length;

  const heroInner=`<span class="bh-eyebrow">BLACK HOLE ESPORTS · THE VOID</span>
    <h1>Boas-Vindas<br>ao VOID</h1>
    <p class="bh-lead">Mais que uma guilda: um universo para quem compete, cria e evolui nos games. Comunidade, guildas e campeonatos sob uma só identidade.</p>
    <div class="bh-row">${c.button({label:"Conheça a BLACK HOLE",variant:"gold",size:"lg",href:"#sobre"})}${c.button({label:"Explorar os jogos",variant:"ghost",size:"lg",href:"#jogos"})}</div>`;

  const sobre=`<section class="bh-section" id="sobre"><div class="bh-wrap">
    <div class="bh-stack" data-gap="lg" data-reveal>
      <span class="bh-label">01 — Quem somos</span>
      <h2>Não é apenas um jogo.</h2>
      <p class="bh-lead">A BLACK HOLE ESPORTS reúne jogadores competitivos, casuais e criadores de conteúdo sob uma só identidade. Cada pessoa constrói seu perfil, encontra uma guilda e vive campeonatos com sua comunidade.</p>
    </div>
    <div class="bh-grid" data-reveal-group>
      <article class="bh-card" data-reveal><span class="bh-label">01</span><h4>Competitivos</h4><p class="bh-muted">Para quem vive o desafio de competir e evoluir queda após queda.</p></article>
      <article class="bh-card" data-reveal><span class="bh-label">02</span><h4>Casuais</h4><p class="bh-muted">Para quem joga junto, fortalece conexões e faz parte da história.</p></article>
      <article class="bh-card" data-reveal><span class="bh-label">03</span><h4>Criadores</h4><p class="bh-muted">Para quem compartilha ideias, conteúdo e dá voz à comunidade.</p></article>
    </div>
  </div></section>`;

  const comunidade=`<section class="bh-section" id="comunidade"><div class="bh-wrap">
    <div class="bh-stack" data-reveal><span class="bh-label">02 — Nossa comunidade</span>
      <h2>Pessoas reais. Uma identidade.</h2></div>
    <div>${membersBanner()}</div>
  </div></section>`;

  const ponte=`<section class="bh-section"><div class="bh-wrap">
    ${c.glassCard(`<div class="bh-stack" data-gap="lg" data-reveal>
      <span class="bh-label">Um universo · diferentes arenas</span>
      <h2>Cada guilda. Seu jogo.</h2>
      <p class="bh-lead">Do competitivo ao casual, os campeonatos e as guildas são organizados por jogo — para que cada comunidade encontre sua arena.</p>
      ${statRow([[String(published.length),"campeonatos publicados"],[String(openNow),"inscrições abertas agora"],["03","jogos disponíveis"]])}
    </div>`,{tone:"solid"})}
  </div></section>`;

  const jogos=`<section class="bh-section" id="jogos"><div class="bh-wrap">
    <div class="bh-stack" data-reveal><span class="bh-label">03 — Jogos</span>
      <h2>Onde você quer competir?</h2>
      <p class="bh-lead">Três universos, cada um com seus próprios campeonatos, guildas e equipes.</p></div>
    <div class="bh-grid bh-games-grid" data-reveal-group>
      ${GAMES.map(game=>c.gameCard(game,gameStats(game.id))).join("")}</div>
  </div></section>`;

  const body=`${preview?'<div class="bh-preview-flag">Pré-visualização da nova home — ainda não publicada</div>':""}
    <div class="bh-home">
      <div class="bh-home-scene" aria-hidden="true"><div class="bh-home-bh" data-blackhole data-bh-mode="home" data-bh-dock></div></div>
      <div class="bh-home-scrim" aria-hidden="true"></div>
      <section class="bh-home-hero"><div class="bh-wrap bh-home-hero-inner" data-reveal="fade">${heroInner}</div></section>
      ${sobre}${comunidade}${ponte}${jogos}
    </div>`;
  return c.page({title:"Boas-Vindas ao VOID",description:"BLACK HOLE ESPORTS — comunidade, guildas e campeonatos de esports.",
    body,styles:["home.css"],modules:["motion/blackhole.js"]});
}
module.exports={home,previewHome:()=>home({preview:true})};
