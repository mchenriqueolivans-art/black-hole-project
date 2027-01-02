"use strict";
// Junção do Diário com as regras de dinheiro que já estavam no ar (30 Dez 2026).
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bh-jd-")),"t.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
const {DatabaseSync}=require("node:sqlite");
const {MIGRATIONS,runMigrations}=require("../src/migrations");
const store=require("../src/store"),community=require("../src/community"),referrals=require("../src/referrals"),di=require("../src/diario"),senha=require("../src/senha-saque"),pv=require("../src/partida-valendo");
const J="el-rush";let n=0;
const user=()=>{const id=String(980000000000000000n+BigInt(++n));community.syncDiscordProfile({id,username:"jd"+n,global_name:"Junta "+n});return id;};
const as=(h,m=0)=>{di.relogio.agora=()=>Date.UTC(2027,0,12,h+3,m);};
const time=()=>{const r=[user(),user(),user(),user()];const g=community.createGuild(r[0],"Junta "+n,"J"+n,"",J).guild.id;
  for(const u of r.slice(1))store.run("INSERT INTO esports_guild_members(guild_id,discord_id,role) VALUES(?,?,'member')",g,u);
  di.criarSquad(r[0],{gameId:J,nome:"Junta "+n});r.slice(1).forEach(u=>di.puxar(r[0],u));return r;};
const dep=(id,c)=>store.run("INSERT INTO wallet_deposits(discord_id,amount_cents,status,payment_id,approved_at) VALUES(?,?,'approved',?,CURRENT_TIMESTAMP)",id,c,"jd"+(++n));

