"use strict";
/*
 * Amigos por jogo, bloqueios, presença e chat (dono, 2026-12-01).
 *
 * - Amizade é SEPARADA POR JOGO: ser amigo no Free Fire não aparece no VALORANT.
 *   Pedido por nick do jogo, ID do jogo ou ID do Discord; o outro aceita.
 * - Chat: conversa entre amigos (dentro do jogo) e o canal da guilda daquele jogo.
 * - Bloqueio vale para tudo: quem foi bloqueado não chama para sala, não pede amizade
 *   e não manda mensagem. Ele não fica sabendo.
 * - Presença: guardada só na memória do servidor ("visto há menos de 60 s" = online).
 */
const store=require("./store");
const games=require("./games");
const community=require("./community");

const ID=/^\d{16,22}$/;
const ONLINE_MS=60*1000;
const MAX_BODY=500;
const seen=new Map();
const pair=(a,b)=>String(a)<String(b)?[String(a),String(b)]:[String(b),String(a)];
const fail=message=>{const error=new Error(message);error.expose=true;throw error;};

function requireGameId(gameId){
  const game=games.findGame(gameId);
  if(!game)fail("Jogo inválido.");
  return game.id;
}
function touch(discordId,now=Date.now()){if(ID.test(String(discordId)))seen.set(String(discordId),now);}
function isOnline(discordId,now=Date.now()){const t=seen.get(String(discordId));return Boolean(t&&now-t<ONLINE_MS);}

function displayName(discordId,gameId){
  const p=gameId?store.row("SELECT nickname FROM player_profiles WHERE discord_id=? AND game_id=?",String(discordId),gameId):null;
  if(p&&p.nickname)return p.nickname;
  const a=community.account(discordId);
  return a?(a.display_name||a.username||"Jogador"):"Jogador";
}
function person(discordId,gameId){
  const a=community.account(discordId)||{discord_id:String(discordId)};
  return {id:String(discordId),name:displayName(discordId,gameId),avatar:community.avatarUrl(a),online:isOnline(discordId)};
}

// ---- bloqueios ------------------------------------------------------------
function isBlocked(a,b){
  return Boolean(store.row("SELECT 1 FROM user_blocks WHERE (blocker_id=? AND blocked_id=?) OR (blocker_id=? AND blocked_id=?)",String(a),String(b),String(b),String(a)));
}
function block(me,other){
  if(!ID.test(String(other))||String(other)===String(me))fail("Jogador inválido.");
  store.tx(()=>{
    store.run("INSERT OR IGNORE INTO user_blocks(blocker_id,blocked_id) VALUES(?,?)",String(me),String(other));
    // Bloquear desfaz a amizade em todos os jogos e recusa os convites de sala pendentes entre os dois.
    const [low,high]=pair(me,other);
    store.run("DELETE FROM friendships WHERE low_id=? AND high_id=?",low,high);
    store.run("UPDATE squad_invites SET status='blocked' WHERE status='pending' AND ((from_id=? AND to_id=?) OR (from_id=? AND to_id=?))",String(other),String(me),String(me),String(other));
  });
  return true;
}
function unblock(me,other){store.run("DELETE FROM user_blocks WHERE blocker_id=? AND blocked_id=?",String(me),String(other));return true;}
function blockedList(me){return store.all("SELECT blocked_id FROM user_blocks WHERE blocker_id=? ORDER BY created_at DESC",String(me)).map(r=>person(r.blocked_id,null));}

// ---- amizades (por jogo) -------------------------------------------------
function friendship(gameId,a,b){
  const [low,high]=pair(a,b);
  return store.row("SELECT * FROM friendships WHERE game_id=? AND low_id=? AND high_id=?",gameId,low,high)||null;
}
function areFriends(gameId,a,b){const f=friendship(gameId,a,b);return Boolean(f&&f.status==="accepted");}

