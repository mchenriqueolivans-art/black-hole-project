"use strict";
process.env.HIDRA_MIN_APP_VERSION="1.0.0"; // testes antigos usam apps 1.0–1.8
// Hidra AC — relatório de telagem (USN, Prefetch, lixeira...) pela API e na tela da staff (2026-12-02).
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto"),zlib=require("node:zlib");
const {once}=require("node:events");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bhc-tel-")),"t.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";
const community=require("../src/community");
const hidra=require("../src/hidra-ac");
const telagem=require("../src/hidra-telagem");
const {createHttp}=require("../src/http");

const player="2222222222222222301",org="5555555555555555301";
let server,base,sOrg,token;
function signIn(id,name,admin){community.syncDiscordProfile({id,username:name,global_name:name,avatar:null});const s=community.newSession(id,admin);return {cookie:"winnerscup_session="+s.token,csrf:s.csrf};}
const hex=s=>crypto.createHash("sha256").update("hidra:"+s).digest("hex");
const REPORT={boot_id:"boot-tel-0001",reason:"inicio",generated_at:"2026-12-02T03:00:00Z",window_hours:48,game:null,
  sections:{
    usn:[{t:"2026-12-02T02:58:00Z",name:"loader_x.exe",path:"C:\\Users\\p\\Downloads\\loader_x.exe",reason:"FILE_DELETE",vol:"C:"},
      {t:"2026-12-02T02:50:00Z",name:"notas.txt",path:"C:\\Users\\p\\notas.txt",reason:"FILE_CREATE",vol:"C:"},
      {t:"2026-12-02T02:40:00Z",name:"jogo.exe",path:"C:\\Games\\jogo.exe",reason:"FILE_CREATE",vol:"C:"}],
    prefetch:[{name:"LOADER_X.EXE-0F0F0F0F.pf",exe:"LOADER_X.EXE",last_run:"2026-12-02T02:57:00Z",runs:1},{name:"CHEATENGINE-X86_64.EXE-1A2B3C4D.pf",exe:"CHEATENGINE-X86_64.EXE",last_run:"2026-12-02T01:00:00Z",runs:4},
      {name:"DISCORD.EXE-11111111.pf",exe:"DISCORD.EXE",last_run:"2026-12-02T02:00:00Z"}],
    recycle:[{name:"aim.dll",original:"C:\\Users\\p\\Desktop\\aim.dll",deleted_at:"2026-12-02T02:55:00Z",size:4096}],
    game_logs:[{game:"fivem",name:"CitizenFX_log_2026-12-02.log",path:"C:\\Users\\p\\AppData\\Local\\FiveM\\logs\\x.log",t:"2026-12-02T02:00:00Z",size:73000}],
    desconhecida:[{x:1}]
  }};

test.before(async()=>{
  server=createHttp();
  if(!server.listening)await once(server,"listening");
  base="http://127.0.0.1:"+server.address().port;
  signIn(player,"Jogador Tel",false);sOrg=signIn(org,"Org",true);
  const {code}=hidra.createPairCode(player);
  token=hidra.pair({code,hwid:{machine:hex("tel")},device_name:"PC-TEL",app_version:"1.0.0"}).token;
});
test.after(()=>server.close());

test("análise: nome de cheat, executável apagado e na lixeira ficam marcados; seção desconhecida é descartada",()=>{
  const r=telagem.sanitize(REPORT);
  assert.equal(r.sections.desconhecida,undefined);
  const {counts,flags}=telagem.analyze(r);
  assert.equal(counts.usn,3);
  const why=flags.map(f=>f.section+":"+f.index+":"+f.why);
  assert.ok(why.includes("usn:0:Rodou e depois foi apagado"),"rodou (Prefetch) e foi apagado = destaque");
  assert.ok(why.some(w=>w.startsWith("prefetch:1:Nome de programa suspeito: Cheat Engine")));
  assert.ok(why.includes("recycle:0:Executável na lixeira"));
  assert.ok(!why.some(w=>w.startsWith("usn:1")||w.startsWith("usn:2")||w.startsWith("prefetch:2")),"arquivo comum não é marcado");
  // Ruído de falso alarme (teste real, 2026-12-02: 635 destaques num PC limpo): compilação, Temp sem
  // execução e scripts do PowerShell não contam; o mesmo arquivo apagado várias vezes conta uma vez.
  const noise=telagem.analyze(telagem.sanitize({sections:{usn:[
    {t:"2026-12-02T02:00:00Z",name:"App.Tests.exe",path:"C:\\dev\\App\\bin\\Debug\\net8.0\\App.Tests.exe",reason:"FILE_DELETE"},
    {t:"2026-12-02T02:00:00Z",name:"__PSScriptPolicyTest_ab12.ps1",path:"C:\\Users\\p\\AppData\\Local\\Temp\\__PSScriptPolicyTest_ab12.ps1",reason:"FILE_DELETE"},
    {t:"2026-12-02T02:00:00Z",name:"setup_tmp.exe",path:"C:\\Users\\p\\AppData\\Local\\Temp\\setup_tmp.exe",reason:"FILE_DELETE"},
    {t:"2026-12-02T02:00:00Z",name:"x.exe",path:"C:\\Users\\p\\Downloads\\x.exe",reason:"FILE_DELETE"},
    {t:"2026-12-02T02:01:00Z",name:"x.exe",path:"C:\\Users\\p\\Downloads\\x.exe",reason:"FILE_DELETE"},
    {t:"2026-12-02T02:00:00Z",name:"teste-1.pf",path:"C:\\Users\\p\\AppData\\Local\\Temp\\teste-1.pf",reason:"FILE_DELETE"}]}})).flags;
  assert.deepEqual(noise.map(f=>f.index+":"+f.severity),["3:low"],"só o x.exe de Downloads, uma vez, leve");
});

