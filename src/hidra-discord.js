"use strict";
/*
 * Hidra AC — aba Discord da página do jogador (dono, 2026-12-02): "mostrar ID do Discord, nome, nick e os
 * servidores em que ele está, para procurar se ele está em Discord de cheat".
 *
 *  - O login com Discord já pede "identify guilds" (o próprio Discord mostra isso na tela de autorização).
 *    A cada login a lista de servidores da conta é trocada inteira (saveGuilds); quem não entra de novo
 *    fica com a lista do último login (guilds_synced_at diz de quando é).
 *  - Destaque automático por palavra no nome (cheat, hack, aimbot, spoofer...). É só uma pista.
 *  - A staff marca um servidor como "de cheat" (hidra_bad_guilds): vale para todos os jogadores, e a
 *    aba mostra quantas contas do site estão em cada servidor.
 *  - Nunca bane. Desde a Frente 3 (src/hidra-memoria.js), estar num servidor MARCADO vira alerta médio (ao logar e
 *    ao marcar), que soma no veredito; servidores com vários banidos viram sugestão na aba Assinaturas.
 */
const store=require("./store");
require("./community"); // migrações antes do primeiro uso.

const ID=/^\d{16,22}$/;
const ICON=/^(a_)?[a-f0-9]{32}$/;
const MAX_GUILDS=200; // o Discord devolve no máximo 200 por chamada.
const clip=(v,n)=>String(v??"").replace(/[\u0000-\u001f\u007f]/g," ").trim().slice(0,n);

// Palavras que costumam aparecer em servidor de venda/troca de cheat (BR e EN). Só destacam.
const KEYWORDS=["cheat","xit","hack","aimbot","aim bot","wallhack","esp","spoofer","spoof","unban","injector","inject",
  "mod menu","modmenu","menu mod","trigger bot","triggerbot","macro","regedit","bypass","crack","exploit","painel","panel","loader","external","internal","silent aim","no recoil","norecoil","hwid","executor","dll","sensi"];
