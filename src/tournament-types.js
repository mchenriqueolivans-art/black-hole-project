"use strict";
/*
 * Tipos de campeonato mostrados na página do jogo (menu lateral, dono 2026-12-01).
 * O tipo é só a vitrine; o formato da chave (format) continua decidindo como se joga.
 */
const TYPES=Object.freeze([
  {id:"eliminatoria",name:"Eliminatória",text:"Mata-mata até sobrar um squad",lead:"Monte seu time, combine o prêmio, paguem juntos e entrem na chave",color:"#a78bfa",format:"mata-mata"},
  {id:"quedas",name:"Por quedas",text:"Todos na mesma sala, pontos por queda",lead:"Os squads jogam juntos as quedas e somam pontos por colocação e abates",color:"#22d3ee",format:"quedas"},
  {id:"relampago",name:"Relâmpago",text:"Abre e fecha no mesmo dia",lead:"Inscrição rápida, jogo no mesmo dia",color:"#fb923c",format:"quedas"},
  {id:"liga",name:"Liga",text:"Várias semanas, pontos corridos",lead:"Um jogo por semana, quem somar mais pontos leva",color:"#38bdf8",format:"quedas"},
  {id:"contra-squad",name:"Contra Squad",text:"4x4 em salas personalizadas",lead:"Squad contra squad, quem perde sai",color:"#fb7185",format:"mata-mata"},
  {id:"treino",name:"Treino grátis",text:"Sem custo, para pegar ritmo",lead:"Treinos sem custo para o squad pegar ritmo",color:"#34d399",format:"quedas"},
  {id:"convite",name:"Convite",text:"Só com código ou para o topo",lead:"Campeonatos fechados: entra quem tem o código ou foi convidado",color:"#facc15",format:"mata-mata"}
]);
const findType=id=>TYPES.find(t=>t.id===id)||null;
/** Tipo de um campeonato: o salvo no banco; sem ele, deduzido do formato. */
const typeOf=t=>findType(t&&t.category)||(t&&t.format==="mata-mata"?TYPES[0]:TYPES[1]);
module.exports={TYPES,findType,typeOf};
