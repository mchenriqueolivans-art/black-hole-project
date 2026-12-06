"use strict";
process.env.HIDRA_MIN_APP_VERSION="1.0.0"; // testes antigos usam apps 1.0–1.8
// Hidra AC — assinaturas aprendidas: impressão digital marcada vale em todos os PCs (2026-12-02).
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
const {once}=require("node:events");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bhc-sig-")),"s.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";
const community=require("../src/community");
const hidra=require("../src/hidra-ac");
const ass=require("../src/hidra-assinaturas");
const {createHttp}=require("../src/http");

let server,base,sOrg;
const org="5555555555555555401";
function signIn(id,name,admin){community.syncDiscordProfile({id,username:name,global_name:name,avatar:null});const s=community.newSession(id,admin);return {cookie:"winnerscup_session="+s.token,csrf:s.csrf};}
const hex=s=>crypto.createHash("sha256").update("hidra:"+s).digest("hex");
const CHEAT=crypto.createHash("sha256").update("arquivo do mod menu").digest("hex");
let n=0;
function pc(){const id="2222222222222224"+String(10+(++n)).padStart(3,"0");signIn(id,"Jogador "+n,false);const {code}=hidra.createPairCode(id);
  const {token}=hidra.pair({code,hwid:{machine:hex("sig"+n)},device_name:"PC-"+n,app_version:"1.0.0"});return {id,token,device:()=>hidra.authDevice("Bearer "+token)};}
