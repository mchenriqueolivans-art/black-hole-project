"use strict";
const DEFAULT_PLACEMENT = Object.freeze({1:12,2:9,3:7,4:5,5:4,6:3,7:2,8:1});
function integer(value, label, min, max) {
  const n=Number(value);
  if(!Number.isSafeInteger(n)||n<min||n>max) throw new Error(`${label}: informe um inteiro entre ${min} e ${max}.`);
  return n;
}
function parsePlacement(text) {
  if(text && typeof text==='object' && !Array.isArray(text)) text=Object.entries(text).map(([place,pts])=>`${place}:${pts}`).join('\n');
  if(typeof text !== 'string') throw new Error('Tabela de posições inválida.');
  if(text.length>4000) throw new Error('Tabela de posições muito longa.');
  const rules={};
  const lines=text.split(/[\r\n;,]+/).map(x=>x.trim()).filter(Boolean);
  if(!lines.length||lines.length>100) throw new Error('Informe de 1 a 100 posições.');
  for(const line of lines) {
    const m=/^(\d{1,3})\s*[:=]\s*(\d{1,4})$/.exec(line);
    if(!m) throw new Error(`Linha inválida: ${line.slice(0,65)}. Use posição:pontos (ex.: 1:12).`);
    const place=integer(m[1],'Posição',1,512),pts=integer(m[2],'Pontos',0,1000);
    if(Object.hasOwn(rules,place)) throw new Error(`Posição ${place} duplicada.`);
    rules[place]=pts;
  }
  return rules;
}
function scoringRules(t) {
  let placements=DEFAULT_PLACEMENT;
  if(t.scoring_rules) {
    try {placements=parsePlacement(JSON.parse(t.scoring_rules));}
    catch {throw new Error('Configuração de pontuação armazenada está inválida.');}
  }
  return {placements,killPoints:t.kills_multiplier??1,deathPenalty:t.death_penalty??0};
}
function formatPlacement(placements) {
  return Object.entries(placements).sort((a,b)=>Number(a[0])-Number(b[0])).map(([k,v])=>`${k}:${v}`).join('\n');
}
function computeScore(t, {placement,kills,deaths=0,bonus=0,manualScore=null}) {
  const {placements,killPoints,deathPenalty}=scoringRules(t);
  const placementPoints=placements[placement]||0;
  const killScore=kills*killPoints;
  const deathScore=deaths*deathPenalty;
  const automatic=placementPoints+killScore-deathScore+bonus;
  return {placementPoints,killScore,deathScore,automatic,score:manualScore===null?automatic:manualScore};
}
module.exports={DEFAULT_PLACEMENT,integer,parsePlacement,scoringRules,formatPlacement,computeScore};
