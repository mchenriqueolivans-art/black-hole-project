"use strict";
process.env.HIDRA_MIN_APP_VERSION="1.0.0";
// Hidra AC — atualização automática do app (Fase 3, dono 2026-12-05; protocolo v1.18, app 1.16.0).
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
const {once}=require("node:events");
const DIR=fs.mkdtempSync(path.join(os.tmpdir(),"bhc-up-"));
process.env.DB_PATH=path.join(DIR,"a.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";
const community=require("../src/community");
const store=require("../src/store");
const hidra=require("../src/hidra-ac");
const up=require("../src/hidra-atualizacao");
const {createHttp}=require("../src/http");

let server,base,token,seq=0;
const player="2222222222222225703";
const exe=Buffer.concat([Buffer.from("MZ"),crypto.randomBytes(3000)]);
const sha=crypto.createHash("sha256").update(exe).digest("hex");
const beat=(extra={})=>fetch(base+"/api/ac/sinal",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},
  body:JSON.stringify({seq:++seq,boot_id:"boot-up-000001",app_version:"1.16.0",...extra})}).then(r=>r.json());
const download=()=>fetch(base+"/api/ac/atualizacao",{headers:{Authorization:"Bearer "+token}});

test.before(async()=>{
  // Instalador publicado em 2 pedaços, como na Square.
  const hd=path.join(DIR,"hidra");fs.mkdirSync(hd,{recursive:true});
  fs.writeFileSync(path.join(hd,"HidraAC.exe.071"),exe.subarray(0,2000));
  fs.writeFileSync(path.join(hd,"HidraAC.exe.072"),exe.subarray(2000));
  fs.writeFileSync(path.join(hd,"HidraAC.json"),JSON.stringify({version:"1.17.0",size:exe.length,sha256:sha,parts:["HidraAC.exe.071","HidraAC.exe.072"]}));
  server=createHttp();if(!server.listening)await once(server,"listening");base="http://127.0.0.1:"+server.address().port;
  community.syncDiscordProfile({id:player,username:"Ana Up",global_name:"Ana Up",avatar:null});
  const {code}=hidra.createPairCode(player);
  token=hidra.pair({code,hwid:{machine:crypto.createHash("sha256").update("hidra:up").digest("hex")},device_name:"PC-ANA",app_version:"1.16.0"}).token;
});
test.after(()=>server.close());

test("sinal oferece a versão nova só com o jogo fechado e fora da partida",async()=>{
  const b=await beat();
  assert.deepEqual(b.atualizacao,{version:"1.17.0",sha256:sha,size:exe.length});
  assert.equal((await beat({game:{running:true,id:"valorant"}})).atualizacao,undefined,"jogo aberto: nada");
  assert.equal((await beat({app_version:"1.17.0"})).atualizacao,undefined,"já está na versão publicada");
  assert.equal((await beat({app_version:"1.15.0"})).atualizacao,undefined,"app antigo não sabe se atualizar");
  // Senha da sala entregue e o jogo ainda não visto: não fecha o Hidra.
  const d=store.row("SELECT * FROM hidra_devices WHERE discord_id=?",player);
  store.run("INSERT INTO hidra_settings(key,value,updated_by,updated_at) VALUES(?,?,NULL,?)","partida:9:"+player,JSON.stringify({at:Date.now(),device:d.id,game:"valorant",seen:false,sent:[]}),Date.now());
  assert.equal((await beat()).atualizacao,undefined,"janela da partida");
  store.run("DELETE FROM hidra_settings WHERE key=?","partida:9:"+player);
  // Análise da staff aberta: também não.
  hidra.startReview("5555555555555555703",player,{minutes:30});
  assert.equal((await beat()).atualizacao,undefined,"em análise");
  hidra.stopReview("5555555555555555703",player);
  process.env.HIDRA_AUTO_UPDATE="off";
  assert.equal((await beat()).atualizacao,undefined,"desligada pela variável");
  delete process.env.HIDRA_AUTO_UPDATE;
  assert.ok((await beat()).atualizacao,"volta a oferecer");
});

test("download: o .exe inteiro com a impressão digital, só com token e 1 vez a cada 10 min",async()=>{
  up.resetLimits();
  const r=await download();
  assert.equal(r.status,200);
  assert.equal(r.headers.get("x-ac-sha256"),sha);
  assert.equal(r.headers.get("x-ac-version"),"1.17.0");
  const got=Buffer.from(await r.arrayBuffer());
  assert.ok(got.equals(exe),"pedaços juntos na ordem");
  assert.equal((await download()).status,429,"de novo logo em seguida: espera");
  assert.equal((await fetch(base+"/api/ac/atualizacao")).status,401,"sem token não baixa");
  assert.equal((await fetch(base+"/api/ac/atualizacao",{method:"POST",headers:{Authorization:"Bearer "+token}})).status,405);
});

test("regras da versão",()=>{
  assert.equal(up.newer("1.16.0","1.15.9"),true);
  assert.equal(up.newer("1.16.0","1.16.0"),false);
  assert.equal(up.newer("1.9.0","1.10.0"),false);
  assert.equal(up.offer({app_version:"1.16.0",discord_id:player},{appVersion:"1.16.0",inst:{version:"1.17.0",sha256:"",size:1}}),null,"índice sem impressão digital não vale");
});
