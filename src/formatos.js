"use strict";
/*
 * Formatos novos de Battle Royale (dono, 12 Dez 2026). Os dois usam as quedas que já existem
 * (format='quedas'); o que muda é QUEM joga cada queda e COMO sai a classificação final.
 *
 *  - Eliminatória BR (category 'br-eliminatoria'): todos jogam a Queda 1; depois de cada queda só os
 *    melhores DAQUELA queda (pontos da queda, desempate pela colocação) seguem. Quantos passam:
 *    stage_rules.advance = [n1, n2, ...] (um número por queda, menos a última); sem isso, passa a metade
 *    (no mínimo 2). Classificação final: quem chegou mais longe na frente; empate = posição na última queda que jogou.
 *  - Profissional (category 'profissional'): fase de quedas por pontos (a semana toda); com todas as quedas
 *    publicadas, os 4 melhores entram na chave sala contra sala: 1º x 4º e 2º x 3º, e os vencedores fazem a final.
 *    Classificação final: campeão, vice, depois os dois semifinalistas pela pontuação das quedas, depois o resto.
 */
const store=require("./store");

function rulesOf(t){try{const r=JSON.parse(t&&t.stage_rules||"{}");return r&&typeof r==="object"?r:{};}catch{return {};}}
/*
 * Match Point (dono, 18 Dez 2026): campeonato por quedas sem número fixo de quedas; vence quem chegar primeiro aos
 * pontos (stage_rules.matchPoint). Na classificação, quem já chegou fica na frente, pela queda em que chegou
 * (mais cedo primeiro) e, na mesma queda, por mais pontos; o resto segue pelos pontos.
 */
const matchPointOf=t=>{const n=Number(rulesOf(t).matchPoint);return Number.isInteger(n)&&n>0?n:0;};
const kindOf=t=>t&&t.category==="br-eliminatoria"?"eliminatoria":t&&t.category==="profissional"?"profissional":t&&matchPointOf(t)?"matchpoint":null;
/** Match Point: queda em que cada time chegou aos pontos (Map registration_id -> nº da queda). */
function matchPointReached(t){
  const alvo=matchPointOf(t),soma=new Map(),chegou=new Map();
  if(!alvo)return chegou;
  for(let r=1;r<=Number(t.rounds);r++)
    for(const x of roundOrder(t.id,r)){
      const v=(soma.get(x.registration_id)||0)+Number(x.score||0);soma.set(x.registration_id,v);
      if(v>=alvo&&!chegou.has(x.registration_id))chegou.set(x.registration_id,r);
    }
  return chegou;
}

/** Confere e normaliza "8,4,2" (quantos passam depois de cada queda, menos a última). Vazio = metade. */
function parseAdvance(text,rounds){
  const raw=String(text||"").trim();
  if(!raw)return null;
  const list=raw.split(/[\s,;]+/).filter(Boolean).map(Number);
  if(list.some(n=>!Number.isInteger(n)||n<1||n>512))throw new Error("Times que passam: use números inteiros, separados por vírgula (ex.: 8,4).");
  if(list.length!==Math.max(0,Number(rounds)-1))throw new Error(`Times que passam: informe ${Math.max(0,Number(rounds)-1)} número(s), um para cada queda antes da Final.`);
  for(let i=1;i<list.length;i++)if(list[i]>list[i-1])throw new Error("Times que passam: o número não pode aumentar de uma queda para a outra.");
  return list;
}

/** Times de uma queda em ordem (pontos da queda, depois colocação). */
function roundOrder(tid,round){
  return store.all(`SELECT m.registration_id,m.score,m.placement FROM matches m JOIN registrations r ON r.id=m.registration_id
    WHERE m.tournament_id=? AND m.round_no=? AND r.status='confirmed' ORDER BY m.score DESC,m.placement ASC,m.registration_id ASC`,Number(tid),Number(round));
}

