"use strict";
// Telemetria do HIDRA Optimizer (dono, 14 Dez 2026): opcional no app; só app com login e licença; limites,
// limpeza de privacidade, 30 dias, painel só para admin e tudo escapado.
const test=require("node:test");
const assert=require("node:assert/strict");
const crypto=require("node:crypto");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {once}=require("node:events");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bhc-tel-"));
process.env.DB_PATH=path.join(temp,"t.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.BIND_HOST="127.0.0.1";
process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup.com.br";
process.env.ADMIN_DISCORD_IDS="7777777777777777777";
process.env.HERMES_API_RATE="1000";
const {privateKey}=crypto.generateKeyPairSync("ec",{namedCurve:"prime256v1"});
process.env.HERMES_LICENSE_KEY=privateKey.export({type:"pkcs8",format:"der"}).toString("base64");

const community=require("../src/community");
const store=require("../src/store");
const licensing=require("../src/licensing");
const lic=require("../src/hermes-licenca");
const tel=require("../src/hermes-telemetria");
const {createHttp}=require("../src/http");

const ana="2222222222222222222",bia="4444444444444444444",staff="7777777777777777777";
const hx=s=>crypto.createHash("sha256").update(s).digest("hex");
const PC1={machine:hx("m1"),board:hx("b1"),disk:hx("d1"),cpu:hx("cpu"),gpu:hx("gpu")};
const PC2={machine:hx("m2"),board:hx("b2"),disk:hx("d2"),cpu:hx("cpu"),gpu:hx("gpu")};
let server,base,anaToken,biaToken,org,anaCookie;
function signIn(id,name,admin=false){community.syncDiscordProfile({id,username:name,global_name:name,avatar:null});const s=community.newSession(id,admin);return {cookie:"winnerscup_session="+s.token,csrf:s.csrf};}
function buy(id,slug){const o=licensing.createOrder(id,slug);licensing.confirmOrderPayment(o.id,"mp-"+slug+"-"+o.id);return o.id;}
const post=(url,body,token,raw)=>fetch(base+url,{method:"POST",headers:{"Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{})},body:raw??JSON.stringify(body)});
const REPORT=()=>({pc:PC1,versao:"1.1.17",
  resumo:{windows:"Windows 11 24H2",build:"26100",cpu:"AMD Ryzen 5 5600GT",gpu:["AMD Radeon(TM) Graphics"],ram_gb:16,idioma:"pt"},
  erros:["HIDRA Optimizer · erro inesperado\nSystem.IO.IOException em C:\\Users\\Furmiga\\AppData\\Local\\x.txt\nconta S-1-5-21-1111-2222-3333-1001"],
  mudancas:[{acao:"timer",titulo:"Timer do Windows em 0,5 ms",tipo:"RegistryValue",alvo:"HKEY_USERS\\S-1-5-21-1111-2222-3333-1001\\Software\\X",status:"Applied",quando:"2026-12-14T10:00:00Z",nota:""}]});

test.before(async()=>{
  server=createHttp();
  if(!server.listening)await once(server,"listening");
  base="http://127.0.0.1:"+server.address().port;
  anaCookie=signIn(ana,"Ana");signIn(bia,"Bia");org=signIn(staff,"Staff",true);
  buy(ana,"hermes-30-dias");
  anaToken=(await (await post("/api/hermes/ativar",{codigo:lic.createLoginCode(ana),pc:PC1})).json()).token;
  assert.match(anaToken,/^[a-f0-9]{64}$/);
});
test.after(()=>{server.close();store.db.close();fs.rmSync(temp,{recursive:true,force:true});});

test("telemetria: tabela criada pela migração 62",()=>{
  assert.ok(store.row("SELECT 1 x FROM schema_migrations WHERE version=62 AND name='telemetria_hidra'"));
});

test("telemetria: sem login, token errado, outro PC ou sem licença não grava nada",async()=>{
  let r=await post("/api/hermes/telemetria",REPORT());
  assert.equal(r.status,401);
  r=await post("/api/hermes/telemetria",REPORT(),"a".repeat(64));
  assert.equal(r.status,401);
  r=await post("/api/hermes/telemetria",{...REPORT(),pc:PC2},anaToken);
  assert.equal(r.status,409,"token de outro PC");
  r=await post("/api/hermes/telemetria",{...REPORT(),pc:undefined},anaToken);
  assert.equal(r.status,400,"sem o PC");
  // Bia sem licença: o staff dá um token para ela não existir; basta conferir que licença vencida não passa.
  const dev=store.row("SELECT * FROM hermes_devices WHERE discord_id=?",ana);
  lic.adminAction("revogar",ana,{reason:"teste",actor:staff});
  r=await post("/api/hermes/telemetria",REPORT(),anaToken);
  assert.ok([402,403].includes(r.status),"licença revogada: "+r.status);
  lic.adminAction("reativar",ana,{actor:staff});
  assert.ok(dev);
  assert.equal(store.row("SELECT COUNT(*) n FROM hermes_telemetry").n,0);
});

test("telemetria: grava limpo (sem perfil nem SID), cortado e escapado no painel",async()=>{
  const r=await post("/api/hermes/telemetria",REPORT(),anaToken);
  assert.equal(r.status,200);
  const j=await r.json();
  assert.equal(j.ok,true);assert.equal(j.erros,1);assert.equal(j.mudancas,1);
  const row=store.row("SELECT * FROM hermes_telemetry ORDER BY id DESC LIMIT 1");
  assert.equal(row.discord_id,ana);
  assert.doesNotMatch(row.payload,/Furmiga/,"nome de usuário do Windows some");
  assert.doesNotMatch(row.payload,/1111-2222-3333-1001/,"SID some");
  assert.match(row.payload,/Users\\\\<usuario>/);
  assert.equal(row.app_version,"1.1.17");
  // Lixo e excesso: só entra o limite, sem caracteres de controle.
  const big={pc:PC1,erros:Array.from({length:12},(_,i)=>"x".repeat(9000)+i),
    mudancas:Array.from({length:300},(_,i)=>({acao:"a"+i,titulo:"<script>alert(1)</script>\u0000",status:"Hacked",quando:"não é data"})),
    resumo:{windows:"W\u0007",ram_gb:"999999",gpu:["a","b","c","d","e","f"]}};
  const r2=await post("/api/hermes/telemetria",big,anaToken);
  assert.equal(r2.status,200);
  const saved=JSON.parse(store.row("SELECT payload FROM hermes_telemetry ORDER BY id DESC LIMIT 1").payload);
  assert.equal(saved.erros.length,10);assert.ok(saved.erros.every(e=>e.length<=8000));
  assert.equal(saved.mudancas.length,200);assert.equal(saved.mudancas[0].status,"");assert.equal(saved.mudancas[0].quando,"");
  assert.doesNotMatch(saved.mudancas[0].titulo,/\u0000/);
  assert.equal(saved.resumo.ram_gb,4096);assert.equal(saved.resumo.gpu.length,4);assert.doesNotMatch(saved.resumo.windows,/\u0007/);
  // Painel: só admin; o texto do PC aparece escapado.
  const id=store.row("SELECT id FROM hermes_telemetry ORDER BY id DESC LIMIT 1").id;
  assert.equal((await fetch(base+"/admin/hermes/telemetria",{headers:{Cookie:anaCookie.cookie},redirect:"manual"})).status,403);
  const list=await fetch(base+"/admin/hermes/telemetria",{headers:{Cookie:org.cookie}});
  assert.equal(list.status,200);
  const listHtml=await list.text();
  assert.match(listHtml,/Telemetria do HIDRA/);assert.match(listHtml,/AMD Ryzen 5 5600GT/);
  const detail=await (await fetch(base+"/admin/hermes/telemetria?id="+id,{headers:{Cookie:org.cookie}})).text();
  assert.doesNotMatch(detail,/<script>alert\(1\)<\/script>/,"nada de HTML vindo do app");
  assert.match(detail,/&lt;script&gt;/);
  assert.equal((await fetch(base+"/admin/hermes/telemetria?id=999999",{headers:{Cookie:org.cookie}})).status,404);
  assert.equal((await fetch(base+"/admin/hermes/telemetria?id=1%20OR%201=1",{headers:{Cookie:org.cookie}})).status,404);
  assert.equal((await fetch(base+"/admin/hermes/telemetria",{method:"POST",headers:{Cookie:org.cookie}})).status,405);
  // A página de licenças tem o link.
  assert.match(await (await fetch(base+"/admin/hermes",{headers:{Cookie:org.cookie}})).text(),/\/admin\/hermes\/telemetria/);
});

test("telemetria: vazio, JSON torto, grande demais e tipo errado são recusados",async()=>{
  assert.equal((await post("/api/hermes/telemetria",{pc:PC1},anaToken)).status,400,"nada para enviar");
  assert.equal((await post("/api/hermes/telemetria",null,anaToken,"{torto")).status,400);
  // Grande demais: 413 ou o site corta a conexão no meio do envio (nunca grava).
  const antes=store.row("SELECT COUNT(*) n FROM hermes_telemetry").n;
  try{assert.equal((await post("/api/hermes/telemetria",null,anaToken,JSON.stringify({pc:PC1,erros:["x".repeat(200*1024)]}))).status,413);}
  catch(error){assert.match(String(error.cause?.code||error.message),/ECONNRESET|EPIPE|fetch failed/);}
  assert.equal(store.row("SELECT COUNT(*) n FROM hermes_telemetry").n,antes);
  const r=await fetch(base+"/api/hermes/telemetria",{method:"POST",headers:{"Content-Type":"text/plain",Authorization:"Bearer "+anaToken},body:"{}"});
  assert.equal(r.status,415);
  assert.equal((await fetch(base+"/api/hermes/telemetria",{headers:{Authorization:"Bearer "+anaToken}})).status,405);
});

test("telemetria: limite por dia, só os 50 mais novos por PC e limpeza de 30 dias",async()=>{
  const dev=store.row("SELECT * FROM hermes_devices WHERE discord_id=?",ana);
  store.run("DELETE FROM hermes_telemetry");
  const now=Date.now();
  for(let i=0;i<tel.REPORTS_PER_DAY;i++)tel.record(dev,REPORT(),{now});
  assert.throws(()=>tel.record(dev,REPORT(),{now}),e=>e.status===429);
  assert.equal((await post("/api/hermes/telemetria",REPORT(),anaToken)).status,429);
  // Dias seguidos: nunca passa de 50 por PC.
  for(let d=1;d<=4;d++)for(let i=0;i<20;i++)tel.record(dev,REPORT(),{now:now+d*86400000});
  assert.equal(store.row("SELECT COUNT(*) n FROM hermes_telemetry WHERE device_id=?",dev.id).n,tel.KEEP_PER_DEVICE);
  // 30 dias depois, some tudo.
  assert.ok(tel.purgeOld(now+40*86400000)>0);
  assert.equal(store.row("SELECT COUNT(*) n FROM hermes_telemetry").n,0);
});

test("telemetria: limpeza de privacidade cobre caminhos e SIDs",()=>{
  assert.equal(tel.scrub("C:\\Users\\Joao Silva\\Desktop\\a.txt"),"C:\\Users\\<usuario>\\Desktop\\a.txt");
  assert.equal(tel.scrub("d:\\users\\x\\y"),"d:\\users\\<usuario>\\y");
  assert.equal(tel.scrub("HKEY_USERS\\S-1-5-21-123-456-789-1001\\Soft"),"HKEY_USERS\\S-1-5-21-<conta>\\Soft");
  assert.equal(tel.scrub("S-1-5-18 fica"),"S-1-5-18 fica");
});
