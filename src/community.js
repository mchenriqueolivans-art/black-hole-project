"use strict";
// BLACK HOLE CUP: identidade Discord, sessoes persistentes e guildas de jogadores.
// Nenhuma senha local: a identidade e verificada exclusivamente pelo Discord OAuth2.
const crypto=require("node:crypto");
const store=require("./store");
const games=require("./games");
const {safeReturnPath}=require("./validate");
const {semDirecao}=require("./security");
const db=store.db;
const hash=value=>crypto.createHash("sha256").update(value).digest("hex");
const random=bytes=>crypto.randomBytes(bytes).toString("hex");
const ID=/^\d{16,22}$/;

db.exec(`CREATE TABLE IF NOT EXISTS user_accounts (
 discord_id TEXT PRIMARY KEY,
 username TEXT NOT NULL,
 display_name TEXT NOT NULL,
 avatar_hash TEXT,
 game_name TEXT NOT NULL DEFAULT '',
 bio TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 last_login_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS account_sessions (
 token_hash TEXT PRIMARY KEY,
 discord_id TEXT NOT NULL REFERENCES user_accounts(discord_id) ON DELETE CASCADE,
 csrf TEXT NOT NULL,
 is_admin INTEGER NOT NULL DEFAULT 0,
 expires_at INTEGER NOT NULL,
 admin_expires_at INTEGER NOT NULL DEFAULT 0,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS account_sessions_expiry ON account_sessions(expires_at);
CREATE TABLE IF NOT EXISTS oauth_login_states (
 state_hash TEXT PRIMARY KEY,
 destination TEXT NOT NULL CHECK(destination IN ('account','admin')),
 expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS oauth_states_expiry ON oauth_login_states(expires_at);
CREATE TABLE IF NOT EXISTS esports_guilds (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 owner_discord_id TEXT NOT NULL REFERENCES user_accounts(discord_id),
 name TEXT NOT NULL UNIQUE COLLATE NOCASE,
 tag TEXT NOT NULL UNIQUE COLLATE NOCASE,
 description TEXT NOT NULL DEFAULT '',
 invite_hash TEXT NOT NULL UNIQUE,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS esports_guild_members (
 guild_id INTEGER NOT NULL REFERENCES esports_guilds(id) ON DELETE CASCADE,
 discord_id TEXT NOT NULL REFERENCES user_accounts(discord_id),
 role TEXT NOT NULL CHECK(role IN ('owner','member')),
 joined_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(guild_id,discord_id)
);
CREATE INDEX IF NOT EXISTS esports_members_user ON esports_guild_members(discord_id);
CREATE TABLE IF NOT EXISTS player_claims(
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 player_id INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
 discord_id TEXT NOT NULL REFERENCES user_accounts(discord_id),
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
 requested_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 decided_at TEXT,
 UNIQUE(player_id,discord_id)
);
CREATE INDEX IF NOT EXISTS player_claims_discord ON player_claims(discord_id,status);
`);
if(!db.prepare("PRAGMA table_info(players)").all().some(c=>c.name==="discord_id"))
  db.exec("ALTER TABLE players ADD COLUMN discord_id TEXT");
db.exec("CREATE INDEX IF NOT EXISTS players_discord_id ON players(discord_id)");
if(!db.prepare("PRAGMA table_info(esports_guilds)").all().some(c=>c.name==="game_id"))
  db.exec("ALTER TABLE esports_guilds ADD COLUMN game_id TEXT NOT NULL DEFAULT 'legacy'");
db.exec("CREATE INDEX IF NOT EXISTS esports_guilds_by_game ON esports_guilds(game_id)");

db.exec(`UPDATE players SET discord_id=(
 SELECT captain_discord_id FROM registrations WHERE registrations.id=players.registration_id
) WHERE role='capitão' AND discord_id IS NULL`);

// A linha de base acima existe; daqui em diante o esquema evolui por migrações versionadas.
require("./migrations").runMigrations(db);

// Ficha pública: idade (data de nascimento), títulos e redes sociais. Guardada em
// user_accounts.profile_json como JSON validado na escrita (updateFicha). A leitura
// devolve account.profile já como objeto; JSON corrompido vira {} (nunca lança).
const SOCIAL_KEYS=Object.freeze(["youtube","tiktok","twitch","instagram","livepix","discord"]);
function parseProfile(json){
  try{const p=JSON.parse(json||"{}");return p&&typeof p==="object"&&!Array.isArray(p)?p:{};}
  catch(_){return {};}
}
function account(discordId) {
  if(!ID.test(String(discordId||""))) return null;
  const row=store.row("SELECT * FROM user_accounts WHERE discord_id=?",String(discordId));
  if(row) row.profile=parseProfile(row.profile_json);
  return row;
}
function httpsUrl(value){
  if(typeof value!=="string")return "";
  const s=value.trim();
  if(!s||s.length>300)return "";
  try{const u=new URL(s);return u.protocol==="https:"?u.href:"";}catch(_){return "";}
}
/** Normaliza títulos concedidos pelo ADM: [{title, year?, icon?}] saneado e limitado. */
const MAX_HIGHLIGHTS=4;
/**
 * Normaliza highlights [{url,title}]: só https, título até 60 caracteres, no máximo 4.
 * strict=true (dados do formulário) recusa link inválido com erro claro; a leitura de
 * dados antigos (strict=false) apenas descarta o que não for válido.
 */
function sanitizeHighlights(arr,{strict=false}={}){
  if(!Array.isArray(arr))return [];
  const out=[];
  for(const item of arr){
    if(!item||typeof item!=="object")continue;
    const raw=typeof item.url==="string"?item.url.trim():"";
    const title=String(item.title==null?"":item.title).replace(/[\r\n\t<>]+/g," ").trim().slice(0,60);
    if(!raw){if(strict&&title)throw new Error("Informe o link do vídeo do highlight \""+title+"\".");continue;}
    const url=httpsUrl(raw);
    if(!url){if(strict)throw new Error("Link de highlight inválido: use um endereço https.");continue;}
    if(out.some(h=>h.url===url))continue;
    out.push(title?{url,title}:{url});
    if(out.length>=MAX_HIGHLIGHTS)break;
  }
  return out;
}
function sanitizeTitles(arr){
  if(!Array.isArray(arr)) return [];
  const nowY=new Date().getFullYear();
  return arr.filter(t=>t&&typeof t.title==="string"&&t.title.trim()).slice(0,20)
    .map(t=>{
      const out={title:t.title.trim().slice(0,120)};
      const y=Number(t.year);
      if(Number.isInteger(y)&&y>=1970&&y<=nowY+1) out.year=y;
      if(typeof t.icon==="string"&&/^[a-z0-9-]{1,40}$/.test(t.icon)) out.icon=t.icon;
      return out;
    });
}
/**
 * Salva a ficha editável pelo jogador: idade (data AAAA-MM-DD, real e não futura) e
 * redes (apenas URLs https). Campos vazios limpam esses itens. Os TÍTULOS NÃO são
 * tocados aqui — são concedidos só pelo ADM (adminSetTitles) e ficam preservados.
 */
const SETUP_KEYS=Object.freeze(["keyboard","mouse","mousepad","monitor","headset","phone","controller"]);
const MAX_SETUP=5;
const inAnyGuild=discordId=>store.row("SELECT COUNT(*) n FROM esports_guild_members WHERE discord_id=?",String(discordId)).n>0;
/** Ao entrar ou criar guilda, o aviso "Busco guilda" sai do perfil. */
function clearLookingForGuild(discordId){
  // Entrou numa guilda: os pedidos que ainda esperavam resposta em outras deixam de valer.
  store.run("UPDATE esports_guild_join_requests SET status='cancelled',decided_at=CURRENT_TIMESTAMP WHERE discord_id=? AND status='pending'",String(discordId));
  const current=account(discordId);
  if(!current)return;
  const profile=parseProfile(current.profile_json);
  if(!Array.isArray(profile.roles)||!profile.roles.includes("lfg"))return;
  profile.roles=profile.roles.filter(role=>role!=="lfg");
  if(!profile.roles.length)delete profile.roles;
  store.run("UPDATE user_accounts SET profile_json=? WHERE discord_id=?",JSON.stringify(profile),String(discordId));
}
function updateFicha(discordId,values={}){
  const current=account(discordId);
  if(!current) throw new Error("Conta nao encontrada.");
  const profile={};
  const bd=String(values.birthdate||"").trim();
  if(bd){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(bd)) throw new Error("Data de nascimento invalida: use AAAA-MM-DD.");
    const [y,mo,d]=bd.split("-").map(Number);
    const dt=new Date(Date.UTC(y,mo-1,d));
    const real=dt.getUTCFullYear()===y&&dt.getUTCMonth()===mo-1&&dt.getUTCDate()===d;
    if(!real||y<1900) throw new Error("Data de nascimento invalida.");
    if(dt.getTime()>Date.now()) throw new Error("Data de nascimento no futuro.");
    profile.birthdate=bd;
  }
  // Selo de verificado também é do ADM: o formulário do jogador nunca concede nem remove.
  if(current.profile&&current.profile.verified===true) profile.verified=true;
  // Marca de "dica de boas-vindas já mostrada": também não vem do formulário.
  if(current.profile&&current.profile.welcomed===true) profile.welcomed=true;
  // Títulos são do ADM: preserva os já concedidos (nunca vêm do formulário do jogador).
  const kept=sanitizeTitles(current.profile&&current.profile.titles);
  if(kept.length) profile.titles=kept;
  const socials={};
  const inSoc=values.socials&&typeof values.socials==="object"?values.socials:{};
  for(const key of SOCIAL_KEYS){const url=httpsUrl(inSoc[key]);if(url)socials[key]=url;}
  if(Object.keys(socials).length) profile.socials=socials;
  // Rede "Extra": nome livre (curto, sem quebra de linha) + link https. Só vale com os dois.
  const extraIn=values.socialExtra&&typeof values.socialExtra==="object"?values.socialExtra:{};
  const extraUrl=httpsUrl(extraIn.url);
  const extraName=String(extraIn.name==null?"":extraIn.name).replace(/[\u0000-\u001f\u007f<>]+/g," ").replace(/\s+/g," ").trim().slice(0,24);
  if(String(extraIn.url||"").trim()&&!extraUrl) throw new Error("O link extra precisa começar com https://");
  if(extraUrl&&!extraName) throw new Error("Dê um nome para o link extra.");
  if(extraUrl&&extraName) profile.socialExtra={name:extraName,url:extraUrl};
  // Ficha profissional: textos curtos saneados (aparelho/país/estado) e atuação.
  const short=(v,max)=>String(v==null?"":v).replace(/[\r\n\t]+/g," ").trim().slice(0,max);
  const device=short(values.device,48); if(device) profile.device=device;
  const country=short(values.country,56); if(country) profile.country=country;
  const state=short(values.state,56); if(state) profile.state=state;
  const roles=[];
  if(values.creator) roles.push("creator");
  if(values.pro) roles.push("pro");
  // "Busco guilda": só para quem não está em nenhuma guilda.
  if(values.lfg&&!inAnyGuild(discordId)) roles.push("lfg");
  if(roles.length) profile.roles=roles;
  // Setup: nome do equipamento por tipo (só os tipos conhecidos, texto curto).
  const setup={};
  const inSetup=values.setup&&typeof values.setup==="object"?values.setup:{};
  for(const key of SETUP_KEYS){const name=short(inSetup[key],48);if(name)setup[key]=name;}
  // Regra do dono (2026-12-05): no máximo 5 periféricos no setup.
  if(Object.keys(setup).length>MAX_SETUP){const e=new Error("Escolha no máximo "+MAX_SETUP+" periféricos no setup.");e.expose=true;throw e;}
  if(Object.keys(setup).length) profile.setup=setup;
  // Highlights (vídeos de jogadas): até 4 links https com título curto. Quando o
  // formulário não envia o campo, os highlights já salvos são preservados.
  const hl=values.highlights===undefined?current.profile&&current.profile.highlights:values.highlights;
  const highlights=sanitizeHighlights(hl,{strict:values.highlights!==undefined});
  if(highlights.length) profile.highlights=highlights;
  // Biografia: coluna própria (texto livre, até 240). Só mexe quando o form enviou o campo.
  if(values.bio!==undefined){
    const bio=String(values.bio||"").replace(/\r\n/g,"\n").trim().slice(0,240);
    store.run("UPDATE user_accounts SET bio=? WHERE discord_id=?",bio,discordId);
  }
  store.run("UPDATE user_accounts SET profile_json=? WHERE discord_id=?",JSON.stringify(profile),discordId);
  return account(discordId);
}
/**
 * S\u00f3 as redes (aba "Crie sua bio" do afiliado HIDRA, dono 13 Dez 2026): troca socials e o link extra
 * e mant\u00e9m o resto do perfil como est\u00e1. Valida tudo antes de gravar.
 */