/** Eliminatória: quantos passam depois da queda `round`, com `alive` times nela. */
function advanceAfter(t,round,alive){
  const custom=Array.isArray(rulesOf(t).advance)?rulesOf(t).advance:null;
  const n=custom&&Number.isInteger(custom[round-1])?custom[round-1]:Math.max(2,Math.ceil(alive/2));
  return Math.min(alive,n);
}

/**
 * Inscrições (ids) que jogam a queda `round`. Eliminatória: só os vivos; outros formatos: todos os confirmados.
 * Para a eliminatória, a queda anterior precisa estar lançada (saveRound já exige a ordem).
 */
function aliveIds(t,round){
  const all=store.registrations(t.id,true).map(r=>r.id);
  if(kindOf(t)!=="eliminatoria"||Number(round)<=1)return all;
  let alive=all;
  for(let r=1;r<Number(round);r++){
    const order=roundOrder(t.id,r).map(x=>x.registration_id).filter(id=>alive.includes(id));
    if(!order.length)return alive; // queda anterior ainda sem resultado: não corta ninguém por engano
    alive=order.slice(0,advanceAfter(t,r,order.length));
  }
  return alive;
}
const aliveTeams=(t,round)=>{const ids=new Set(aliveIds(t,round));return store.registrations(t.id,true).filter(r=>ids.has(r.id));};

/** Profissional: fase de quedas terminada (todas publicadas)? */
function groupDone(t){
  const done=store.officialState(t.id).rounds.length;
  return done>=Number(t.rounds);
}
/** Profissional: os que entram na chave, em ordem de pontos (1º primeiro). Vazio até a fase de quedas acabar. */
function finalists(t){
  if(kindOf(t)!=="profissional"||!groupDone(t))return [];
  const cut=Math.max(2,Math.min(8,Number(rulesOf(t).cut)||4));
  return store.standingsByPoints(t.id).filter(s=>Number(s.rounds_played)>0).slice(0,cut).map(s=>s.registration_id);
}

/** Reordena a classificação conforme o formato. `rows` = store.standingsByPoints(tid). */
function reorder(t,rows){
  const kind=kindOf(t);
  if(!kind)return rows;
  if(kind==="matchpoint"){
    const chegou=matchPointReached(t),pts=new Map(rows.map(r=>[r.registration_id,Number(r.points||0)]));
    return [...rows].sort((a,b)=>{
      const ra=chegou.get(a.registration_id),rb=chegou.get(b.registration_id);
      if(ra&&rb)return ra-rb||(pts.get(b.registration_id)-pts.get(a.registration_id));
      if(ra)return -1;if(rb)return 1;return 0;
    });
  }
  if(kind==="eliminatoria"){
    // Última queda jogada por cada time e a posição dele nela.
    const last=new Map(),pos=new Map();
    for(let r=1;r<=Number(t.rounds);r++)
      roundOrder(t.id,r).forEach((x,i)=>{last.set(x.registration_id,r);pos.set(x.registration_id,i);});
    return [...rows].sort((a,b)=>(last.get(b.registration_id)||0)-(last.get(a.registration_id)||0)
      ||(pos.get(a.registration_id)??1e9)-(pos.get(b.registration_id)??1e9));
  }
  // Profissional: campeão e vice saem da chave; os outros finalistas pelos pontos; depois o resto.
  const fin=finalists(t);
  if(!fin.length)return rows;
  const b=require("./brackets").build(t.id);
  const top=[];
  if(b.champion){
    const last=b.rounds[b.rounds.length-1].matches[0];
    const vice=last.a&&last.a.reg!==b.champion.reg?last.a:last.b;
    top.push(b.champion.reg);if(vice)top.push(vice.reg);
  }
  for(const id of fin)if(!top.includes(id))top.push(id);
  const at=id=>{const i=top.indexOf(id);return i<0?1e9:i;};
  return [...rows].sort((a,b2)=>at(a.registration_id)-at(b2.registration_id));
}

module.exports={kindOf,rulesOf,matchPointOf,matchPointReached,parseAdvance,advanceAfter,aliveIds,aliveTeams,groupDone,finalists,reorder,roundOrder};
