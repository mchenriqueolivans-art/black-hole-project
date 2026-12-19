"use strict";
/*
 * Central do campeonato por quedas (dono, 2026-12-02): classificação, histórico de cada queda,
 * kills de cada jogador, times inscritos e guildas. Só conta queda HOMOLOGADA (official_rounds):
 * o que a organização ainda está lançando não aparece pela metade para os jogadores.
 */
const store=require("./store");

const num=v=>Number(v)||0;

function build(tid){
  const t=store.tournament(Number(tid));
  if(!t)throw new Error("Campeonato não encontrado.");
  const metas=store.roundsForTournament(t.id);
  const official=new Set(store.all("SELECT round_no FROM official_rounds WHERE tournament_id=?",t.id).map(r=>num(r.round_no)));

  const regs=store.all(`SELECT r.id,r.team_name,r.captain_name,r.captain_discord_id,r.created_at,
      g.id guild_id,g.name guild_name,g.tag guild_tag,g.logo_url guild_logo_url
    FROM registrations r LEFT JOIN esports_guilds g ON g.id=r.esports_guild_id
    WHERE r.tournament_id=? AND r.status='confirmed' ORDER BY r.created_at,r.id`,t.id);
  const players=store.all(`SELECT p.id,p.registration_id,p.game_name,p.role,p.discord_id
    FROM players p JOIN registrations r ON r.id=p.registration_id
    WHERE r.tournament_id=? AND r.status='confirmed' ORDER BY p.id`,t.id);
  const matches=store.all(`SELECT m.id,m.registration_id,m.round_no,m.placement,m.kills,m.deaths,m.bonus,m.score,m.stats_source
    FROM matches m JOIN registrations r ON r.id=m.registration_id
    WHERE m.tournament_id=? AND r.status='confirmed'`,t.id).filter(m=>official.has(num(m.round_no)));
  const pstats=store.all(`SELECT ps.player_id,ps.kills,ps.deaths,m.round_no
    FROM player_match_stats ps JOIN matches m ON m.id=ps.match_id
    WHERE m.tournament_id=?`,t.id).filter(s=>official.has(num(s.round_no)));

  // Jogadores com kills por queda
  const pRound=new Map();
  for(const s of pstats)pRound.set(s.player_id+":"+s.round_no,{kills:num(s.kills),deaths:num(s.deaths)});
  const roundNos=metas.map(m=>num(m.round_no));
  const playersByReg=new Map();
  const allPlayers=players.map(p=>{
    const byRound={};let kills=0,deaths=0,played=0;
    for(const n of roundNos){const s=pRound.get(p.id+":"+n);if(s){byRound[n]=s;kills+=s.kills;deaths+=s.deaths;played++;}}
    const row={id:p.id,registrationId:p.registration_id,name:p.game_name,role:p.role,discordId:p.discord_id||"",byRound,kills,deaths,played};
    if(!playersByReg.has(p.registration_id))playersByReg.set(p.registration_id,[]);
    playersByReg.get(p.registration_id).push(row);
    return row;
  });

  // Times: soma das quedas homologadas
  const mByReg=new Map();
  for(const m of matches){if(!mByReg.has(m.registration_id))mByReg.set(m.registration_id,{});mByReg.get(m.registration_id)[num(m.round_no)]=m;}
  // Guilda: a da inscrição; se o time veio de uma sala (sem guilda gravada), a guilda do capitão no jogo.
  const social=require("./social");
  const capGuild=id=>{try{const g=social.guildOf(String(id),t.game_id);return g?{id:g.id,name:g.name,tag:g.tag,logo_url:g.logo_url||""}:null;}catch{return null;}};
  const teams=regs.map(r=>{
    const byRound=mByReg.get(r.id)||{};
    const list=Object.values(byRound);
    const points=list.reduce((a,m)=>a+num(m.score),0);
    const kills=list.reduce((a,m)=>a+num(m.kills),0);
    const deaths=list.reduce((a,m)=>a+num(m.deaths),0);
    const wins=list.filter(m=>num(m.placement)===1).length;
    const best=list.length?Math.min(...list.map(m=>num(m.placement))):null;
    const avg=list.length?list.reduce((a,m)=>a+num(m.placement),0)/list.length:null;
    const roster=(playersByReg.get(r.id)||[]).slice().sort((a,b)=>b.kills-a.kills||a.id-b.id);
    return {id:r.id,name:r.team_name,captain:r.captain_name,captainId:r.captain_discord_id,createdAt:r.created_at,
      guild:r.guild_id?{id:r.guild_id,name:r.guild_name,tag:r.guild_tag,logo_url:r.guild_logo_url||""}:capGuild(r.captain_discord_id),forming:false,
      byRound:Object.fromEntries(Object.entries(byRound).map(([k,m])=>[k,{placement:num(m.placement),kills:num(m.kills),deaths:num(m.deaths),bonus:num(m.bonus),points:num(m.score)}])),
      points,kills,deaths,wins,best,avg,played:list.length,players:roster};
  });
  // Desempate (rodada de testes, 19 Dez 2026): pontos, vitórias, abates, melhor colocação na ÚLTIMA queda
  // jogada, menos mortes. Nunca a ordem de inscrição.
  const ultima=Math.max(0,...teams.flatMap(tm=>Object.keys(tm.byRound).map(Number)));
  const naUltima=tm=>(tm.byRound[ultima]&&tm.byRound[ultima].placement)||9999;
  teams.sort((a,b)=>b.points-a.points||b.wins-a.wins||b.kills-a.kills||naUltima(a)-naUltima(b)||a.deaths-b.deaths||a.id-b.id);
  teams.forEach((tm,i)=>{tm.rank=i+1;});
  const teamById=new Map(teams.map(tm=>[tm.id,tm]));

  // Times ainda montando na sala (dono, 2026-12-02): aparecem como inscritos, com 0 ponto, até confirmar.
  const size=Math.max(1,num(t.players_per_team)||4);
  const forming=store.all("SELECT id,name,captain_id,created_at FROM squad_rooms WHERE tournament_id=? AND status='open' ORDER BY id",t.id).map(room=>{
    const mem=store.all("SELECT discord_id,reserve FROM squad_members WHERE room_id=? ORDER BY reserve,slot",room.id);
    const players=mem.map((m,i)=>({id:-(room.id*100+i),registrationId:null,name:social.displayName(m.discord_id,t.game_id),role:num(m.reserve)?"reserva":"jogador",discordId:String(m.discord_id),byRound:{},kills:0,deaths:0,played:0}));
    return {id:-room.id,name:room.name,captain:social.displayName(room.captain_id,t.game_id),captainId:room.captain_id,createdAt:room.created_at,
      guild:capGuild(room.captain_id),forming:true,filled:mem.filter(m=>!num(m.reserve)).length,size,
      byRound:{},points:0,kills:0,deaths:0,wins:0,best:null,avg:null,played:0,players};
  });
  forming.forEach((tm,i)=>{tm.rank=teams.length+i+1;teams.push(tm);});

  // Quedas: resultado de cada uma + MVP
  const rounds=metas.map(meta=>{
    const n=num(meta.round_no),done=official.has(n);
    const rows=done?teams.filter(tm=>tm.byRound[n]).map(tm=>({team:tm,...tm.byRound[n],
      players:tm.players.map(p=>({id:p.id,name:p.name,discordId:p.discordId,kills:p.byRound[n]?p.byRound[n].kills:null,deaths:p.byRound[n]?p.byRound[n].deaths:null}))
        .sort((a,b)=>num(b.kills)-num(a.kills))})):[];
    rows.sort((a,b)=>b.points-a.points||a.placement-b.placement||b.kills-a.kills||a.team.id-b.team.id);
    let mvp=null;
    if(done)for(const p of allPlayers){const s=p.byRound[n];if(s&&s.kills>0&&(!mvp||s.kills>mvp.kills))mvp={name:p.name,team:(teamById.get(p.registrationId)||{}).name||"",kills:s.kills};}
    const booyah=rows.find(r=>r.placement===1)||null;
    return {no:n,label:meta.label||`Queda ${n}`,map:meta.map_name||"Livre",status:done?"done":meta.status==="live"?"live":"scheduled",
      rows,mvp,booyah:booyah?booyah.team.name:"",kills:rows.reduce((a,r)=>a+r.kills,0)};
  });

  // Guildas: soma dos times de cada guilda
  const gmap=new Map();
  for(const tm of teams){
    if(tm.forming&&!tm.guild)continue;
    const key=tm.guild?"g"+tm.guild.id:"none";
    if(!gmap.has(key))gmap.set(key,{guild:tm.guild,teams:[],points:0,kills:0,wins:0,best:null,bestRank:null});
    const g=gmap.get(key);
    g.teams.push(tm);g.points+=tm.points;g.kills+=tm.kills;g.wins+=tm.wins;
    if(tm.best!=null&&(g.best==null||tm.best<g.best))g.best=tm.best;
    if(g.bestRank==null||tm.rank<g.bestRank)g.bestRank=tm.rank;
  }
  const guilds=[...gmap.values()].sort((a,b)=>b.points-a.points||b.wins-a.wins||b.kills-a.kills||a.bestRank-b.bestRank);
  guilds.forEach((g,i)=>{g.rank=i+1;});

  const killers=allPlayers.filter(p=>p.played>0).map(p=>({...p,team:(teamById.get(p.registrationId)||{}).name||""}))
    // MVP empatado (rodada de testes, 19 Dez 2026): menos mortes, depois o time mais bem colocado, depois mais
    // abates na última queda. O nome só decide se tudo isso empatar.
    .sort((a,b)=>b.kills-a.kills||a.deaths-b.deaths
      ||((teamById.get(a.registrationId)||{}).rank||9999)-((teamById.get(b.registrationId)||{}).rank||9999)
      ||(((b.byRound||{})[ultima]||{}).kills||0)-(((a.byRound||{})[ultima]||{}).kills||0)
      ||String(a.name).localeCompare(String(b.name)));

  const done=rounds.filter(r=>r.status==="done").length;
  return {t,rounds,teams,guilds,killers,
    summary:{teams:teams.length,confirmed:teams.filter(tm=>!tm.forming).length,forming:forming.length,roundsDone:done,roundsTotal:rounds.length,kills:teams.reduce((a,tm)=>a+tm.kills,0),
      leader:done&&teams[0]?teams[0]:null,topKiller:killers[0]&&killers[0].kills>0?killers[0]:null}};
}
module.exports={build};