function updateSocials(discordId,{socials:inSoc={},socialExtra:extraIn={}}={}){
  const current=account(discordId);
  if(!current) throw new Error("Conta nao encontrada.");
  const fail=m=>{const e=new Error(m);e.expose=true;return e;};
  const socials={};
  for(const key of SOCIAL_KEYS){
    const raw=String(inSoc&&inSoc[key]||"").trim();if(!raw)continue;
    const url=httpsUrl(raw);if(!url)throw fail("O link do "+({youtube:"YouTube",tiktok:"TikTok",twitch:"Twitch",instagram:"Instagram",livepix:"LivePix",discord:"Discord"}[key]||key)+" precisa come\u00e7ar com https://");
    socials[key]=url;
  }
  const extraUrl=httpsUrl(extraIn&&extraIn.url);
  const extraName=String(extraIn&&extraIn.name||"").replace(/[\u0000-\u001f\u007f<>]+/g," ").replace(/\s+/g," ").trim().slice(0,24);
  if(String(extraIn&&extraIn.url||"").trim()&&!extraUrl) throw fail("O link extra precisa come\u00e7ar com https://");
  if(extraUrl&&!extraName) throw fail("D\u00ea um nome para o link extra.");
  const profile=parseProfile(current.profile_json);
  if(Object.keys(socials).length) profile.socials=socials; else delete profile.socials;
  if(extraUrl&&extraName) profile.socialExtra={name:extraName,url:extraUrl}; else delete profile.socialExtra;
  store.run("UPDATE user_accounts SET profile_json=? WHERE discord_id=?",JSON.stringify(profile),discordId);
  return account(discordId);
}
/**
 * Concede/atualiza os títulos de uma conta (uso do ADM; viram tags/símbolos no perfil).
 * titles: array de {title, year?, icon?}. Lista vazia remove todos. Preserva idade e redes.
 */
function adminSetTitles(discordId,titles){
  const current=account(discordId);
  if(!current) throw new Error("Conta nao encontrada.");
  const profile=parseProfile(current.profile_json);
  const clean=sanitizeTitles(titles);
  if(clean.length) profile.titles=clean; else delete profile.titles;
  store.run("UPDATE user_accounts SET profile_json=? WHERE discord_id=?",JSON.stringify(profile),discordId);
  return account(discordId);
}
/** Concede ou retira o selo de verificado (uso do ADM, pelo painel). */
/**
 * Dica de boas-vindas: devolve true UMA única vez, logo depois de a conta ser criada
 * (até 30 min), e grava que já foi mostrada. Depois disso é sempre false.
 */
function claimWelcomeHint(discordId){
  const current=account(discordId);
  if(!current)return false;
  const profile=parseProfile(current.profile_json);
  if(profile.welcomed===true)return false;
  const created=Date.parse(String(current.created_at||"").replace(" ","T")+"Z");
  const fresh=Number.isFinite(created)&&Date.now()-created<30*60*1000;
  profile.welcomed=true;
  store.run("UPDATE user_accounts SET profile_json=? WHERE discord_id=?",JSON.stringify(profile),String(discordId));
  return fresh;
}
function adminSetVerified(discordId,on,adminId=""){
  const current=account(discordId);
  if(!current) throw new Error("Conta não encontrada. A pessoa precisa ter entrado no site ao menos uma vez.");
  const profile=parseProfile(current.profile_json);
  if(on) profile.verified=true; else delete profile.verified;
  store.run("UPDATE user_accounts SET profile_json=? WHERE discord_id=?",JSON.stringify(profile),String(discordId));
  store.audit(on?"account.verified.granted":"account.verified.removed",0,String(adminId||""),String(discordId));
  return account(discordId);
}
const isVerified=row=>parseProfile(row&&row.profile_json).verified===true;
/** Contas com o selo, em ordem de nome. */
function verifiedAccounts(){
  return store.all("SELECT discord_id,display_name,username,profile_json FROM user_accounts WHERE profile_json LIKE '%\"verified\":true%' ORDER BY display_name COLLATE NOCASE LIMIT 500")
    .filter(isVerified);
}
/** Busca contas por nome, @usuário ou ID do Discord (até 20), para o painel. */
function searchAccounts(query){
  const q=semDirecao(query).trim().replace(/^@/,"").slice(0,80);
  if(q.length<2) return [];
  const like="%"+q.replace(/[\\%_]/g,m=>"\\"+m)+"%";
  return store.all("SELECT discord_id,display_name,username,profile_json FROM user_accounts WHERE discord_id=? OR display_name LIKE ? ESCAPE '\\' OR username LIKE ? ESCAPE '\\' ORDER BY display_name COLLATE NOCASE LIMIT 20",q,like,like)
    .map(row=>({...row,verified:isVerified(row)}));
}
function avatarUrl(user) {
  if(!user || !ID.test(String(user.discord_id))) return "";
  if(/^(a_)?[a-f0-9]{32}$/.test(user.avatar_hash||""))
    return `https://cdn.discordapp.com/avatars/${user.discord_id}/${user.avatar_hash}.webp?size=256`;
  return `https://cdn.discordapp.com/embed/avatars/${Number(BigInt(user.discord_id)%6n)}.png`;
}
function syncDiscordProfile(raw) {
  const id=String(raw?.id||"");
  if(!ID.test(id)||typeof raw.username!=="string") throw new Error("Perfil Discord invalido.");
  const username=raw.username.slice(0,80);
  const name=semDirecao(raw.global_name||raw.username).slice(0,80); // sem controles de direção (auditoria, 2026-12-06)
  const avatar=/^(a_)?[a-f0-9]{32}$/.test(raw.avatar||"")?raw.avatar:null;
  store.run(`INSERT INTO user_accounts(discord_id,username,display_name,avatar_hash)
    VALUES(?,?,?,?) ON CONFLICT(discord_id) DO UPDATE SET
    username=excluded.username,display_name=excluded.display_name,
    avatar_hash=excluded.avatar_hash,last_login_at=CURRENT_TIMESTAMP`,
    id,username,name,avatar);
  return account(id);
}
function oauthBegin(destination="account",returnTo=null) {
  if(!["account","admin"].includes(destination)) throw new Error("Destino invalido");
  const state=random(32);
  store.run("DELETE FROM oauth_login_states WHERE expires_at<?",Date.now());
  // Só caminho interno validado é guardado; qualquer outra coisa vira NULL.
  store.run("INSERT INTO oauth_login_states(state_hash,destination,expires_at,return_to) VALUES(?,?,?,?)",
    hash(state),destination,Date.now()+300000,safeReturnPath(returnTo));
  return state;
}
/** Consome o state (uso único). Devolve {destination,returnTo} ou null se inválido/expirado. */
function oauthFinish(state) {
  if(!/^[a-f0-9]{64}$/.test(String(state||""))) return null;
  return store.tx(()=>{
    const key=hash(state);
    const record=store.row("SELECT destination,expires_at,return_to FROM oauth_login_states WHERE state_hash=?",key);
    store.run("DELETE FROM oauth_login_states WHERE state_hash=?",key);
    if(!record||record.expires_at<=Date.now()) return null;
    // Revalida na leitura: o banco não é tratado como fonte confiável para redirecionar.
    return {destination:record.destination,returnTo:safeReturnPath(record.return_to)};
  });
}
function oauthConsume(state) {
  return oauthFinish(state)?.destination||null;
}
function newSession(discordId,isAdmin=false) {
  if(!account(discordId)) throw new Error("Conta Discord nao encontrada.");
  const token=random(32),csrf=random(32);
  const now=Date.now(),expiresAt=now+14*86400000;
  store.run("DELETE FROM account_sessions WHERE expires_at<?",now);
  // Substitui excesso de sessoes anteriores sem afetar outras contas.
  const old=store.all("SELECT token_hash FROM account_sessions WHERE discord_id=? ORDER BY expires_at DESC LIMIT -1 OFFSET 8",discordId);
  for(const s of old) store.run("DELETE FROM account_sessions WHERE token_hash=?",s.token_hash);
  store.run(`INSERT INTO account_sessions(token_hash,discord_id,csrf,is_admin,expires_at,admin_expires_at)
    VALUES(?,?,?,?,?,?)`,hash(token),discordId,csrf,isAdmin?1:0,expiresAt,isAdmin?now+ADMIN_IDLE_MS:0);
  return {token,csrf,expiresAt};
}
/** Painel: 30 minutos sem uso derruba; cada uso renova (dono, 2026-12-02). */
const ADMIN_IDLE_MS=30*60*1000;
/** uso:false = pedido que a página faz sozinha: lê a sessão sem contar como uso do painel. */
function getSession(token,{uso=true}={}) {
  if(!/^[a-f0-9]{64}$/.test(String(token||""))) return null;
  const s=store.row(`SELECT s.*,a.display_name,a.username,a.avatar_hash,a.game_name
    FROM account_sessions s JOIN user_accounts a ON a.discord_id=s.discord_id
    WHERE s.token_hash=? AND s.expires_at>?`,hash(token),Date.now());
  if(!s) return null;
  const now=Date.now();
  // Renova a janela do painel enquanto está em uso (grava no máximo 1 vez por minuto).
  if(uso&&s.is_admin&&s.admin_expires_at>now&&s.admin_expires_at-now<ADMIN_IDLE_MS-60000){
    s.admin_expires_at=now+ADMIN_IDLE_MS;
    store.run("UPDATE account_sessions SET admin_expires_at=? WHERE token_hash=?",s.admin_expires_at,s.token_hash);
  }
  return {userId:s.discord_id,username:s.display_name,csrf:s.csrf,
    isAdmin:!!s.is_admin&&s.admin_expires_at>Date.now(),
    // Entrou como organização, mas a hora de painel venceu: basta entrar de novo.
    adminExpired:!!s.is_admin&&!(s.admin_expires_at>Date.now()),avatar:avatarUrl({
      discord_id:s.discord_id,avatar_hash:s.avatar_hash
    }),gameName:s.game_name,expiresAt:s.expires_at};
}
/**
 * No início do processo: cai a sessão de painel de quem NÃO está mais em ADMIN_DISCORD_IDS (keep).
 * Quem continua na lista segue logado após uma publicação (até 30 min sem uso). Sem lista: cai tudo.
 */
