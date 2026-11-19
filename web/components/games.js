"use strict";
/*
 * Página "Jogos" (/jogos): aba própria, separada da home. Mostra os três jogos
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

function gamesPage(){
  const body=`<section class="bh-section"><div class="bh-wrap">
    <div class="bh-stack"><h2>Onde você quer competir?</h2>
      <p class="bh-lead">Três universos, cada um com seus próprios campeonatos, guildas e equipes.</p></div>
    <div class="bh-grid bh-games-grid" data-reveal-group>
      ${GAMES.map(game=>c.gameCard(game,gameStats(game.id))).join("")}</div>
  </div></section>`;
  return c.page({title:"Jogos",description:"Jogos da BLACK HOLE ESPORTS: campeonatos, guildas e equipes por jogo.",
    body,styles:["home.css","pages.css"]});
}
module.exports={gamesPage};
