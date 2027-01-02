"use strict";
// Canonical game registry. cor/texto: cor do tema do jogo e da letra em cima dela (o launcher usa as mesmas).
// 'legacy' keeps historical records unclassified;
// never guess a title for old tournaments or guilds.
const GAMES=Object.freeze([
  Object.freeze({id:"fate-trigger",cor:"#B9C7FF",texto:"#080B1C",name:"Fate Trigger",tag:"FT",type:"TACTICAL BATTLE ROYALE",
    intro:"Entre na arena. Conquiste sua trajetória."}),
  Object.freeze({id:"valorant",cor:"#FF4655",texto:"#FFFFFF",name:"VALORANT",tag:"VLR",type:"TACTICAL FPS",
    intro:"Precisão, comunicação e decisões que fazem a diferença."}),
  Object.freeze({id:"superhero",cor:"#2FC4E8",texto:"#001016",name:"Super Hero",tag:"SH",type:"BATTLE ROYALE",
    intro:"Reúna sua equipe. Faça parte de algo maior."}),
  Object.freeze({id:"gta-vi",cor:"#FF7AC0",texto:"#1C0010",name:"GTA 6",tag:"GTA",type:"OPEN WORLD",
    intro:"Monte sua crew. Domine as ruas."}),
  // Entraram em 2026-11-23, a pedido do dono.
  Object.freeze({id:"free-fire",cor:"#A970FF",texto:"#12061F",name:"Free Fire",tag:"FF",type:"BATTLE ROYALE MOBILE",
    intro:"Caia na ilha com o seu squad. Booyah é de quem fica de pé."}),
  Object.freeze({id:"fortnite",cor:"#8F7BFF",texto:"#0A0420",name:"Fortnite",tag:"FN",type:"BATTLE ROYALE",
    intro:"Construa, dispute e seja o último de pé."}),
  // El Rush (dono, 2026-12-19: "agora vamos promover o El Rush"): battle royale brasileiro, tema preto + amarelo.
  Object.freeze({id:"el-rush",cor:"#F5C81E",texto:"#140F00",name:"El Rush",tag:"ER",type:"BATTLE ROYALE",
    intro:"Battle royale brasileiro em terceira pessoa. Caia na ilha e seja o último de pé."})
]);
// Saíram da lista de jogos (Capa Hero, dono, 2026-12-19). Não aparecem em listas nem formulários,
// mas campeonatos, guildas e registros antigos com esse jogo continuam abrindo com o nome certo.
const RETIRED=Object.freeze([
  Object.freeze({id:"capa-hero",name:"Capa Hero",tag:"CH",type:"BATTLE ROYALE",retired:true,
    intro:"Vista a capa, use seus poderes e seja o último herói de pé na ilha."})
]);
const LEGACY=Object.freeze({id:"legacy",name:"Jogo não definido",tag:"—",type:"ARQUIVO",intro:"Aguardando classificação"});
// Sem protótipo e com Object.hasOwn (auditoria, 2026-12-06): "constructor", "__proto__" e
// "toString" não são jogo (antes achavam a função Object e a guilda caía em "legacy").
const byId=Object.freeze(Object.assign(Object.create(null),Object.fromEntries([...GAMES,...RETIRED].map(game=>[game.id,game]))));
function findGame(input,{includeLegacy=false}={}){
  const id=String(input||"").trim().toLowerCase();
  if(Object.hasOwn(byId,id))return byId[id];
  return includeLegacy&&id==="legacy"?LEGACY:null;
}
function requireGame(input,{allowLegacy=false}={}){
  const game=findGame(input,{includeLegacy:allowLegacy});
  // Jogo que saiu da lista só vale onde o registro antigo já existe (mesma regra do "legacy").
  if(!game||(game.retired&&!allowLegacy))throw new Error("Selecione um jogo válido: "+GAMES.map(g=>g.name).join(", ")+".");
  return game.id;
}
function options(selected="",{includeLegacy=false}={}){
  const list=includeLegacy?[LEGACY,...GAMES]:GAMES;
  return list.map(g=>({id:g.id,name:g.name,selected:selected===g.id}));
}
module.exports={GAMES,LEGACY,findGame,requireGame,options};
