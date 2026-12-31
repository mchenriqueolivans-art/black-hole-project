"use strict";
// Pedir jogador emprestado e Alugar membro (dono, 15 Dez 2026).
// Alugar: quem pede oferece um valor do saldo da carteira. O valor fica reservado enquanto a guilda não responde;
// recusado, cancelado ou vencido (7 dias) volta sozinho. Aceito: sai do saldo e entra 88% no do jogador, 10% no do
// líder da guilda e 2% fica com a BLACK HOLE (dono, 15 Dez); recebido tem a mesma carência das doações para sacar.
// Quem pede: logado, fora da guilda do jogador e dentro de alguma guilda. Escolhe para qual time (da guilda dele),
// por quantas horas ou dias e escreve uma mensagem. A guilda do jogador vê o pedido em Notificação; o líder ou um
// sublíder aceita ou recusa. Aceitar só registra a combinação: ninguém muda de guilda nem de time sozinho.
const store=require("./store");
const community=require("./community");
const gt=require("./guild-teams");

const MAX_PENDING=5;          // pedidos esperando resposta, por pessoa
const MAX_HOURS=72,MAX_DAYS=30;
const MIN_RENT_CENTS=500,MAX_RENT_CENTS=100000; // R$ 5 a R$ 1.000 por aluguel
const PLAYER_PCT=88,LEADER_PCT=10,PLATFORM_PCT=2; // jogador 88%, líder 10%, BLACK HOLE 2% (dono, 15 Dez)
const PLATFORM_ID="blackhole";                 // recebedor da parte da BLACK HOLE (não é conta de jogador)
const EXPIRE_MS=7*86400000;                    // pedido sem resposta vence em 7 dias
// Arredondamento: jogador e líder para baixo; os centavos que sobram ficam na parte da BLACK HOLE.
const split=price=>{const player=Math.floor(price*PLAYER_PCT/100),leader=Math.floor(price*LEADER_PCT/100);return {player,leader,platform:price-player-leader};};
const money=c=>require("./referrals").money(c);

/** Vence pedidos sem resposta há 7 dias (o valor reservado de um aluguel volta para o saldo). */
function settle(){store.run("UPDATE guild_loan_requests SET status='expired',decided_at=? WHERE status='pending' AND created_at<?",Date.now(),Date.now()-EXPIRE_MS);}

/** Parte do aluguel no saldo de uma conta (lida por referrals.balance). */
function walletTotals(discordId,holdArg){
  settle();
  const id=String(discordId);
  const sum=(sql,...a)=>Number(store.row(sql,...a).v);
  return {
    out:sum("SELECT COALESCE(SUM(amount_cents),0) v FROM guild_rent_payments WHERE from_id=? AND status='approved'",id),
    in:sum("SELECT COALESCE(SUM(amount_cents),0) v FROM guild_rent_payments WHERE to_id=? AND status='approved'",id),
    held:sum("SELECT COALESCE(SUM(amount_cents),0) v FROM guild_rent_payments WHERE to_id=? AND status='approved' AND created_at>datetime('now',?)",id,holdArg),
    reserved:sum("SELECT COALESCE(SUM(price_cents),0) v FROM guild_loan_requests WHERE requester_id=? AND kind='rent' AND status='pending'",id)
  };
}
function fail(message,status=400){const e=new Error(message);e.statusCode=status;throw e;}
const clean=(v,max)=>String(v||"").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g,"").trim().slice(0,max);

/** Times que quem pede pode escolher: os das guildas em que ele está (de todas, não só a do jogo). */
function requesterTeams(userId){
  const out=[];
  for(const g of community.guildsFor(String(userId)))
    for(const t of gt.teams(g.id))out.push({id:t.id,name:t.name,guildId:g.id,guildName:g.name,tag:g.tag});
  return out;
}