function revokeAdminSessions(keep=new Set()){
  const ids=[...keep].map(String).filter(id=>/^\d{16,22}$/.test(id));
  if(!ids.length){store.run("UPDATE account_sessions SET is_admin=0,admin_expires_at=0 WHERE is_admin=1");return;}
  store.run(`UPDATE account_sessions SET is_admin=0,admin_expires_at=0 WHERE is_admin=1 AND discord_id NOT IN (${ids.map(()=>"?").join(",")})`,...ids);
}
function dropSession(token) {
  if(/^[a-f0-9]{64}$/.test(String(token||"")))
    store.run("DELETE FROM account_sessions WHERE token_hash=?",hash(token));
}
function editProfile(discordId,values) {
  const current=account(discordId);
  if(!current) throw new Error("Conta nao encontrada.");
  const gameName=String(values.gameName||"").trim();
  const bio=String(values.bio||"").trim();
  if(gameName.length>40 || /[\r\n<>]/.test(gameName)) throw new Error("Nome de jogador invalido (ate 40 caracteres).");
  if(bio.length>240) throw new Error("Biografia com limite de 240 caracteres.");
  store.run("UPDATE user_accounts SET game_name=?,bio=? WHERE discord_id=?",gameName,bio,discordId);
  return account(discordId);
}
function guild(id) {
  if(!Number.isSafeInteger(Number(id)) || Number(id)<1) return null;
  return store.row(`SELECT g.*,a.display_name owner_name
    FROM esports_guilds g JOIN user_accounts a ON a.discord_id=g.owner_discord_id
    WHERE g.id=?`,Number(id));
}
function guildsFor(discordId) {
  return store.all(`SELECT g.id,g.name,g.tag,g.description,g.game_id,g.logo_url,g.owner_discord_id,m.role,m.joined_at,
    (SELECT COUNT(*) FROM esports_guild_members WHERE guild_id=g.id) member_count
    FROM esports_guild_members m JOIN esports_guilds g ON g.id=m.guild_id
    WHERE m.discord_id=? ORDER BY m.joined_at DESC`,discordId);
}
function guildGames(guildId){
  return store.all("SELECT game_id FROM guild_games WHERE guild_id=? AND active=1 ORDER BY game_id",Number(guildId)).map(r=>r.game_id);
}
function guildsForGame(discordId,gameId){
  const id=games.requireGame(gameId,{allowLegacy:true});
  return guildsFor(discordId).filter(g=>store.row(`SELECT 1 x FROM guild_games gg
    WHERE gg.guild_id=? AND gg.game_id=? AND gg.active=1 AND (?=1 OR EXISTS
      (SELECT 1 FROM guild_member_games mg WHERE mg.guild_id=gg.guild_id AND mg.game_id=gg.game_id AND mg.discord_id=?))`,g.id,id,g.owner_discord_id===String(discordId)?1:0,String(discordId)));
}
function memberGames(guildId,userId){
  return store.all("SELECT mg.game_id FROM guild_member_games mg JOIN guild_games gg ON gg.guild_id=mg.guild_id AND gg.game_id=mg.game_id WHERE mg.guild_id=? AND mg.discord_id=? AND gg.active=1 ORDER BY mg.game_id",Number(guildId),String(userId)).map(r=>r.game_id);
}
function setGuildGames(guildId,ownerId,gameIds){
  const g=guild(guildId);
  if(!g||g.owner_discord_id!==String(ownerId))throw new Error("Só o líder escolhe os jogos representados pela guilda.");
  const selected=[...new Set((Array.isArray(gameIds)?gameIds:[]).map(id=>games.requireGame(id,{allowLegacy:id===g.game_id})))];
  if(!selected.includes(g.game_id))throw new Error("Mantenha o jogo principal da guilda selecionado.");
  if(selected.some(id=>GUILDS_SOON.has(id)))throw new Error("Esse jogo ainda não está disponível para guildas.");
  return store.tx(()=>{
    for(const id of selected){
      if(store.row(`SELECT 1 x FROM guild_games gg JOIN esports_guilds other ON other.id=gg.guild_id
        WHERE gg.game_id=? AND gg.active=1 AND gg.guild_id<>? AND other.tag=? COLLATE NOCASE`,id,g.id,g.tag))
        throw new Error("Já existe outra guilda com esta TAG neste jogo.");
      if(store.row(`SELECT 1 x FROM esports_guilds other JOIN guild_games gg ON gg.guild_id=other.id
        WHERE other.owner_discord_id=? AND other.id<>? AND gg.game_id=? AND gg.active=1`,String(ownerId),g.id,id))
        throw new Error("Você já lidera outra guilda neste jogo.");
    }
    const removing=guildGames(g.id).filter(id=>!selected.includes(id));
    if(removing.length&&store.row(`SELECT 1 x FROM registrations r JOIN tournaments t ON t.id=r.tournament_id
      WHERE r.esports_guild_id=? AND r.status IN ('pending','confirmed') AND t.status NOT IN ('finished','cancelled') LIMIT 1`,g.id))
      throw new Error("Finalize as inscrições em andamento antes de remover um jogo da guilda.");
    for(const id of selected){store.run("INSERT OR IGNORE INTO guild_games(guild_id,game_id) VALUES(?,?)",g.id,id);store.run("UPDATE guild_games SET active=1 WHERE guild_id=? AND game_id=?",g.id,id);}
    store.run("UPDATE guild_games SET active=0 WHERE guild_id=? AND game_id<>?",g.id,g.game_id);
    for(const id of selected)store.run("UPDATE guild_games SET active=1 WHERE guild_id=? AND game_id=?",g.id,id);
    for(const id of selected)store.run("INSERT OR IGNORE INTO guild_member_games(guild_id,discord_id,game_id) VALUES(?,?,?)",g.id,g.owner_discord_id,id);
    store.audit("esports.guild.games",g.id,String(ownerId),selected.join(","));
    return selected;
  });
}
function setGuildMemberGames(guildId,actorId,targetId,gameIds){
  const g=guild(guildId);
  if(!g)throw new Error("Guilda inexistente.");
  if(!require("./guild-teams").canManage(g,actorId))throw new Error("Só o líder e os sublíderes organizam os jogos dos integrantes.");
  targetId=String(targetId||"");
  if(!member(g.id,targetId))throw new Error("Jogador não faz parte desta guilda.");
  const selected=[...new Set((Array.isArray(gameIds)?gameIds:[]).map(id=>games.requireGame(id)))];
  if(selected.some(id=>GUILDS_SOON.has(id)))throw new Error("Esse jogo ainda não está disponível para guildas.");
  return store.tx(()=>{
    for(const id of selected){
      if(!guildGames(g.id).includes(id))throw new Error("Ative esse jogo nas configurações da guilda antes de escalar jogadores.");
      if(store.row(`SELECT 1 x FROM esports_guild_members m JOIN guild_games gg ON gg.guild_id=m.guild_id
        WHERE m.discord_id=? AND m.role='owner' AND m.guild_id<>? AND gg.game_id=? AND gg.active=1`,g.owner_discord_id,g.id,id))
        throw new Error("O líder já possui outra guilda neste jogo.");
      if(targetId!==g.owner_discord_id&&store.row(`SELECT 1 x FROM guild_member_games mg JOIN esports_guild_members m
        ON m.guild_id=mg.guild_id AND m.discord_id=mg.discord_id
        JOIN guild_games gg ON gg.guild_id=mg.guild_id AND gg.game_id=mg.game_id
        WHERE mg.discord_id=? AND mg.guild_id<>? AND mg.game_id=? AND gg.active=1 AND m.role='member'`,targetId,g.id,id))
        throw new Error("Este jogador já representa outra guilda neste jogo.");
    }
    store.run("DELETE FROM guild_member_games WHERE guild_id=? AND discord_id=?",g.id,targetId);
    for(const id of selected)store.run("INSERT INTO guild_member_games(guild_id,discord_id,game_id) VALUES(?,?,?)",g.id,targetId,id);
    for(const id of guildGames(g.id))store.run("INSERT OR IGNORE INTO guild_member_games(guild_id,discord_id,game_id) VALUES(?,?,?)",g.id,g.owner_discord_id,id);
    store.audit("esports.guild.member.games",g.id,String(actorId),targetId+":"+selected.join(","));
    return selected;
  });
}
/**
 * Guildas de um jogo, da que mais venceu para a que menos venceu. "Vitórias" = quedas
 * vencidas em campeonatos homologados (arquivo leve). 'search' procura por nome ou TAG.
 */
function guildsByGame(gameId,{search="",limit=48}={}){
  const selected=games.requireGame(gameId,{allowLegacy:true});
  const term=semDirecao(search).replace(/[\u0000-\u001f]+/g," ").trim().slice(0,40);
  const like="%"+term.replace(/[\\%_]/g,ch=>"\\"+ch)+"%";
  const idTerm=/^#?\d{1,9}$/.test(term)?Number(term.replace("#","")):-1;
  return store.all(`SELECT g.id,g.name,g.tag,gg.game_id,g.description,g.logo_url,g.owner_discord_id,
    a.display_name owner_name,
    (SELECT COUNT(*) FROM guild_member_games mg WHERE mg.guild_id=g.id AND mg.game_id=gg.game_id) member_count,
    (SELECT COALESCE(SUM(t.wins),0) FROM tournament_archive_teams t JOIN tournament_archive ar ON ar.id=t.archive_id WHERE t.guild_id=g.id AND ar.game_id=gg.game_id) wins
    FROM esports_guilds g JOIN guild_games gg ON gg.guild_id=g.id JOIN user_accounts a ON a.discord_id=g.owner_discord_id
    WHERE gg.game_id=? AND gg.active=1 AND (?='' OR g.id=? OR g.name LIKE ? ESCAPE '\\' OR g.tag LIKE ? ESCAPE '\\')
    ORDER BY wins DESC,member_count DESC,g.id ASC LIMIT ?`,selected,term,idTerm,like,like,Math.min(48,Math.max(1,Number(limit)||48)));
}
/**
 * Leitura: todas as guildas agrupadas por game_id, sem limite por jogo.
 * Devolve {"fate-trigger":[...],valorant:[...],superhero:[...]} (e `legacy` com includeLegacy);
 * todo jogo do registro vem como chave, com lista vazia se não houver guilda.
 * Cada item: {id,name,tag,game_id,description,member_count}, mais membros primeiro.
 */
