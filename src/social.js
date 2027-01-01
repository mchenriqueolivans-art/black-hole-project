"use strict";
/*
 * Amigos por jogo, bloqueios, presença e chat (dono, 2026-12-01).
 *
 * - Amizade é GLOBAL (dono, 2026-12-02): um amigo vale para todos os jogos. Pedido por nick ou
 *   ID de qualquer jogo, nome da conta ou ID do Discord; o outro aceita. As amizades antigas (por
 *   jogo) são juntadas sozinhas na primeira vez que o módulo é usado (ensureGlobal).
 * - Chat: conversa entre amigos e o canal de CADA guilda da pessoa (uma por jogo), na mesma lista.
 * - Mensagens apagam sozinhas depois de 48 horas.
 * - Bloqueio vale para tudo: quem foi bloqueado não chama para sala, não pede amizade
 *   e não manda mensagem. Ele não fica sabendo.
 * - Presença: guardada só na memória do servidor ("visto há menos de 60 s" = online).
 */
const store=require("./store");
const games=require("./games");
const community=require("./community");
const realtime=require("./realtime");
const {semDirecao}=require("./security");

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
// Otimização do servidor (2026-12-06): o mapa guardava para sempre todo mundo que já abriu o site. Agora, no máximo
// uma vez a cada ONLINE_MS, sai quem passou de ONLINE_MS sem sinal (isOnline já dava false para essa pessoa).
let seenSweptAt=0;
function touch(discordId,now=Date.now()){
  if(!ID.test(String(discordId)))return;
  seen.set(String(discordId),now);
  if(now-seenSweptAt>=ONLINE_MS){seenSweptAt=now;for(const [id,t] of seen)if(now-t>=ONLINE_MS)seen.delete(id);}
}
function isOnline(discordId,now=Date.now()){const t=seen.get(String(discordId));return Boolean(t&&now-t<ONLINE_MS);}

