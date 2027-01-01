"use strict";
/*
 * Chat da partida (dono, 31 Dez 2026: "adicione um chat da partida no canto esquerdo embaixo").
 * "pv:ID" fala com todo mundo da partida; "pv:ID:LADO" é só do time. As mensagens ficam na tabela do chat do site, então
 * valem as mesmas proteções (links, ofensas, silêncio, limite por minuto, denúncia) e a mesma limpeza de 48 horas.
 * Quem joga lê e escreve; espectador lê só o chat de todos. No chat do time, cada um lê só o que foi dito depois que entrou
 * naquele lado (chat_desde): trocar de time não mostra a conversa antiga do outro.
 */
const store=require("./store"),social=require("./social");
const MAX=200,ATE_MS=30*60*1000;   // depois do fim, dá para conversar por mais 30 minutos
const fail=(m,s=400)=>{const e=new Error(m);e.expose=true;e.status=s;throw e;};
const pvm=()=>require("./partida-valendo");
const canal=(pid,lado)=>lado?`pv:${Number(pid)}:${Number(lado)}`:`pv:${Number(pid)}`;

/* Quem está com a tela da partida aberta agora: o chat pergunta a cada poucos segundos. Só na memória. */
const visto=new Map(),AQUI_MS=9000;
function marca(pid,me,now){const m=visto.get(pid)||new Map();m.set(String(me),now);visto.set(pid,m);if(visto.size>500)for(const [k,v] of visto)if([...v.values()].every(t=>now-t>AQUI_MS))visto.delete(k);}
const vendo=(pid,now=Date.now())=>new Set([...(visto.get(Number(pid))||new Map())].filter(([,t])=>now-t<AQUI_MS).map(([id])=>id));

function acesso(me,pid){
  const pv=pvm(),p=pv.partida(pid);
  if(!p)fail("Partida não encontrada.",404);
  const eu=pv.naSala(p.id,me),assiste=!eu&&pv.espectadores(p.id).some(e=>e.discord_id===String(me));
  if(!eu&&!assiste)fail("O chat é de quem está na partida.",403);
  const fim=p.finalizada_em?Date.parse(p.finalizada_em.replace(" ","T")+"Z"):0;
  return {p,eu,time:eu&&p.por_time>1?eu.lado:0,escreve:Boolean(eu)&&p.status!=="cancelada"&&(!fim||Date.now()-fim<ATE_MS)};
}
function ler(me,pid,apos=0){
  const {p,eu,time,escreve}=acesso(me,pid),now=Date.now();
  marca(p.id,me,now);
  const geral=canal(p.id),de=Math.max(0,Number(apos)||0);
  const lados=new Map(store.all("SELECT discord_id,lado FROM pv_jogadores WHERE partida_id=? ORDER BY id",p.id).map(j=>[j.discord_id,j.lado])),quem=new Map();
  const msgs=store.all(`SELECT id,channel,sender_id,body,kind,created_at FROM chat_messages WHERE (channel=? OR (channel=? AND id>?)) AND id>? ORDER BY id DESC LIMIT 60`,geral,time?canal(p.id,time):geral,time?Number(eu.chat_desde)||0:0,de).reverse()
    .filter(m=>m.kind!=="removed"&&(m.sender_id===String(me)||!social.isBlocked(me,m.sender_id)));
  const nome=id=>{if(!quem.has(id))quem.set(id,social.person(id,p.game_id).name);return quem.get(id);};
  return {escreve,msgs:msgs.map(m=>({id:m.id,meu:m.sender_id===String(me),nome:nome(m.sender_id),lado:lados.get(m.sender_id)||0,time:m.channel!==geral,texto:m.body}))};
}
function mandar(me,pid,texto,soTime=false,now=Date.now()){
  const {p,time,escreve}=acesso(me,pid);
  if(!escreve)fail("O chat desta partida já fechou.",409);
  const t=social.limpaTexto(texto,MAX).replace(/\s+/g," ");
  if(!t)fail("Escreva uma mensagem.");
  const c=canal(p.id,soTime&&time?time:0);
  social.guardSender(me,now);social.checkLinks(t);
  const limpo=social.maskWords(t),ult=store.all("SELECT body FROM chat_messages WHERE channel=? AND sender_id=? AND created_at>? ORDER BY id DESC LIMIT 2",c,String(me),now-60000);
  if(ult.length===2&&ult.every(m=>m.body===limpo))fail("Você já mandou essa mensagem. Espere um pouco antes de repetir.");
  return Number(store.run("INSERT INTO chat_messages(channel,sender_id,body,created_at) VALUES(?,?,?,?)",c,String(me),limpo,now).lastInsertRowid);
}
/** Para a denúncia: só quem participa do canal e, no do time, só mensagem que a pessoa pode ler. */
function canSee(me,channel,msgId=Infinity){
  const m=/^pv:(\d+)(?::(\d+))?$/.exec(channel);if(!m)return false;
  try{const a=acesso(me,Number(m[1]));return !m[2]||(a.time===Number(m[2])&&Number(msgId)>(Number(a.eu.chat_desde)||0));}catch{return false;}
}
module.exports={canal,ler,mandar,canSee,vendo,MAX};
