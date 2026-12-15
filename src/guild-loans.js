"use strict";
// Pedir jogador emprestado (dono, 15 Dez 2026).
// Quem pede: logado, fora da guilda do jogador e dentro de alguma guilda. Escolhe para qual time (da guilda dele),
// por quantas horas ou dias e escreve uma mensagem. A guilda do jogador vê o pedido em Notificação; o líder ou um
// sublíder aceita ou recusa. Aceitar só registra a combinação: ninguém muda de guilda nem de time sozinho.
const store=require("./store");
const community=require("./community");
const gt=require("./guild-teams");

const MAX_PENDING=5;          // pedidos esperando resposta, por pessoa
const MAX_HOURS=72,MAX_DAYS=30;
function fail(message,status=400){const e=new Error(message);e.statusCode=status;throw e;}
const clean=(v,max)=>String(v||"").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g,"").trim().slice(0,max);

/** Times que quem pede pode escolher: os das guildas em que ele está (de todas, não só a do jogo). */
function requesterTeams(userId){
  const out=[];
  for(const g of community.guildsFor(String(userId)))
    for(const t of gt.teams(g.id))out.push({id:t.id,name:t.name,guildId:g.id,guildName:g.name,tag:g.tag});
  return out;
}

function request(requesterId,guildId,playerId,{teamId,duration,unit,message}={}){
  requesterId=String(requesterId||"");playerId=String(playerId||"");
  const g=community.guild(Number(guildId));
  if(!g)fail("Guilda inexistente.",404);
  if(!community.member(g.id,playerId))fail("Este jogador não está nesta guilda.");
  if(community.member(g.id,requesterId))fail("Você é desta guilda: combine direto com o líder.");
  if(playerId===requesterId)fail("Você não pode pedir você mesmo.");
  const mine=community.guildsFor(requesterId);
  if(!mine.length)fail("Para pedir um jogador emprestado, você precisa estar numa guilda.");
  unit=unit==="d"?"d":unit==="h"?"h":fail("Escolha horas ou dias.");
  duration=Number.parseInt(String(duration||""),10);
  const max=unit==="h"?MAX_HOURS:MAX_DAYS;
  if(!Number.isInteger(duration)||duration<1||duration>max)fail(unit==="h"?`Escolha de 1 a ${MAX_HOURS} horas.`:`Escolha de 1 a ${MAX_DAYS} dias.`);
  let team=null;
  if(teamId!==undefined&&teamId!==null&&String(teamId)!==""){
    team=requesterTeams(requesterId).find(t=>t.id===Number(teamId));
    if(!team)fail("Escolha um time da sua guilda.");
  }
  message=clean(message,300);
  if(!team&&message.length<5)fail("Sem time escolhido, conte na mensagem para onde você quer o jogador.");
  return store.tx(()=>{
    if(store.row("SELECT 1 x FROM guild_loan_requests WHERE guild_id=? AND player_id=? AND requester_id=? AND status='pending'",g.id,playerId,requesterId))
      fail("Você já pediu este jogador. Espere a resposta da guilda.");
    if(store.row("SELECT COUNT(*) n FROM guild_loan_requests WHERE requester_id=? AND status='pending'",requesterId).n>=MAX_PENDING)
      fail(`Você já tem ${MAX_PENDING} pedidos esperando resposta.`);
    const r=store.run(`INSERT INTO guild_loan_requests(guild_id,player_id,requester_id,requester_guild_id,team_id,team_label,duration,unit,message,created_at)
      VALUES(?,?,?,?,?,?,?,?,?,?)`,g.id,playerId,requesterId,team?team.guildId:mine[0].id,team?team.id:null,team?team.name:"",duration,unit,message,Date.now());
    store.audit("guild.loan.request",g.id,requesterId,playerId);
    return {id:Number(r.lastInsertRowid)};
  });
}

/** Pedidos de uma guilda (para os membros dela), mais novos primeiro. Pedidos respondidos somem depois de 30 dias. */
function forGuild(guildId,viewerId){
  if(!viewerId||!community.member(Number(guildId),String(viewerId)))return [];
  const since=Date.now()-30*86400000;
  return store.all(`SELECT l.*,ra.display_name requester_name,ra.username requester_user,ra.avatar_hash requester_avatar,
      pa.display_name player_name,pa.username player_user,rg.name requester_guild,rg.tag requester_tag
    FROM guild_loan_requests l
    LEFT JOIN user_accounts ra ON ra.discord_id=l.requester_id
    LEFT JOIN user_accounts pa ON pa.discord_id=l.player_id
    LEFT JOIN esports_guilds rg ON rg.id=l.requester_guild_id
    WHERE l.guild_id=? AND (l.status='pending' OR l.created_at>?) ORDER BY (l.status='pending') DESC,l.id DESC LIMIT 50`,Number(guildId),since);
}
const pendingCount=(guildId,viewerId)=>forGuild(guildId,viewerId).filter(r=>r.status==="pending").length;

function decide(guildId,userId,loanId,accept){
  const g=community.guild(Number(guildId));
  if(!g)fail("Guilda inexistente.",404);
  if(!gt.canManage(g,String(userId)))fail("Só o líder e os sublíderes respondem pedidos de empréstimo.",403);
  const r=store.row("SELECT * FROM guild_loan_requests WHERE id=? AND guild_id=?",Number(loanId),g.id);
  if(!r)fail("Pedido não encontrado.",404);
  if(r.status!=="pending")fail("Este pedido já foi respondido.");
  store.run("UPDATE guild_loan_requests SET status=?,decided_by=?,decided_at=? WHERE id=?",accept?"accepted":"declined",String(userId),Date.now(),r.id);
  store.audit("guild.loan."+(accept?"accept":"decline"),g.id,String(userId),r.requester_id);
  return {status:accept?"accepted":"declined"};
}

module.exports={request,forGuild,pendingCount,decide,requesterTeams,MAX_HOURS,MAX_DAYS};
