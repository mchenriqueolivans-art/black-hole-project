"use strict";
/*
 * Página "Jogos" (/jogos): aba própria, separada da home. Mostra os jogos
 * com dados REAIS (campeonatos e guildas) usando os mesmos cards da home.
 * Fica como página própria para receber novos módulos sem poluir a home.
 */
const c=require("./index");
const {GAMES}=require("../../src/games");
const store=require("../../src/store");

const {assetUrl}=require("../../src/static-assets");
// "TACTICAL FPS" -> "Tactical FPS".
const typeLabel=text=>{const t=String(text||"").toLowerCase().replace(/\bfps\b/g,"FPS");return t.charAt(0).toUpperCase()+t.slice(1);};
/**
 * Carta da vitrine. Com arte oficial: a arte ocupa a carta. Sem arte ainda: capa
 * tipográfica na cor do jogo (sigla grande, anéis e grade), sem imitar arte oficial.
 * O selo "Inscrições abertas" é real: só aparece quando há campeonato aberto no jogo.
 * i: posição na vitrine. A vitrine abre com o índice 1 na frente (ui/games-ring.js) e
 * mostra até ~3 cartas de cada lado; só as que ficam invisíveis ao abrir carregam tarde.
 */
const RING_START=1,RING_VISIBLE=3;
// A carta da roda tem no máximo 336 px de largura: em tela 1x a miniatura de 400 px (mesma arte, sem
// recorte) já cobre; tela 1,25x ou mais continua pegando a capa inteira. Abaixo de 900 px vira grade
// e a carta pode ter quase a largura da tela (100vw).
const srcset=art=>art.thumb
  ?` srcset="${assetUrl(art.thumb.src)} 400w, ${assetUrl(art.src)} ${art.w}w" sizes="(min-width:1400px) 372px, (min-width:1000px) 24vw, (min-width:900px) 240px, 100vw"`:"";
// Cada frase da descrição só quebra no meio se não couber inteira na linha.
const frases=text=>String(text||"").split(/(?<=[.!?])\s+/);
function showcaseCard(game,stats,h,i){
  const art=c.GAME_ART[game.id];
  const load=i===RING_START?' fetchpriority="high"':Math.abs(i-RING_START)>RING_VISIBLE?' loading="lazy"':"";
  // Sem contadores na carta (decisão do dono, 19/11/2026): os números ficam na página do jogo.
  return `<a class="bh-gc${art?"":" bh-gc--mono"}${i===0?" bh-gc--um":""}${game.name.length>10?" bh-gc--longo":""}" href="/jogo/${h(game.id)}" data-game="${h(game.id)}">
    ${art?`<picture><source media="(max-width:899px)" srcset="${assetUrl(`images/jogo-${game.id}-${i?"thumb":"destaque"}.webp`)}"><img class="bh-gc-art" src="${assetUrl(art.src)}"${srcset(art)} alt="" width="${art.w}" height="${art.h}"${load} decoding="async"></picture>`
      :`<span class="bh-gc-cover" aria-hidden="true"><i></i><i></i><i></i><b>${h(game.tag)}</b></span>`}
    <span class="bh-gc-shade" aria-hidden="true"></span>
    <span class="bh-gc-top"><span class="bh-gc-type">${h(typeLabel(game.type))}</span><span class="bh-gc-tag">${h(game.tag)}</span></span>
    <span class="bh-gc-body">
      ${stats.open>0?`<span class="bh-gc-live">Inscrições abertas</span>`:""}
      <strong>${h(game.name)}</strong>
      <span class="bh-gc-intro">${frases(game.intro).map(x=>`<span>${h(x)}</span>`).join(" ")}</span>
      <span class="bh-gc-go">Entrar<em> no jogo</em> <i aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h15M13 5.5l6.5 6.5-6.5 6.5"/></svg></i></span>
    </span></a>`;
}

// Vitrine circular (dono, 2026-11-23): as cartas ficam num arco em 3D que gira com a rolagem
// (ui/games-ring.js). Sem script, a mesma marcação vira uma grade simples; no celular (dono, 30 Dez 2026,
// layout 2 do quadro) o mais jogado fica grande em cima e os outros seis em grade, tudo numa tela só.
function gamesPage(){
  const h=require("../../src/security").html;
  // Mais jogados primeiro, recalculado à meia-noite de Brasília (src/game-popularity.js).
  const GAMES=require("../../src/game-popularity").showcaseOrder();
  // A carta só usa "tem campeonato aberto": uma consulta para todos os jogos (auditoria, 14 Dez 2026).
  const open=store.openCountsByGame();
  const body=`<section class="bh-gs" data-games-ring><div class="bh-gs-pin"><div class="bh-wrap bh-gs-head">
      <h1><span>Escolha o seu</span> <b>jogo</b></h1>
      <p>Cada um tem os seus campeonatos, guildas e equipes.</p></div>
    <div class="bh-gs-stage"><span class="bh-gs-glow" aria-hidden="true"></span><span class="bh-gs-floor" aria-hidden="true"></span>
      <div class="bh-wrap bh-gs-ring" data-ring>
        ${GAMES.map((game,i)=>`<div class="bh-gs-slot" data-ring-card data-name="${h(game.name)}">${showcaseCard(game,{open:open[game.id]||0},h,i)}</div>`).join("")}
      </div></div>
    <div class="bh-gs-foot"><span class="bh-gs-count" data-ring-count aria-hidden="true">01 / ${String(GAMES.length).padStart(2,"0")}</span>
      <span class="bh-gs-title" data-ring-title aria-live="polite">${h(GAMES[Math.min(1,GAMES.length-1)].name)}</span>
      <span class="bh-gs-dots">${GAMES.map((game,i)=>`<button type="button" data-ring-dot aria-label="Mostrar ${h(game.name)}" aria-current="${i===0?"true":"false"}"></button>`).join("")}</span>
      <span class="bh-gs-hint">Role para girar</span></div>
  </div></section>`;
  return c.page({title:"Jogos",description:"Jogos da BLACK HOLE ESPORTS: campeonatos, guildas e equipes por jogo.",
    body,styles:["games.css"],scripts:["ui/games-ring.js"]});
}
module.exports={gamesPage};
