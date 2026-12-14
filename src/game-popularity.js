"use strict";
/*
 * Jogos mais jogados primeiro (dono, 2026-12-01): a vitrine /jogos mostra na frente o jogo com
 * mais gente jogando. A ordem é recalculada uma vez por dia, na virada da meia-noite de Brasília
 * (America/Sao_Paulo); durante o dia ela não muda.
 *
 * "Jogando" = pessoas diferentes que, nos últimos 30 dias, entraram numa sala de time de um
 * campeonato do jogo, mais os membros das guildas do jogo. Empate: mais campeonatos abertos,
 * depois a ordem padrão de src/games.js.
 */
const store=require("./store");
const {GAMES}=require("./games");

// Formatador criado uma vez só (criar um a cada chamada custava ~0,14 ms; auditoria, 14 Dez 2026).
const DAY_FMT=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"});
const dayKey=(now=new Date())=>DAY_FMT.format(now);

function safeCount(sql,...args){try{return Number(store.row(sql,...args)?.n||0);}catch{return 0;}}

function playersOf(gameId){
  return safeCount(`SELECT COUNT(*) n FROM (
      SELECT m.discord_id FROM squad_members m JOIN squad_rooms r ON r.id=m.room_id JOIN tournaments t ON t.id=r.tournament_id
        WHERE t.game_id=? AND m.joined_at>=datetime('now','-30 days')
      UNION
      SELECT gm.discord_id FROM esports_guild_members gm JOIN esports_guilds g ON g.id=gm.guild_id WHERE g.game_id=?)`,gameId,gameId);
}
function openOf(gameId){return safeCount("SELECT COUNT(*) n FROM tournaments WHERE game_id=? AND status='open'",gameId);}

let cache={day:"",order:null};
/** Jogos do mais jogado para o menos jogado (cálculo do dia em Brasília). */
function ranked(now=new Date()){
  const day=dayKey(now);
  if(cache.day!==day||!cache.order){
    const base=GAMES.map((g,i)=>({g,i,players:playersOf(g.id),open:openOf(g.id)}));
    base.sort((a,b)=>b.players-a.players||b.open-a.open||a.i-b.i);
    cache={day,order:base.map(x=>x.g)};
  }
  return cache.order;
}
/** Jogo destacado da vitrine: fica SEMPRE na carta da frente (dono, 2026-12-02). */
const FEATURED="superhero";
/**
 * Ordem da vitrine em arco: ela abre com a SEGUNDA carta de frente (uma carta de cada lado).
 * O SuperHero fica sempre na posição 1 (frente); os outros seguem do mais jogado para o menos:
 * o 1º mais jogado à esquerda (0), o 2º à direita (2) e o resto depois.
 */
function showcaseOrder(now=new Date()){
  const all=ranked(now);
  const pin=all.find(g=>g.id===FEATURED);
  const r=pin?all.filter(g=>g!==pin):all.slice();
  if(!pin)return r.length<2?r:[r[1],r[0],...r.slice(2)];
  if(!r.length)return [pin];
  return [r[0],pin,...r.slice(1)];
}
const _reset=()=>{cache={day:"",order:null};};
module.exports={ranked,showcaseOrder,dayKey,_reset};
