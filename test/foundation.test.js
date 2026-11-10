"use strict";
// Fase 1 do Plano Mestre: migrações versionadas, perfis por jogo, isolamento
// entre jogos e backup com restauração verificada.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {DatabaseSync}=require("node:sqlite");

const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bhc-foundation-"));
const dbPath=path.join(temp,"antigo.sqlite");
process.env.DB_PATH=dbPath;
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_GUILD_ID="3333333333333333333";

// Banco no formato da v1.1 (antes de game_id, discord_id, contas e perfis),
// com dados, criado ANTES de carregar a aplicação.
{
  const old=new DatabaseSync(dbPath);
  old.exec(`CREATE TABLE tournaments (
    id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT NOT NULL, owner_id TEXT NOT NULL,
    title TEXT NOT NULL, starts_at TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    mode TEXT NOT NULL, players_per_team INTEGER NOT NULL, capacity INTEGER NOT NULL,
    fee_cents INTEGER NOT NULL, rounds INTEGER NOT NULL, vehicle TEXT NOT NULL DEFAULT 'Livre',
    prize_first TEXT NOT NULL DEFAULT 'A definir', prize_second TEXT NOT NULL DEFAULT 'A definir',
    prize_mvp TEXT NOT NULL DEFAULT 'A definir', banner_url TEXT, kills_multiplier INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'draft', announcement_channel TEXT, announcement_message TEXT);
  CREATE TABLE registrations (
    id INTEGER PRIMARY KEY AUTOINCREMENT, tournament_id INTEGER NOT NULL REFERENCES tournaments(id),
    captain_discord_id TEXT NOT NULL, captain_name TEXT NOT NULL, team_name TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending', checkout_id TEXT, checkout_url TEXT, payment_id TEXT UNIQUE,
    expires_at INTEGER, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE players (
    id INTEGER PRIMARY KEY AUTOINCREMENT, registration_id INTEGER NOT NULL REFERENCES registrations(id),
    game_name TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'jogador');
  INSERT INTO tournaments(guild_id,owner_id,title,starts_at,mode,players_per_team,capacity,fee_cents,rounds)
    VALUES('3333333333333333333','9999999999999999999','Copa Antiga','2026-01-01T00:00:00.000Z','squad',4,16,0,3);
  INSERT INTO registrations(tournament_id,captain_discord_id,captain_name,team_name,status)
    VALUES(1,'8888888888888888888','Capitao','Time Antigo','confirmed');
  INSERT INTO players(registration_id,game_name,role) VALUES(1,'Capitao','capitão'),(1,'Reserva','jogador');`);
  old.close();
}

const {runMigrations,appliedMigrations,MIGRATIONS}=require("../src/migrations");
const community=require("../src/community");
const store=require("../src/store");
const profiles=require("../src/profiles");
const {backupDatabase,verifyBackup}=require("../src/backup");

const ana="2222222222222222222",bia="4444444444444444444";
const login=(id,username)=>community.syncDiscordProfile({id,username,global_name:username,avatar:null});
test.after(()=>{store.db.close();fs.rmSync(temp,{recursive:true,force:true});});

test("banco antigo migra sem perder dados e recebe o esquema novo",()=>{
  const t=store.tournament(1);
  assert.equal(t.title,"Copa Antiga");
  assert.equal(t.game_id,"legacy","torneio antigo não ganha um jogo adivinhado");
  assert.equal(store.row("SELECT COUNT(*) n FROM registrations").n,1);
  assert.equal(store.row("SELECT COUNT(*) n FROM players").n,2);
  assert.equal(store.row("SELECT discord_id FROM players WHERE role='capitão'").discord_id,"8888888888888888888");
  assert.deepEqual(appliedMigrations(store.db).map(m=>m.version),MIGRATIONS.map(m=>m.version));
  assert.ok(store.row("SELECT 1 ok FROM sqlite_master WHERE type='table' AND name='player_profiles'"));
  assert.equal(store.all("PRAGMA foreign_key_check").length,0);
  assert.equal(store.row("PRAGMA foreign_keys").foreign_keys,1);
});

