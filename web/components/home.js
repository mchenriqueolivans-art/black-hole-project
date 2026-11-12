"use strict";
/*
 * Home pública (/). Usa o design system e dados REAIS do banco.
 *
 * O buraco negro 3D é uma CENA FIXA que cobre a página inteira (data-bh-dock):
 * no topo aparece grande e centralizado atrás do "Boas-Vindas"; ao rolar, ancora
 * no canto direito mostrando ~metade e fica girando ali enquanto a pessoa lê o
 * resto. Conteúdo no padrão preto-e-luz (web/home.css + web/pages.css): sem
 * dourado, sem cartões de vidro, sem rótulos "01/02/03".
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

function membersBanner(){
  const members=community.featuredBhlMembers();
  if(!members.length){
    return `<div class="bh-pg-empty"><strong>Os nomes por trás do VOID</strong>
      <p>Em breve, os integrantes da guilda BLACK HOLE aparecem aqui. Por enquanto, <a href="/guildas">conheça as guildas da comunidade</a>.</p></div>`;
  }
  return `<div class="bh-home-members" data-reveal-group>${members.map(u=>`<a class="bh-home-member" href="/perfil/${h(u.discord_id)}">
    <img loading="lazy" src="${h(community.avatarUrl(u))}" alt="Foto de ${h(u.display_name)}" referrerpolicy="no-referrer">
    <span class="bh-home-member-body"><span class="bh-home-member-role">${u.role==="owner"?"Liderança":"Integrante"}</span>
      <span class="bh-home-member-name">${h(u.game_name||u.display_name)}</span></span></a>`).join("")}</div>`;
}

function card(title,text){
  return `<div class="bh-pg-block"><h3>${h(title)}</h3><p>${h(text)}</p></div>`;
}
function sectionHead(title){return `<div class="bh-pg-section-head"><h2>${h(title)}</h2></div>`;}

function home({preview=false}={}){
  const published=store.tournaments().filter(t=>t.status!=="draft"&&t.status!=="cancelled");
  const openNow=published.filter(t=>t.status==="open").length;

  const heroInner=`<h1>Boas-Vindas<br>ao VOID</h1>
    <p class="bh-lead">Mais que uma guilda: um universo para quem compete, cria e evolui nos games. Comunidade, guildas e campeonatos sob uma só identidade.</p>
    <div class="bh-row">${c.button({label:"Conheça a BLACK HOLE",size:"lg",href:"#sobre"})}${c.button({label:"Explorar os jogos",variant:"ghost",size:"lg",href:"#jogos"})}</div>`;

  const sobre=`<section class="bh-section" id="sobre"><div class="bh-wrap">
    <div class="bh-stack" data-reveal><h2>Não é apenas um jogo.</h2>
      <p class="bh-lead">A BLACK HOLE ESPORTS reúne jogadores competitivos, casuais e criadores de conteúdo sob uma só identidade. Cada pessoa constrói seu perfil, encontra uma guilda e vive campeonatos com sua comunidade.</p></div>
    <div class="bh-home-grid" data-reveal-group>
      ${card("Competitivos","Para quem vive o desafio de competir e evoluir queda após queda.")}
      ${card("Casuais","Para quem joga junto, fortalece conexões e faz parte da história.")}
      ${card("Criadores","Para quem compartilha ideias, conteúdo e dá voz à comunidade.")}
    </div>
  </div></section>`;

  const comunidade=`<section class="bh-section" id="comunidade"><div class="bh-wrap">
    <div class="bh-stack" data-reveal>${sectionHead("Nossa comunidade")}<h2>Pessoas reais. Uma identidade.</h2></div>
    <div>${membersBanner()}</div>
  </div></section>`;

  const ponte=`<section class="bh-section"><div class="bh-wrap">
    <div class="bh-stack" data-reveal><h2>Cada guilda. Seu jogo.</h2>
      <p class="bh-lead">Do competitivo ao casual, os campeonatos e as guildas são organizados por jogo — para que cada comunidade encontre sua arena.</p>
      <div class="bh-pg-stats">
        <div class="bh-pg-stat"><b>${String(published.length).padStart(2,"0")}</b><span>campeonatos publicados</span></div>
        <div class="bh-pg-stat"><b>${String(openNow).padStart(2,"0")}</b><span>inscrições abertas agora</span></div>
        <div class="bh-pg-stat"><b>03</b><span>jogos disponíveis</span></div>
      </div></div>
  </div></section>`;

  const jogos=`<section class="bh-section" id="jogos"><div class="bh-wrap">
    <div class="bh-stack" data-reveal><h2>Onde você quer competir?</h2>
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
    body,styles:["home.css","pages.css"],modules:["motion/blackhole.js"]});
}
module.exports={home,previewHome:()=>home({preview:true})};
