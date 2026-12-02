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

const dayKey=(now=new Date())=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"}).format(now);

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
/**
 * Ordem da vitrine em arco: ela abre com a SEGUNDA carta de frente (uma carta de cada lado).
 * Então o 1º mais jogado vai para a posição 1 (frente), o 2º para a 0 (esquerda), o 3º para a
 * 2 (direita) e o resto segue depois.
 */
function showcaseOrder(now=new Date()){
  const r=ranked(now);
  if(r.length<2)return r.slice();
  return [r[1],r[0],...r.slice(2)];
}
const _reset=()=>{cache={day:"",order:null};};
module.exports={ranked,showcaseOrder,dayKey,_reset};