function guildsGroupedByGame({includeLegacy=false}={}){
  const ids=games.GAMES.map(game=>game.id);
  if(includeLegacy) ids.push(games.LEGACY.id);
  const grouped=Object.fromEntries(ids.map(id=>[id,[]]));
  const rows=store.all(`SELECT g.id,g.name,g.tag,gg.game_id,g.description,g.logo_url,
    (SELECT COUNT(*) FROM guild_member_games mg WHERE mg.guild_id=g.id AND mg.game_id=gg.game_id) member_count
    FROM esports_guilds g JOIN guild_games gg ON gg.guild_id=g.id AND gg.active=1 ORDER BY member_count DESC,g.id DESC`);
  for(const row of rows) if(Object.hasOwn(grouped,row.game_id)) grouped[row.game_id].push(row);
  return grouped;
}
/** Quantas guildas ativas um jogo tem (o mesmo total da lista de guildsGroupedByGame, com 1 COUNT por índice). */
function guildCountByGame(gameId){
  const selected=games.requireGame(gameId,{allowLegacy:true});
  return Number(store.row(`SELECT COUNT(*) n FROM guild_games gg JOIN esports_guilds g ON g.id=gg.guild_id
    WHERE gg.game_id=? AND gg.active=1`,selected)?.n||0);
}
function featuredBhlMembers(){
  const guild=store.row(`SELECT id FROM esports_guilds
    WHERE lower(name) IN ('black hole','black hole esports')
       OR lower(tag)='bhl'
    ORDER BY CASE WHEN lower(name) IN ('black hole','black hole esports') THEN 0 ELSE 1 END,id LIMIT 1`);
  if(!guild)return [];
  return guildMembers(guild.id).slice(0,8);
}
// Foto e apelido do perfil competitivo em cada cartão. A escolha do perfil é feita aqui no JS: o SQLite do
// Node 22.13 (o do servidor) não aceita a subconsulta correlacionada dentro do LEFT JOIN (2026-12-11).
const ORDER_MEMBERS="CASE WHEN m.role='owner' THEN 0 WHEN m.is_staff=1 THEN 1 WHEN m.member_group='code_vibe' THEN 2 WHEN m.member_group='streamer' THEN 3 ELSE 4 END,a.display_name";
function withProfile(rows,rank){
  if(!rows.length)return rows;
  const ids=[...new Set(rows.map(r=>r.discord_id))];
  const all=store.all(`SELECT discord_id,game_id,nickname,photo_url FROM player_profiles WHERE discord_id IN (${ids.map(()=>"?").join(",")})`,...ids);
  const by=new Map();for(const p of all){if(!by.has(p.discord_id))by.set(p.discord_id,[]);by.get(p.discord_id).push(p);}
  return rows.map(r=>{
    const list=(by.get(r.discord_id)||[]).slice().sort((x,y)=>rank(r,x)-rank(r,y)||String(x.game_id).localeCompare(String(y.game_id)));
    const p=list[0];
    return {...r,profile_nickname:p?p.nickname:null,profile_photo_url:p?p.photo_url:null,profile_game_id:p?p.game_id:null};
  });
}
function guildMembers(guildId) {
  const rows=store.all(`SELECT m.role,m.joined_at,m.custom_role,m.is_staff,m.member_group,a.discord_id,a.display_name,a.username,a.avatar_hash,a.game_name,g.game_id guild_game_id
    FROM esports_guild_members m JOIN user_accounts a ON a.discord_id=m.discord_id
    JOIN esports_guilds g ON g.id=m.guild_id
    WHERE m.guild_id=? ORDER BY ${ORDER_MEMBERS}`,guildId);
  const mine=new Set(store.all("SELECT discord_id||'|'||game_id k FROM guild_member_games WHERE guild_id=?",guildId).map(x=>x.k));
  return withProfile(rows,(r,p)=>p.game_id===r.guild_game_id?0:mine.has(r.discord_id+"|"+p.game_id)?1:2).map(({guild_game_id,...r})=>r);
}
function guildMembersByGame(guildId,gameId){
  const id=games.requireGame(gameId,{allowLegacy:true});
  const rows=store.all(`SELECT m.role,m.joined_at,m.custom_role,m.is_staff,m.member_group,a.discord_id,a.display_name,a.username,a.avatar_hash
    FROM guild_member_games mg JOIN esports_guild_members m ON m.guild_id=mg.guild_id AND m.discord_id=mg.discord_id
    JOIN user_accounts a ON a.discord_id=m.discord_id
    WHERE mg.guild_id=? AND mg.game_id=? ORDER BY CASE WHEN m.role='owner' THEN 0 WHEN m.is_staff=1 THEN 1 ELSE 2 END,a.display_name`,Number(guildId),id);
  return withProfile(rows,(r,p)=>p.game_id===id?0:1);
}
function member(guildId,userId) {
  return store.row("SELECT role,custom_role,is_staff,member_group FROM esports_guild_members WHERE guild_id=? AND discord_id=?",Number(guildId),userId);
}
function normalizeGuildLogo(value){
  const logo=String(value??"").trim();
  if(!logo)return "";
  // Só a imagem enviada pelo site (servida daqui). Link externo não é mais aceito: rastreia
  // quem vê a página e pode trocar de conteúdo depois. Logos externas antigas deixam de aparecer.
  if(/^\/uploads\/guildas\/[1-9]\d{0,14}-[a-f0-9]{32}\.(?:png|jpg|webp)$/.test(logo))return logo;
  throw new Error("Envie a logo como arquivo PNG, JPG ou WebP.");
}
function guildLogo(g){
  try{return normalizeGuildLogo(g?.logo_url||"");}catch{return "";}
}
// Jogos em que ainda não se cria guilda (decisão do dono, 2026-11-20): aparecem como "Em breve".
const GUILDS_SOON=new Set(["gta-vi"]);
// Regra do dono (2026-11-20, ajustada no mesmo dia): UMA guilda POR JOGO. O jogador pode ter
// guilda em jogos diferentes; no mesmo jogo, sai da atual antes de entrar em outra ou criar.
const inGuildOfGame=(discordId,gameId)=>leadsGuildOfGame(discordId,gameId)||joinedGuildOfGame(discordId,gameId);
// Regra do dono (2026-12-01, 23:30): em cada jogo a pessoa pode LIDERAR 1 guilda e PARTICIPAR de outra.
const roleCount=(discordId,gameId,role)=>role==="owner"
  ?store.row("SELECT COUNT(*) n FROM esports_guild_members m JOIN guild_games gg ON gg.guild_id=m.guild_id WHERE m.discord_id=? AND gg.game_id=? AND gg.active=1 AND m.role='owner'",String(discordId),String(gameId)).n
  :store.row("SELECT COUNT(*) n FROM guild_member_games mg JOIN esports_guild_members m ON m.guild_id=mg.guild_id AND m.discord_id=mg.discord_id JOIN guild_games gg ON gg.guild_id=mg.guild_id AND gg.game_id=mg.game_id WHERE mg.discord_id=? AND mg.game_id=? AND gg.active=1 AND m.role='member'",String(discordId),String(gameId)).n;