/** Acha um jogador pelo que a pessoa digitou: nick ou ID no jogo, ou o ID do Discord. */
function findPlayer(gameId,query){
  const q=String(query||"").trim().slice(0,40);
  if(q.length<2)fail("Digite o nick ou o ID do jogador.");
  if(ID.test(q)&&community.account(q))return q;
  const exact=store.row("SELECT discord_id FROM player_profiles WHERE game_id=? AND (nickname=? COLLATE NOCASE OR ingame_id=?) LIMIT 1",gameId,q,q);
  if(exact)return exact.discord_id;
  return null;
}
function searchPlayers(me,gameId,query){
  gameId=requireGameId(gameId);
  const q=String(query||"").trim().slice(0,40);
  if(q.length<2)return [];
  const like="%"+q.replace(/[\\%_]/g,ch=>"\\"+ch)+"%";
  const rows=store.all(`SELECT discord_id FROM player_profiles WHERE game_id=? AND discord_id<>? AND (nickname LIKE ? ESCAPE '\\' OR ingame_id=?)
    ORDER BY nickname COLLATE NOCASE LIMIT 8`,gameId,String(me),like,q);
  if(ID.test(q)&&q!==String(me)&&community.account(q)&&!rows.some(r=>r.discord_id===q))rows.unshift({discord_id:q});
  return rows.filter(r=>!isBlocked(me,r.discord_id)).map(r=>{
    const f=friendship(gameId,me,r.discord_id);
    return {...person(r.discord_id,gameId),relation:!f?"none":f.status==="accepted"?"friend":f.requested_by===String(me)?"sent":"received"};
  });
}
function requestFriend(me,gameId,target){
  gameId=requireGameId(gameId);
  const other=ID.test(String(target))?String(target):findPlayer(gameId,target);
  if(!other||!community.account(other))fail("Jogador não encontrado neste jogo.");
  if(other===String(me))fail("Você não pode adicionar a si mesmo.");
  if(isBlocked(me,other))fail("Não foi possível enviar o pedido para este jogador.");
  const f=friendship(gameId,me,other);
  if(f&&f.status==="accepted")return {status:"friend",friend:person(other,gameId)};
  const [low,high]=pair(me,other);
  if(f&&f.requested_by!==String(me)){
    // O outro já tinha pedido: aceitar na hora.
    store.run("UPDATE friendships SET status='accepted',accepted_at=CURRENT_TIMESTAMP WHERE game_id=? AND low_id=? AND high_id=?",gameId,low,high);
    return {status:"friend",friend:person(other,gameId)};
  }
  const pending=store.row("SELECT COUNT(*) n FROM friendships WHERE requested_by=? AND status='pending'",String(me)).n;
  if(!f&&pending>=50)fail("Você tem muitos pedidos de amizade esperando resposta.");
  store.run("INSERT OR IGNORE INTO friendships(game_id,low_id,high_id,requested_by) VALUES(?,?,?,?)",gameId,low,high,String(me));
  return {status:"sent",friend:person(other,gameId)};
}
function answerFriend(me,gameId,other,accept){
  gameId=requireGameId(gameId);
  const f=friendship(gameId,me,other);
  if(!f||f.status!=="pending"||f.requested_by===String(me))fail("Pedido de amizade não encontrado.");
  const [low,high]=pair(me,other);
  if(accept)store.run("UPDATE friendships SET status='accepted',accepted_at=CURRENT_TIMESTAMP WHERE game_id=? AND low_id=? AND high_id=?",gameId,low,high);
  else store.run("DELETE FROM friendships WHERE game_id=? AND low_id=? AND high_id=?",gameId,low,high);
  return {status:accept?"friend":"none"};
}
function removeFriend(me,gameId,other){
  gameId=requireGameId(gameId);
  const [low,high]=pair(me,other);
  store.run("DELETE FROM friendships WHERE game_id=? AND low_id=? AND high_id=?",gameId,low,high);
  return true;
}
function friends(me,gameId){
  gameId=requireGameId(gameId);
  const rows=store.all(`SELECT CASE WHEN low_id=? THEN high_id ELSE low_id END other,status,requested_by
    FROM friendships WHERE game_id=? AND (low_id=? OR high_id=?)`,String(me),gameId,String(me),String(me));
  const list=[],received=[],sent=[];
  for(const r of rows){
    const p=person(r.other,gameId);
    if(r.status==="accepted")list.push({...p,unread:unread(me,dmChannel(gameId,me,r.other))});
    else if(r.requested_by===String(me))sent.push(p);
    else received.push(p);
  }
  list.sort((a,b)=>Number(b.online)-Number(a.online)||a.name.localeCompare(b.name,"pt-BR"));
  return {friends:list,received,sent};
}

// ---- guilda do jogo -------------------------------------------------------
function guildOf(me,gameId){
  const g=community.guildsFor(String(me)).find(x=>x.game_id===gameId);
  return g||null;
}
function guildRoster(me,gameId){
  gameId=requireGameId(gameId);
  const g=guildOf(me,gameId);
  if(!g)return {guild:null,members:[]};
  const members=community.guildMembers(g.id).filter(m=>m.discord_id!==String(me)&&!isBlocked(me,m.discord_id))
    .map(m=>({...person(m.discord_id,gameId),role:m.role==="owner"?"Líder":m.is_staff?"Oficial":"Membro"}));
  members.sort((a,b)=>Number(b.online)-Number(a.online)||a.name.localeCompare(b.name,"pt-BR"));
  return {guild:{id:g.id,name:g.name,tag:g.tag,unread:unread(me,guildChannel(g.id))},members};
}

