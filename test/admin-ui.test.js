"use strict";
// Fase 8: painel administrativo no visual novo. Confere que /admin e
// /admin/torneio/:id usam o design system, mantêm os endpoints e o financeiro
// é só leitura — sem inline (CSP), só organização.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {once}=require("node:events");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bhc-adminui-"));
process.env.DB_PATH=path.join(temp,"a.sqlite");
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

const org="5555555555555555555",ana="2222222222222222222";
let server,base,sOrg,sAna,tourId;
const get=(url,who)=>fetch(base+url,{redirect:"manual",headers:who?{Cookie:who.cookie}:{}});
function signIn(id,name,admin){community.syncDiscordProfile({id,username:name,global_name:name,avatar:null});return {cookie:"winnerscup_session="+community.newSession(id,admin).token,csrf:community.getSession(community.newSession(id,admin).token)};}
function admin(id,name){community.syncDiscordProfile({id,username:name,global_name:name,avatar:null});const s=community.newSession(id,true);return {cookie:"winnerscup_session="+s.token,csrf:s.csrf};}
function member(id,name){community.syncDiscordProfile({id,username:name,global_name:name,avatar:null});const s=community.newSession(id,false);return {cookie:"winnerscup_session="+s.token};}

test.before(async()=>{
  server=createHttp();
  if(!server.listening)await once(server,"listening");
  base="http://127.0.0.1:"+server.address().port;
  sOrg=admin(org,"Org");sAna=member(ana,"Ana");
  const t=store.createTournament({guildId:"3333333333333333333",ownerId:org,title:"Copa de Gestão",gameId:"valorant",
    startsAt:"2027-02-01T00:00:00.000Z",mode:"squad",teamSize:4,capacity:16,feeCents:0,rounds:3});
  tourId=t.id;store.updateStatus(t.id,"open",org);
});
test.after(()=>{server.close();store.db.close();fs.rmSync(temp,{recursive:true,force:true});});

test("o painel é só da organização",async()=>{
  assert.equal((await get("/admin")).status,302);
  assert.equal((await get("/admin",sAna)).status,403);
  assert.equal((await get("/admin",sOrg)).status,200);
  assert.equal((await get("/admin/torneio/"+tourId,sAna)).status,403);
});

test("dashboard novo: design system, criar campeonato e lista de eventos",async()=>{
  const html=await (await get("/admin",sOrg)).text();
  assert.match(html,/Central de operações/);
  assert.match(html,/tokens\.css/);assert.match(html,/ui\.css/,"usa o design system novo");
  assert.match(html,/action="\/admin\/criar"/,"formulário de criar campeonato");
  assert.match(html,/Copa de Gestão/,"lista o campeonato");
  assert.equal((html.match(/<h1[ >]/g)||[]).length,1);
  assert.doesNotMatch(html,/ style="/,"sem inline (CSP)");
});

test("gestão nova: mantém os endpoints de status, resultado, edição e escalação",async()=>{
  const html=await (await get("/admin/torneio/"+tourId,sOrg)).text();
  assert.match(html,/Copa de Gestão/);
  for(const action of ["/admin/status","/admin/resultado","/admin/editar","/admin/escalacao","/admin/export/"+tourId,"/admin/export-financeiro/"+tourId])
    assert.match(html,new RegExp('action="'+action.replace(/\//g,"\\/")+'"|href="'+action.replace(/\//g,"\\/")+'"'),action);
  assert.match(html,/Financeiro/);
  assert.match(html,/não aprova pagamentos|não movimenta dinheiro/,"financeiro é só leitura");
  assert.equal((html.match(/<h1[ >]/g)||[]).length,1);
  assert.doesNotMatch(html,/ style="/);
  assert.equal((await get("/admin/torneio/99999",sOrg)).status,404);
});

test("ações do painel continuam funcionando pelo visual novo",async()=>{
  const close=await fetch(base+"/admin/status",{method:"POST",redirect:"manual",
    headers:{Cookie:sOrg.cookie,"Content-Type":"application/x-www-form-urlencoded"},
    body:new URLSearchParams({id:String(tourId),status:"closed",csrf:sOrg.csrf})});
  assert.equal(close.status,302);
  assert.equal(store.tournament(tourId).status,"closed");
  store.updateStatus(tourId,"open",org);
  // CSV continua servindo.
  const csv=await get("/admin/export/"+tourId,sOrg);
  assert.equal(csv.status,200);
  assert.match(csv.headers.get("content-disposition"),/inscritos-\d+\.csv/);
});
