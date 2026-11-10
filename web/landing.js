"use strict";
// Homepage and game hubs - facts and member names are always read from the DB.
const {GAMES,findGame}=require("../src/games");
const store=require("../src/store");
const community=require("../src/community");
const {html:h,fmtDate,money}=require("../src/security");
function gameData(id){
  const events=store.tournamentsByGame(id).filter(e=>e.status!=="draft"&&e.status!=="cancelled");
  const guilds=community.guildsByGame(id);
  return {events,guilds,open:events.filter(e=>e.status==="open").length};
}
function artwork(id){
  return `<div class="bh-art bh-art-${h(id)}" aria-hidden="true">
    <span class="bh-art-ring one"></span><span class="bh-art-ring two"></span>
    <span class="bh-art-core"></span><span class="bh-art-shard s1"></span><span class="bh-art-shard s2"></span>
    <span class="bh-art-cross">+</span><span class="bh-art-scan">${id.toUpperCase()} / BLACK HOLE</span>
  </div>`;
}
function gameCard(game,i){
  const data=gameData(game.id);
  return `<a class="bh-game-card bh-game-${h(game.id)} bh-reveal" href="/jogo/${h(game.id)}">
    <div class="bh-card-head"><span>0${i+1} / UNIVERSO</span><span aria-hidden="true">↗</span></div>
    ${artwork(game.id)}
    <div class="bh-card-copy"><span class="bh-kicker">${h(game.type)}</span>
      <h3>${h(game.name)}</h3><p>${h(game.intro)}</p>
      <div class="bh-card-foot"><span>${data.open} inscrições abertas</span><span>${data.guilds.length} guildas</span></div>
    </div></a>`;
}
function memberFeature(){
  const members=community.featuredBhlMembers();
  if(!members.length)return `<div class="bh-member-empty">
    <div class="bh-future-avatars" aria-hidden="true"><span>BH</span><span>01</span><span>02</span><span>03</span></div>
    <p>Em breve, os integrantes reais da guilda BHL aparecerão em destaque aqui.</p>
    <a href="/guildas" class="bh-inline-link">Conhecer as guildas ↗</a></div>`;
  return `<div class="bh-members-list">${members.map((u,i)=>`<a class="bh-member" href="/perfil/${h(u.discord_id)}">
    <img loading="lazy" src="${h(community.avatarUrl(u))}" alt="Foto de ${h(u.display_name)}">
    <span><small>0${i+1} / ${u.role==="owner"?"LIDERANÇA":"INTEGRANTE"}</small>
      <strong>${h(u.game_name||u.display_name)}</strong></span></a>`).join("")}</div>`;
}
function heroArt(){
  return `<div class="bh-orbit-scene" aria-hidden="true"><span class="bh-orbit orbit-1"></span>
    <span class="bh-orbit orbit-2"></span><span class="bh-orbit orbit-3"></span>
    <span class="bh-orbit-shadow"></span><span class="bh-eventhorizon"></span>
    <span class="bh-orbit-caption">SINGULARITY / 001</span></div>`;
}
function homePage(){
  const events=store.tournaments().filter(t=>t.status!=="draft"&&t.status!=="cancelled");
  const members=community.featuredBhlMembers();
  return `<div class="bh-home">
    <section class="bh-hero bh-reveal"><div class="bh-grid-overlay" aria-hidden="true"></div>
      <div class="bh-hero-content"><div class="bh-eyebrow"><span class="bh-status-dot"></span> BLACK HOLE ESPORTS / THE VOID</div>
        <h1>O FUTURO<br>PERTENCE<br>AO <em>VAZIO.</em></h1>
        <p>Mais que uma guilda. Um universo para quem compete, cria, evolui e encontra seu lugar nos games.</p>
        <div class="bh-hero-buttons"><a class="bh-btn" href="#sobre">Conheça a Black Hole <span>↗</span></a>
          <a class="bh-btn-ghost" href="#jogos">Explorar os jogos ↓</a></div></div>
      ${heroArt()}
      <div class="bh-hero-base"><span><b class="bh-status-dot"></b> COMPETIÇÃO · COMUNIDADE · CRIAÇÃO</span>
        <span>ROLE PARA EXPLORAR <b>↓</b></span></div>
    </section>
    <div class="bh-marquee" aria-label="Competição, comunidade e criação"><div class="bh-marquee-track" aria-hidden="true">
      <span>COMPETIÇÃO ✳ COMUNIDADE ✳ CRIADORES ✳ BEM-VINDO AO VOID ✳ </span>
      <span>COMPETIÇÃO ✳ COMUNIDADE ✳ CRIADORES ✳ BEM-VINDO AO VOID ✳ </span>
    </div></div>
    <section class="bh-section bh-about" id="sobre">
      <div class="bh-section-caption bh-reveal"><span>01 — SOBRE NÓS</span><i></i><span>BLACK HOLE ESPORTS</span></div>
      <div class="bh-about-heading"><h2 class="bh-reveal">NÃO É APENAS<br><em>UM JOGO.</em></h2>
        <div class="bh-reveal"><p>A <strong>BLACK HOLE ESPORTS</strong> reúne jogadores competitivos, casuais e criadores de conteúdo sob uma só identidade.</p>
          <p>Aqui, cada jogador pode construir seu perfil, encontrar uma guilda e viver campeonatos com sua comunidade.</p>
          <a class="bh-inline-link" href="/guildas">Faça parte do VOID ↗</a></div></div>
      <div class="bh-pillars">
        <article class="bh-pillar bh-reveal"><span>01 /</span><strong>⌖</strong><h3>COMPETITIVOS</h3><p>Para quem vive o desafio de competir e evoluir.</p></article>
        <article class="bh-pillar bh-reveal"><span>02 /</span><strong>◇</strong><h3>CASUAIS</h3><p>Para quem joga junto e fortalece conexões.</p></article>
        <article class="bh-pillar bh-reveal"><span>03 /</span><strong>✳</strong><h3>CRIADORES</h3><p>Para quem compartilha histórias, ideias e conteúdo.</p></article>
      </div>
    </section>
    <section class="bh-section bh-community" id="comunidade">
      <div class="bh-section-caption bh-reveal"><span>02 — NOSSA COMUNIDADE</span><i></i><span>QUEM SOMOS</span></div>
      <div class="bh-members-banner bh-reveal">
        <div class="bh-members-monogram" aria-hidden="true">BH</div>
        <div class="bh-members-head"><div><span class="bh-eyebrow">OS NOMES POR TRÁS DO VOID</span>
          <h2>PESSOAS REAIS.<br>UMA IDENTIDADE.</h2></div>
          <div class="bh-members-counter"><strong>${members.length?String(members.length).padStart(2,"0"):"—"}</strong>
            <small>PERFIS EM DESTAQUE</small></div></div>
        ${memberFeature()}
        <div class="bh-members-bottom"><span>A COMUNIDADE FAZ A HISTÓRIA.</span><a href="/guildas">EXPLORAR GUILDAS ↗</a></div>
      </div>
    </section>
    <section class="bh-section bh-bridge bh-reveal"><span class="bh-eyebrow">UM UNIVERSO · DIFERENTES ARENAS</span>
      <h2>CADA GUILDA.<br><em>SEU JOGO.</em></h2>
      <p>Do competitivo ao casual: os campeonatos e as guildas agora são organizados por jogo, para que cada comunidade encontre sua arena.</p>
      <div class="bh-bridge-stats"><span><strong>${events.length}</strong><small>campeonatos publicados</small></span>
        <span><strong>03</strong><small>jogos disponíveis</small></span>
        <span><strong>01</strong><small>identidade, muitos caminhos</small></span></div>
    </section>
    <section class="bh-section bh-games" id="jogos">
      <div class="bh-section-caption bh-reveal"><span>03 — JOGOS</span><i></i><span>ENCONTRE SUA ARENA</span></div>
      <div class="bh-games-title bh-reveal"><div><span class="bh-eyebrow">ESCOLHA SEU UNIVERSO</span>
        <h2>ONDE VOCÊ<br><em>QUER COMPETIR?</em></h2></div>
        <p>Três universos. Cada um com seus próprios campeonatos, guildas e equipes.</p></div>
      <div class="bh-game-grid">${GAMES.map(gameCard).join("")}</div>
      <div class="bh-games-end bh-reveal"><span>O PRÓXIMO PASSO É SEU.</span><span>↗</span></div>
    </section>
  </div>`;
}
function gamePage(gameId){
  const game=findGame(gameId,{includeLegacy:true});
  if(!game)throw new Error("Jogo não encontrado.");
  const {events,guilds,open}=gameData(game.id);
  const eventRows=events.map(t=>{const c=store.counts(t.id);
    return `<a class="bh-list-row" href="/torneio/${t.id}"><span class="bh-list-state">${t.status==="open"?"INSCRIÇÕES ABERTAS":"ENCERRADO"}</span>
      <div><strong>${h(t.title)}</strong><small>${h(fmtDate(t.starts_at))} · ${h(t.mode.toUpperCase())} · ${h(money(t.fee_cents))}</small></div>
      <small>${c.confirmed}/${t.capacity} equipes</small><span>↗</span></a>`;}).join("");
  const guildRows=guilds.map(g=>`<a class="bh-list-row" href="/guilda/${g.id}"><span class="bh-tag">${h(g.tag)}</span>
    <div><strong>${h(g.name)}</strong><small>${g.member_count} membros · Líder: ${h(g.owner_name)}</small></div><span>↗</span></a>`).join("");
  return `<div class="bh-gamepage bh-game-${h(game.id)}">
    <nav class="bh-breadcrumb"><a href="/">BLACK HOLE</a> / <a href="/#jogos">JOGOS</a> / ${h(game.name)}</nav>
    <div class="bh-game-hero"><div><span class="bh-eyebrow">JOGO / ${h(game.type)}</span><h1>${h(game.name)}</h1>
      <p>${h(game.intro)} Campeonatos e guildas deste universo, tudo em um só lugar.</p>
      <a class="bh-btn" href="#campeonatos">Explorar campeonatos ↘</a></div>${artwork(game.id)}</div>
    <div class="bh-game-summary"><span><b>${events.length}</b> eventos publicados</span><span><b>${open}</b> inscrições abertas</span>
      <span><b>${guilds.length}</b> guildas</span></div>
    <section class="bh-game-list" id="campeonatos"><div class="bh-section-caption"><span>01 — CAMPEONATOS</span><i></i><span>${h(game.name)}</span></div>
      ${eventRows||`<div class="bh-no-results">Ainda não há campeonatos publicados para ${h(game.name)}.</div>`}</section>
    <section class="bh-game-list" id="guildas-do-jogo"><div class="bh-section-caption"><span>02 — GUILDAS</span><i></i><span>${h(game.name)}</span></div>
      ${guildRows||`<div class="bh-no-results">Ainda não há guildas cadastradas neste jogo.</div>`}
      <a href="/guildas?game=${h(game.id)}" class="bh-inline-link">Criar guilda para ${h(game.name)} ↗</a></section>
    <a href="/#jogos" class="bh-back">← VOLTAR AOS JOGOS</a>
  </div>`;
}
module.exports={homePage,gamePage};
