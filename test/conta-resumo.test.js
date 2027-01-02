"use strict";
// GET /conta/resumo.json (14 Dez 2026): resumo leve para o launcher (nome, foto e CSRF).
// Sem sessão: 401 em JSON (sem redirecionar). Com sessão: só os campos do resumo, no-store,
// e nenhum efeito colateral (a dica de boas-vindas da /minha-conta continua guardada).
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {once}=require("node:events");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bhc-resumo-"));
process.env.DB_PATH=path.join(temp,"resumo.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.BIND_HOST="127.0.0.1";
process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";

const community=require("../src/community");
const store=require("../src/store");
const {createHttp}=require("../src/http");

const ana="2222222222222222222";
let server,base,sAna;
const get=(url,cookie,method="GET")=>fetch(base+url,{method,redirect:"manual",headers:cookie?{Cookie:cookie}:{}});
const welcomed=id=>JSON.parse(store.row("SELECT profile_json FROM user_accounts WHERE discord_id=?",id).profile_json||"{}").welcomed===true;

test.before(async()=>{
  server=createHttp();
  if(!server.listening)await once(server,"listening");
  base="http://127.0.0.1:"+server.address().port;
  community.syncDiscordProfile({id:ana,username:"ana",global_name:"Ana Void",avatar:null});
  const s=community.newSession(ana,false);
  sAna={cookie:"winnerscup_session="+s.token,csrf:s.csrf};
});
test.after(()=>{server.close();store.db.close();fs.rmSync(temp,{recursive:true,force:true});});

test("sem sessão: 401 {error:'login'} em JSON, sem redirecionar e sem guardar em cache",async()=>{
  for(const cookie of [null,"winnerscup_session="+"0".repeat(64)]){
    const res=await get("/conta/resumo.json",cookie);
    assert.equal(res.status,401);
    assert.match(res.headers.get("content-type"),/application\/json/);
    assert.equal(res.headers.get("cache-control"),"no-store");
    assert.equal(res.headers.get("location"),null);
    assert.deepEqual(await res.json(),{error:"login"});
  }
});

test("com sessão: só nome, foto e CSRF, no-store, sem consumir a dica de boas-vindas",async()=>{
  assert.equal(welcomed(ana),false,"conta nova ainda não viu a dica");
  const before=store.row("SELECT * FROM user_accounts WHERE discord_id=?",ana);
  const res=await get("/conta/resumo.json",sAna.cookie);
  assert.equal(res.status,200);
  assert.equal(res.headers.get("cache-control"),"no-store");
  assert.match(res.headers.get("content-type"),/application\/json/);
  assert.equal(res.headers.get("set-cookie"),null);
  const body=await res.json();
  assert.deepEqual(Object.keys(body).sort(),["ativo","boxes","criou","csrf","sala","user"]);
  assert.equal(body.sala,null); // sem campeonato ativo, o launcher não mostra o troféu da sala
  assert.equal(body.criou,false); // sem campeonato criado, o PAINEL HIDRA CONTROLE fica bloqueado no launcher
  assert.deepEqual(Object.keys(body.user).sort(),["avatar_url","display_name"]);
  assert.equal(body.user.display_name,"Ana Void");
  assert.equal(typeof body.user.avatar_url,"string");
  assert.equal(body.csrf,sAna.csrf);
  // Nenhuma escrita na conta: a dica continua guardada para a /minha-conta.
  assert.deepEqual(store.row("SELECT * FROM user_accounts WHERE discord_id=?",ana),before);
  assert.equal(welcomed(ana),false);
  // A /minha-conta segue igual (launchers antigos): ela é quem consome a dica.
  const page=await get("/minha-conta",sAna.cookie);
  assert.equal(page.status,200);
  assert.equal(welcomed(ana),true);
});

test("só leitura: POST recebe 405",async()=>{
  const res=await get("/conta/resumo.json",sAna.cookie,"POST");
  assert.equal(res.status,405);
  assert.equal(res.headers.get("allow"),"GET, HEAD");
});

test("criou: libera o PAINEL HIDRA CONTROLE só depois de a conta criar um campeonato (cancelado não conta)",async()=>{
  const ler=async()=>(await (await get("/conta/resumo.json",sAna.cookie)).json()).criou;
  assert.equal(await ler(),false);
  const tid=Number(store.run("INSERT INTO tournaments(guild_id,owner_id,title,starts_at,mode,players_per_team,capacity,fee_cents,rounds) VALUES('server',?,'Copa Ana','2026-12-30T20:00:00Z','squad',4,12,0,3)",ana).lastInsertRowid);
  store.run("INSERT INTO campeonato_jogador(tournament_id,owner_id,order_id,criado_em) VALUES(?,?,?,?)",tid,ana,987654,Date.now());
  assert.equal(await ler(),true);
  store.run("UPDATE tournaments SET status='cancelled' WHERE id=?",tid);
  assert.equal(await ler(),false);
});

test("ativo: trava CRIAR CAMPEONATO só com campeonato publicado e em andamento",async()=>{
  const ler=async()=>(await (await get("/conta/resumo.json",sAna.cookie)).json()).ativo;
  assert.equal(await ler(),false);
  const tid=Number(store.run("INSERT INTO tournaments(guild_id,owner_id,title,starts_at,mode,players_per_team,capacity,fee_cents,rounds,status) VALUES('server',?,'Copa Ana 2','2026-12-30T20:00:00Z','squad',4,12,0,3,'draft')",ana).lastInsertRowid);
  store.run("INSERT INTO campeonato_jogador(tournament_id,owner_id,order_id,criado_em) VALUES(?,?,?,?)",tid,ana,987655,Date.now());
  assert.equal(await ler(),false); // rascunho ainda não trava
  for(const st of ["open","closed"]){store.run("UPDATE tournaments SET status=? WHERE id=?",st,tid);assert.equal(await ler(),true);}
  store.run("INSERT INTO official_tournaments(tournament_id,published_at,published_by) VALUES(?,?,?)",tid,new Date().toISOString(),ana);
  assert.equal(await ler(),false); // pódio publicado = encerrado, libera criar outro
  store.run("DELETE FROM official_tournaments WHERE tournament_id=?",tid);
  store.run("UPDATE tournaments SET status='cancelled' WHERE id=?",tid);
  assert.equal(await ler(),false);
});