// Sem controles de direção (auditoria, 2026-12-06): um nome gravado antes da limpeza não aparece invertido no chat.
function displayName(discordId,gameId){
  const p=gameId?store.row("SELECT nickname FROM player_profiles WHERE discord_id=? AND game_id=?",String(discordId),gameId):null;
  if(p&&semDirecao(p.nickname).trim())return semDirecao(p.nickname).trim();
  const a=community.account(discordId);
  return a?(semDirecao(a.display_name).trim()||semDirecao(a.username).trim()||"Jogador"):"Jogador";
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
function blockedList(me){return store.all("SELECT blocked_id FROM user_blocks WHERE blocker_id=? ORDER BY created_at DESC",String(me)).map(r=>personFor(me,r.blocked_id,null));}

/*
 * Presença só para quem tem motivo de ver (auditoria, 2026-12-06): amigo aceito ou colega da mesma
 * guilda. Para os outros (busca, pedidos pendentes, bloqueados) vai online:null e o chat esconde a bolinha.
 */
function sharesGuild(a,b){
  return Boolean(store.row(`SELECT 1 FROM esports_guild_members x JOIN esports_guild_members y ON y.guild_id=x.guild_id
    WHERE x.discord_id=? AND y.discord_id=? LIMIT 1`,String(a),String(b)));
}
function canSeePresence(viewer,other){
  if(String(viewer)===String(other))return true;
  if(isBlocked(viewer,other))return false;
  return areFriends(ALL,viewer,other)||sharesGuild(viewer,other);
}
function personFor(viewer,discordId,gameId){
  const p=person(discordId,gameId);
  if(!canSeePresence(viewer,discordId))p.online=null;
  return p;
}

// ---- amizades (por jogo) -------------------------------------------------
const ALL="all";
/** Junta as amizades antigas (por jogo) numa só, global. Roda uma vez por processo. */
let globalReady=false;
function ensureGlobal(){
  if(globalReady)return;
  globalReady=true;
  const old=store.all("SELECT * FROM friendships WHERE game_id<>?",ALL);
  const oldDm=store.all("SELECT DISTINCT channel FROM chat_messages WHERE channel LIKE 'dm:%' AND channel NOT LIKE 'dm:all:%'");
  if(!old.length&&!oldDm.length)return;
  store.tx(()=>{
    for(const r of old){
      const cur=store.row("SELECT * FROM friendships WHERE game_id=? AND low_id=? AND high_id=?",ALL,r.low_id,r.high_id);
      if(!cur)store.run("INSERT INTO friendships(game_id,low_id,high_id,requested_by,status,created_at,accepted_at) VALUES(?,?,?,?,?,?,?)",ALL,r.low_id,r.high_id,r.requested_by,r.status,r.created_at,r.accepted_at);
      else if(r.status==="accepted"&&cur.status!=="accepted")store.run("UPDATE friendships SET status='accepted',accepted_at=? WHERE game_id=? AND low_id=? AND high_id=?",r.accepted_at||null,ALL,r.low_id,r.high_id);
    }
    store.run("DELETE FROM friendships WHERE game_id<>?",ALL);
    for(const {channel} of oldDm){
      const m=/^dm:[^:]+:(\d+):(\d+)$/.exec(channel);if(!m)continue;
      const next=`dm:${ALL}:${m[1]}:${m[2]}`;
      store.run("UPDATE chat_messages SET channel=? WHERE channel=?",next,channel);
      store.run("UPDATE chat_reports SET channel=? WHERE channel=?",next,channel);
      store.run("DELETE FROM chat_reads WHERE channel=?",channel);
    }
  });
}
function friendship(_gameId,a,b){
  ensureGlobal();
  const [low,high]=pair(a,b);
  return store.row("SELECT * FROM friendships WHERE game_id=? AND low_id=? AND high_id=?",ALL,low,high)||null;
}
function areFriends(_gameId,a,b){const f=friendship(ALL,a,b);return Boolean(f&&f.status==="accepted");}

/** Acha um jogador pelo que a pessoa digitou: nick ou ID no jogo, ou o ID do Discord. */
function findPlayer(_gameId,query){
  const q=semDirecao(query).trim().slice(0,40);
  if(q.length<2)fail("Digite o nick ou o ID do jogador.");
  if(ID.test(q)&&community.account(q))return q;
  const exact=store.row("SELECT discord_id FROM player_profiles WHERE nickname=? COLLATE NOCASE OR ingame_id=? LIMIT 1",q,q)
    ||store.row("SELECT discord_id FROM user_accounts WHERE display_name=? COLLATE NOCASE OR username=? COLLATE NOCASE LIMIT 1",q,q);
  if(exact)return exact.discord_id;
  return null;
}
function searchPlayers(me,gameId,query){
  ensureGlobal();gameId=ALL;
  const q=semDirecao(query).trim().slice(0,40);
  if(q.length<2)return [];
  const like="%"+q.replace(/[\\%_]/g,ch=>"\\"+ch)+"%";
  // Todos os jogos (nick/ID do jogo) e o nome da conta.
  const rows=store.all(`SELECT discord_id,MIN(k) k FROM (
      SELECT discord_id,nickname k FROM player_profiles WHERE discord_id<>? AND (nickname LIKE ? ESCAPE '\\' OR ingame_id=?)
      UNION ALL SELECT discord_id,COALESCE(display_name,username) k FROM user_accounts WHERE discord_id<>? AND (display_name LIKE ? ESCAPE '\\' OR username LIKE ? ESCAPE '\\'))
    GROUP BY discord_id ORDER BY k COLLATE NOCASE LIMIT 8`,String(me),like,q,String(me),like,like);
  if(ID.test(q)&&q!==String(me)&&community.account(q)&&!rows.some(r=>r.discord_id===q))rows.unshift({discord_id:q});
  return rows.filter(r=>!isBlocked(me,r.discord_id)).map(r=>{
    const f=friendship(gameId,me,r.discord_id);
    return {...personFor(me,r.discord_id,gameId),relation:!f?"none":f.status==="accepted"?"friend":f.requested_by===String(me)?"sent":"received"};
  });
}
function requestFriend(me,gameId,target){
  ensureGlobal();gameId=ALL;
  const other=ID.test(String(target))?String(target):findPlayer(gameId,target);
  if(!other||!community.account(other))fail("Jogador não encontrado.");
  if(other===String(me))fail("Você não pode adicionar a si mesmo.");
  if(isBlocked(me,other))fail("Não foi possível enviar o pedido para este jogador.");
  const f=friendship(gameId,me,other);
  if(f&&f.status==="accepted")return {status:"friend",friend:personFor(me,other,gameId)};
  const [low,high]=pair(me,other);
  if(f&&f.requested_by!==String(me)){
    // O outro já tinha pedido: aceitar na hora.
    store.run("UPDATE friendships SET status='accepted',accepted_at=CURRENT_TIMESTAMP WHERE game_id=? AND low_id=? AND high_id=?",gameId,low,high);
    realtime.publish([other,String(me)],{type:"amizade",game:gameId});
    return {status:"friend",friend:personFor(me,other,gameId)};
  }
  const pending=store.row("SELECT COUNT(*) n FROM friendships WHERE requested_by=? AND status='pending'",String(me)).n;
  if(!f&&pending>=50)fail("Você tem muitos pedidos de amizade esperando resposta.");
  store.run("INSERT OR IGNORE INTO friendships(game_id,low_id,high_id,requested_by) VALUES(?,?,?,?)",gameId,low,high,String(me));
  realtime.publish([other],{type:"amizade",game:gameId});
  return {status:"sent",friend:personFor(me,other,gameId)};
}
function answerFriend(me,gameId,other,accept){
  ensureGlobal();gameId=ALL;
  const f=friendship(gameId,me,other);
  if(!f||f.status!=="pending"||f.requested_by===String(me))fail("Pedido de amizade não encontrado.");
  const [low,high]=pair(me,other);
  if(accept)store.run("UPDATE friendships SET status='accepted',accepted_at=CURRENT_TIMESTAMP WHERE game_id=? AND low_id=? AND high_id=?",gameId,low,high);
  else store.run("DELETE FROM friendships WHERE game_id=? AND low_id=? AND high_id=?",gameId,low,high);
  realtime.publish([String(other),String(me)],{type:"amizade",game:gameId});
  return {status:accept?"friend":"none"};
}
function removeFriend(me,gameId,other){
  ensureGlobal();gameId=ALL;
  const [low,high]=pair(me,other);
  store.run("DELETE FROM friendships WHERE game_id=? AND low_id=? AND high_id=?",gameId,low,high);
  return true;
}
function friends(me,gameId){
  ensureGlobal();gameId=ALL;
  const rows=store.all(`SELECT CASE WHEN low_id=? THEN high_id ELSE low_id END other,status,requested_by
    FROM friendships WHERE game_id=? AND (low_id=? OR high_id=?)`,String(me),gameId,String(me),String(me));
  const list=[],received=[],sent=[];
  for(const r of rows){
    // Amigo aceito mostra a presença; pedido pendente só se for colega de guilda.
    const p=r.status==="accepted"?person(r.other,gameId):personFor(me,r.other,gameId);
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

/** Todas as guildas da pessoa (uma por jogo) para a lista de conversas. */
function myGuilds(me){
  return community.guildsFor(String(me)).filter(g=>games.findGame(g.game_id)).map(g=>{
    const game=games.findGame(g.game_id);
    const members=community.guildMembers(g.id);
    return {id:g.id,name:g.name,tag:g.tag,logo:community.guildLogo(g)||"",game:game.id,gameName:game.name,
      members:members.length,online:members.filter(m=>m.discord_id===String(me)||isOnline(m.discord_id)).length,unread:unread(me,guildChannel(g.id))};
  }).sort((a,b)=>b.unread-a.unread||a.gameName.localeCompare(b.gameName,"pt-BR"));
}

// ---- chat -----------------------------------------------------------------
const dmChannel=(_gameId,a,b)=>{const [low,high]=pair(a,b);return `dm:${ALL}:${low}:${high}`;};
const guildChannel=guildId=>`guild:${Number(guildId)}`;
function unread(me,channel){
  const read=store.row("SELECT last_id FROM chat_reads WHERE discord_id=? AND channel=?",String(me),channel);
  return store.row("SELECT COUNT(*) n FROM chat_messages WHERE channel=? AND id>? AND sender_id<>? AND created_at>?",channel,read?read.last_id:0,String(me),Date.now()-KEEP_MS).n;
}
/** Confere se a pessoa pode ler/escrever no canal e devolve {channel,gameId}. Alvo: id do amigo, "g<id da guilda>" ou "guild" (a guilda daquele jogo). */
function resolveChannel(me,gameId,target){
  ensureGlobal();
  const gm=/^g(\d{1,12})$/.exec(String(target||""));
  if(gm){
    const g=store.row("SELECT id,game_id FROM esports_guilds WHERE id=?",Number(gm[1]));
    if(!g||!community.member(g.id,String(me)))fail("Você não está nessa guilda.");
    return {channel:guildChannel(g.id),gameId:g.game_id,kind:"guild"};
  }
  if(target==="guild"){
    gameId=requireGameId(gameId);
    const g=guildOf(me,gameId);
    if(!g)fail("Você não está em uma guilda deste jogo.");
    return {channel:guildChannel(g.id),gameId,kind:"guild"};
  }
  const other=String(target||"");
  if(!ID.test(other))fail("Conversa inválida.");
  if(!areFriends(ALL,me,other))fail("Vocês não são amigos.");
  if(isBlocked(me,other))fail("Não é possível conversar com este jogador.");
  return {channel:dmChannel(ALL,me,other),gameId:ALL,kind:"dm",other};
}
function messages(me,gameId,target,afterId=0){
  const {channel,gameId:g}=resolveChannel(me,gameId,target);
  const after=Math.max(0,Number(afterId)||0);
  const rows=store.all(`SELECT id,sender_id,body,created_at,kind,ref_id FROM chat_messages WHERE channel=? AND id>? AND created_at>? ORDER BY id DESC LIMIT 60`,channel,after,Date.now()-KEEP_MS).reverse();
  if(rows.length){
    const last=rows[rows.length-1].id;
    store.run(`INSERT INTO chat_reads(discord_id,channel,last_id) VALUES(?,?,?)
      ON CONFLICT(discord_id,channel) DO UPDATE SET last_id=MAX(last_id,excluded.last_id)`,String(me),channel,last);
  }
  const names=new Map();
  const nameOf=id=>{if(!names.has(id))names.set(id,person(id,g));return names.get(id);};
  return rows.filter(r=>r.sender_id===String(me)||!isBlocked(me,r.sender_id)).map(r=>{
    const p=nameOf(r.sender_id);
    const out={id:r.id,mine:r.sender_id===String(me),from:{id:p.id,name:p.name,avatar:p.avatar},body:semDirecao(r.body),at:r.created_at,kind:r.kind||"text"};
    if(out.kind==="removed")out.body="Mensagem removida pela moderação.";
    if(out.kind==="guild_invite")out.invite=inviteView(me,r.ref_id);
    if(out.kind==="squad_invite")out.squad=require("./squads").chatInviteView(me,r.ref_id);
    return out;
  });
}
// Controles de direção (U+202E...) saem do que é gravado (auditoria, 2026-12-06): o texto nunca aparece invertido.
const limpaTexto=(body,max=MAX_BODY)=>semDirecao(String(body||"").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g,"").trim().slice(0,max)).trim();
function send(me,gameId,target,body,now=Date.now()){
  const text=limpaTexto(body);
  if(!text)fail("Escreva uma mensagem.");
  const resolved=resolveChannel(me,gameId,target);
  const {channel}=resolved;
  guardSender(me,now);
  checkLinks(text);
  // Mesma mensagem repetida em seguida (spam de copiar e colar).
  const last=store.all("SELECT body FROM chat_messages WHERE channel=? AND sender_id=? AND created_at>? ORDER BY id DESC LIMIT 2",channel,String(me),now-60000);
  const clean=maskWords(text);
  if(last.length===2&&last.every(m=>m.body===clean))fail("Você já mandou essa mensagem. Espere um pouco antes de repetir.");
  const id=Number(store.run("INSERT INTO chat_messages(channel,sender_id,body,created_at) VALUES(?,?,?,?)",channel,String(me),clean,now).lastInsertRowid);
  store.run(`INSERT INTO chat_reads(discord_id,channel,last_id) VALUES(?,?,?)
    ON CONFLICT(discord_id,channel) DO UPDATE SET last_id=MAX(last_id,excluded.last_id)`,String(me),channel,id);
  notifyChannel(resolved,me);
  return {id};
}
// ---- proteção do chat (dono, 2026-12-01: "precisamos ter proteção de chat") ------------
const PER_5S=5,PER_MIN=30;
const DAY=24*60*60*1000;
const KEEP_MS=48*60*60*1000;     // dono (2026-12-02): mensagens somem sozinhas depois de 48 horas
const INVITE_TTL=KEEP_MS;        // convite de guilda pelo chat vale o mesmo tempo da mensagem
// Links só de sites conhecidos: golpe e convite de outro servidor ficam de fora.
// Reforço mínimo (auditoria, 2026-12-06), com a mesma lista de finais e de sites. O texto é conferido como veio
// (igual antes) e também como o navegador lê um endereço, só para conferir:
// - letra disfarçada vira a normal: largura cheia, letra matemática estilizada (com os símbolos U+2100-214F que
//   completam esses alfabetos), letra em círculo, algarismo romano, ligadura, U+017F e unidade em quadrado (NFKC só
//   nesses blocos). O ordinal U+00BA/U+00AA e o expoente U+00B2 fazem parte da conversa ("1o.Pro" com o ordinal): o
//   ordinal só vira letra entre duas letras ("golpe.c"+ordinal+"m"). Letra miúda (U+1D2C...) fica como está: "kkk"
//   miúdo é comum no chat;
// - os códigos %XX viram o caractere ("golpe%2ecom"), como o navegador faz no endereço;
// - os pontos U+3002, U+FF0E e U+FF61 viram "." e "\" vira "/";
// - os invisíveis (Default_Ignorable_Code_Point: U+200B, U+202E, U+FE0F, U+3164...) são removidos e trocados por espaço.
// Barra se qualquer jeito acusar: nada que barrava antes passa. O endereço também acaba em pontuação ou emoji:
// "golpe.com," e "golpe.com." barram como "golpe.com agora" já barrava; "algo.função" continua passando.
const SAFE_HOSTS=["blackholecup.com.br","youtube.com","youtu.be","twitch.tv","tiktok.com","instagram.com","x.com","twitter.com","kick.com"];
const LINK=/(?:https?:\/\/)?(?:www\.)?((?:[a-z0-9-]+\.)+(?:com|net|org|io|gg|xyz|ly|me|br|app|site|link|shop|top|ru|cc|tv|be|co|info|online|store|click|live|biz|gl|to|vip|pro|fun))(?![\p{L}\p{M}\p{N}_\u2010\u2011-])/gu;
const INVISIBLE=/\p{Default_Ignorable_Code_Point}/gu;
const DISFARCE=/[\u017f\u2024\u2100-\u214f\u2160-\u2188\u2460-\u24ff\u3380-\u33ff\ufb00-\ufb06\ufe52\uff01-\uff5e\u{1d400}-\u{1d7ff}\u{1f100}-\u{1f1ff}]/gu;
const PERCENT=/(?:%[0-9a-f]{2})+/gi;
const decodePercent=run=>{try{return decodeURIComponent(run);}catch{return run;}};
function checkLinks(text){
  const base=String(text).replace(PERCENT,decodePercent).replace(DISFARCE,c=>c.normalize("NFKC"))
    .replace(/(?<=[a-z])[\u00aa\u00ba](?=[a-z])/gi,c=>c.normalize("NFKC")).toLowerCase()
    .replace(/[\u3002\uff0e\uff61]/g,".").replace(/\\/g,"/");
  for(const variant of [String(text).toLowerCase(),base.replace(INVISIBLE,""),base.replace(INVISIBLE," ")])
    for(const m of variant.matchAll(LINK)){
      const host=m[1];
      if(!SAFE_HOSTS.some(d=>host===d||host.endsWith("."+d)))
        fail("Por segurança, o chat só aceita links do site da BLACK HOLE, YouTube, Twitch, TikTok, Instagram, X e Kick.");
    }
}
// Ofensas e palavrões pesados viram asteriscos (a mensagem continua; a palavra não).
const BAD_WORDS=["viado","viadinho","bichinha","traveco","crioulo","retardado","mongoloide","mongol",
  "filho da puta","filha da puta","fdp","vagabunda","vagabundo","puta","caralho","porra","buceta","arrombado","arrombada",
  "corno","otario","otaria","desgracado","desgracada","cuzao","piranha","escroto","nazista","se mata","vai se matar"];
// Sem acento e minúsculo, letra por letra (mesmo tamanho do texto original, para mascarar no lugar certo).
const fold=t=>Array.from(String(t),c=>{const b=c.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();return b.length===1?b:"\u0000";});
const BAD=new RegExp("(^|[^a-z0-9])("+BAD_WORDS.map(w=>w.replace(/[.*+?^${}()|[\]\\]/g,"\\$&").replace(/ /g,"\\s+")).join("|")+")(?=$|[^a-z0-9])","g");
function maskWords(text){
  const chars=Array.from(String(text));
  const folded=fold(text).join("");
  let m;BAD.lastIndex=0;
  while((m=BAD.exec(folded))){
    const start=m.index+m[1].length;
    for(let i=start;i<start+m[2].length;i++)if(!/\s/.test(chars[i]))chars[i]="*";
    BAD.lastIndex=start+m[2].length;
  }
  return chars.join("");
}
function mutedUntil(discordId,now=Date.now()){
  const row=store.row("SELECT until FROM chat_mutes WHERE discord_id=?",String(discordId));
  return row&&row.until>now?row.until:0;
}
function guardSender(me,now){
  const until=mutedUntil(me,now);
  if(until)fail(until>now+365*DAY?"Você está silenciado no chat pela moderação.":
    "Você está silenciado no chat até "+new Date(until).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo",day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit"})+".");
  const sent=since=>store.row("SELECT COUNT(*) n FROM chat_messages WHERE sender_id=? AND created_at>?",String(me),now-since).n;
  if(sent(5000)>=PER_5S||sent(60000)>=PER_MIN)fail("Calma! Espere um pouco para mandar outra mensagem.");
}
/** Quem participa do canal (para ler e denunciar). */
function canSee(me,channel,msgId){
  const dm=/^dm:[a-z0-9-]+:(\d{16,22}):(\d{16,22})$/.exec(channel);
  if(dm)return dm[1]===String(me)||dm[2]===String(me);
  const g=/^guild:(\d+)$/.exec(channel);
  if(!g)return require("./chat-partida").canSee(me,channel,msgId);
  return Boolean(community.member(Number(g[1]),String(me)));
}
function report(me,messageId,reason,now=Date.now()){
  const msg=store.row("SELECT id,channel,sender_id,body,kind FROM chat_messages WHERE id=?",Number(messageId));
  if(!msg||!canSee(me,msg.channel,msg.id))fail("Mensagem não encontrada.");
  if(msg.sender_id===String(me))fail("Você não pode denunciar a sua própria mensagem.");
  if(msg.kind==="removed")fail("Essa mensagem já foi removida.");
  const recent=store.row("SELECT COUNT(*) n FROM chat_reports WHERE reporter_id=? AND created_at>?",String(me),now-60*60*1000).n;
  if(recent>=10)fail("Você já enviou muitas denúncias agora. Tente de novo mais tarde.");
  const why=String(reason||"").replace(/[\u0000-\u001f\u007f]/g," ").trim().slice(0,200);
  const r=store.run(`INSERT OR IGNORE INTO chat_reports(message_id,reporter_id,reported_id,channel,body,reason,created_at)
    VALUES(?,?,?,?,?,?,?)`,msg.id,String(me),msg.sender_id,msg.channel,msg.body,why,now);
  if(!r.changes)fail("Você já denunciou essa mensagem.");
  return {reported:true};
}
// ---- moderação (Painel) ---------------------------------------------------------------
function channelGame(channel){
  const dm=/^dm:([a-z0-9-]+):/.exec(channel);if(dm)return dm[1];
  const pv=/^pv:(\d+)/.exec(channel);if(pv)return require("./partida-valendo").partida(Number(pv[1]))?.game_id||"el-rush";
  const g=/^guild:(\d+)$/.exec(channel);
  const row=g&&store.row("SELECT game_id FROM esports_guilds WHERE id=?",Number(g[1]));
  return row&&games.findGame(row.game_id)?row.game_id:"valorant";
}
function openReports(limit=100){
  return store.all(`SELECT r.*,(SELECT COUNT(*) FROM chat_reports x WHERE x.reported_id=r.reported_id AND x.status<>'dismissed') AS total_against
    FROM chat_reports r WHERE r.status='open' ORDER BY r.id DESC LIMIT ?`,Math.max(1,Math.min(500,Number(limit)||100)))
    .map(r=>{const g=channelGame(r.channel);return {...r,game:g,kindLabel:r.channel.startsWith("dm:")?"conversa privada":r.channel.startsWith("pv:")?"chat da partida":"canal da guilda",
      reporter:person(r.reporter_id,g),reported:person(r.reported_id,g),muted_until:mutedUntil(r.reported_id)};});
}
function countOpenReports(){return store.row("SELECT COUNT(*) n FROM chat_reports WHERE status='open'").n;}
const MUTES={mute24:DAY,mute7d:7*DAY,mutePerm:100*365*DAY};
function decideReport(adminId,reportId,action,now=Date.now()){
  const r=store.row("SELECT * FROM chat_reports WHERE id=?",Number(reportId));
  if(!r)fail("Denúncia não encontrada.");
  if(!["dismiss","remove",...Object.keys(MUTES)].includes(action))fail("Ação inválida.");
  store.tx(()=>{
    if(action==="dismiss"){
      store.run("UPDATE chat_reports SET status='dismissed',decided_by=?,decided_at=? WHERE id=?",String(adminId),now,r.id);
    }else{
      // Remover vale para todas as denúncias da mesma mensagem; silenciar também remove a mensagem.
      store.run("UPDATE chat_messages SET kind='removed',body='' WHERE id=?",r.message_id);
      store.run("UPDATE chat_reports SET status='actioned',decided_by=?,decided_at=? WHERE message_id=? AND status='open'",String(adminId),now,r.message_id);
      if(MUTES[action])store.run(`INSERT INTO chat_mutes(discord_id,until,reason,muted_by,created_at) VALUES(?,?,?,?,?)
        ON CONFLICT(discord_id) DO UPDATE SET until=MAX(until,excluded.until),reason=excluded.reason,muted_by=excluded.muted_by`,
        r.reported_id,now+MUTES[action],"denúncia #"+r.id,String(adminId),now);
    }
    store.audit("chat.report."+action,r.id,String(adminId),r.reported_id);
  });
  return {ok:true};
}
function unmute(adminId,discordId){
  const r=store.run("DELETE FROM chat_mutes WHERE discord_id=?",String(discordId));
  if(r.changes)store.audit("chat.unmute",0,String(adminId),String(discordId));
  return {unmuted:Boolean(r.changes)};
}
// ---- convite de guilda pelo chat privado ----------------------------------------------
function inviterGuild(me,gameId){
  const g=guildOf(me,gameId);
  if(!g)return null;
  const m=community.member(g.id,String(me));
  return m&&(m.role==="owner"||Number(m.is_staff)===1)?g:null;
}
/** Guildas (de qualquer jogo) em que eu sou líder/staff e posso convidar este amigo. */
function inviteOptions(me,target){
  return community.guildsFor(String(me)).filter(g=>games.findGame(g.game_id)&&inviterGuild(me,g.game_id)).map(g=>{
    const pending=store.row("SELECT id FROM chat_guild_invites WHERE guild_id=? AND to_id=? AND status='pending' AND created_at>?",g.id,String(target),Date.now()-INVITE_TTL);
    return {guild:{id:g.id,name:g.name,tag:g.tag},game:g.game_id,gameName:games.findGame(g.game_id).name,
      inGuild:community.joinedGuildOfGame(String(target),g.game_id),pending:Boolean(pending)};
  });
}
/** Para a conversa com um amigo: dá para convidá-lo para a minha guilda? Com jogo: só a daquele jogo; sem: {guilds:[...]}. */
function inviteInfo(me,gameId,target){
  if(target==="guild"||!ID.test(String(target||"")))return null;
  const opts=inviteOptions(me,target);
  if(games.findGame(gameId))return opts.find(o=>o.game===gameId)||null;
  return opts.length?{guilds:opts}:null;
}
/** gameOrGuild: id do jogo ou id numérico da guilda para a qual convidar. */
function inviteToGuild(me,gameOrGuild,target,now=Date.now()){
  const resolved=resolveChannel(me,ALL,target);
  const {channel,other}=resolved;
  const byId=/^\d{1,12}$/.test(String(gameOrGuild))?store.row("SELECT game_id FROM esports_guilds WHERE id=?",Number(gameOrGuild)):null;
  const game=byId?byId.game_id:requireGameId(gameOrGuild);
  if(!other)fail("Convite de guilda só pela conversa privada com um amigo.");
  guardSender(me,now);
  const g=inviterGuild(me,game);
  if(!g)fail("Só o líder ou a staff da guilda podem convidar.");
  if(community.joinedGuildOfGame(other,game))fail("Esse jogador já participa de uma guilda deste jogo.");
  const limit=community.guildMemberLimit(game,g.id);
  if(store.row("SELECT COUNT(*) n FROM esports_guild_members WHERE guild_id=?",g.id).n>=limit)fail(`A guilda já tem o limite de ${limit} membros.`);
  store.run("UPDATE chat_guild_invites SET status='expired' WHERE guild_id=? AND to_id=? AND status='pending' AND created_at<=?",g.id,other,now-INVITE_TTL);
  if(store.row("SELECT 1 FROM chat_guild_invites WHERE guild_id=? AND to_id=? AND status='pending'",g.id,other))fail("Você já mandou um convite para ele. Aguarde a resposta.");
  const out=store.tx(()=>{
    const inviteId=Number(store.run("INSERT INTO chat_guild_invites(guild_id,game_id,from_id,to_id,created_at) VALUES(?,?,?,?,?)",g.id,game,String(me),other,now).lastInsertRowid);
    const id=Number(store.run("INSERT INTO chat_messages(channel,sender_id,body,created_at,kind,ref_id) VALUES(?,?,?,?,?,?)",
      channel,String(me),"Convite para a guilda ["+g.tag+"] "+g.name,now,"guild_invite",inviteId).lastInsertRowid);
    store.run(`INSERT INTO chat_reads(discord_id,channel,last_id) VALUES(?,?,?)
      ON CONFLICT(discord_id,channel) DO UPDATE SET last_id=MAX(last_id,excluded.last_id)`,String(me),channel,id);
    store.audit("chat.guild_invite.sent",g.id,String(me),other);
    return {id,invite:inviteId};
  });
  notifyChannel(resolved,me);
  return out;
}
function inviteView(me,inviteId,now=Date.now()){
  const i=store.row(`SELECT i.*,g.name,g.tag FROM chat_guild_invites i LEFT JOIN esports_guilds g ON g.id=i.guild_id WHERE i.id=?`,Number(inviteId));
  if(!i)return {status:"cancelled",guild:null,canAnswer:false};
  const status=i.status==="pending"&&(!i.name||i.created_at<=now-INVITE_TTL)?"expired":i.status;
  return {id:i.id,status,guild:i.name?{id:i.guild_id,name:i.name,tag:i.tag}:null,canAnswer:status==="pending"&&i.to_id===String(me)};
}
function answerGuildInvite(me,inviteId,accept,now=Date.now()){
  const done=store.tx(()=>{
    const i=store.row("SELECT * FROM chat_guild_invites WHERE id=? AND to_id=?",Number(inviteId),String(me));
    if(!i)fail("Convite não encontrado.");
    if(i.status!=="pending")fail("Esse convite já foi respondido.");
    const close=st=>store.run("UPDATE chat_guild_invites SET status=?,decided_at=? WHERE id=?",st,now,i.id);
    if(i.created_at<=now-INVITE_TTL){close("expired");return {expired:true};}
    if(!accept){close("declined");return {accepted:false};}
    const g=store.row("SELECT * FROM esports_guilds WHERE id=?",i.guild_id);
    const inviter=g&&community.member(g.id,i.from_id);
    if(!g||!inviter||!(inviter.role==="owner"||Number(inviter.is_staff)===1)||isBlocked(me,i.from_id)){close("cancelled");return {gone:true};}
    if(community.joinedGuildOfGame(String(me),g.game_id))fail("Você já participa de uma guilda deste jogo. Saia dela para entrar em outra.");
    const limit=community.guildMemberLimit(g.game_id,g.id);
    if(store.row("SELECT COUNT(*) n FROM esports_guild_members WHERE guild_id=?",g.id).n>=limit)fail(`A guilda já tem o limite de ${limit} membros.`);
    store.run("INSERT INTO esports_guild_members(guild_id,discord_id,role) VALUES(?,?,'member')",g.id,String(me));
    close("accepted");
    store.audit("chat.guild_invite.accepted",g.id,i.from_id,String(me));
    return {accepted:true,guild:{id:g.id,name:g.name}};
  });
  if(done.expired)fail("Esse convite venceu. Peça um novo.");
  if(done.gone)fail("Esse convite não vale mais.");
  if(done.accepted)community.clearLookingForGuild(String(me));
  return done;
}
/** Convite de squad que venceu no popup vira cartão no chat privado (só entre amigos que não se bloquearam). */
function chatSquadInvite(from,to,inviteId,text,now=Date.now()){
  ensureGlobal();
  if(!areFriends(ALL,from,to)||isBlocked(from,to))return false;
  const channel=dmChannel(ALL,from,to);
  const id=Number(store.run("INSERT INTO chat_messages(channel,sender_id,body,created_at,kind,ref_id) VALUES(?,?,?,?,?,?)",
    channel,String(from),String(text).slice(0,200),now,"squad_invite",Number(inviteId)).lastInsertRowid);
  store.run(`INSERT INTO chat_reads(discord_id,channel,last_id) VALUES(?,?,?)
    ON CONFLICT(discord_id,channel) DO UPDATE SET last_id=MAX(last_id,excluded.last_id)`,String(from),channel,id);
  notifyChannel({kind:"dm",channel,other:String(to)},from);
  return true;
}
// ---- limpeza: mensagens com mais de 48 horas ------------------------------------------
function purgeOld(now=Date.now()){
  const r=store.run("DELETE FROM chat_messages WHERE created_at<?",now-KEEP_MS);
  store.run("DELETE FROM chat_reads WHERE channel NOT IN (SELECT DISTINCT channel FROM chat_messages)");
  store.run("UPDATE chat_guild_invites SET status='expired' WHERE status='pending' AND created_at<=?",now-INVITE_TTL);
  store.run("DELETE FROM chat_mutes WHERE until<?",now);
  return r.changes;
}

