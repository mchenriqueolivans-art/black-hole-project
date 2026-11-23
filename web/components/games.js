"use strict";
/*
 * Página "Jogos" (/jogos): aba própria, separada da home. Mostra os jogos
 * com dados REAIS (campeonatos e guildas) usando os mesmos cards da home.
 * Fica como página própria para receber novos módulos sem poluir a home.
 */
const c=require("./index");
const {GAMES}=require("../../src/games");
const store=require("../../src/store");
const community=require("../../src/community");

function gameStats(id){
  const events=store.tournamentsByGame(id).filter(e=>e.status!=="draft"&&e.status!=="cancelled");
  return {tournaments:events.length,guilds:community.guildsByGame(id).length,
    open:events.filter(e=>e.status==="open").length};
}

// Vitrine circular (dono, 2026-11-23): as cartas ficam num arco em 3D que gira com a rolagem
// (ui/games-ring.js). Sem script ou em tela estreita, a mesma marcação vira a grade simples.
function gamesPage(){
  const h=require("../../src/security").html;
  const body=`<section class="bh-gs" data-games-ring><div class="bh-gs-pin"><div class="bh-wrap bh-gs-head">
      <h1>Onde você quer competir?</h1>
      <p>Cada jogo tem seus próprios campeonatos, guildas e equipes.</p></div>
    <div class="bh-gs-stage"><span class="bh-gs-glow" aria-hidden="true"></span><span class="bh-gs-floor" aria-hidden="true"></span>
      <div class="bh-wrap bh-gs-ring" data-ring>
        ${GAMES.map(game=>`<div class="bh-gs-slot" data-ring-card data-name="${h(game.name)}">${c.gameCard(game,gameStats(game.id))}</div>`).join("")}
      </div></div>
    <div class="bh-gs-foot"><span class="bh-gs-count" data-ring-count aria-hidden="true">01 / ${String(GAMES.length).padStart(2,"0")}</span>
      <span class="bh-gs-title" data-ring-title aria-live="polite">${h(GAMES[0].name)}</span>
      <span class="bh-gs-dots">${GAMES.map((game,i)=>`<button type="button" data-ring-dot aria-label="Mostrar ${h(game.name)}" aria-current="${i===0?"true":"false"}"></button>`).join("")}</span>
      <span class="bh-gs-hint">Role para girar</span></div>
  </div></section>`;
  return c.page({title:"Jogos",description:"Jogos da BLACK HOLE ESPORTS: campeonatos, guildas e equipes por jogo.",
    body,styles:["home.css","pages.css","games.css"],scripts:["ui/games-ring.js"]});
}
module.exports={gamesPage};
