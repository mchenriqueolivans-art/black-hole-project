"use strict";
// Hidra AC — segurança (dono, 2026-12-02): prints/telagens criptografados no disco, auditoria de ações e
// acessos da staff, e o comando "teste de menu".
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto"),zlib=require("node:zlib");
const {once}=require("node:events");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bhc-seg-")),"s.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";
delete process.env.HIDRA_DATA_KEY;
const community=require("../src/community");
const store=require("../src/store");
const hidra=require("../src/hidra-ac");
const telagem=require("../src/hidra-telagem");
const seal=require("../src/hidra-crypto");
const {createHttp}=require("../src/http");

let server,base,sOrg,sPlayer,token,device;
const org="5555555555555555601",player="2222222222222225601";
function signIn(id,name,admin){community.syncDiscordProfile({id,username:name,global_name:name,avatar:null});const s=community.newSession(id,admin);return {cookie:"winnerscup_session="+s.token,csrf:s.csrf};}
const hex=s=>crypto.createHash("sha256").update("hidra:"+s).digest("hex");
const get=(url,s=sOrg)=>fetch(base+url,{redirect:"manual",headers:{Cookie:s.cookie}});
const form=(url,fields)=>fetch(base+url,{method:"POST",redirect:"manual",headers:{Cookie:sOrg.cookie,"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({...fields,csrf:sOrg.csrf})});
const jpeg=fill=>Buffer.concat([Buffer.from([0xFF,0xD8,0xFF,0xE0]),Buffer.alloc(500,fill)]);
const report=name=>zlib.gzipSync(JSON.stringify({reason:"pedido",sections:{usn:[{t:"2026-12-02T01:00:00Z",name,reason:"FILE_DELETE"}]}}));
const KEY=crypto.randomBytes(32).toString("hex");

test.before(async()=>{
  server=createHttp();if(!server.listening)await once(server,"listening");base="http://127.0.0.1:"+server.address().port;
  sOrg=signIn(org,"Org Chefe",true);sPlayer=signIn(player,"Rui Jogador",false);
  const {code}=hidra.createPairCode(player);
  token=hidra.pair({code,hwid:{machine:hex("seg")},device_name:"PC-RUI",app_version:"1.0.0"}).token;
  device=hidra.authDevice("Bearer "+token);
});
test.after(()=>server.close());

test("criptografia: sem chave grava como antes; com chave o arquivo no disco não abre sem ela, e o painel abre",async()=>{
  // Sem chave: arquivo antigo, em claro.
  const oldPrint=hidra.savePrint(device,jpeg(1),{reason:"pedido"});
  const oldReport=telagem.saveReport(device,report("antigo.exe"));
  assert.equal(fs.readFileSync(hidra.printFile(oldPrint.id).full)[0],0xFF,"sem chave continua JPEG puro");
  assert.equal(seal.enabled(),false);
  assert.match(await (await get("/admin/hidra?aba=auditoria")).text(),/NÃO estão criptografados/);

  // Com chave: disco cifrado.
  process.env.HIDRA_DATA_KEY=KEY;
  assert.equal(seal.enabled(),true);
  const newPrint=hidra.savePrint(device,jpeg(7),{reason:"pedido"});
  const raw=fs.readFileSync(hidra.printFile(newPrint.id).full);
  assert.equal(raw.subarray(0,4).toString(),"HAC1");
  assert.equal(raw.includes(Buffer.alloc(64,7)),false,"o conteúdo do print não aparece no disco");
  const newReport=telagem.saveReport(device,report("segredo-do-jogador.exe"));
  const repRow=store.row("SELECT file FROM hidra_reports WHERE id=?",newReport.id);
  const repRaw=fs.readFileSync(path.join(telagem.dir(),repRow.file));
  assert.equal(repRaw.subarray(0,4).toString(),"HAC1");
  assert.throws(()=>zlib.gunzipSync(repRaw),"não é mais um gzip legível");

  // O painel entrega decifrado; arquivos antigos (sem prefixo) continuam abrindo.
  const served=Buffer.from(await (await get("/admin/hidra/print/"+newPrint.id)).arrayBuffer());
  assert.deepEqual(served,jpeg(7));
  assert.deepEqual(Buffer.from(await (await get("/admin/hidra/print/"+oldPrint.id)).arrayBuffer()),jpeg(1));
  assert.equal(telagem.loadReport(newReport.id).data.sections.usn[0].name,"segredo-do-jogador.exe");
  assert.equal(telagem.loadReport(oldReport.id).data.sections.usn[0].name,"antigo.exe");
  assert.match(await (await get("/admin/hidra?aba=auditoria")).text(),/criptografados no servidor/);

  // Chave errada ou ausente: não abre, e não derruba o site.
  process.env.HIDRA_DATA_KEY=crypto.randomBytes(32).toString("hex");
  assert.equal(hidra.readPrint(newPrint.id),null);
  assert.equal(telagem.loadReport(newReport.id),null);
  assert.equal((await get("/admin/hidra/print/"+newPrint.id)).status,404);
  delete process.env.HIDRA_DATA_KEY;
  assert.equal(hidra.readPrint(newPrint.id),null);
  // Arquivo adulterado (1 byte trocado) é recusado pela autenticação do AES-GCM.
  process.env.HIDRA_DATA_KEY=KEY;
  const full=hidra.printFile(newPrint.id).full,bad=Buffer.from(raw);bad[bad.length-1]^=1;
  fs.writeFileSync(full,bad);
  assert.equal(hidra.readPrint(newPrint.id),null);
  fs.writeFileSync(full,raw);
  assert.ok(hidra.readPrint(newPrint.id));
});

test("auditoria: registra quem abriu perfil, print e telagem (1x a cada 10 min) e as ações; jogador não vê",async()=>{
  const printId=store.row("SELECT id FROM hidra_prints ORDER BY id DESC LIMIT 1").id;
  const reportId=store.row("SELECT id FROM hidra_reports ORDER BY id DESC LIMIT 1").id;
  for(let i=0;i<3;i++){
    await get("/admin/hidra/jogador/"+player);
    await (await get("/admin/hidra/print/"+printId)).arrayBuffer();
    await get("/admin/hidra/telagem/"+reportId);
  }
  const views=store.all("SELECT event,actor,metadata FROM audit_logs WHERE event LIKE 'hidra.view.%' ORDER BY id");
  // O teste anterior já tinha aberto prints: mesmo assim, cada tipo de acesso fica com um registro só.
  assert.equal(views.length,3,"acessos repetidos contam uma vez cada tipo");
  for(const v of views.slice(-3)){assert.equal(v.actor,org);assert.equal(v.metadata,player);}
  assert.deepEqual(views.slice(-3).map(v=>v.event).sort(),["hidra.view.player","hidra.view.print","hidra.view.report"]);

  assert.equal((await form("/admin/hidra/banir",{discord_id:player,motivo:"Teste de auditoria",voltar:"/admin/hidra"})).status,302);
  assert.equal((await form("/admin/hidra/desbanir",{discord_id:player,voltar:"/admin/hidra"})).status,302);
  const page=await (await get("/admin/hidra?aba=auditoria")).text();
  for(const t of [/Org Chefe/,/Abriu o perfil/,/Viu print/,/Abriu telagem/,/Baniu/,/Tirou banimento/,/Rui Jogador/,/Teste de auditoria/])assert.match(page,t);
  const acessos=await (await get("/admin/hidra?aba=auditoria&tipo=acessos")).text();
  assert.match(acessos,/Abriu o perfil/);assert.doesNotMatch(acessos,/>Baniu</);
  const acoes=await (await get("/admin/hidra?aba=auditoria&tipo=acoes")).text();
  assert.match(acoes,/>Baniu</);assert.doesNotMatch(acoes,/Abriu o perfil/);
  // Jogador comum não entra no painel.
  const denied=await get("/admin/hidra?aba=auditoria",sPlayer);
  assert.notEqual(denied.status,200);
});

test("teste de menu: a staff pede, o app recebe o comando uma vez e o resultado vira aviso",async()=>{
  const api=(url,body)=>fetch(base+url,{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},body:JSON.stringify(body)});
  await api("/api/ac/sinal",{seq:1,boot_id:"boot-seg-00001",app_version:"1.0.0",game:{id:"fivem",pid:10}});
  const pc=await (await get("/admin/hidra/jogador/"+player+"?aba=pc")).text();
  assert.match(pc,/Teste de menu/);
  assert.equal((await form("/admin/hidra/comando",{device_id:device.id,comando:"teste-menu",voltar:"/admin/hidra/jogador/"+player+"?aba=pc"})).status,302);
  assert.equal((await form("/admin/hidra/comando",{device_id:device.id,comando:"formatar",voltar:"/admin/hidra"})).status,400);
  assert.equal((await (await api("/api/ac/sinal",{seq:2,boot_id:"boot-seg-00001",app_version:"1.0.0"})).json()).command,"teste-menu");
  assert.equal((await (await api("/api/ac/sinal",{seq:3,boot_id:"boot-seg-00001",app_version:"1.0.0"})).json()).command,null,"entregue uma vez só");
  assert.ok(hidra.policy().menu_probe_keys.includes("Insert"));
  const r=await api("/api/ac/achados",{findings:[{code:"MENU_PROBE",severity:"high",label:"Menu apareceu ao apertar Insert",detail:"janela nova: overlay.exe",
    data:{keys:[{key:"Insert",diff_pct:18.4,new_windows:[{exe:"overlay.exe",class:"ImGui Platform"}]}]}}]});
  assert.equal(r.status,200);
  const f=store.row("SELECT code,severity FROM hidra_findings WHERE code='MENU_PROBE'");
  assert.deepEqual({...f},{code:"MENU_PROBE",severity:"high"});
  assert.match(await (await get("/admin/hidra?aba=alertas")).text(),/Teste de menu/);
  assert.ok(store.row("SELECT 1 x FROM audit_logs WHERE event='hidra.command.teste-menu' AND actor=?",org));
});