test("migrações são idempotentes: rodar de novo não aplica nem altera nada",()=>{
  const before=appliedMigrations(store.db);
  assert.deepEqual(runMigrations(store.db),[]);
  assert.deepEqual(appliedMigrations(store.db),before);
});

test("migração com erro é revertida por inteiro e não fica registrada",()=>{
  const db=new DatabaseSync(":memory:");
  const list=[
    {version:1,name:"ok",up:d=>d.exec("CREATE TABLE a(x)")},
    {version:2,name:"quebra",up:d=>{d.exec("CREATE TABLE b(x)");d.exec("INSERT INTO nao_existe VALUES(1)");}}
  ];
  assert.throws(()=>runMigrations(db,list),/Migração 2 \(quebra\) falhou e foi revertida/);
  assert.deepEqual(appliedMigrations(db).map(m=>m.version),[1]);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE name='b'").get().n,0,"tabela parcial não pode sobrar");
  // Corrigida a migração, a execução seguinte continua de onde parou.
  list[1]={version:2,name:"quebra",up:d=>d.exec("CREATE TABLE b(x)")};
  assert.deepEqual(runMigrations(db,list),[2]);
  db.close();
});

test("lista de migrações fora de ordem ou duplicada é recusada",()=>{
  const db=new DatabaseSync(":memory:");
  const up=()=>{};
  assert.throws(()=>runMigrations(db,[{version:2,name:"b",up},{version:1,name:"a",up}]),/crescentes/);
  assert.throws(()=>runMigrations(db,[{version:1,name:"a",up},{version:1,name:"b",up}]),/crescentes/);
  db.close();
});

test("perfil de jogador é separado por jogo e atualiza sem duplicar",()=>{
  login(ana,"ana");
  const v=profiles.saveProfile(ana,"valorant",{nickname:"  Ana  VLR ",ingameId:"Ana#BR1",platform:"PC",region:"br"});
  assert.deepEqual([v.nickname,v.ingame_id,v.platform,v.region],["Ana VLR","Ana#BR1","pc","BR"]);
  profiles.saveProfile(ana,"fate-trigger",{nickname:"AnaFT"});
  assert.equal(profiles.profile(ana,"valorant").nickname,"Ana VLR");
  assert.equal(profiles.profile(ana,"fate-trigger").nickname,"AnaFT");
  assert.equal(profiles.profile(ana,"superhero"),null);
  profiles.saveProfile(ana,"valorant",{nickname:"Ana2"});
  assert.equal(profiles.profilesFor(ana).length,2,"atualizar não cria segunda linha");
  assert.equal(profiles.profile(ana,"valorant").nickname,"Ana2");
  assert.equal(profiles.profile(ana,"fate-trigger").nickname,"AnaFT","outro jogo não é afetado");
});

test("perfil recusa jogo inválido, conta inexistente e dados fora do padrão",()=>{
  assert.throws(()=>profiles.saveProfile(ana,"legacy",{nickname:"Ana"}),/jogo válido/);
  assert.throws(()=>profiles.saveProfile(ana,"csgo",{nickname:"Ana"}),/jogo válido/);
  assert.throws(()=>profiles.saveProfile("7777777777777777777","valorant",{nickname:"Fantasma"}),/Entre com Discord/);
  assert.throws(()=>profiles.saveProfile(ana,"valorant",{nickname:"A"}),/ao menos 2/);
  assert.throws(()=>profiles.saveProfile(ana,"valorant",{nickname:"<b>Ana</b>"}),/Apelido inválido/);
  assert.throws(()=>profiles.saveProfile(ana,"valorant",{nickname:"Ana",platform:"geladeira"}),/Plataforma/);
  assert.throws(()=>profiles.saveProfile(ana,"valorant",{nickname:"Ana",region:"MARTE"}),/Região/);
  // A integridade também vale direto no banco, não só na validação do código.
  assert.throws(()=>store.run("INSERT INTO player_profiles(discord_id,game_id,nickname) VALUES(?,?,?)","7777777777777777777","valorant","X"),/FOREIGN KEY/);
});