/** Avisa em tempo real quem participa da conversa (servidor do chat; sem o texto da mensagem). */
function notifyChannel(resolved,me){
  try{
    if(resolved.kind==="dm")return realtime.publish([resolved.other,String(me)],{type:"chat",game:ALL});
    const g=/^guild:(\d+)$/.exec(resolved.channel);
    if(g)realtime.publish(community.guildMembers(Number(g[1])).map(m=>m.discord_id),{type:"chat",game:resolved.gameId});
  }catch{/* tempo real é opcional */}
}
/** Resumo para a bolha: não lidas de todos os amigos e de todas as guildas, e pedidos recebidos. */
function summary(me){
  const f=friends(me);
  const gs=myGuilds(me);
  return {unread:f.friends.reduce((s,x)=>s+x.unread,0)+gs.reduce((s,x)=>s+x.unread,0),requests:f.received.length,
    online:f.friends.filter(x=>x.online).length};
}

module.exports={chatSquadInvite,touch,isOnline,person,displayName,isBlocked,block,unblock,blockedList,friendship,areFriends,
  searchPlayers,requestFriend,answerFriend,removeFriend,friends,guildOf,guildRoster,myGuilds,messages,send,summary,ensureGlobal,
  dmChannel,guildChannel,ONLINE_MS,
  report,openReports,countOpenReports,decideReport,unmute,mutedUntil,inviteInfo,inviteToGuild,answerGuildInvite,purgeOld,
  guardSender,limpaTexto,checkLinks,maskWords,_seenSize:()=>seen.size};
