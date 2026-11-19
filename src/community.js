"use strict";
// BLACK HOLE CUP: identidade Discord, sessoes persistentes e guildas de jogadores.
// Nenhuma senha local: a identidade e verificada exclusivamente pelo Discord OAuth2.
const crypto=require("node:crypto");
const store=require("./store");
const games=require("./games");
const {safeReturnPath}=require("./validate");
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

function account(discordId) {
  if(!ID.test(String(discordId||""))) return null;
  return store.row("SELECT * FROM user_accounts WHERE discord_id=?",String(discordId));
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
  const name=String(raw.global_name||raw.username).slice(0,80);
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
    VALUES(?,?,?,?,?,?)`,hash(token),discordId,csrf,isAdmin?1:0,expiresAt,isAdmin?now+3600000:0);
  return {token,csrf,expiresAt};
}
function getSession(token) {
  if(!/^[a-f0-9]{64}$/.test(String(token||""))) return null;
  const s=store.row(`SELECT s.*,a.display_name,a.username,a.avatar_hash,a.game_name
    FROM account_sessions s JOIN user_accounts a ON a.discord_id=s.discord_id
    WHERE s.token_hash=? AND s.expires_at>?`,hash(token),Date.now());
  if(!s) return null;
  return {userId:s.discord_id,username:s.display_name,csrf:s.csrf,
    isAdmin:!!s.is_admin&&s.admin_expires_at>Date.now(),avatar:avatarUrl({
      discord_id:s.discord_id,avatar_hash:s.avatar_hash
    }),gameName:s.game_name,expiresAt:s.expires_at};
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
  return store.all(`SELECT g.id,g.name,g.tag,g.description,g.game_id,g.owner_discord_id,m.role,m.joined_at,
    (SELECT COUNT(*) FROM esports_guild_members WHERE guild_id=g.id) member_count
    FROM esports_guild_members m JOIN esports_guilds g ON g.id=m.guild_id
    WHERE m.discord_id=? ORDER BY m.joined_at DESC`,discordId);
}
function guildsByGame(gameId){
  const selected=games.requireGame(gameId,{allowLegacy:true});
  return store.all(`SELECT g.id,g.name,g.tag,g.game_id,g.description,g.owner_discord_id,
    a.display_name owner_name,
    (SELECT COUNT(*) FROM esports_guild_members m WHERE m.guild_id=g.id) member_count
    FROM esports_guilds g JOIN user_accounts a ON a.discord_id=g.owner_discord_id
    WHERE g.game_id=? ORDER BY member_count DESC,g.id DESC LIMIT 48`,selected);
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
  const rows=store.all(`SELECT g.id,g.name,g.tag,g.game_id,g.description,
    (SELECT COUNT(*) FROM esports_guild_members m WHERE m.guild_id=g.id) member_count
    FROM esports_guilds g ORDER BY member_count DESC,g.id DESC`);
  for(const row of rows) if(Object.hasOwn(grouped,row.game_id)) grouped[row.game_id].push(row);
  return grouped;
}
function featuredBhlMembers(){
  const guild=store.row(`SELECT id FROM esports_guilds
    WHERE lower(name) IN ('black hole','black hole esports')
       OR lower(tag)='bhl'
    ORDER BY CASE WHEN lower(name) IN ('black hole','black hole esports') THEN 0 ELSE 1 END,id LIMIT 1`);
  if(!guild)return [];
  return guildMembers(guild.id).slice(0,8);
}
function guildMembers(guildId) {
  return store.all(`SELECT m.role,m.joined_at,a.discord_id,a.display_name,a.username,a.avatar_hash,a.game_name
    FROM esports_guild_members m JOIN user_accounts a ON a.discord_id=m.discord_id
    WHERE m.guild_id=? ORDER BY CASE m.role WHEN 'owner' THEN 0 ELSE 1 END,a.display_name`,guildId);
}
function member(guildId,userId) {
  return store.row("SELECT role FROM esports_guild_members WHERE guild_id=? AND discord_id=?",Number(guildId),userId);
}
function createGuild(owner,name,tag,description="",gameId="legacy") {
  const chosenGame=games.requireGame(gameId,{allowLegacy:true});
  if(!account(owner)) throw new Error("Entre com Discord antes de criar sua guilda.");
  name=String(name||"").trim().replace(/\s+/g," ");
  tag=String(tag||"").trim().toUpperCase();
  description=String(description||"").trim();
  if(name.length<3||name.length>48||/[<>\r\n]/.test(name)) throw new Error("Nome de guilda invalido: 3 a 48 caracteres.");
  if(!/^[A-Z0-9]{2,6}$/.test(tag)) throw new Error("A TAG deve ter de 2 a 6 letras ou numeros.");
  if(description.length>300) throw new Error("Descricao de guilda excede 300 caracteres.");
  const current=store.row("SELECT COUNT(*) n FROM esports_guilds WHERE owner_discord_id=?",owner).n;
  if(current>=3) throw new Error("Cada conta pode liderar no maximo 3 guildas.");
  const invite=crypto.randomBytes(24).toString("base64url");
  const id=store.tx(()=>{
    const inserted=store.run("INSERT INTO esports_guilds(owner_discord_id,name,tag,description,invite_hash,game_id) VALUES(?,?,?,?,?,?)",
      owner,name,tag,description,hash(invite),chosenGame);
    const id=Number(inserted.lastInsertRowid);
    store.run("INSERT INTO esports_guild_members(guild_id,discord_id,role) VALUES(?,?,'owner')",id,owner);
    return id;
  });
  return {guild:guild(id),invite};
}
function rotateInvite(guildId,userId) {
  const g=guild(guildId);
  if(!g||g.owner_discord_id!==userId) throw new Error("Somente o lider pode renovar o convite.");
  const invite=crypto.randomBytes(24).toString("base64url");
  store.run("UPDATE esports_guilds SET invite_hash=? WHERE id=?",hash(invite),g.id);
  return invite;
}
function joinGuild(userId,code) {
  if(!account(userId)) throw new Error("Entre com Discord antes.");
  if(!/^[a-zA-Z0-9_-]{32}$/.test(String(code||""))) throw new Error("Codigo de convite invalido.");
  const g=store.row("SELECT * FROM esports_guilds WHERE invite_hash=?",hash(String(code)));
  if(!g) throw new Error("Convite inexistente ou revogado.");
  if(member(g.id,userId)) return {guild:g,already:true};
  const memberships=store.row("SELECT COUNT(*) n FROM esports_guild_members WHERE discord_id=?",userId).n;
  if(memberships>=10) throw new Error("Limite de 10 guildas por conta.");
  const total=store.row("SELECT COUNT(*) n FROM esports_guild_members WHERE guild_id=?",g.id).n;
  if(total>=100) throw new Error("Guilda atingiu seu limite de membros.");
  store.run("INSERT INTO esports_guild_members(guild_id,discord_id,role) VALUES(?,?,'member')",g.id,userId);
  return {guild:g,already:false};
}
function leaveGuild(guildId,userId) {
  const g=guild(guildId);
  if(!g||!member(guildId,userId)) throw new Error("Voce nao faz parte desta guilda.");
  if(g.owner_discord_id===userId) throw new Error("Lider nao pode sair. Transfira ou encerre a guilda antes.");
  store.run("DELETE FROM esports_guild_members WHERE guild_id=? AND discord_id=?",g.id,userId);
}
function removeMember(guildId,ownerId,targetId) {
  const g=guild(guildId);
  if(!g||g.owner_discord_id!==ownerId) throw new Error("Somente o lider pode remover integrantes.");
  if(g.owner_discord_id===targetId) throw new Error("O lider nao pode remover a propria conta.");
  if(!member(g.id,targetId)) throw new Error("Jogador nao pertence a esta guilda.");
  store.run("DELETE FROM esports_guild_members WHERE guild_id=? AND discord_id=?",g.id,targetId);
}
function editGuild(guildId,ownerId,values) {
  const g=guild(guildId);
  if(!g||g.owner_discord_id!==ownerId)throw new Error("Somente o lider pode editar a guilda.");
  const name=String(values.name||"").trim().replace(/\s+/g," ");
  const tag=String(values.tag||"").trim().toUpperCase();
  const description=String(values.description||"").trim();
  const gameId=games.requireGame(values.gameId||g.game_id,{allowLegacy:true});
  if(name.length<3||name.length>48||/[<>\r\n]/.test(name))throw new Error("Nome invalido: 3 a 48 caracteres.");
  if(!/^[A-Z0-9]{2,6}$/.test(tag))throw new Error("TAG invalida: 2 a 6 letras/numeros.");
  if(description.length>300)throw new Error("Descricao muito longa.");
  if(store.row(`SELECT 1 FROM esports_guilds WHERE id<>? AND
     (name=? COLLATE NOCASE OR tag=? COLLATE NOCASE)`,g.id,name,tag))
    throw new Error("Nome ou TAG ja esta em uso por outra guilda.");
  if(gameId!==g.game_id &&
     store.row("SELECT 1 FROM registrations WHERE esports_guild_id=? LIMIT 1",g.id))
    throw new Error("Uma guilda com inscrições vinculadas não pode mudar de jogo.");
  store.run("UPDATE esports_guilds SET name=?,tag=?,description=?,game_id=? WHERE id=?",
    name,tag,description,gameId,g.id);
  store.audit("esports.guild.edited",g.id,ownerId,tag);
  return guild(g.id);
}
function transferGuild(guildId,ownerId,targetId) {
  const g=guild(guildId);
  if(!g||g.owner_discord_id!==ownerId)throw new Error("Somente o lider pode transferir a guilda.");
  if(!ID.test(String(targetId||""))||targetId===ownerId||!member(g.id,targetId))
    throw new Error("Escolha um integrante valido para receber a lideranca.");
  if(store.row("SELECT COUNT(*) n FROM esports_guilds WHERE owner_discord_id=?",targetId).n>=3)
    throw new Error("O novo lider ja atingiu o limite de guildas.");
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
  return store.tx(()=>{
    store.run("DELETE FROM esports_guild_members WHERE guild_id=?",g.id);
    store.run("DELETE FROM esports_guilds WHERE id=?",g.id);
    store.audit("esports.guild.disbanded",g.id,ownerId,g.tag);
    return true;
  });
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
  const r=store.row("SELECT * FROM registrations WHERE id=?",registrationId);
  if(!r||!["confirmed","pending"].includes(r.status))
    throw new Error("Inscricao nao encontrada ou indisponivel.");
  const p=store.row("SELECT * FROM players WHERE registration_id=? AND game_name=? COLLATE NOCASE",
    r.id,gameName);
  if(!p)throw new Error("Nome do jogador nao encontrado nesta escalacao.");
  if(p.discord_id===userId)return {alreadyLinked:true};
  if(p.discord_id)throw new Error("Esse jogador ja possui um Discord vinculado.");
  if(store.row(`SELECT COUNT(*) n FROM player_claims WHERE discord_id=? AND status='pending'`,userId).n>=5)
    throw new Error("Limite de 5 solicitacoes pendentes. Aguarde as aprovacoes.");
  const prior=store.row("SELECT * FROM player_claims WHERE player_id=? AND discord_id=?",p.id,userId);
  if(prior?.status==="pending")return {pending:true};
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
module.exports={account,avatarUrl,syncDiscordProfile,oauthBegin,oauthConsume,oauthFinish,newSession,getSession,
  dropSession,editProfile,guild,guildsFor,guildMembers,member,createGuild,rotateInvite,joinGuild,leaveGuild,
  history,registrationsFor,guildsByGame,guildsGroupedByGame,featuredBhlMembers,removeMember,editGuild,transferGuild,disbandGuild,myPlayerClaims,captainPendingClaims,requestPlayerClaim,decidePlayerClaim,cancelPlayerClaim};