const WORD=new RegExp("(^|[^a-z0-9])("+KEYWORDS.map(k=>k.replace(/[.*+?^${}()|[\]\\]/g,"\\$&").replace(/ /g,"[\\s_-]*")).join("|")+")([^a-z0-9]|$)","i");
/** Palavra suspeita no nome do servidor (sem acento, minúsculo) ou "". */
function keyword(name){
  const n=String(name||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
  const m=WORD.exec(n);return m?m[2]:"";
}

/** Troca a lista de servidores da conta (login). Lista inválida = não mexe. */
function saveGuilds(discordId,guilds,now=Date.now()){
  if(!ID.test(String(discordId||""))||!Array.isArray(guilds))return 0;
  const rows=[];
  for(const g of guilds.slice(0,MAX_GUILDS)){
    if(!g||!ID.test(String(g.id||"")))continue;
    rows.push([String(g.id),clip(g.name,100)||"(sem nome)",ICON.test(String(g.icon||""))?g.icon:null,g.owner===true?1:0]);
  }
  store.tx(()=>{
    store.run("DELETE FROM discord_user_guilds WHERE discord_id=?",String(discordId));
    for(const r of rows)store.run("INSERT OR IGNORE INTO discord_user_guilds(discord_id,guild_id,name,icon,owner,seen_at) VALUES(?,?,?,?,?,?)",String(discordId),...r,now);
    store.run("UPDATE user_accounts SET guilds_synced_at=? WHERE discord_id=?",now,String(discordId));
  });
  try{require("./hidra-memoria").guildAlerts(discordId,{now});}catch(error){console.error("[HIDRA] memória (servidores):",error.message);}
  return rows.length;
}

/** Data de criação da conta do Discord, tirada do próprio ID (snowflake). */
function createdAt(discordId){
  try{return Number((BigInt(String(discordId))>>22n)+1420070400000n);}catch{return 0;}
}

/** Tudo da aba Discord de um jogador. */
function forPlayer(discordId){
  const id=String(discordId||"");
  const acc=ID.test(id)?store.row("SELECT discord_id,username,display_name,avatar_hash,created_at,last_login_at,guilds_synced_at FROM user_accounts WHERE discord_id=?",id):null;
  const guilds=ID.test(id)?store.all(`SELECT g.guild_id,g.name,g.icon,g.owner,g.seen_at,b.note bad_note,b.marked_at bad_at,
      (SELECT COUNT(*) FROM discord_user_guilds o WHERE o.guild_id=g.guild_id AND o.discord_id<>g.discord_id) others
    FROM discord_user_guilds g LEFT JOIN hidra_bad_guilds b ON b.guild_id=g.guild_id
    WHERE g.discord_id=? ORDER BY (b.guild_id IS NULL),g.name COLLATE NOCASE`,id):[];
  for(const g of guilds){g.keyword=keyword(g.name);g.bad=g.bad_at!=null;}
  guilds.sort((a,b)=>(b.bad-a.bad)||(Boolean(b.keyword)-Boolean(a.keyword))||a.name.localeCompare(b.name,"pt-BR"));
  return {account:acc?{id,username:acc.username,display_name:acc.display_name,avatar_hash:acc.avatar_hash,
      site_since:acc.created_at,last_login:acc.last_login_at,guilds_synced_at:acc.guilds_synced_at||0}:null,
    discord_created_at:createdAt(id),guilds,
    counts:{total:guilds.length,bad:guilds.filter(g=>g.bad).length,keyword:guilds.filter(g=>!g.bad&&g.keyword).length}};
}

/** Contas do site que estão num servidor (para "quem mais está aqui"). */
function membersOf(guildId,limit=100){
  if(!ID.test(String(guildId||"")))return [];
  return store.all(`SELECT g.discord_id,a.display_name,a.username FROM discord_user_guilds g LEFT JOIN user_accounts a ON a.discord_id=g.discord_id
    WHERE g.guild_id=? ORDER BY a.display_name COLLATE NOCASE LIMIT ?`,String(guildId),Math.min(500,Math.max(1,Number(limit)||100)));
}

/** Staff marca/desmarca um servidor como de cheat (vale para todos). */
function markGuild(guildId,staffId,{note="",now=Date.now()}={}){
  const {HidraError}=require("./hidra-ac");
  if(!ID.test(String(guildId||"")))throw new HidraError(400,"invalid_guild","Servidor inválido.");
  const seen=store.row("SELECT name FROM discord_user_guilds WHERE guild_id=? LIMIT 1",String(guildId));
  if(!seen)throw new HidraError(404,"unknown_guild","Nenhum jogador está nesse servidor.");
  store.run(`INSERT INTO hidra_bad_guilds(guild_id,name,note,marked_by,marked_at) VALUES(?,?,?,?,?)
    ON CONFLICT(guild_id) DO UPDATE SET name=excluded.name,note=excluded.note,marked_by=excluded.marked_by,marked_at=excluded.marked_at`,
    String(guildId),seen.name,clip(note,200),String(staffId),now);
  store.audit("hidra.discord.guild_marked",String(guildId),String(staffId),seen.name);
  try{require("./hidra-memoria").guildMarked(guildId,{now});}catch(error){console.error("[HIDRA] memória (servidor marcado):",error.message);}
  return true;
}
function unmarkGuild(guildId,staffId){
  const r=store.run("DELETE FROM hidra_bad_guilds WHERE guild_id=?",String(guildId||""));
  if(r.changes)store.audit("hidra.discord.guild_unmarked",String(guildId),String(staffId),"");
  return r.changes>0;
}
/** Servidores marcados, com quantas contas do site estão em cada um. */
function badGuilds(){
  return store.all(`SELECT b.*,(SELECT COUNT(*) FROM discord_user_guilds g WHERE g.guild_id=b.guild_id) members
    FROM hidra_bad_guilds b ORDER BY b.marked_at DESC`);
}

/*
 * Convite público (dono, 2026-12-03: "clicar no nome e aparecer o link onde eu entro"). O login do Discord não traz
 * link de convite; só existe link pronto quando o servidor deixa o "widget" ligado com um canal de convite.
 * Pergunta ao Discord (sem login, só o ID público do servidor) e guarda a resposta por 10 min.
 */
const inviteCache=new Map();
const INVITE_URL=/^https:\/\/(discord\.com\/invite|discord\.gg)\/[A-Za-z0-9-]{2,40}$/;
async function publicInvite(guildId,{fetchImpl=globalThis.fetch,now=Date.now()}={}){
  const id=String(guildId||"");
  if(!ID.test(id))return null;
  const hit=inviteCache.get(id);
  if(hit&&now-hit.at<10*60000)return hit.url;
  let url=null;
  try{
    const r=await fetchImpl("https://discord.com/api/v10/guilds/"+id+"/widget.json",{signal:AbortSignal.timeout(5000),headers:{"User-Agent":"BlackHoleHidra/1.0"}});
    if(r.ok){const j=await r.json();if(j&&INVITE_URL.test(String(j.instant_invite||"")))url=String(j.instant_invite);}
  }catch{url=null;}
  inviteCache.set(id,{at:now,url});
  if(inviteCache.size>2000)inviteCache.clear();
  return url;
}
module.exports={publicInvite,saveGuilds,forPlayer,membersOf,markGuild,unmarkGuild,badGuilds,keyword,createdAt,KEYWORDS};