const api=(url,body,token)=>fetch(base+url,{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},body:JSON.stringify(body)});
const form=(url,fields)=>fetch(base+url,{method:"POST",redirect:"manual",headers:{Cookie:sOrg.cookie,"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({...fields,csrf:sOrg.csrf})});

test.before(async()=>{server=createHttp();if(!server.listening)await once(server,"listening");base="http://127.0.0.1:"+server.address().port;sOrg=signIn(org,"Org",true);});
test.after(()=>server.close());

test("marcar como cheat: vale para o PC que já tinha e para outro PC com o arquivo renomeado",async()=>{
  const a=pc(),b=pc();
  const sent=await api("/api/ac/arquivos",{files:[{sha256:CHEAT,name:"menu.exe",path:"C:\\Users\\a\\Downloads\\menu.exe",size:5000,signer:"",source:"downloads"},
    {sha256:"x".repeat(64),name:"lixo"}]},a.token);
  assert.deepEqual(await sent.json(),{ok:true,accepted:1,known:0});
  const v1=hidra.policy().version;
  // Staff marca pelo painel (página do jogador mostra o arquivo e o botão).
  const page=await (await fetch(base+"/admin/hidra/jogador/"+a.id+"?aba=arquivos",{headers:{Cookie:sOrg.cookie}})).text();
  assert.match(page,/Arquivos vistos neste PC/);
  assert.match(page,/Sem assinatura digital/);
  assert.equal((await form("/admin/hidra/assinatura",{tipo:"hash",valor:CHEAT,nome:"Mod menu X",gravidade:"high",confirmado:"1",voltar:"/admin/hidra/jogador/"+a.id})).status,302);
  ass.invalidate();
  const pol=hidra.policy();
  assert.notEqual(pol.version,v1,"a versão da política muda e os apps baixam de novo");
  assert.ok(pol.signatures.hashes.some(x=>x.sha256===CHEAT&&x.label==="Mod menu X"));
  assert.ok(hidra.findings({status:"all",discordId:a.id}).some(f=>f.code==="HASH_MATCH"&&/menu\.exe/.test(f.detail)),"o PC que já tinha o arquivo vira alerta na hora");
  assert.equal(hidra.activeBan({discordId:a.id}),null,"confirmar não bane quem já tinha: só alerta");
  // Outro PC, mesmo arquivo com outro nome: o servidor acusa e bane sozinho (Hacker confirmado).
  const r=await (await api("/api/ac/arquivos",{files:[{sha256:CHEAT,name:"discord_helper.exe",path:"C:\\Temp\\discord_helper.exe",size:5000,source:"temp"}]},b.token)).json();
  assert.equal(r.known,1);
  assert.equal(r.banned,true);
  assert.match(hidra.activeBan({discordId:b.id}).reason,/cheat conhecido \(Mod menu X\)/);
  assert.ok(hidra.findings({status:"all",discordId:b.id}).some(f=>f.code==="HASH_MATCH"&&f.severity==="high"&&/discord_helper/.test(f.detail)));
  // O sinal entrega a versão nova da política.
  const beat=await (await api("/api/ac/sinal",{seq:1,boot_id:"boot-sig-00001",app_version:"1.0.0"},a.token)).json();
  assert.equal(beat.policy_version,pol.version);
});

test("cadastro manual de string e de processo, remoção e validação",async()=>{
  assert.equal((await form("/admin/hidra/assinatura",{tipo:"string",valor:"aimbot_fov",nome:"Mod menu Y",gravidade:"high",voltar:"/admin/hidra?aba=assinaturas"})).status,302);
  assert.equal((await form("/admin/hidra/assinatura",{tipo:"process",valor:"MenuLoader",nome:"Loader Y",gravidade:"medium"})).status,302);
  ass.invalidate();
  const pol=hidra.policy();
  assert.ok(pol.signatures.strings.some(s=>s.match==="aimbot_fov"));
  assert.ok(pol.signatures.processes.some(s=>s.match==="menuloader"),"processo vira minúsculo para comparar");
  assert.ok(pol.signatures.processes.some(s=>s.match==="cheatengine"),"as fixas continuam");
  const tab=await (await fetch(base+"/admin/hidra?aba=assinaturas",{headers:{Cookie:sOrg.cookie}})).text();
  assert.match(tab,/Assinaturas ativas/);
  assert.match(tab,/aimbot_fov/);
  const id=ass.signatures().find(s=>s.value==="aimbot_fov").id;
  await form("/admin/hidra/assinatura/remover",{id});
  ass.invalidate();
  assert.ok(!hidra.policy().signatures.strings.some(s=>s.match==="aimbot_fov"));
  assert.throws(()=>ass.addSignature(org,{kind:"hash",value:"123"}),/64 letras/);
  assert.throws(()=>ass.addSignature(org,{kind:"string",value:"ab"}),/4 a 80/);
  assert.throws(()=>ass.addSignature(org,{kind:"virus",value:"abcd"}),/Tipo/);
});

test("sugestões: arquivo sem assinatura digital, raro, visto em PC de conta banida",async()=>{
  const banned=pc(),clean=pc();
  const RARE=crypto.createHash("sha256").update("raro").digest("hex"),COMMON=crypto.createHash("sha256").update("assinado").digest("hex");
  ass.addFiles(banned.device(),{files:[{sha256:RARE,name:"x9.exe",path:"C:\\Users\\b\\Desktop\\x9.exe",signer:""},{sha256:COMMON,name:"Discord.exe",signer:"Discord Inc."}]});
  ass.addFiles(clean.device(),{files:[{sha256:COMMON,name:"Discord.exe",signer:"Discord Inc."}]});
  // Auditoria 2026-12-06: o assinante mandado por um PC não esconde mais o arquivo das sugestões; o que tira um
  // programa comum da lista é ele aparecer em muitas contas.
  for(let i=0;i<2;i++){const o=pc();ass.addFiles(o.device(),{files:[{sha256:COMMON,name:"Discord.exe",signer:"Discord Inc."}]});}
  const FAKE=crypto.createHash("sha256").update("falso-assinado").digest("hex");
  ass.addFiles(banned.device(),{files:[{sha256:FAKE,name:"y7.exe",path:"C:\\Users\\b\\Desktop\\y7.exe",signer:"Microsoft Corporation"}]});
  assert.equal(ass.suggestions().length,0,"sem banido, sem sugestão");
  hidra.ban(org,banned.id,"Teste de sugestão");
  const sug=ass.suggestions();
  assert.deepEqual(sug.map(s=>s.name).sort(),["x9.exe","y7.exe"]);
  const tab=await (await fetch(base+"/admin/hidra?aba=assinaturas",{headers:{Cookie:sOrg.cookie}})).text();
  assert.match(tab,/x9\.exe/);
});