const leadsGuildOfGame=(discordId,gameId)=>roleCount(discordId,gameId,"owner")>0;
const joinedGuildOfGame=(discordId,gameId)=>roleCount(discordId,gameId,"member")>0;
const LEAD_MESSAGE="Você já lidera uma guilda deste jogo. Em cada jogo dá para ter 1 guilda sua e participar de outra.";
const JOIN_MESSAGE="Você já participa de uma guilda deste jogo. Em cada jogo dá para ter 1 guilda sua e participar de outra: saia dela antes de entrar em uma nova.";
function createGuild(owner,...rest){const created=createGuildRecord(owner,...rest);clearLookingForGuild(owner);return created;}
// O jogo é obrigatório (auditoria, 2026-12-06): sem valor padrão, um jogo inválido que virasse
// undefined não cai mais em "legacy". Guilda no arquivo histórico só pedindo "legacy" com todas as letras.
function createGuildRecord(owner,name,tag,description="",gameId,logoUrl="") {
  const chosenGame=games.requireGame(gameId,{allowLegacy:true});
  if(GUILDS_SOON.has(chosenGame))throw new Error("As guildas deste jogo chegam em breve.");
  const logo=normalizeGuildLogo(typeof logoUrl==="object"?logoUrl?.logoUrl:logoUrl);
  if(!account(owner)) throw new Error("Entre com Discord antes de criar sua guilda.");
  // Controles de direção saem do nome e da TAG (aparecem no chat nos convites; revisão, 2026-12-06).
  name=semDirecao(name||"").trim().replace(/\s+/g," ");
  tag=semDirecao(tag||"").trim().toUpperCase();
  description=semDirecao(description||"").trim();
  if(name.length<3||name.length>48||/[<>\r\n]/.test(name)) throw new Error("Nome de guilda invalido: 3 a 48 caracteres.");
  if(!/^[A-Z0-9]{2,6}$/.test(tag)) throw new Error("A TAG deve ter de 2 a 6 letras ou numeros.");
  if(description.length>300) throw new Error("Descricao de guilda excede 300 caracteres.");
  if(leadsGuildOfGame(owner,chosenGame)) throw new Error(LEAD_MESSAGE);
  // Sem limite de guildas lideradas (dono, 2026-12-01). Por jogo: 1 sua + 1 em que participa.
  const invite=crypto.randomBytes(24).toString("base64url");
  const id=store.tx(()=>{
    if(store.row("SELECT COUNT(*) n FROM esports_guild_members WHERE discord_id=?",owner).n>=10)
      throw new Error("Limite de 10 guildas por conta.");
    // Nome e TAG são únicos POR JOGO (2026-11-23): o mesmo nome/TAG pode existir em jogos
    // diferentes, mas não duas vezes no mesmo jogo. Mensagem clara em vez do erro do banco.
    // Nome repetido é permitido (2026-12-01): cada guilda se distingue pelo seu ID.
    if(store.row("SELECT 1 FROM esports_guilds WHERE game_id=? AND tag=? COLLATE NOCASE",chosenGame,tag))
      throw new Error("Já existe uma guilda com essa TAG neste jogo. Escolha outra TAG.");
    const inserted=store.run("INSERT INTO esports_guilds(owner_discord_id,name,tag,description,invite_hash,game_id,logo_url) VALUES(?,?,?,?,?,?,?)",
      owner,name,tag,description,hash(invite),chosenGame,logo);
    const id=Number(inserted.lastInsertRowid);
    store.run("INSERT INTO esports_guild_members(guild_id,discord_id,role) VALUES(?,?,'owner')",id,owner);
    store.run("INSERT INTO esports_guild_invites(guild_id,code_hash,created_by) VALUES(?,?,?)",id,hash(invite),owner);
    return id;
  });
  return {guild:guild(id),invite};
}
function rotateInvite(guildId,userId) {
  const g=guild(guildId);
  if(!g||g.owner_discord_id!==userId) throw new Error("Somente o lider pode renovar o convite.");
  const invite=crypto.randomBytes(24).toString("base64url");
  store.tx(()=>{
    store.run("UPDATE esports_guild_invites SET revoked=1 WHERE guild_id=? AND revoked=0",g.id);
    store.run("UPDATE esports_guilds SET invite_hash=? WHERE id=?",hash(invite),g.id);
    store.run("INSERT INTO esports_guild_invites(guild_id,code_hash,created_by) VALUES(?,?,?)",g.id,hash(invite),userId);
    store.audit("esports.guild.invite.rotated",g.id,userId);
  });
  return invite;
}
const INVITE_DURATIONS=Object.freeze({"5m":300,"10m":600,"30m":1800,"1h":3600,"24h":86400});
function requireGuildOwner(guildId,ownerId){
  const g=guild(guildId);
  if(!g||g.owner_discord_id!==ownerId)throw new Error("Somente o líder pode gerenciar a guilda.");
  return g;
}
function createInvite(guildId,ownerId,{expiresIn=null,singleUse=false}={}){
  const g=requireGuildOwner(guildId,ownerId);
  if(expiresIn!==null&&!Object.hasOwn(INVITE_DURATIONS,expiresIn))throw new Error("Tempo de expiração inválido.");
  if(typeof singleUse!=="boolean")throw new Error("Opção de uso único inválida.");
  const code=crypto.randomBytes(24).toString("base64url");
  const now=new Date().toISOString();
  const expiresAt=expiresIn===null?null:new Date(Date.now()+INVITE_DURATIONS[expiresIn]*1000).toISOString();
  return store.tx(()=>{
    const count=store.row(`SELECT COUNT(*) n FROM esports_guild_invites WHERE guild_id=? AND revoked=0
      AND (expires_at IS NULL OR expires_at>?) AND (max_uses IS NULL OR uses<max_uses)`,g.id,now).n;
    if(count>=5)throw new Error("Limite de 5 convites ativos. Revogue um convite antes de criar outro.");
    const inserted=store.run("INSERT INTO esports_guild_invites(guild_id,code_hash,created_by,expires_at,max_uses) VALUES(?,?,?,?,?)",
      g.id,hash(code),ownerId,expiresAt,singleUse?1:null);
    store.audit("esports.guild.invite.created",g.id,ownerId,JSON.stringify({expiresIn,singleUse}));
    return {id:Number(inserted.lastInsertRowid),code,guild_id:g.id,expires_at:expiresAt,max_uses:singleUse?1:null,uses:0};
  });
}
function inviteRecord(code){
  if(!/^[a-zA-Z0-9_-]{32}$/.test(String(code||"")))throw new Error("Código de convite inválido.");
  // Todos os hashes antigos entram na tabela pela migração v7; não há fallback
  // a invite_hash que pudesse contornar revogação, validade ou limite de uso.
  const invite=store.row("SELECT * FROM esports_guild_invites WHERE code_hash=?",hash(String(code)));
  if(!invite||invite.revoked||
     (invite.expires_at!==null&&Date.parse(invite.expires_at)<=Date.now())||
     (invite.max_uses!==null&&invite.uses>=invite.max_uses))
    throw new Error("Convite inexistente, revogado, expirado ou esgotado.");
  return invite;
}
function peekInvite(code){
  const invite=inviteRecord(code),g=guild(invite.guild_id);
  if(!g)throw new Error("Convite inexistente ou revogado.");
  return {id:g.id,name:g.name,tag:g.tag,logo:guildLogo(g),game:(games.findGame(g.game_id,{includeLegacy:true})||games.LEGACY).name,
    game_id:g.game_id,memberCount:store.row("SELECT COUNT(*) n FROM esports_guild_members WHERE guild_id=?",g.id).n};
}
// Máximo de membros por guilda (o líder conta). Padrão 100; Fate Trigger tem 30 por
// decisão do dono (19/11/2026). Vale para novas entradas: ninguém é removido.
// Regra do dono (2026-12-05): cada guilda tem até 12 integrantes, em todos os jogos.
const GUILD_MEMBER_LIMIT=12;
const GUILD_MEMBER_LIMITS=Object.freeze({});
// Plano Pro pago em dia (15 Dez 2026): a guilda tem o dobro de vagas.
function guildProActive(guildId){
  if(!guildId)return false;
  return Boolean(store.row("SELECT 1 x FROM guild_plans WHERE guild_id=? AND plan IN ('pro','elite') AND renews_at>?",Number(guildId),new Date().toISOString()));
}
function guildMemberLimit(gameId,guildId=null){const base=GUILD_MEMBER_LIMITS[gameId]||GUILD_MEMBER_LIMIT;return guildProActive(guildId)?base*2:base;}
function joinByInvite(userId,code){const joined=joinByInviteRecord(userId,code);clearLookingForGuild(userId);return joined;}
function joinByInviteRecord(userId,code){
  if(!account(userId))throw new Error("Entre com Discord antes.");
  return store.tx(()=>{
    const invite=inviteRecord(code),g=guild(invite.guild_id);
    if(!g)throw new Error("Convite inexistente ou revogado.");
    if(member(g.id,userId))return {guild:g,already:true};
    // Regra do dono (2026-11-20): cada jogador fica em UMA guilda; para entrar em outra, sai da atual.
    // Vale para novas entradas: quem já estava em mais de uma não é removido.
    if(joinedGuildOfGame(userId,g.game_id))
      throw new Error(JOIN_MESSAGE);
    const limit=guildMemberLimit(g.game_id,g.id);
    if(store.row("SELECT COUNT(*) n FROM esports_guild_members WHERE guild_id=?",g.id).n>=limit)
      throw new Error(`Guilda atingiu seu limite de ${limit} membros.`);
    store.run("INSERT INTO esports_guild_members(guild_id,discord_id,role) VALUES(?,?,'member')",g.id,userId);
    store.run("UPDATE esports_guild_invites SET uses=uses+1 WHERE id=?",invite.id);
    store.audit("esports.guild.joined",g.id,userId);
    return {guild:g,already:false};
  });
}
function joinGuild(userId,code){return joinByInvite(userId,code);}
// ---- Modo de entrada (escolhido pelo líder) ----
// 'request' = pedir para entrar (padrão) · 'invite' = só com convite · 'open' = pública.
const JOIN_MODES=Object.freeze(["request","invite","open"]);
function joinMode(g){return g&&JOIN_MODES.includes(g.join_mode)?g.join_mode:"request";}
function setJoinMode(guildId,ownerId,mode){
  const g=requireGuildOwner(guildId,ownerId);
  const value=String(mode||"").trim();
  if(!JOIN_MODES.includes(value))throw new Error("Modo de entrada inválido. Escolha: somente convite, pedir para entrar ou pública.");
  store.run("UPDATE esports_guilds SET join_mode=? WHERE id=?",value,g.id);
  store.audit("esports.guild.join_mode",g.id,ownerId,value);
  return guild(g.id);
}
/** Guilda pública: qualquer pessoa logada entra na hora, sem pedido nem convite. */
function joinOpen(userId,guildId){
  userId=String(userId||"");
  if(!account(userId))throw new Error("Entre com Discord antes.");
  const joined=store.tx(()=>{
    const g=guild(Number(guildId));
    if(!g)throw new Error("Guilda inexistente.");
    if(joinMode(g)!=="open")throw new Error("Esta guilda não é pública. Use um convite ou peça para entrar.");
    if(member(g.id,userId))return {guild:g,already:true};
    if(joinedGuildOfGame(userId,g.game_id))throw new Error(JOIN_MESSAGE);
    const limit=guildMemberLimit(g.game_id,g.id);
    if(store.row("SELECT COUNT(*) n FROM esports_guild_members WHERE guild_id=?",g.id).n>=limit)throw new Error("Esta guilda está com todas as vagas preenchidas.");
    store.run("INSERT INTO esports_guild_members(guild_id,discord_id,role) VALUES(?,?,'member')",g.id,userId);
    // Quem entrou não deixa pedido esquecido na fila do líder.
    store.run("UPDATE esports_guild_join_requests SET status='cancelled',decided_at=CURRENT_TIMESTAMP WHERE guild_id=? AND discord_id=? AND status='pending'",g.id,userId);
    store.audit("esports.guild.joined",g.id,userId,"guilda pública");
    return {guild:g,already:false};
  });
  if(!joined.already)clearLookingForGuild(userId);
  return joined;
}
// ---- Pedidos de entrada ("Desejo entrar") ----
const JOIN_REQUEST_LIMIT=3;          // pedidos pendentes por conta, somando todas as guildas
const JOIN_REQUEST_COOLDOWN_HOURS=24; // espera para pedir de novo à guilda que recusou
const requestText=(value,max)=>String(value==null?"":value).replace(/[\u0000-\u001f\u007f]+/g," ").replace(/\s+/g," ").trim().slice(0,max);
function requestJoin(userId,guildId,values={}){
  userId=String(userId||"");
  if(!account(userId))throw new Error("Entre com Discord antes.");
  const nickname=requestText(semDirecao(values.nickname),32),playRole=requestText(semDirecao(values.playRole),32),schedule=requestText(semDirecao(values.schedule),60);
  const whatsapp=String(values.whatsapp||"").replace(/\D/g,"");
  if(whatsapp&&(!/^\d{10,15}$/.test(whatsapp)))throw new Error("Informe um WhatsApp válido com DDD.");
  const message=semDirecao(values.message).replace(/\r\n/g,"\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g," ").trim().slice(0,300);
  if(nickname.length<2)throw new Error("Informe seu apelido no jogo (2 a 32 caracteres).");
  return store.tx(()=>{
    const g=guild(Number(guildId));
    if(!g)throw new Error("Guilda inexistente.");
    if(member(g.id,userId))throw new Error("Você já faz parte desta guilda.");
    const mode=joinMode(g);
    if(mode==="invite")throw new Error("Esta guilda aceita novos membros somente por convite.");
    if(mode==="open")throw new Error("Esta guilda é pública: use o botão “Entrar na guilda”.");
    if(joinedGuildOfGame(userId,g.game_id))throw new Error(JOIN_MESSAGE);
    const limit=guildMemberLimit(g.game_id,g.id);
    if(store.row("SELECT COUNT(*) n FROM esports_guild_members WHERE guild_id=?",g.id).n>=limit)throw new Error("Esta guilda está com todas as vagas preenchidas.");
    if(store.row("SELECT 1 x FROM esports_guild_join_requests WHERE guild_id=? AND discord_id=? AND status='pending'",g.id,userId))
      throw new Error("Você já enviou um pedido para esta guilda. Aguarde a resposta do líder.");
    if(store.row("SELECT 1 x FROM esports_guild_join_requests WHERE guild_id=? AND discord_id=? AND status='rejected' AND decided_at>datetime('now',?)",g.id,userId,"-"+JOIN_REQUEST_COOLDOWN_HOURS+" hours"))
      throw new Error("Seu pedido anterior não foi aceito. Você pode tentar de novo depois de "+JOIN_REQUEST_COOLDOWN_HOURS+" horas.");
    const pending=store.row("SELECT COUNT(*) n FROM esports_guild_join_requests r JOIN esports_guilds g ON g.id=r.guild_id WHERE r.discord_id=? AND r.status='pending'",userId).n;
    if(pending>=JOIN_REQUEST_LIMIT)throw new Error("Você já tem "+JOIN_REQUEST_LIMIT+" pedidos aguardando resposta. Cancele um deles para pedir em outra guilda.");
    const inserted=store.run("INSERT INTO esports_guild_join_requests(guild_id,discord_id,nickname,play_role,schedule,message,whatsapp) VALUES(?,?,?,?,?,?,?)",g.id,userId,nickname,playRole,schedule,message,whatsapp);
    store.audit("esports.guild.request.created",g.id,userId,"");
    return {id:Number(inserted.lastInsertRowid),guild:g};
  });
}
/** Pedido pendente da própria pessoa nesta guilda (ou null). */
function myJoinRequest(guildId,userId){
  return store.row("SELECT * FROM esports_guild_join_requests WHERE guild_id=? AND discord_id=? AND status='pending'",Number(guildId),String(userId||""))||null;
}
/** Pedidos pendentes, só para o líder, com os dados públicos de quem pediu. */
function pendingJoinRequests(guildId,ownerId){
  const g=requireGuildOwner(guildId,ownerId);
  return store.all(`SELECT r.id,r.discord_id,r.nickname,r.play_role,r.schedule,r.message,r.whatsapp,r.created_at,a.display_name,a.username,a.avatar_hash
    FROM esports_guild_join_requests r JOIN user_accounts a ON a.discord_id=r.discord_id
    WHERE r.guild_id=? AND r.status='pending' ORDER BY r.id LIMIT 100`,g.id);
}
/** Membros veem o resumo das candidaturas; o contato fica restrito ao líder. */
function guildJoinNotifications(guildId,userId){
  if(!member(Number(guildId),String(userId||"")))throw new Error("Apenas integrantes da guilda podem ver notificações.");
  return store.all(`SELECT r.id,r.nickname,r.message,r.created_at,a.display_name,a.avatar_hash,r.discord_id
    FROM esports_guild_join_requests r JOIN user_accounts a ON a.discord_id=r.discord_id
    WHERE r.guild_id=? AND r.status='pending' ORDER BY r.id DESC LIMIT 100`,Number(guildId));
}
function cancelJoinRequest(guildId,userId){
  const done=store.run("UPDATE esports_guild_join_requests SET status='cancelled',decided_at=CURRENT_TIMESTAMP WHERE guild_id=? AND discord_id=? AND status='pending'",Number(guildId),String(userId||""));
  if(!done.changes)throw new Error("Você não tem pedido pendente nesta guilda.");
  return true;
}
/** O líder aceita (a pessoa entra como integrante) ou recusa um pedido pendente. */
function decideJoinRequest(guildId,ownerId,requestId,accept){
  const g=requireGuildOwner(guildId,ownerId);
  const id=Number(requestId);
  if(!Number.isSafeInteger(id)||id<1)throw new Error("Pedido inválido.");
  const settled=store.tx(()=>{
    const request=store.row("SELECT * FROM esports_guild_join_requests WHERE id=? AND guild_id=? AND status='pending'",id,g.id);
    if(!request)throw new Error("Este pedido não está mais disponível.");
    const close=status=>store.run("UPDATE esports_guild_join_requests SET status=?,decided_at=CURRENT_TIMESTAMP,decided_by=? WHERE id=?",status,ownerId,id);
    if(!accept){close("rejected");store.audit("esports.guild.request.rejected",g.id,ownerId,request.discord_id);return {accepted:false,userId:request.discord_id};}
    if(joinedGuildOfGame(request.discord_id,g.game_id)){close("cancelled");return {accepted:false,userId:request.discord_id,gone:true};}
    const limit=guildMemberLimit(g.game_id,g.id);
    if(store.row("SELECT COUNT(*) n FROM esports_guild_members WHERE guild_id=?",g.id).n>=limit)throw new Error(`Guilda atingiu seu limite de ${limit} membros.`);
    store.run("INSERT INTO esports_guild_members(guild_id,discord_id,role) VALUES(?,?,'member')",g.id,request.discord_id);
    close("accepted");
    store.audit("esports.guild.request.accepted",g.id,ownerId,request.discord_id);
    return {accepted:true,userId:request.discord_id};
  });
  if(settled.gone)throw new Error("Esse jogador já entrou em outra guilda. O pedido foi encerrado.");
  if(settled.accepted)clearLookingForGuild(settled.userId);
  return settled;
}
function revokeInvite(guildId,ownerId,inviteId){
  const g=requireGuildOwner(guildId,ownerId);
  if(!Number.isSafeInteger(Number(inviteId))||Number(inviteId)<1)throw new Error("Convite inválido.");
  const changed=store.run("UPDATE esports_guild_invites SET revoked=1 WHERE id=? AND guild_id=?",Number(inviteId),g.id);
  if(!changed.changes)throw new Error("Convite não encontrado nesta guilda.");
  store.audit("esports.guild.invite.revoked",g.id,ownerId,String(inviteId));
}
function listInvites(guildId,ownerId){
  const g=requireGuildOwner(guildId,ownerId);
  return store.all(`SELECT id,guild_id,created_at,expires_at,max_uses,uses,revoked,
    CASE WHEN revoked=0 AND (expires_at IS NULL OR expires_at>?) AND (max_uses IS NULL OR uses<max_uses)
      THEN 1 ELSE 0 END active
    FROM esports_guild_invites WHERE guild_id=? ORDER BY active DESC,id DESC LIMIT 50`,new Date().toISOString(),g.id);
}
// Grupos visuais da página da guilda, além de Liderança/Staff (is_staff) e Membros ('').
const MEMBER_GROUPS=Object.freeze(["","code_vibe","streamer"]);
function setMemberRole(guildId,ownerId,targetId,{customRole="",isStaff=false,memberGroup}={}){
  const g=requireGuildOwner(guildId,ownerId);
  if(!member(g.id,targetId))throw new Error("Jogador não é integrante desta guilda.");
  const role=String(customRole).trim();
  if(role.length>24||/[<>\r\n\x00-\x1f\x7f]/.test(role))throw new Error("Cargo inválido: até 24 caracteres, sem sinais < ou >.");
  if(typeof isStaff!=="boolean")throw new Error("Marcador de staff inválido.");
  // memberGroup ausente = não mexe no grupo (chamadas antigas continuam valendo).
  if(memberGroup!==undefined&&!MEMBER_GROUPS.includes(memberGroup))throw new Error("Grupo inválido.");
  if(memberGroup===undefined)
    store.run("UPDATE esports_guild_members SET custom_role=?,is_staff=? WHERE guild_id=? AND discord_id=?",role,isStaff?1:0,g.id,targetId);
  else
    store.run("UPDATE esports_guild_members SET custom_role=?,is_staff=?,member_group=? WHERE guild_id=? AND discord_id=?",role,isStaff?1:0,isStaff?"":memberGroup,g.id,targetId);
  store.audit("esports.guild.member.role",g.id,ownerId,String(targetId));
  return member(g.id,targetId);
}
function leaveGuild(guildId,userId) {
  const g=guild(guildId);
  if(!g||!member(guildId,userId)) throw new Error("Voce nao faz parte desta guilda.");
  if(g.owner_discord_id===userId) throw new Error("Lider nao pode sair. Transfira ou encerre a guilda antes.");
  if(store.openGuildEntry(g.id,userId))
    throw new Error("Você é capitão de uma inscrição desta guilda em campeonato em andamento. Cancele a inscrição ou fale com a organização antes de sair.");
  store.run("DELETE FROM esports_guild_members WHERE guild_id=? AND discord_id=?",g.id,userId);
  require("./guild-teams").forgetMember(g.id,userId);
}
function removeMember(guildId,ownerId,targetId) {
  const g=guild(guildId);
  if(!g||g.owner_discord_id!==ownerId) throw new Error("Somente o lider pode remover integrantes.");
  if(g.owner_discord_id===targetId) throw new Error("O lider nao pode remover a propria conta.");
  if(!member(g.id,targetId)) throw new Error("Jogador nao pertence a esta guilda.");
  store.run("DELETE FROM esports_guild_members WHERE guild_id=? AND discord_id=?",g.id,targetId);
  require("./guild-teams").forgetMember(g.id,targetId);
}
function editGuild(guildId,ownerId,values) {
  const g=guild(guildId);
  if(!g||g.owner_discord_id!==ownerId)throw new Error("Somente o lider pode editar a guilda.");
  const name=semDirecao(values.name||"").trim().replace(/\s+/g," ");
  const tag=semDirecao(values.tag||"").trim().toUpperCase();
  const description=semDirecao(values.description||"").trim();
  const gameId=games.requireGame(values.gameId||g.game_id,{allowLegacy:true});
  const logoUrl=values.logoUrl===undefined?g.logo_url:normalizeGuildLogo(values.logoUrl);
  if(name.length<3||name.length>48||/[<>\r\n]/.test(name))throw new Error("Nome invalido: 3 a 48 caracteres.");
  if(!/^[A-Z0-9]{2,6}$/.test(tag))throw new Error("TAG invalida: 2 a 6 letras/numeros.");
  if(description.length>300)throw new Error("Descricao muito longa.");
  // Tudo numa transação: as checagens da troca de jogo e o UPDATE enxergam o mesmo estado.
  return store.tx(()=>{
    // Nome/TAG únicos POR JOGO (2026-11-23): conflito só com outra guilda do mesmo jogo.
    // Só a TAG é única por jogo; o nome pode repetir (cada guilda tem seu ID, 2026-12-01).
    if(store.row("SELECT 1 FROM esports_guilds WHERE id<>? AND game_id=? AND tag=? COLLATE NOCASE",g.id,gameId,tag))
      throw new Error("Já existe outra guilda deste jogo com essa TAG.");
    if(gameId!==g.game_id){
      if(GUILDS_SOON.has(gameId))throw new Error("As guildas deste jogo chegam em breve.");
      // Jogo legado só vale para quem já está nele: ninguém muda a guilda PARA ele.
      games.requireGame(gameId);
      if(store.row("SELECT 1 FROM registrations WHERE esports_guild_id=? LIMIT 1",g.id))
        throw new Error("Uma guilda com inscrições vinculadas não pode mudar de jogo.");
      const limit=guildMemberLimit(gameId,g.id);
      if(store.row("SELECT COUNT(*) n FROM esports_guild_members WHERE guild_id=?",g.id).n>limit)
        throw new Error(`Esta guilda tem mais membros que o limite de ${limit} do novo jogo.`);
      // Uma guilda por jogo: ninguém daqui (líder incluído) pode já estar em outra guilda do jogo novo.
      if(store.row(`SELECT 1 FROM esports_guild_members m
          JOIN esports_guild_members o ON o.discord_id=m.discord_id AND o.guild_id<>m.guild_id
          JOIN esports_guilds og ON og.id=o.guild_id
          WHERE m.guild_id=? AND og.game_id=? LIMIT 1`,g.id,gameId))
        throw new Error("Alguém desta guilda já está em outra guilda desse jogo. Cada jogador só pode ter uma guilda por jogo.");
      // Pedidos de entrada foram feitos para a guilda do jogo antigo: deixam de valer.
      store.run("UPDATE esports_guild_join_requests SET status='cancelled',decided_at=CURRENT_TIMESTAMP WHERE guild_id=? AND status='pending'",g.id);
    }
    store.run("UPDATE esports_guilds SET name=?,tag=?,description=?,game_id=?,logo_url=? WHERE id=?",
      name,tag,description,gameId,logoUrl,g.id);
    store.audit("esports.guild.edited",g.id,ownerId,tag);
    return guild(g.id);
  });
}
function transferGuild(guildId,ownerId,targetId) {
  const g=guild(guildId);
  if(!g||g.owner_discord_id!==ownerId)throw new Error("Somente o lider pode transferir a guilda.");
  if(!ID.test(String(targetId||""))||targetId===ownerId||!member(g.id,targetId))
    throw new Error("Escolha um integrante valido para receber a lideranca.");
  if(store.row("SELECT COUNT(*) n FROM esports_guilds WHERE owner_discord_id=?",targetId).n>=3)
    throw new Error("O novo lider ja atingiu o limite de guildas.");
  // Só o líder inscreve: trocar de líder no meio do campeonato abriria espaço para uma segunda inscrição.
  if(store.openGuildEntry(g.id))
    throw new Error("A guilda tem inscrição em campeonato em andamento. Transfira a liderança depois que ele terminar ou cancele a inscrição.");
  return store.tx(()=>{
    store.run("UPDATE esports_guilds SET owner_discord_id=? WHERE id=?",targetId,g.id);
    store.run("UPDATE esports_guild_members SET role='member' WHERE guild_id=? AND discord_id=?",g.id,ownerId);
    store.run("UPDATE esports_guild_members SET role='owner' WHERE guild_id=? AND discord_id=?",g.id,targetId);
    store.audit("esports.guild.transferred",g.id,ownerId,"transferencia de lideranca");
    return guild(g.id);
  });
}
function disbandGuild(guildId,ownerId,confirmTag) {
  const g=guild(guildId);
  if(!g||g.owner_discord_id!==ownerId)throw new Error("Somente o lider pode excluir a guilda.");
  if(String(confirmTag||"").trim().toUpperCase()!==g.tag)
    throw new Error("Digite exatamente a TAG da guilda para confirmar.");
  if(store.row("SELECT COUNT(*) n FROM esports_guild_members WHERE guild_id=?",g.id).n>1)
    throw new Error("Remova os outros integrantes antes de excluir esta guilda.");
  if(store.openGuildEntry(g.id))
    throw new Error("A guilda tem inscrição em campeonato em andamento e não pode ser excluída agora.");
  return store.tx(()=>{
    store.run("DELETE FROM esports_guild_members WHERE guild_id=?",g.id);
    store.run("DELETE FROM esports_guild_join_requests WHERE guild_id=?",g.id);
    store.run("DELETE FROM esports_guilds WHERE id=?",g.id);
    store.audit("esports.guild.disbanded",g.id,ownerId,g.tag);
    return true;
  });
}
/**
 * Ranking de quem tem conta. Números só de campeonatos homologados (arquivo leve):
 * abates, títulos (equipe em 1º) e campeonatos jogados. Quem nunca jogou vem depois,
 * por ordem de cadastro. 'game' filtra por jogo; sem ele, soma tudo.
 */
function playerRanking({game="",limit=100}={}) {
  const gameId=typeof game==="string"&&/^[a-z0-9-]{1,40}$/.test(game)?game:"";
  const rows=store.all(`SELECT u.discord_id,u.username,u.display_name,u.avatar_hash,u.profile_json,u.created_at,
      COALESCE(s.kills,0) kills,COALESCE(s.tournaments,0) tournaments,COALESCE(s.titles,0) titles,
      gm.guild_id guild_id,gt.tag guild_tag
    FROM user_accounts u
    -- Guilda mostrada = a de menor id (igual ao antigo ORDER BY g.id LIMIT 1), numa busca só (auditoria, 14 Dez 2026).
    LEFT JOIN (SELECT m.discord_id,MIN(g.id) guild_id FROM esports_guild_members m JOIN esports_guilds g ON g.id=m.guild_id
      GROUP BY m.discord_id) gm ON gm.discord_id=u.discord_id
    LEFT JOIN esports_guilds gt ON gt.id=gm.guild_id
    LEFT JOIN (SELECT p.discord_id,SUM(p.kills) kills,COUNT(DISTINCT p.archive_id) tournaments,
        SUM(CASE WHEN p.team_position=1 THEN 1 ELSE 0 END) titles
      FROM tournament_archive_players p JOIN tournament_archive a ON a.id=p.archive_id
      WHERE p.discord_id IS NOT NULL AND (?='' OR a.game_id=?) GROUP BY p.discord_id) s ON s.discord_id=u.discord_id
    ORDER BY (COALESCE(s.tournaments,0)>0) DESC,COALESCE(s.kills,0) DESC,COALESCE(s.titles,0) DESC,COALESCE(s.tournaments,0) DESC,u.created_at ASC,u.discord_id ASC
    LIMIT ?`,gameId,gameId,Math.min(200,Math.max(1,Number(limit)||100)));
  return rows.map((row,index)=>({...row,profile:parseProfile(row.profile_json),rank:index+1,kills:Number(row.kills),tournaments:Number(row.tournaments),titles:Number(row.titles)}));
}
/**
 * Ranking de guildas. Números só de campeonatos homologados (arquivo leve): vitórias
 * (quedas vencidas), títulos (campeonatos em 1º), abates e campeonatos jogados.
 * Guilda que ainda não jogou vem depois, pela ordem de criação.
 */
function guildRanking({game="",limit=100}={}) {
  const gameId=typeof game==="string"&&/^[a-z0-9-]{1,40}$/.test(game)?game:"";
  const rows=store.all(`SELECT g.id,g.name,g.tag,CASE WHEN ?='' THEN g.game_id ELSE ? END game_id,g.logo_url,a.display_name owner_name,
      (SELECT COUNT(*) FROM guild_member_games mg WHERE mg.guild_id=g.id AND (?='' OR mg.game_id=?)) member_count,
      COALESCE(s.wins,0) wins,COALESCE(s.titles,0) titles,COALESCE(s.kills,0) kills,COALESCE(s.tournaments,0) tournaments
    FROM esports_guilds g JOIN user_accounts a ON a.discord_id=g.owner_discord_id
    LEFT JOIN (SELECT t.guild_id,SUM(t.wins) wins,SUM(t.kills) kills,COUNT(DISTINCT t.archive_id) tournaments,
        SUM(CASE WHEN t.position=1 THEN 1 ELSE 0 END) titles
      FROM tournament_archive_teams t JOIN tournament_archive ar ON ar.id=t.archive_id
      WHERE t.guild_id IS NOT NULL AND (?='' OR ar.game_id=?) GROUP BY t.guild_id) s ON s.guild_id=g.id
    WHERE EXISTS (SELECT 1 FROM guild_games gg WHERE gg.guild_id=g.id AND gg.game_id<>'legacy' AND (?='' OR gg.game_id=?))
    ORDER BY (COALESCE(s.tournaments,0)>0) DESC,COALESCE(s.wins,0) DESC,COALESCE(s.titles,0) DESC,COALESCE(s.kills,0) DESC,g.id ASC
    LIMIT ?`,gameId,gameId,gameId,gameId,gameId,gameId,gameId,gameId,Math.min(200,Math.max(1,Number(limit)||100)));
  return rows.map((row,index)=>({...row,rank:index+1,wins:Number(row.wins),titles:Number(row.titles),kills:Number(row.kills),tournaments:Number(row.tournaments)}));
}
function history(discordId,{publicOnly=false,limit=60}={}) {
  if(!ID.test(String(discordId||""))) return [];
  return store.all(`SELECT t.id tournament_id,t.title,t.game_id,t.starts_at,r.team_name,r.status registration_status,
    m.round_no,m.placement,m.kills team_kills,m.deaths team_deaths,m.score team_points,
    rs.map_name,
    own.game_name player_name,ps.kills player_kills,ps.deaths player_deaths,
    CASE WHEN o.tournament_id IS NOT NULL THEN 1 ELSE 0 END official
    FROM registrations r
    JOIN tournaments t ON t.id=r.tournament_id
    JOIN matches m ON m.registration_id=r.id
    LEFT JOIN players own ON own.registration_id=r.id AND own.discord_id=?
    LEFT JOIN player_match_stats ps ON ps.match_id=m.id AND ps.player_id=own.id
    LEFT JOIN round_settings rs ON rs.tournament_id=t.id AND rs.round_no=m.round_no
    LEFT JOIN official_rounds o ON o.tournament_id=t.id AND o.round_no=m.round_no
    WHERE (r.captain_discord_id=? OR own.id IS NOT NULL)
      AND r.status='confirmed' AND (?=0 OR o.tournament_id IS NOT NULL)
    ORDER BY t.starts_at DESC,m.round_no DESC LIMIT ?`,discordId,discordId,publicOnly?1:0,
    Math.min(100,Math.max(1,Number(limit)||60)));
}
/**
 * Histórico de campeonatos que a pessoa JOGOU (capitão ou jogador do elenco), por
 * campeonato (não por queda). Devolve, do mais recente ao mais antigo:
 *   { id, title, starts_at, banner_url(https|null), status, totalTeams,
 *     official, placement(nº|null), result('campeao'|'derrota'|'pendente') }
 * A colocação vem do standings (ordem oficial) e só aparece quando o campeonato
 * foi homologado e tem resultado; senão fica 'pendente'.
 */
function championshipsFor(discordId){
  if(!ID.test(String(discordId||""))) return [];
  const id=String(discordId);
  const regs=store.all(`SELECT DISTINCT r.id registration_id, r.tournament_id
    FROM registrations r
    LEFT JOIN players p ON p.registration_id=r.id AND p.discord_id=?
    WHERE r.status='confirmed' AND (r.captain_discord_id=? OR p.id IS NOT NULL)`,id,id);
  const out=[];
  for(const reg of regs){
    const t=store.row("SELECT id,title,starts_at,banner_url,status,game_id,format FROM tournaments WHERE id=?",reg.tournament_id);
    if(!t) continue;
    const official=!!store.row("SELECT 1 FROM official_tournaments WHERE tournament_id=?",t.id);
    const table=store.standings(t.id);
    const totalTeams=table.length;
    const idx=table.findIndex(s=>Number(s.registration_id)===Number(reg.registration_id));
    const hasResults=table.some(s=>Number(s.rounds_played)>0);
    let placement=(official&&hasResults&&idx>=0)?idx+1:null;
    // Mata-mata: a colocação vem da chave (campeão 1º, quem perdeu a final 2º, o resto caiu antes).
    if(official&&t.format==="mata-mata")try{
      const b=require("./brackets").build(t.id);
      const fin=b.rounds&&b.rounds.length?b.rounds[b.rounds.length-1].matches[0]:null;
      const me=Number(reg.registration_id);
      placement=b.champion&&Number(b.champion.reg)===me?1:fin&&[fin.a&&fin.a.reg,fin.b&&fin.b.reg].map(Number).includes(me)?2:3;
    }catch{/* segue sem colocação */}
    const banner=(typeof t.banner_url==="string"&&/^https:\/\//i.test(t.banner_url.trim()))?t.banner_url.trim():null;
    out.push({
      id:t.id,title:t.title,starts_at:t.starts_at,banner_url:banner,status:t.status,game_id:t.game_id,
      totalTeams,official,placement,
      result:placement===null?"pendente":(placement===1?"campeao":"derrota"),
    });
  }
  // Registro leve: completa os campeonatos ainda no ar e mantém os que já foram apagados.
  for(const a of store.archivesForAccount(id)){
    const detail={kills:Number(a.kills),deaths:Number(a.deaths),games:Number(a.games),position:Number(a.games)>0?Number(a.player_position):null,
      rankedPlayers:Number(a.ranked_players),playerName:a.game_name,teamName:a.team_name,teamPosition:Number(a.team_position)||null,
      guildId:a.guild_id??null,purged:Boolean(a.purged_at),mvp:a.mvp_name,champion:a.champion_team};
    const live=out.find(x=>Number(x.id)===Number(a.tournament_id));
    if(live){live.archive=detail;continue;}
    out.push({id:a.tournament_id,title:a.title,starts_at:a.starts_at,banner_url:null,status:"archived",game_id:a.game_id,
      totalTeams:Number(a.total_teams),official:true,placement:detail.teamPosition,
      result:detail.teamPosition===null?"pendente":detail.teamPosition===1?"campeao":"derrota",archive:detail});
  }
  out.sort((a,b)=>String(b.starts_at||"").localeCompare(String(a.starts_at||"")));
  return out;
}
/** Saldo final homologado por jogo. Somente Lenda do Void consome este mapa. */
function competitiveRecordsFor(discordId){
  const records={};
  for(const championship of championshipsFor(discordId)){
    if(!championship.official||!championship.game_id||!["campeao","derrota"].includes(championship.result)) continue;
    const record=records[championship.game_id]||(records[championship.game_id]={wins:0,losses:0,total:0,legendUnlocked:false});
    if(championship.result==="campeao") record.wins++;
    else record.losses++;
    record.total++;
    record.legendUnlocked=record.wins>record.losses;
  }
  return records;
}
/** Histórico da organização, apenas inscrições confirmadas do mesmo jogo. */
function guildChampionships(guildId){
  const g=guild(guildId);
  if(!g)return [];
  const regs=store.all(`SELECT r.id registration_id,t.id,t.title,t.game_id,t.starts_at,t.banner_url,t.status
    FROM registrations r JOIN tournaments t ON t.id=r.tournament_id
    WHERE r.esports_guild_id=? AND r.status='confirmed' AND EXISTS
      (SELECT 1 FROM guild_games gg WHERE gg.guild_id=r.esports_guild_id AND gg.game_id=t.game_id)
    ORDER BY t.starts_at DESC,t.id DESC,r.id`,g.id);
  const grouped=new Map();
  for(const reg of regs){
    let item=grouped.get(reg.id);
    if(!item){
      const official=!!store.row("SELECT 1 FROM official_tournaments WHERE tournament_id=?",reg.id);
      const table=store.standings(reg.id);
      const hasResults=table.some(s=>Number(s.rounds_played)>0);
      const banner=typeof reg.banner_url==="string"&&/^https:\/\//i.test(reg.banner_url.trim())?reg.banner_url.trim():null;
      item={id:reg.id,title:reg.title,game_id:reg.game_id,starts_at:reg.starts_at,banner_url:banner,status:reg.status,
        totalTeams:table.length,official,placement:null,result:"pendente",table,hasResults};
      grouped.set(reg.id,item);
    }
    const idx=item.table.findIndex(s=>Number(s.registration_id)===Number(reg.registration_id));
    if(item.official&&item.hasResults&&idx>=0&&(item.placement===null||idx+1<item.placement))item.placement=idx+1;
  }
  const list=[...grouped.values()].map(({table,hasResults,...item})=>({...item,
    result:item.placement===null?"pendente":item.placement===1?"campeao":"derrota"}));
  // Registro leve: marca os que têm ranking guardado e mantém os campeonatos já apagados.
  const enabled=new Set(guildGames(g.id));
  for(const a of store.archivesForGuild(g.id)){
    if(!enabled.has(a.game_id))continue;
    const live=list.find(x=>Number(x.id)===Number(a.tournament_id));
    if(live){live.archived=true;live.purged=Boolean(a.purged_at);continue;}
    const position=Number(a.team_position)||null;
    list.push({id:a.tournament_id,title:a.title,game_id:a.game_id,starts_at:a.starts_at,banner_url:null,status:"archived",totalTeams:Number(a.total_teams),official:true,
      placement:position,result:position===null?"pendente":position===1?"campeao":"derrota",archived:true,purged:true});
  }
  list.sort((x,y)=>String(y.starts_at||"").localeCompare(String(x.starts_at||"")));
  return list;
}
function registrationsFor(discordId) {
  if(!ID.test(String(discordId||""))) return [];
  return store.all(`SELECT r.id,r.status,r.team_name,t.id tournament_id,t.title,t.game_id,t.starts_at
    FROM registrations r JOIN tournaments t ON t.id=r.tournament_id
    WHERE r.captain_discord_id=? ORDER BY r.id DESC LIMIT 30`,discordId);
}
function myPlayerClaims(userId) {
  return store.all(`SELECT pc.id,pc.status,pc.requested_at,p.game_name,r.team_name,
    r.id registration_id,t.title tournament_title
    FROM player_claims pc JOIN players p ON p.id=pc.player_id
    JOIN registrations r ON r.id=p.registration_id
    JOIN tournaments t ON t.id=r.tournament_id
    WHERE pc.discord_id=? ORDER BY pc.id DESC LIMIT 30`,userId);
}
function captainPendingClaims(userId) {
  return store.all(`SELECT pc.id,pc.discord_id,p.game_name,r.team_name,r.id registration_id,
      t.title tournament_title,a.display_name,a.username
    FROM player_claims pc JOIN players p ON p.id=pc.player_id
    JOIN registrations r ON r.id=p.registration_id
    JOIN tournaments t ON t.id=r.tournament_id
    JOIN user_accounts a ON a.discord_id=pc.discord_id
    WHERE r.captain_discord_id=? AND pc.status='pending'
    ORDER BY pc.requested_at ASC LIMIT 50`,userId);
}
function requestPlayerClaim(userId,registrationId,gameName) {
  if(!account(userId))throw new Error("Login Discord obrigatorio.");
  registrationId=Number(registrationId);
  gameName=String(gameName||"").trim();
  if(!Number.isSafeInteger(registrationId)||registrationId<1||gameName.length<2||gameName.length>40)
    throw new Error("Informe ID da inscricao e nome valido na escalacao.");
  // Resposta única daqui em diante: quem pede não descobre se a inscrição existe, se o nome
  // está na escalação ou se já tem dono. Só o pedido válido grava algo; o capitão decide.
  const silent={pending:true};
  if(store.row(`SELECT COUNT(*) n FROM player_claims WHERE discord_id=? AND status='pending'`,userId).n>=5)
    return silent;
  const r=store.row(`SELECT r.* FROM registrations r JOIN tournaments t ON t.id=r.tournament_id
    WHERE r.id=? AND r.status IN ('confirmed','pending') AND t.status<>'draft'`,registrationId);
  if(!r)return silent;
  const p=store.row("SELECT * FROM players WHERE registration_id=? AND game_name=? COLLATE NOCASE",
    r.id,gameName);
  if(!p||p.discord_id)return silent;
  const prior=store.row("SELECT * FROM player_claims WHERE player_id=? AND discord_id=?",p.id,userId);
  if(prior?.status==="pending")return silent;
  store.run(`INSERT INTO player_claims(player_id,discord_id,status)
     VALUES(?,?,'pending') ON CONFLICT(player_id,discord_id)
     DO UPDATE SET status='pending',requested_at=CURRENT_TIMESTAMP,decided_at=NULL`,p.id,userId);
  store.audit("player.claim.requested",p.id,userId,"Capitao deve autorizar");
  return {pending:true};
}
function decidePlayerClaim(captainId,claimId,approve) {
  claimId=Number(claimId);
  if(!Number.isSafeInteger(claimId)||claimId<1)throw new Error("Solicitacao invalida.");
  return store.tx(()=>{
    const c=store.row(`SELECT pc.*,p.registration_id,p.discord_id linked_id,
      r.captain_discord_id FROM player_claims pc
      JOIN players p ON p.id=pc.player_id
      JOIN registrations r ON r.id=p.registration_id
      WHERE pc.id=?`,claimId);
    if(!c||c.captain_discord_id!==captainId||c.status!=="pending")
      throw new Error("Solicitacao inexistente ou voce nao e o capitao autorizado.");
    if(approve) {
      if(c.linked_id&&c.linked_id!==c.discord_id)
        throw new Error("Jogador ja vinculado a outra conta Discord.");
      if(store.row("SELECT 1 FROM players WHERE registration_id=? AND discord_id=? AND id<>?",
        c.registration_id,c.discord_id,c.player_id))
        throw new Error("Esta conta ja representa outro jogador nesta equipe.");
      // Cada conta joga por UMA equipe no campeonato: o vínculo não abre uma segunda escalação.
      if(store.row(`SELECT 1 FROM registrations o LEFT JOIN players op ON op.registration_id=o.id
          WHERE o.tournament_id=(SELECT tournament_id FROM registrations WHERE id=?) AND o.id<>?
            AND o.status IN ('pending','confirmed') AND (o.captain_discord_id=? OR op.discord_id=?) LIMIT 1`,
        c.registration_id,c.registration_id,c.discord_id,c.discord_id))
        throw new Error("Esta conta ja joga por outra equipe deste campeonato.");
      store.run("UPDATE players SET discord_id=? WHERE id=?",c.discord_id,c.player_id);
      store.run(`UPDATE player_claims SET status='rejected',decided_at=CURRENT_TIMESTAMP
        WHERE player_id=? AND id<>? AND status='pending'`,c.player_id,c.id);
    }
    store.run("UPDATE player_claims SET status=?,decided_at=CURRENT_TIMESTAMP WHERE id=?",
      approve?"approved":"rejected",c.id);
    store.audit("player.claim.decided",c.player_id,captainId,approve?"approved":"rejected");
    return {approved:!!approve};
  });
}
function cancelPlayerClaim(userId,claimId) {
  const r=store.run(`UPDATE player_claims SET status='rejected',decided_at=CURRENT_TIMESTAMP
    WHERE id=? AND discord_id=? AND status='pending'`,Number(claimId),userId);
  if(!r.changes)throw new Error("Solicitacao nao encontrada.");
}
module.exports={guildMemberLimit,guildProActive,inGuildOfGame,leadsGuildOfGame,joinedGuildOfGame,clearLookingForGuild,account,avatarUrl,syncDiscordProfile,oauthBegin,oauthConsume,oauthFinish,newSession,getSession,
  revokeAdminSessions,dropSession,editProfile,updateFicha,updateSocials,claimWelcomeHint,playerRanking,guildRanking,adminSetTitles,adminSetVerified,verifiedAccounts,searchAccounts,GUILDS_SOON,SETUP_KEYS,JOIN_MODES,joinMode,setJoinMode,joinOpen,requestJoin,myJoinRequest,pendingJoinRequests,guildJoinNotifications,cancelJoinRequest,decideJoinRequest,SOCIAL_KEYS,MAX_HIGHLIGHTS,sanitizeHighlights,guild,guildLogo,guildsFor,guildsForGame,guildGames,setGuildGames,memberGames,setGuildMemberGames,guildMembers,guildMembersByGame,member,createGuild,rotateInvite,joinGuild,leaveGuild,
  createInvite,peekInvite,joinByInvite,revokeInvite,listInvites,setMemberRole,
  history,championshipsFor,competitiveRecordsFor,guildChampionships,registrationsFor,guildsByGame,guildsGroupedByGame,guildCountByGame,featuredBhlMembers,removeMember,editGuild,transferGuild,disbandGuild,myPlayerClaims,captainPendingClaims,requestPlayerClaim,decidePlayerClaim,cancelPlayerClaim};
