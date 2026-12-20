"use strict";
/*
 * Tipos de campeonato mostrados na página do jogo (menu lateral, dono 2026-12-01).
 * O tipo é a vitrine; o formato da chave (format) decide como se joga.
 *
 * Cada jogo tem os SEUS tipos (dono, 2026-12-01): jogos parecidos repetem os mesmos,
 * mas "Por quedas" só existe em battle royale (não dá para fazer por quedas no VALORANT).
 */
const BASE=Object.freeze({
  eliminatoria:{name:"Eliminatória",color:"#a78bfa",format:"mata-mata"},
  quedas:{name:"Por quedas",color:"#22d3ee",format:"quedas"},
  // Formatos novos de battle royale (dono, 12 Dez 2026): jogam por quedas; o motor est\u00e1 em src/formatos.js.
  "br-eliminatoria":{name:"Eliminat\u00f3ria BR",color:"#c084fc",format:"quedas"},
  profissional:{name:"Profissional",color:"#fbbf24",format:"quedas"},
  relampago:{name:"Relâmpago",color:"#fb923c",format:null},
  liga:{name:"Liga",color:"#38bdf8",format:null},
  "contra-squad":{name:"Contra Squad",color:"#fb7185",format:"mata-mata"},
  duelo:{name:"Duelo 1x1",color:"#f472b6",format:"mata-mata"},
  treino:{name:"Treino grátis",color:"#34d399",format:null},
  convite:{name:"Convite",color:"#facc15",format:null}
});

// Textos por estilo de jogo. "br" = battle royale (squads na mesma ilha); "fps" = 5x5 tático.
const GENRES=Object.freeze({
  br:[
    ["eliminatoria","Mata-mata até sobrar um squad","Monte seu time, combine o prêmio, paguem juntos e entrem na chave"],
    ["quedas","Todos na mesma sala, pontos por queda","Os squads jogam juntos as quedas e somam pontos por colocação e abates"],
    ["br-eliminatoria","A cada queda os piores saem","Todos come\u00e7am na mesma sala; s\u00f3 os melhores de cada queda seguem at\u00e9 a Final"],
    ["profissional","Semana de quedas e final sala contra sala","Pontos nas quedas da semana; os 4 melhores fazem semifinal e final"],
    ["relampago","Abre e fecha no mesmo dia","Inscrição rápida, jogo no mesmo dia"],
    ["liga","Várias semanas, pontos corridos","Um jogo por semana, quem somar mais pontos leva"],
    ["contra-squad","Squad contra squad em sala personalizada","Squad contra squad, quem perde sai"],
    ["treino","Sem custo, para pegar ritmo","Treinos sem custo para o squad pegar ritmo"],
    ["convite","Só com código ou para o topo","Campeonatos fechados: entra quem tem o código ou foi convidado"]
  ],
  fps:[
    ["eliminatoria","Mata-mata 5x5 até sobrar um time","Monte seu time de cinco, combine o prêmio e entrem na chave"],
    ["relampago","Chave em MD1 no mesmo dia","Inscrição rápida, todos os confrontos no mesmo dia"],
    ["liga","Várias semanas, todos contra todos","Um confronto por semana, vitória vale ponto e quem somar mais leva"],
    ["duelo","1x1, só a mira decide","Duelos individuais em chave, quem perde sai"],
    ["treino","Scrims sem custo para pegar ritmo","Treinos 5x5 sem custo para o time entrosar"],
    ["convite","Só com código ou para o topo","Campeonatos fechados: entra quem tem o código ou foi convidado"]
  ]
});
const GAME_GENRE=Object.freeze({valorant:"fps"});
const genreOf=gameId=>GAME_GENRE[gameId]||"br";

const build=genre=>Object.freeze(GENRES[genre].map(([id,text,lead])=>Object.freeze({id,...BASE[id],text,lead})));
const BY_GENRE=Object.freeze({br:build("br"),fps:build("fps")});

/** Tipos do jogo, na ordem do menu lateral. */
const typesFor=gameId=>BY_GENRE[genreOf(gameId)];
/** Todos os tipos (lista do battle royale + os que só existem em outros estilos). */
const TYPES=Object.freeze([...BY_GENRE.br,...BY_GENRE.fps.filter(t=>!BY_GENRE.br.some(b=>b.id===t.id))]);
const findType=(id,gameId)=>(gameId?typesFor(gameId):TYPES).find(t=>t.id===id)||null;
/** Tipo de um campeonato no jogo dele: o salvo no banco; se não serve para o jogo, deduzido do formato. */
function typeOf(t){
  const list=typesFor(t&&t.game_id);
  return list.find(x=>x.id===(t&&t.category))
    ||(t&&t.format==="mata-mata"?list[0]:list.find(x=>x.format==="quedas"||x.id==="liga"))
    ||list[0];
}
// Modos da página de campeonatos (dono, 20 Dez 2026): a lateral mostra só os modos grandes e o
// filtro "Modo ▾" abre os tipos daquele modo. Criar e validar campeonato continuam com os tipos de
// sempre; isto só decide em que modo/tipo cada campeonato aparece na vitrine.
//   Contra Squad: Eliminatória, Profissional, Liga, Treino grátis, Convite
//   Battle Royale: Eliminatória, Por quedas, Profissional, Treino grátis, Convite
const SUB=Object.freeze({eliminatoria:"Eliminatória",profissional:"Profissional",liga:"Liga",treino:"Treino grátis",
  convite:"Convite",quedas:"Por quedas",duelo:"Duelo 1x1"});