function request(requesterId,guildId,playerId,{teamId,duration,unit,message,kind="loan",price,senha}={}){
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
  kind=kind==="rent"?"rent":"loan";
  let priceCents=0;
  if(kind==="rent"){
    priceCents=typeof price==="number"?price:require("./wallet").cents(price);
    if(!Number.isSafeInteger(priceCents)||priceCents<MIN_RENT_CENTS)fail(`O aluguel mínimo é ${money(MIN_RENT_CENTS)}.`);
    if(priceCents>MAX_RENT_CENTS)fail(`O aluguel máximo é ${money(MAX_RENT_CENTS)}.`);
    require("./senha-saque").exigir(requesterId,senha);    // alugar tira do saldo: mesma senha do saque
  }
  return store.tx(()=>{
    if(kind==="rent"){
      require("./situacoes").exigeSaqueLivre(requesterId);   // saldo pausado não sai por aluguel (29 Dez 2026)
      // Como na doação: valor recebido ainda na carência não paga aluguel (o estorno não seguiria a corrente).
      const heldIn=require("./referrals").heldIncoming(requesterId);
      if(require("./referrals").balance(requesterId).available-heldIn<priceCents)
        fail(`Saldo insuficiente para oferecer ${money(priceCents)}. Deposite pela carteira e tente de novo.`);
    }
    if(store.row("SELECT 1 x FROM guild_loan_requests WHERE guild_id=? AND player_id=? AND requester_id=? AND status='pending'",g.id,playerId,requesterId))
      fail("Você já pediu este jogador. Espere a resposta da guilda.");
    if(store.row("SELECT COUNT(*) n FROM guild_loan_requests WHERE requester_id=? AND status='pending'",requesterId).n>=MAX_PENDING)
      fail(`Você já tem ${MAX_PENDING} pedidos esperando resposta.`);
    const r=store.run(`INSERT INTO guild_loan_requests(guild_id,player_id,requester_id,requester_guild_id,team_id,team_label,duration,unit,message,kind,price_cents,created_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,g.id,playerId,requesterId,team?team.guildId:mine[0].id,team?team.id:null,team?team.name:"",duration,unit,message,kind,priceCents,Date.now());
    store.audit(kind==="rent"?"guild.rent.request":"guild.loan.request",g.id,requesterId,JSON.stringify({player:playerId,price_cents:priceCents}));
    return {id:Number(r.lastInsertRowid)};
  });
}

/** Pedidos de uma guilda (para os membros dela), mais novos primeiro. Pedidos respondidos somem depois de 30 dias. */
function forGuild(guildId,viewerId){
  settle();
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
  settle();
  const g=community.guild(Number(guildId));
  if(!g)fail("Guilda inexistente.",404);
  if(!gt.canManage(g,String(userId)))fail("Só o líder e os sublíderes respondem pedidos de empréstimo.",403);
  const r=store.row("SELECT * FROM guild_loan_requests WHERE id=? AND guild_id=?",Number(loanId),g.id);
  if(!r)fail("Pedido não encontrado.",404);
  if(r.status!=="pending")fail(r.status==="expired"?"Este pedido venceu (7 dias sem resposta).":"Este pedido já foi respondido.");
  return store.tx(()=>{
    // Só muda se ainda estiver esperando (dois cliques ao mesmo tempo não pagam duas vezes).
    const changed=store.run("UPDATE guild_loan_requests SET status=?,decided_by=?,decided_at=? WHERE id=? AND status='pending'",accept?"accepted":"declined",String(userId),Date.now(),r.id).changes;
    if(!changed)fail("Este pedido já foi respondido.");
    if(accept&&r.kind==="rent"){
      if(!community.member(g.id,r.player_id))fail("Este jogador não está mais na guilda.");
      if(require("./situacoes").emSituacao(r.requester_id))fail("O saldo de quem pediu está pausado agora. Tente mais tarde.");
      const s=split(Number(r.price_cents));
      // O valor estava reservado; ao virar 'accepted' sai da reserva e passa a sair do saldo pelas linhas abaixo.
      store.run("INSERT INTO guild_rent_payments(loan_id,from_id,to_id,role,amount_cents) VALUES(?,?,?,?,?)",r.id,r.requester_id,r.player_id,"player",s.player);
      store.run("INSERT INTO guild_rent_payments(loan_id,from_id,to_id,role,amount_cents) VALUES(?,?,?,?,?)",r.id,r.requester_id,String(g.owner_discord_id),"leader",s.leader);
      if(s.platform>0)store.run("INSERT INTO guild_rent_payments(loan_id,from_id,to_id,role,amount_cents) VALUES(?,?,?,?,?)",r.id,r.requester_id,PLATFORM_ID,"platform",s.platform);
      store.audit("guild.rent.paid",r.id,r.requester_id,JSON.stringify({player:r.player_id,leader:g.owner_discord_id,...s}));
    }
    store.audit((r.kind==="rent"?"guild.rent.":"guild.loan.")+(accept?"accept":"decline"),g.id,String(userId),r.requester_id);
    return {status:accept?"accepted":"declined"};
  });
}

/** Quem pediu desiste enquanto a guilda não respondeu (o valor reservado volta). */
function cancel(requesterId,loanId){
  const ok=store.run("UPDATE guild_loan_requests SET status='cancelled',decided_by=?,decided_at=? WHERE id=? AND requester_id=? AND status='pending'",String(requesterId),Date.now(),Number(loanId),String(requesterId)).changes;
  if(!ok)fail("Este pedido não está mais esperando resposta.");
  store.audit("guild.loan.cancel",Number(loanId),String(requesterId),"");
  return {status:"cancelled"};
}
/** Pedidos de quem está logado para esta guilda (para mostrar e cancelar). */
function mineFor(guildId,requesterId){if(!requesterId)return [];settle();return store.all("SELECT * FROM guild_loan_requests WHERE guild_id=? AND requester_id=? ORDER BY id DESC LIMIT 10",Number(guildId),String(requesterId));}

/**
 * Estorno de um depósito (wallet.revokeSpentDeposit): primeiro cancela aluguéis esperando resposta; depois desfaz
 * os aceitos depois do depósito, do mais novo para o mais antigo, até enough() dizer que o saldo voltou a 0.
 */
function reverseForChargeback(dep,enough=()=>false){
  const out=[];const from=String(dep.discord_id);const referrals=require("./referrals");
  for(const r of store.all("SELECT id FROM guild_loan_requests WHERE requester_id=? AND kind='rent' AND status='pending' ORDER BY id DESC",from)){
    if(enough())return out;
    store.run("UPDATE guild_loan_requests SET status='cancelled',decided_by='sistema:estorno',decided_at=? WHERE id=? AND status='pending'",Date.now(),r.id);
    out.push(r.id);
  }
  const done=store.all("SELECT DISTINCT loan_id FROM guild_rent_payments WHERE from_id=? AND status='approved' AND created_at>=COALESCE(?,created_at) ORDER BY loan_id DESC",from,dep.approved_at||null);
  for(const {loan_id} of done){
    if(enough())break;
    const pays=store.all("SELECT * FROM guild_rent_payments WHERE loan_id=? AND status='approved'",loan_id);
    store.run("UPDATE guild_rent_payments SET status='reversed',reversed_at=CURRENT_TIMESTAMP WHERE loan_id=? AND status='approved'",loan_id);
    for(const p of pays)if(referrals.balance(p.to_id).available<0)referrals.rejectOpenWithdrawals(p.to_id,"sistema:estorno","aluguel #"+loan_id+" estornado");
    store.audit("guild.rent.reversed",loan_id,from,JSON.stringify({deposit:dep.id}));
    out.push(loan_id);
  }
  return out;
}

module.exports={request,forGuild,pendingCount,decide,cancel,mineFor,requesterTeams,walletTotals,settle,split,reverseForChargeback,MAX_HOURS,MAX_DAYS,MIN_RENT_CENTS,MAX_RENT_CENTS,PLAYER_PCT,LEADER_PCT,PLATFORM_PCT,PLATFORM_ID};