const pronto=(id,fid)=>{const f=pv.fila(fid);return pv.marcarPronto(id,fid,true,{valor:f.valor_cents,porTime:f.por_time});};
test("banco do ar (até a 80) recebe só o Diário (81) e nenhuma linha antiga muda",()=>{
  const db=new DatabaseSync(":memory:");
  const fonte=new DatabaseSync(process.env.DB_PATH);
  for(const t of fonte.prepare("SELECT sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'di_%' AND name NOT IN ('schema_migrations','elo_visto','boxes','itens_conta','cupons_conta','vales','passe_itens','sem_taxa','box_compras','box_entregas') AND type='table'").all())db.exec(t.sql);
  db.exec("ALTER TABLE pv_fila_membros DROP COLUMN pronto_em");   // veio depois da 80
  // 84 a 86 (combinado, votação, revanche e chat do time): também vieram depois
  db.exec("DROP TABLE pv_times;DROP TABLE pv_votos;DROP TABLE pv_revanche;ALTER TABLE pv_partidas DROP COLUMN revanche_de;ALTER TABLE pv_fila DROP COLUMN combinado");
  for(const c of ["paga_cents","recebe_pct"])db.exec(`ALTER TABLE pv_fila_membros DROP COLUMN ${c}`);
  for(const c of ["deve_cents","recebe_pct","prop_cents","prop_pct","prop_ok","expulso","chat_desde","pronto_em"])db.exec(`ALTER TABLE pv_jogadores DROP COLUMN ${c}`);
  // Box e vale-inscrição: vieram depois
  db.exec("ALTER TABLE pv_jogadores DROP COLUMN vale_id;ALTER TABLE squad_payments DROP COLUMN vale_id;ALTER TABLE pv_fila_membros DROP COLUMN usar_vale");
  // 90 (passe por 30 dias, Sem Taxa e Box da carteira): também veio depois; só as tabelas foram copiadas, então o índice antigo volta à mão
  db.exec("ALTER TABLE passe_elite DROP COLUMN inicio_em;ALTER TABLE passe_elite DROP COLUMN fim_em;ALTER TABLE pv_fila_membros DROP COLUMN usar_sem_taxa;ALTER TABLE pv_jogadores DROP COLUMN sem_taxa;ALTER TABLE pv_partidas DROP COLUMN sem_taxa_cents");
  db.exec("CREATE UNIQUE INDEX passe_elite_unico ON passe_elite(discord_id,temporada) WHERE reverted_at IS NULL");
  db.exec("CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY,name TEXT NOT NULL,applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)");
  for(const m of MIGRATIONS.filter(m=>m.version<=80))db.prepare("INSERT INTO schema_migrations(version,name) VALUES(?,?)").run(m.version,m.name);
  db.prepare("INSERT INTO wallet_deposits(discord_id,amount_cents,status,payment_id,approved_at) VALUES('980000000000000999',12345,'approved','x1','2026-12-01')").run();
  db.prepare("INSERT INTO account_senha_saque(discord_id,hash,criada_em) VALUES('980000000000000999','h',1)").run();
  const tira=()=>JSON.stringify(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'di_%' AND name NOT IN ('schema_migrations','elo_visto','pv_times','pv_votos','pv_revanche','boxes','itens_conta','cupons_conta','vales','passe_itens','sem_taxa','box_compras','box_entregas') AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(t=>[t.name,db.prepare(`SELECT * FROM "${t.name}"`).all()]));
  const antes=tira();
  assert.equal(MIGRATIONS.find(m=>m.version===81).name,"diario");
  runMigrations(db);assert.equal(tira(),antes);
  assert.equal(db.prepare("SELECT MAX(version) v FROM schema_migrations").get().v,MIGRATIONS.at(-1).version);
  assert.ok(db.prepare("SELECT 1 x FROM sqlite_master WHERE name='di_premios'").get());
  runMigrations(db);assert.equal(tira(),antes,"rodar de novo não muda nada");
});
test("prêmio do Diário cai na carteira e sai na hora com CPF e senha",()=>{
  as(12);di.definirDias("m",J,["2027-01-12"]);
  const a=time(),b=time(),p=di.partidasDoDia(J)[0];
  di.inscrever(a[0],[p.id]);di.inscrever(b[0],[p.id]);
  as(17);const ins=di.inscritos(p.id).find(i=>i.capitao_id===a[0]||di.squadDe(a[0]).id===i.squad_id);
  di.lancarVencedor("m",p.id,ins.id);
  const total=a.reduce((s,u)=>s+referrals.balance(u).available,0);assert.equal(total,di.PREMIO_CENTS);
  assert.equal(b.reduce((s,u)=>s+referrals.balance(u).available,0),0);
  dep(a[0],2000);const saldo=referrals.balance(a[0]).available;
  const pede=s=>referrals.requestWithdrawal(a[0],{amount:"20",pixKey:"529.982.247-25",senha:s});
  assert.throws(()=>pede("739154"),/cadastre seu CPF/);
  // Sem espera depois do cadastro (dono, 31 Dez 2026).
  assert.equal(senha.cadastrar(a[0],{cpf:"529.982.247-25",senha:"739154",repetir:"739154"}).liberaEm,0);assert.equal(senha.estado(a[0]).liberaEm,0);
  assert.throws(()=>pede("111119"),/Senha errada/);assert.ok(pede("739154")>0);
  assert.equal(referrals.balance(a[0]).available,saldo-2000);
});
test("suspenso ou banido não entra no Diário, nem levado pelo time",()=>{
  as(12);const a=time(),p=di.partidasDoDia(J)[1];
  const pune=(id,t)=>store.run("INSERT INTO pv_punicoes(discord_id,tipo,ate,motivo,por) VALUES(?,?,?,?,?)",id,t,t==="banido"?null:Date.now()+864e5,"teste","m");
  pune(a[2],"suspenso");assert.throws(()=>di.inscrever(a[0],[p.id]),/suspenso ou banido/);
  store.run("DELETE FROM pv_punicoes");pune(a[0],"banido");assert.throws(()=>di.inscrever(a[0],[p.id]),/banida/);
  store.run("DELETE FROM pv_punicoes");assert.equal(di.inscrever(a[0],[p.id]).dentro.length,1);
});
test("partida achada na fila: ninguém cancela, só o estorno do Pix, e todos recebem de volta",()=>{
  const a=user(),a2=user(),b=user(),b2=user();[a,a2,b].forEach(u=>dep(u,5000));   // b2 sem saldo: a partida fica esperando
  const s1=pv.montarSquad(a,{gameId:J,porTime:2,valor:"10"}),s2=pv.montarSquad(b,{gameId:J,porTime:2,valor:"10"});
  pv.entrarSquad(a2,s1.codigo);pv.entrarSquad(b2,s2.codigo);pronto(a2,s1.id);pronto(b2,s2.id);pv.procurar(a,s1.id);assert.equal(pv.procurar(b,s2.id).status,"achou");
  const id=pv.ativaDe(a).id;
  assert.equal(referrals.balance(a).available,4000);
  assert.throws(()=>pv.sair(a,id),/não pode ser cancelada/);assert.throws(()=>pv.sair(b,id),/não pode ser cancelada/);
  assert.equal(pv.partida(id).status,"pagando");
  pv.sair(b,id,{estorno:true});assert.equal(pv.partida(id).status,"cancelada");assert.equal(referrals.balance(a).available,5000);
});