test("API: relatório gzip vira alertas e aparece na página do jogador e na tela de telagem",async()=>{
  const post=(body,headers={})=>fetch(base+"/api/ac/relatorio",{method:"POST",headers:{"Content-Type":"application/json","Content-Encoding":"gzip",Authorization:"Bearer "+token,...headers},body});
  assert.equal((await post(Buffer.from(JSON.stringify(REPORT)),{"Content-Encoding":"identity"})).status,415,"sem gzip é recusado");
  assert.equal((await post(Buffer.from("não é gzip nem json, só texto"))).status,400);
  const ok=await post(zlib.gzipSync(JSON.stringify(REPORT)));
  assert.equal(ok.status,200);
  const {id,flags}=await ok.json();
  assert.ok(id>0&&flags>=3);
  // Segundo automático logo depois: segura (pedido da staff passaria).
  assert.equal((await post(zlib.gzipSync(JSON.stringify(REPORT)))).status,429);
  const findings=hidra.findings({status:"all",discordId:player});
  assert.ok(findings.some(f=>f.code==="REPORT_FLAG"&&/Rodou e depois foi apagado/.test(f.label)&&/loader_x\.exe/.test(f.detail)));
  assert.ok(findings.some(f=>f.code==="REPORT_FLAG"&&f.severity==="high"&&/Cheat Engine/.test(f.label)));
  const get=url=>fetch(base+url,{redirect:"manual",headers:{Cookie:sOrg.cookie}});
  const detail=await (await get("/admin/hidra/jogador/"+player+"?aba=pc")).text();
  assert.match(detail,/Telagem \(últimos 7 dias\)/);
  assert.doesNotMatch(detail,/Pedir telagem/,"telagem é automática: sem botão");
  assert.match(detail,new RegExp('/admin/hidra/telagem/'+id));
  const page=await (await get("/admin/hidra/telagem/"+id)).text();
  assert.match(page,/Diário do disco \(USN\)/);
  assert.match(page,/loader_x\.exe/);
  assert.match(page,/Rodou e depois foi apagado/);
  assert.match(page,/hidra-telagem\.js/);
  assert.match(page,/CitizenFX_log/);
  assert.equal((await get("/admin/hidra/telagem/999999")).status,200);
  assert.match(await (await get("/admin/hidra/telagem/999999")).text(),/não existe ou já saiu/);
});

test("pedido da staff: comando report chega no sinal e o relatório pedido limpa o comando",async()=>{
  const device=hidra.authDevice("Bearer "+token);
  hidra.requestCommand("admin",device.id,"report");
  const beat=hidra.heartbeat(hidra.authDevice("Bearer "+token),{seq:1,boot_id:"boot-tel-0002",app_version:"1.0.0"});
  assert.equal(beat.command,"report");
  telagem.saveReport(hidra.authDevice("Bearer "+token),zlib.gzipSync(JSON.stringify({...REPORT,reason:"pedido"})));
  assert.equal(hidra.authDevice("Bearer "+token).command,null);
  assert.ok(telagem.purgeOld(Date.now()+8*86400000)>=2,"relatórios saem depois de 7 dias");
  assert.equal(telagem.reportsFor(player).length,0);
});

test("limpeza de última hora: apagou o .exe e o .pf dele em 30 min = grave; linha do tempo em ordem",async()=>{
  const rep=telagem.sanitize({reason:"pedido",sections:{usn:[
    {t:"2026-12-02T20:34:00Z",name:"menu.zip",path:"C:\\Users\\p\\Downloads\\menu.zip",reason:"FILE_CREATE"},
    {t:"2026-12-02T20:35:00Z",name:"inject.exe",path:"C:\\Users\\p\\Downloads\\menu\\inject.exe",reason:"FILE_CREATE"},
    {t:"2026-12-02T20:49:00Z",name:"inject.exe",path:"C:\\Users\\p\\Downloads\\menu\\inject.exe",reason:"FILE_DELETE"},
    {t:"2026-12-02T20:50:00Z",name:"INJECT.EXE-77A1B2C3.pf",path:"C:\\Windows\\Prefetch\\INJECT.EXE-77A1B2C3.pf",reason:"FILE_DELETE"},
    {t:"2026-12-02T21:30:00Z",name:"OUTRO.EXE-11111111.pf",path:"C:\\Windows\\Prefetch\\OUTRO.EXE-11111111.pf",reason:"FILE_DELETE"}],
    pca:[{path:"C:\\Users\\p\\Downloads\\menu\\inject.exe",t:"2026-12-02T20:48:00Z"}]}});
  const {flags}=telagem.analyze(rep);
  const at=i=>flags.filter(f=>f.section==="usn"&&f.index===i);
  assert.equal(at(2).length,1);
  assert.equal(at(2)[0].severity,"high");
  assert.match(at(2)[0].why,/Limpeza de última hora/);
  assert.equal(at(4)[0].severity,"medium","Prefetch apagado sozinho é médio");
  // A tela mostra a linha do tempo com os passos na ordem (mais recente primeiro).
  const device=hidra.authDevice("Bearer "+token);
  const {id}=telagem.saveReport(device,zlib.gzipSync(JSON.stringify({reason:"pedido",sections:rep.sections})));
  const page=await (await fetch(base+"/admin/hidra/telagem/"+id,{headers:{Cookie:sOrg.cookie}})).text();
  assert.match(page,/Linha do tempo/);
  const order=["Apagado","Executado","Criado"].map(w=>page.indexOf("<b>"+w+"</b>"));
  assert.ok(order.every(i=>i>0)&&order[0]<order[1]&&order[1]<order[2],"apagado (20:49) antes de executado (20:48) antes de criado (20:35)");
});
