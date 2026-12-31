"use strict";
/*
 * Jogados recentes da tela de início (dono, 30 Dez 2026). O site só sabe o que a pessoa jogou pela BLACK HOLE: partidas
 * valendo que chegaram a começar e campeonatos com inscrição confirmada que já começaram. Só leitura, uma consulta por jogo.
 */
const store=require("./store");
const {GAMES}=require("./games");
const ms=v=>{const t=Date.parse(/Z|[+-]\d\d:?\d\d$/.test(String(v))?v:String(v).replace(" ","T")+"Z");return Number.isFinite(t)?t:0;};

/** [{id,em}] do mais novo para o mais antigo; só jogos que ainda estão no site. */
function recentes(userId,now=Date.now()){
  if(!userId)return [];
  const id=String(userId),ultimo=new Map(),anota=r=>{const t=ms(r.em);if(t&&t<=now&&t>(ultimo.get(r.g)||0))ultimo.set(r.g,t);};
  store.all(`SELECT p.game_id g,MAX(COALESCE(p.liberada_em,p.finalizada_em)) em FROM pv_jogadores j JOIN pv_partidas p ON p.id=j.partida_id
    WHERE j.discord_id=? AND p.status!='cancelada' AND j.saiu_em IS NULL AND j.devolvido_em IS NULL AND COALESCE(p.liberada_em,p.finalizada_em) IS NOT NULL GROUP BY p.game_id`,id).forEach(anota);
  store.all(`SELECT t.game_id g,t.starts_at em FROM registrations r JOIN tournaments t ON t.id=r.tournament_id LEFT JOIN players p ON p.registration_id=r.id AND p.discord_id=?
    WHERE r.status='confirmed' AND t.status!='cancelled' AND (r.captain_discord_id=? OR p.id IS NOT NULL)`,id,id).forEach(anota);
  return GAMES.filter(g=>ultimo.has(g.id)).map(g=>({id:g.id,em:ultimo.get(g.id)})).sort((a,b)=>b.em-a.em);
}

const DIA=864e5,dia=t=>Math.floor((t-3*36e5)/DIA);   // dia no horário de Brasília
/** "hoje", "ontem", "há 3 dias", "semana passada", "há 3 semanas", "há 2 meses". */
function quando(em,now=Date.now()){
  const n=Math.max(0,dia(now)-dia(em));
  if(n===0)return "hoje";if(n===1)return "ontem";if(n<7)return `há ${n} dias`;if(n<14)return "semana passada";
  if(n<60)return `há ${Math.floor(n/7)} semanas`;
  return n<365?`há ${Math.floor(n/30)} meses`:"há mais de um ano";
}
module.exports={recentes,quando};