test("listas por jogo não vazam perfis, torneios nem guildas de outro jogo",()=>{
  login(bia,"bia");
  profiles.saveProfile(bia,"valorant",{nickname:"BiaVLR"});
  assert.deepEqual(profiles.profilesByGame("valorant").map(p=>p.nickname),["Ana2","BiaVLR"]);
  assert.deepEqual(profiles.profilesByGame("fate-trigger").map(p=>p.nickname),["AnaFT"]);
  assert.deepEqual(profiles.profilesByGame("superhero"),[]);

  const base={guildId:"3333333333333333333",ownerId:ana,startsAt:"2027-01-01T00:00:00.000Z",mode:"squad",teamSize:4,capacity:16,feeCents:0,rounds:3};
  store.createTournament({...base,title:"Copa Valorant",gameId:"valorant"});
  store.createTournament({...base,title:"Copa Fate",gameId:"fate-trigger"});
  assert.deepEqual(store.tournamentsByGame("valorant").map(t=>t.title),["Copa Valorant"]);
  assert.deepEqual(store.tournamentsByGame("fate-trigger").map(t=>t.title),["Copa Fate"]);
  assert.deepEqual(store.tournamentsByGame("superhero"),[]);
  assert.deepEqual(store.tournamentsByGame("legacy").map(t=>t.title),["Copa Antiga"]);

  community.createGuild(ana,"Guilda Valorant","GVL","", "valorant");
  community.createGuild(bia,"Guilda Hero","GSH","","superhero");
  assert.deepEqual(community.guildsByGame("valorant").map(g=>g.name),["Guilda Valorant"]);
  assert.deepEqual(community.guildsByGame("superhero").map(g=>g.name),["Guilda Hero"]);
  assert.deepEqual(community.guildsByGame("fate-trigger"),[]);
});

test("remover perfil afeta só aquele jogo e registra auditoria",()=>{
  assert.equal(profiles.removeProfile(ana,"fate-trigger"),true);
  assert.equal(profiles.removeProfile(ana,"fate-trigger"),false);
  assert.equal(profiles.profile(ana,"valorant").nickname,"Ana2");
  assert.ok(store.row("SELECT 1 ok FROM audit_logs WHERE event='profile.removed' AND actor=?",ana));
  assert.ok(store.row("SELECT 1 ok FROM audit_logs WHERE event='profile.saved' AND actor=?",ana));
});

test("backup gera cópia íntegra que restaura com os mesmos dados",()=>{
  const dir=path.join(temp,"backups");
  const report=backupDatabase({db:store.db,dir});
  assert.ok(fs.existsSync(report.file));
  for(const table of ["tournaments","registrations","players","user_accounts","player_profiles","esports_guilds","schema_migrations"])
    assert.equal(report.rows[table],store.row(`SELECT COUNT(*) n FROM ${table}`).n,table);
  // Restauração: a cópia abre sozinha como banco e contém os dados reais.
  const restored=new DatabaseSync(report.file,{readOnly:true});
  assert.equal(restored.prepare("SELECT title FROM tournaments WHERE id=1").get().title,"Copa Antiga");
  assert.equal(restored.prepare("SELECT nickname FROM player_profiles WHERE discord_id=? AND game_id='valorant'").get(ana).nickname,"Ana2");
  restored.close();
});

test("backup faz rotação mantendo só os mais recentes e detecta cópia corrompida",()=>{
  const dir=path.join(temp,"rotacao");
  for(let day=1;day<=5;day++)backupDatabase({db:store.db,dir,keep:3,now:new Date(Date.UTC(2026,10,day))});
  assert.deepEqual(fs.readdirSync(dir).sort(),
    ["winnerscup-20261103-000000.sqlite","winnerscup-20261104-000000.sqlite","winnerscup-20261105-000000.sqlite"]);
  // Mesmo instante duas vezes não sobrescreve o backup anterior.
  const again=backupDatabase({db:store.db,dir,keep:10,now:new Date(Date.UTC(2026,10,5))});
  assert.match(path.basename(again.file),/-2\.sqlite$/);
  const bad=path.join(temp,"corrompido.sqlite");
  fs.writeFileSync(bad,"isto nao e um banco sqlite de verdade".repeat(50));
  assert.throws(()=>verifyBackup(bad));
});