const fam=(id,name,text,lead,icon,subs)=>Object.freeze({id,name,text,lead,icon,
  tipos:Object.freeze(subs.map(x=>Object.freeze({id:x,name:SUB[x]})))});
const FAMILIAS=Object.freeze({
  br:Object.freeze([
    fam("contra-squad","Contra Squad","Seu time contra outro time","Squad contra squad em sala personalizada. Quem perde sai.","contra-squad",
      ["eliminatoria","profissional","liga","treino","convite"]),
    fam("battle-royale","Battle Royale","Todos na mesma ilha","Todos os squads na mesma sala, pontos por colocação e abates.","quedas",
      ["eliminatoria","quedas","profissional","treino","convite"])
  ]),
  fps:Object.freeze([
    fam("5x5","5x5","Time contra time","Confrontos 5x5 em chave. Quem perde sai.","eliminatoria",
      ["eliminatoria","liga","duelo","treino","convite"])
  ])
});
/** Modos grandes do jogo (lateral). */
const familiasFor=gameId=>FAMILIAS[genreOf(gameId)]||FAMILIAS.br;
/** Modo grande e tipo de um campeonato na vitrine: {familia, tipo}. */
function vitrineOf(t){
  const list=familiasFor(t&&t.game_id);
  const cat=String((t&&t.category)||typeOf(t).id),fmt=t&&t.format;
  if(list.length===1){
    const f=list[0];
    return {familia:f,tipo:f.tipos.find(x=>x.id===cat)||f.tipos[0]};
  }
  const [cs,br]=list;
  const mata=fmt==="mata-mata";
  let f,sub;
  if(cat==="eliminatoria"||cat==="contra-squad"||cat==="liga"){f=cs;sub=cat==="liga"?"liga":"eliminatoria";}
  else if(cat==="br-eliminatoria"){f=br;sub="eliminatoria";}
  else if(cat==="quedas"){f=br;sub="quedas";}
  else if(cat==="relampago"){f=mata?cs:br;sub=mata?"eliminatoria":"quedas";}
  else if(cat==="profissional"||cat==="treino"||cat==="convite"){f=mata?cs:br;sub=cat;}
  else{f=mata?cs:br;sub=mata?"eliminatoria":"quedas";}
  return {familia:f,tipo:f.tipos.find(x=>x.id===sub)||f.tipos[0]};
}
/** Erro em texto se o tipo/formato não servem para o jogo; null se está tudo certo. */
function checkFor(gameId,category,format){
  const game=require("./games").findGame(gameId);
  const name=game?game.name:"este jogo";
  if(category&&!findType(category,gameId)){
    const t=findType(category);
    return `${t?t.name:"Esse tipo"} não existe em ${name}. Tipos de ${name}: ${typesFor(gameId).map(x=>x.name).join(", ")}.`;
  }
  const type=category?findType(category,gameId):null;
  if(type&&type.format&&format&&type.format!==format)
    return `${type.name} usa a chave ${type.format==="mata-mata"?"Mata-mata":"Por quedas"}.`;
  if(genreOf(gameId)==="fps"&&format==="quedas"&&category!=="liga"&&category!=="treino")
    return `${name} não tem quedas: use a chave Mata-mata (ou o tipo Liga, que soma pontos por confronto).`;
  return null;
}
/** Ícone de cada tipo (traço SVG 24x24), para o filtro em chips (dono, 2026-12-01). */
const ICONS=Object.freeze({
  eliminatoria:"M8 4h8v4a4 4 0 0 1-8 0zM6 5H3v2a3 3 0 0 0 3 3M18 5h3v2a3 3 0 0 1-3 3M12 12v4M8 20h8M10 16h4v4h-4z",
  quedas:"M4 11a8 8 0 0 1 16 0zM4 11l8 9 8-9M12 11v9",
  "br-eliminatoria":"M3 5h6v4h6V5h6M9 9v6h6V9M12 15v5",
  profissional:"M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4",
  relampago:"M13 2L4 14h7l-1 8 9-12h-7z",
  liga:"M4 6h16v14H4zM4 10h16M9 3v5M15 3v5",
  "contra-squad":"M4 20L14 10M10 4l6 6M20 20L10 10M14 4l-6 6",
  duelo:"M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v4M12 13v4M7 12h4M13 12h4",
  treino:"M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z",
  convite:"M3 8a2 2 0 0 0 0 4v4h18v-4a2 2 0 0 0 0-4V4H3zM14 4v12"
});
const iconOf=id=>ICONS[id==="battle-royale"?"quedas":id]||ICONS.eliminatoria;
module.exports={familiasFor,vitrineOf,TYPES,typesFor,findType,typeOf,checkFor,genreOf,iconOf};