// ---- chat -----------------------------------------------------------------
const dmChannel=(gameId,a,b)=>{const [low,high]=pair(a,b);return `dm:${gameId}:${low}:${high}`;};
const guildChannel=guildId=>`guild:${Number(guildId)}`;
function unread(me,channel){
  const read=store.row("SELECT last_id FROM chat_reads WHERE discord_id=? AND channel=?",String(me),channel);
  return store.row("SELECT COUNT(*) n FROM chat_messages WHERE channel=? AND id>? AND sender_id<>?",channel,read?read.last_id:0,String(me)).n;
}
/** Confere se a pessoa pode ler/escrever no canal e devolve {channel,gameId}. */
function resolveChannel(me,gameId,target){
  gameId=requireGameId(gameId);
  if(target==="guild"){
    const g=guildOf(me,gameId);
    if(!g)fail("Você não está em uma guilda deste jogo.");
    return {channel:guildChannel(g.id),gameId,kind:"guild"};
  }
  const other=String(target||"");
  if(!ID.test(other))fail("Conversa inválida.");
  if(!areFriends(gameId,me,other))fail("Vocês não são amigos neste jogo.");
  if(isBlocked(me,other))fail("Não é possível conversar com este jogador.");
  return {channel:dmChannel(gameId,me,other),gameId,kind:"dm",other};
}
function messages(me,gameId,target,afterId=0){
  const {channel,gameId:g}=resolveChannel(me,gameId,target);
  const after=Math.max(0,Number(afterId)||0);
  const rows=store.all(`SELECT id,sender_id,body,created_at FROM chat_messages WHERE channel=? AND id>? ORDER BY id DESC LIMIT 60`,channel,after).reverse();
  if(rows.length){
    const last=rows[rows.length-1].id;
    store.run(`INSERT INTO chat_reads(discord_id,channel,last_id) VALUES(?,?,?)
      ON CONFLICT(discord_id,channel) DO UPDATE SET last_id=MAX(last_id,excluded.last_id)`,String(me),channel,last);
  }
  const names=new Map();
  const nameOf=id=>{if(!names.has(id))names.set(id,person(id,g));return names.get(id);};
  return rows.filter(r=>r.sender_id===String(me)||!isBlocked(me,r.sender_id)).map(r=>{
    const p=nameOf(r.sender_id);
    return {id:r.id,mine:r.sender_id===String(me),from:{id:p.id,name:p.name,avatar:p.avatar},body:r.body,at:r.created_at};
  });
}
function send(me,gameId,target,body,now=Date.now()){
  const text=String(body||"").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g,"").trim().slice(0,MAX_BODY);
  if(!text)fail("Escreva uma mensagem.");
  const {channel}=resolveChannel(me,gameId,target);
  // Anti-flood simples: no máximo 5 mensagens em 5 segundos por pessoa.
  const recent=store.row("SELECT COUNT(*) n FROM chat_messages WHERE sender_id=? AND created_at>?",String(me),now-5000).n;
  if(recent>=5)fail("Calma! Espere um pouco para mandar outra mensagem.");
  const id=Number(store.run("INSERT INTO chat_messages(channel,sender_id,body,created_at) VALUES(?,?,?,?)",channel,String(me),text,now).lastInsertRowid);
  store.run(`INSERT INTO chat_reads(discord_id,channel,last_id) VALUES(?,?,?)
    ON CONFLICT(discord_id,channel) DO UPDATE SET last_id=MAX(last_id,excluded.last_id)`,String(me),channel,id);
  return {id};
}
/** Resumo para a bolha: total de não lidas no jogo (amigos + guilda) e pedidos recebidos. */
function summary(me,gameId){
  const f=friends(me,gameId);
  const g=guildRoster(me,gameId);
  return {unread:f.friends.reduce((s,x)=>s+x.unread,0)+(g.guild?g.guild.unread:0),requests:f.received.length,
    online:f.friends.filter(x=>x.online).length};
}

module.exports={touch,isOnline,person,displayName,isBlocked,block,unblock,blockedList,friendship,areFriends,
  searchPlayers,requestFriend,answerFriend,removeFriend,friends,guildOf,guildRoster,messages,send,summary,
  dmChannel,guildChannel,ONLINE_MS};
