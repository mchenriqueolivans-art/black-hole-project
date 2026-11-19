"use strict";
// Canonical game registry. 'legacy' keeps historical records unclassified;
// never guess a title for old tournaments or guilds.
const GAMES=Object.freeze([
  Object.freeze({id:"fate-trigger",name:"Fate Trigger",tag:"FT",type:"TACTICAL BATTLE ROYALE",
    intro:"Entre na arena. Conquiste sua trajetória."}),
  Object.freeze({id:"valorant",name:"VALORANT",tag:"VLR",type:"TACTICAL FPS",
    intro:"Precisão, comunicação e decisões que fazem a diferença."}),
  Object.freeze({id:"superhero",name:"SuperHero",tag:"SH",type:"SUPER HERO COMPETITIVE",
    intro:"Reúna sua equipe. Faça parte de algo maior."}),
  Object.freeze({id:"gta-vi",name:"GTA 6",tag:"GTA",type:"OPEN WORLD",
    intro:"Monte sua crew. Domine as ruas."})
]);
const LEGACY=Object.freeze({id:"legacy",name:"Jogo não definido",tag:"—",type:"ARQUIVO",intro:"Aguardando classificação"});
const byId=Object.freeze(Object.fromEntries(GAMES.map(game=>[game.id,game])));
function findGame(input,{includeLegacy=false}={}){
  const id=String(input||"").trim().toLowerCase();
  return byId[id]||(includeLegacy&&id==="legacy"?LEGACY:null);
}
function requireGame(input,{allowLegacy=false}={}){
  const game=findGame(input,{includeLegacy:allowLegacy});
  if(!game)throw new Error("Selecione um jogo válido: Fate Trigger, Valorant, SuperHero ou GTA 6.");
  return game.id;
}
function options(selected="",{includeLegacy=false}={}){
  const list=includeLegacy?[LEGACY,...GAMES]:GAMES;
  return list.map(g=>({id:g.id,name:g.name,selected:selected===g.id}));
}
module.exports={GAMES,LEGACY,findGame,requireGame,options};
