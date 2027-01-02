"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const crypto=require("node:crypto");
const {execFileSync}=require("node:child_process");
const {DatabaseSync}=require("node:sqlite");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bh-guild-model-"));
const initialCwd=process.cwd();
process.env.DB_PATH=path.join(temp,"guild.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
// dotenv would otherwise read a real .env when the application is imported.
process.chdir(temp);
const community=require("../src/community");
const store=require("../src/store");
const {MIGRATIONS,runMigrations}=require("../src/migrations");
let counter=0;
function user(){const id=String(710000000000000000n+BigInt(++counter));community.syncDiscordProfile({id,username:"jogador"+counter});return id;}
function fixture(logo=""){const owner=user();const result=community.createGuild(owner,"Orbita "+counter,"T"+counter,"Equipe","valorant",logo);return {...result,owner};}
test.after(()=>{store.db.close();process.chdir(initialCwd);if(path.dirname(temp)===os.tmpdir()&&path.basename(temp).startsWith("bh-guild-model-"))fs.rmSync(temp,{recursive:true,force:true});});

test("migração v7 preserva hash legado e adiciona campos sem apagar dados",()=>{
  const db=new DatabaseSync(":memory:");
  db.exec("CREATE TABLE esports_guilds(id INTEGER PRIMARY KEY,owner_discord_id TEXT,invite_hash TEXT); CREATE TABLE esports_guild_members(guild_id INTEGER,discord_id TEXT);");
  db.prepare("INSERT INTO esports_guilds VALUES(1,?,?)").run("owner","a".repeat(64));
  const migration=MIGRATIONS.find(m=>m.version===7);
  assert.ok(migration,"migração v7 deve existir");
  runMigrations(db,[migration]);
  assert.equal(db.prepare("SELECT logo_url FROM esports_guilds WHERE id=1").get().logo_url,"");
  assert.equal(db.prepare("SELECT code_hash FROM esports_guild_invites").get().code_hash,"a".repeat(64));
  assert.deepEqual(runMigrations(db,[migration]),[]);
  db.close();
});
test("banco v6 com guilda e convite reais continua funcionando após v7, v8, v9 e revogação",()=>{
  const appRoot=path.resolve(__dirname,"..");
  const script=`const assert=require('node:assert/strict');
    const crypto=require('node:crypto'),path=require('node:path');
    const root=process.argv[1];
    const migrations=require(path.join(root,'src/migrations'));
    const original=migrations.runMigrations;
    migrations.runMigrations=db=>original(db,migrations.MIGRATIONS.filter(m=>m.version<=6));
    const community=require(path.join(root,'src/community'));
    const store=require(path.join(root,'src/store'));
    const owner='900000000000000001',joiner='900000000000000002',code='a'.repeat(32);
    community.syncDiscordProfile({id:owner,username:'lider-legado'});
    community.syncDiscordProfile({id:joiner,username:'jogador-legado'});
    store.run('INSERT INTO esports_guilds(owner_discord_id,name,tag,description,invite_hash,game_id) VALUES(?,?,?,?,?,?)',owner,'Guilda v6','V6','Dados preservados',crypto.createHash('sha256').update(code).digest('hex'),'valorant');
    store.run('INSERT INTO esports_guild_members(guild_id,discord_id,role) VALUES(1,?,?)',owner,'owner');
    assert.equal(store.row('SELECT MAX(version) version FROM schema_migrations').version,6);
    migrations.runMigrations=original;
    const novas=original(store.db);
    assert.ok(novas.length>=83,'todas as migrações depois da v6 rodam no banco antigo');
    assert.deepEqual(novas,novas.map((_,i)=>7+i),'da v7 em diante, em ordem e sem pular nenhuma');
    assert.deepEqual(novas,migrations.MIGRATIONS.map(m=>m.version).filter(v=>v>6));
    assert.deepEqual(original(store.db),[],'rodar de novo não repete nada');
    assert.equal(store.row("SELECT photo_url FROM player_profiles LIMIT 1"),undefined);
    assert.equal(community.guild(1).description,'Dados preservados');
    assert.equal(community.guildMembers(1)[0].discord_id,owner);
    assert.equal(community.peekInvite(code).name,'Guilda v6');
    assert.equal(community.joinGuild(joiner,code).guild.id,1);
    const invite=community.listInvites(1,owner)[0];
    assert.equal('code_hash' in invite,false);
    community.revokeInvite(1,owner,invite.id);
    assert.throws(()=>community.peekInvite(code),/convite/i);
    assert.throws(()=>community.joinGuild(joiner,code),/convite/i);
    store.db.close();`;
  execFileSync(process.execPath,["-e",script,appRoot],{cwd:temp,env:{...process.env,DB_PATH:path.join(temp,"upgrade-v6.sqlite")},stdio:"pipe"});
});
test("só a logo enviada pelo site vale; link HTTPS externo é recusado e o antigo deixa de aparecer",()=>{
  const outsider=user();
  assert.throws(()=>community.createGuild(outsider,"Logo Externa "+counter,"LX"+counter,"Equipe","valorant","https://example.com/logo.png"),/logo/i);
  assert.equal(community.guildsFor(outsider).length,0,"guilda com logo externa não é criada");
  const {guild,owner}=fixture();
  assert.throws(()=>community.editGuild(guild.id,owner,{...guild,logoUrl:"https://example.com/logo.png"}),/logo/i);
  // Logo externa antiga gravada direto no banco: continua na linha, mas não é mais exibida.
  store.run("UPDATE esports_guilds SET logo_url=? WHERE id=?","https://example.com/logo.png",guild.id);
  const legacy=community.guild(guild.id);
  assert.equal(community.guildLogo(legacy),"");
  assert.equal(community.guildsFor(owner)[0].logo_url,legacy.logo_url);
  assert.equal(community.guildsGroupedByGame().valorant.find(g=>g.id===guild.id).logo_url,legacy.logo_url);
  assert.throws(()=>community.editGuild(guild.id,owner,{...guild,logoUrl:"javascript:alert(1)"}),/logo|HTTPS/i);
  assert.throws(()=>community.editGuild(guild.id,owner,{...guild,logoUrl:"https://user:pass@example.com/logo"}),/logo|HTTPS/i);
  const uploaded="/uploads/guildas/"+guild.id+"-"+"a".repeat(32)+".webp";
  assert.equal(community.editGuild(guild.id,owner,{...guild,logoUrl:uploaded}).logo_url,uploaded);
  assert.throws(()=>community.editGuild(guild.id,owner,{...guild,logoUrl:"/uploads/guildas/../../secret"}),/logo|HTTPS/i);
});
test("cargo e staff só podem ser atribuídos pelo líder e não concedem permissão",()=>{
  const {guild,owner,invite}=fixture();const member=user();community.joinGuild(member,invite);
  assert.throws(()=>community.setMemberRole(guild.id,member,owner,{customRole:"ADM",isStaff:true}),/lider|líder/i);
  community.setMemberRole(guild.id,owner,member,{customRole:"Capitão",isStaff:true});
  const result=community.guildMembers(guild.id).find(m=>m.discord_id===member);
  assert.equal(result.custom_role,"Capitão");assert.equal(result.is_staff,1);assert.equal(result.role,"member");
  assert.throws(()=>community.createInvite(guild.id,member,{}),/lider|líder/i);
  assert.throws(()=>community.setMemberRole(guild.id,owner,member,{customRole:"<ADM>",isStaff:true}),/cargo/i);
  assert.throws(()=>community.setMemberRole(guild.id,owner,member,{customRole:"a".repeat(25)}),/cargo/i);
  assert.throws(()=>community.setMemberRole(guild.id,owner,user(),{customRole:"Outro"}),/integrante|membro/i);
});
test("preview mostra apenas identidade pública e nunca persiste código em texto",()=>{
  const {guild,owner}=fixture();const invite=community.createInvite(guild.id,owner,{expiresIn:"10m",singleUse:true});
  const row=store.row("SELECT * FROM esports_guild_invites WHERE id=?",invite.id);
  assert.equal(row.code_hash,crypto.createHash("sha256").update(invite.code).digest("hex"));
  assert.equal(JSON.stringify(row).includes(invite.code),false);
  assert.deepEqual(Object.keys(community.peekInvite(invite.code)).sort(),["game","game_id","id","logo","memberCount","name","tag"].sort());
  assert.equal(community.peekInvite(invite.code).memberCount,1);
  assert.equal(community.listInvites(guild.id,owner).some(i=>"code_hash" in i||"code" in i),false);
  assert.throws(()=>community.listInvites(guild.id,user()),/lider|líder/i);
});
test("uso único consome uma vez e não admite segunda pessoa",()=>{
  const {guild,owner}=fixture();const {code,id}=community.createInvite(guild.id,owner,{singleUse:true});
  const first=user();assert.equal(community.joinByInvite(first,code).already,false);
  assert.equal(store.row("SELECT uses FROM esports_guild_invites WHERE id=?",id).uses,1);
  assert.throws(()=>community.joinByInvite(user(),code),/convite|esgotado/i);
  assert.throws(()=>community.peekInvite(code),/convite|esgotado/i);
});
test("entrada já existente não consome outro uso de convite",()=>{
  const {guild,owner}=fixture();const {code,id}=community.createInvite(guild.id,owner,{singleUse:true});
  assert.equal(community.joinByInvite(owner,code).already,true);
  assert.equal(store.row("SELECT uses FROM esports_guild_invites WHERE id=?",id).uses,0);
});
test("convites expirados ou revogados são recusados no preview e entrada",()=>{
  const {guild,owner}=fixture();const expired=community.createInvite(guild.id,owner,{expiresIn:"5m"});
  store.run("UPDATE esports_guild_invites SET expires_at=? WHERE id=?",new Date(Date.now()-1000).toISOString(),expired.id);
  assert.throws(()=>community.peekInvite(expired.code),/convite|expirado/i);
  assert.throws(()=>community.joinByInvite(user(),expired.code),/convite|expirado/i);
  const revoked=community.createInvite(guild.id,owner,{});
  assert.throws(()=>community.revokeInvite(guild.id,user(),revoked.id),/lider|líder/i);
  community.revokeInvite(guild.id,owner,revoked.id);
  assert.throws(()=>community.peekInvite(revoked.code),/convite|revogado/i);
  assert.throws(()=>community.joinByInvite(user(),revoked.code),/convite|revogado/i);
});
test("limite de cinco convites ativos e validação das opções",()=>{
  const {guild,owner}=fixture();
  assert.throws(()=>community.createInvite(guild.id,owner,{expiresIn:"2h"}),/expira|valid|válid/i);
  assert.throws(()=>community.createInvite(guild.id,owner,{singleUse:"false"}),/único|unico|valid|válid/i);
  // O convite compatível retornado na criação também conta como ativo.
  for(let i=0;i<4;i++)community.createInvite(guild.id,owner,{expiresIn:"24h"});
  assert.throws(()=>community.createInvite(guild.id,owner,{}),/5|cinco|limite/i);
});
test("listagem mantém convites ativos acessíveis mesmo após muitos convites revogados",()=>{
  const {guild,owner}=fixture();
  for(let i=0;i<55;i++)store.run("INSERT INTO esports_guild_invites(guild_id,code_hash,created_by,revoked) VALUES(?,?,?,1)",guild.id,crypto.randomBytes(32).toString("hex"),owner);
  const listed=community.listInvites(guild.id,owner);
  assert.ok(listed.some(i=>i.active===1),"um convite ativo antigo precisa continuar acessível para revogação");
  assert.equal(listed.length,50);
});
test("convite legado pode ser revogado sem ressuscitar via invite_hash",()=>{
  const {guild,owner,invite}=fixture();
  const legacy=community.listInvites(guild.id,owner).find(i=>i.expires_at===null);
  assert.ok(legacy);community.revokeInvite(guild.id,owner,legacy.id);
  assert.throws(()=>community.joinGuild(user(),invite),/convite|revogado/i);
});
test("renovar convite revoga anteriores e preserva compatibilidade",()=>{
  const {guild,owner,invite}=fixture();const next=community.rotateInvite(guild.id,owner);
  assert.throws(()=>community.joinGuild(user(),invite),/convite|revogado/i);
  assert.equal(community.joinGuild(user(),next).guild.id,guild.id);
});
test("limites de conta e guilda são revalidados sem consumir uso",()=>{
  const {guild,owner}=fixture();const {id,code}=community.createInvite(guild.id,owner,{singleUse:true});
  const target=user();
  community.joinGuild(target,fixture().invite);
  assert.throws(()=>community.joinByInvite(target,code),/já participa de uma guilda/i);
  assert.equal(store.row("SELECT uses FROM esports_guild_invites WHERE id=?",id).uses,0);
  for(let i=0;i<99;i++)store.run("INSERT INTO esports_guild_members(guild_id,discord_id,role) VALUES(?,?,'member')",guild.id,user());
  assert.throws(()=>community.joinByInvite(user(),code),/limite|100/i);
  assert.equal(store.row("SELECT uses FROM esports_guild_invites WHERE id=?",id).uses,0);
});
test("por jogo: 1 guilda sua + 1 em que participa; depois de sair, pode entrar em outra",()=>{
  const target=user(),first=fixture(),second=fixture();
  community.joinGuild(target,first.invite);
  // Participa de uma: ainda pode criar a própria guilda do mesmo jogo.
  assert.ok(community.createGuild(target,"Minha propria","MIN","","valorant").guild.id);
  assert.throws(()=>community.createGuild(target,"Segunda propria","SEG","","valorant"),/já lidera uma guilda/i);
  assert.throws(()=>community.joinGuild(target,second.invite),/já participa de uma guilda/i);
  assert.throws(()=>community.createGuild(first.owner,"Segunda do lider","SEG","","valorant"),/já lidera uma guilda/i);
  community.leaveGuild(first.guild.id,target);
  assert.equal(community.joinGuild(target,second.invite).guild.id,second.guild.id);
});
test("histórico usa colocação oficial por guilda e omite inscrições de outros jogos",()=>{
  const {guild,owner}=fixture();
  const tid=Number(store.run("INSERT INTO tournaments(guild_id,owner_id,title,starts_at,mode,players_per_team,capacity,fee_cents,rounds,game_id) VALUES('server',?,'Final','2026-11-14T20:00:00Z','solo',1,10,0,1,'valorant')",owner).lastInsertRowid);
  const rid=Number(store.run("INSERT INTO registrations(tournament_id,captain_discord_id,captain_name,team_name,status,esports_guild_id) VALUES(?,?,'Lider','Equipe','confirmed',?)",tid,owner,guild.id).lastInsertRowid);
  assert.equal(community.guildChampionships(guild.id)[0].result,"pendente");
  store.run("INSERT INTO matches(tournament_id,registration_id,round_no,placement,kills,score) VALUES(?,?,1,1,3,100)",tid,rid);
  store.run("INSERT INTO official_tournaments(tournament_id,published_by) VALUES(?,'admin')",tid);
  const history=community.guildChampionships(guild.id);assert.equal(history.length,1);assert.equal(history[0].placement,1);assert.equal(history[0].result,"campeao");
  store.run("UPDATE tournaments SET game_id='fate-trigger' WHERE id=?",tid);
  assert.deepEqual(community.guildChampionships(guild.id),[]);
});
test("encerrar guilda remove seus convites sem afetar outras guildas",()=>{
  const a=fixture(),b=fixture();community.createInvite(a.guild.id,a.owner,{});
  community.disbandGuild(a.guild.id,a.owner,a.guild.tag);
  assert.equal(store.row("SELECT COUNT(*) n FROM esports_guild_invites WHERE guild_id=?",a.guild.id).n,0);
  assert.ok(community.peekInvite(b.invite));
});
test("toda guilda aceita no máximo 12 integrantes, em qualquer jogo (dono, 2026-12-05)",()=>{
  assert.equal(community.guildMemberLimit("fate-trigger"),12);
  assert.equal(community.guildMemberLimit("valorant"),12);
  const owner=user();
  const {guild}=community.createGuild(owner,"Limite FT","LFT","Equipe","fate-trigger","");
  const {code}=community.createInvite(guild.id,owner,{});
  for(let i=0;i<11;i++)assert.equal(community.joinByInvite(user(),code).already,false);
  assert.equal(store.row("SELECT COUNT(*) n FROM esports_guild_members WHERE guild_id=?",guild.id).n,12);
  assert.throws(()=>community.joinByInvite(user(),code),/limite de 12 membros/);
  assert.equal(store.row("SELECT COUNT(*) n FROM esports_guild_members WHERE guild_id=?",guild.id).n,12);
});
test("grupo CODE VIBE / Streamers: o líder define, staff tem prioridade e chamada antiga não mexe no grupo",()=>{
  const {guild,owner}=fixture();const {code}=community.createInvite(guild.id,owner,{});
  const a=user();community.joinByInvite(a,code);
  assert.equal(community.member(guild.id,a).member_group,"");
  assert.equal(community.setMemberRole(guild.id,owner,a,{customRole:"Dev",isStaff:false,memberGroup:"code_vibe"}).member_group,"code_vibe");
  assert.equal(community.setMemberRole(guild.id,owner,a,{customRole:"Live",isStaff:false,memberGroup:"streamer"}).member_group,"streamer");
  // chamada antiga (sem memberGroup) preserva o grupo
  assert.equal(community.setMemberRole(guild.id,owner,a,{customRole:"Live",isStaff:false}).member_group,"streamer");
  // staff tem prioridade: entra na liderança e sai do grupo
  const staff=community.setMemberRole(guild.id,owner,a,{customRole:"Live",isStaff:true,memberGroup:"streamer"});
  assert.equal(staff.is_staff,1);assert.equal(staff.member_group,"");
  assert.throws(()=>community.setMemberRole(guild.id,owner,a,{memberGroup:"hacker"}),/Grupo inválido/);
  assert.throws(()=>community.setMemberRole(guild.id,a,owner,{memberGroup:"streamer"}),/lider|líder/i);
});

test("guildas podem ter o mesmo nome; o ID diferencia e a busca acha pelo ID; TAG segue única por jogo (2026-12-01)",()=>{
  const a=community.createGuild(user(),"Nome Igual","IGA","","fortnite").guild;
  const b=community.createGuild(user(),"Nome Igual","IGB","","fortnite").guild;
  assert.notEqual(a.id,b.id,"duas guildas com o mesmo nome, IDs diferentes");
  assert.throws(()=>community.createGuild(user(),"Outro Nome","IGA","","fortnite"),/TAG/,"TAG repetida no mesmo jogo continua barrada");
  const byId=community.guildsByGame("fortnite",{search:"#"+b.id});
  assert.ok(byId.some(g=>g.id===b.id),"busca por #ID");
  assert.ok(community.guildsByGame("fortnite",{search:String(a.id)}).some(g=>g.id===a.id),"busca pelo número");
});
