"use strict";
process.env.HIDRA_MIN_APP_VERSION="1.0.0";
// Auditoria 2026-12-06 (item 17): um PC pareado gravava ~400 MB/h de prints "achado"/"pedido" e enchia o disco do
// site (o banco fica na mesma pasta). Agora: JPEG precisa terminar em FF D9, "pedido" só com pedido do site entregue
// no sinal, "achado" com intervalo mínimo, teto por PC em 24 h e teto global (HIDRA_PRINTS_MAX_MB).
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto"),zlib=require("node:zlib");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bhc-sec-disco-")),"d.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";
const community=require("../src/community");
const store=require("../src/store");
const hidra=require("../src/hidra-ac");
const telagem=require("../src/hidra-telagem");

const org="5555555555555557301";
let n=0,seq=0;
const hex=s=>crypto.createHash("sha256").update("disco:"+s).digest("hex");
function pc(){
  const id="2222222222222227"+String(300+(++n));
  community.syncDiscordProfile({id,username:"D"+n,global_name:"D"+n,avatar:null});
  const {code}=hidra.createPairCode(id);
  const {token}=hidra.pair({code,hwid:{machine:hex("m"+n)},device_name:"PC-D"+n,app_version:"1.0.0"});
  return ()=>hidra.authDevice("Bearer "+token);
}
const jpeg=fill=>Buffer.concat([Buffer.from([0xFF,0xD8,0xFF,0xE0]),Buffer.alloc(500,fill),Buffer.from([0xFF,0xD9])]);
const reasonOf=id=>store.row("SELECT reason FROM hidra_prints WHERE id=?",id).reason;
const fakeBytes=(table,device,bytes,at)=>store.run(`INSERT INTO ${table}(device_id,discord_id,file,bytes,reason,created_at) VALUES(?,?,?,?,?,?)`,
  device.id,device.discord_id,"falso-"+crypto.randomBytes(4).toString("hex")+(table==="hidra_prints"?".jpg":".json.gz"),bytes,table==="hidra_prints"?"periodico":"inicio",at);

test("JPEG que não termina em FF D9 é recusado",()=>{
  const d=pc()();
  const lixo=Buffer.concat([Buffer.from([0xFF,0xD8,0xFF,0xE0]),crypto.randomBytes(2000)]);
  lixo[lixo.length-1]=0x00;
  assert.throws(()=>hidra.savePrint(d,lixo,{reason:"periodico"}),e=>e.status===400&&e.code==="invalid_image");
  assert.ok(hidra.savePrint(d,jpeg(1),{reason:"periodico"}).id);
});

test("\"pedido\" sem pedido do site vira periódico (com intervalo); com o comando entregue no sinal, passa",()=>{
  const dev=pc();
  const T=Date.now();
  const first=hidra.savePrint(dev(),jpeg(2),{reason:"pedido",now:T});
  assert.equal(reasonOf(first.id),"periodico","ninguém pediu");
  assert.throws(()=>hidra.savePrint(dev(),jpeg(2),{reason:"pedido",now:T+1000}),e=>e.status===429,"sem pedido: intervalo de 10 s");
  // A staff pede um print; o sinal entrega o comando ao PC.
  hidra.requestCommand(org,dev().id,"print");
  const out=hidra.heartbeat(dev(),{seq:++seq,boot_id:"boot-disco-0001",app_version:"1.0.0"});
  assert.equal(out.command,"print");
  const asked=hidra.savePrint(dev(),jpeg(3),{reason:"pedido",now:Date.now()});
  assert.equal(reasonOf(asked.id),"pedido");
  // Teste de menu: um print por tecla, um atrás do outro.
  hidra.requestCommand(org,dev().id,"teste-menu");
  hidra.heartbeat(dev(),{seq:++seq,boot_id:"boot-disco-0001",app_version:"1.0.0"});
  for(let i=0;i<6;i++)assert.equal(reasonOf(hidra.savePrint(dev(),jpeg(4+i),{reason:"pedido",now:Date.now()+i}).id),"pedido");
});

test("\"achado\" também tem intervalo mínimo (5 s)",()=>{
  const d=pc()();
  const T=Date.now();
  hidra.savePrint(d,jpeg(1),{reason:"achado",now:T});
  assert.throws(()=>hidra.savePrint(d,jpeg(1),{reason:"achado",now:T+1000}),e=>e.status===429);
  assert.ok(hidra.savePrint(d,jpeg(1),{reason:"achado",now:T+5000}).id);
});

test("teto por PC em 24 h (prints + telagens): recusa e vira APP_FLOOD",()=>{
  const d=pc()();
  const T=Date.now();
  fakeBytes("hidra_prints",d,hidra.STORAGE_PC_DAY_BYTES-10,T-3600000);
  assert.throws(()=>hidra.savePrint(d,jpeg(1),{reason:"periodico",now:T}),e=>e.status===429);
  assert.throws(()=>telagem.saveReport(d,zlib.gzipSync(JSON.stringify({reason:"inicio",sections:{}})),{now:T}),e=>e.status===429);
  assert.ok(store.row("SELECT 1 x FROM hidra_findings WHERE device_id=? AND code='APP_FLOOD'",d.id));
  // Depois de 24 h, o que entrou antes não conta mais.
  assert.ok(hidra.savePrint(d,jpeg(1),{reason:"periodico",now:T+24*3600000}).id);
});

test("teto global (HIDRA_PRINTS_MAX_MB): 507 para prints e telagens, com aviso no log",()=>{
  const d=pc()(),outro=pc()();
  process.env.HIDRA_PRINTS_MAX_MB="100";
  const warn=console.warn;const warnings=[];console.warn=(...a)=>warnings.push(a.join(" "));
  try{
    fakeBytes("hidra_reports",outro,60*1024*1024,Date.now()-2*86400000);
    fakeBytes("hidra_prints",outro,40*1024*1024,Date.now()-2*86400000);
    assert.throws(()=>hidra.savePrint(d,jpeg(1),{reason:"periodico"}),e=>e.status===507&&e.code==="storage_full");
    assert.throws(()=>telagem.saveReport(d,zlib.gzipSync(JSON.stringify({reason:"inicio",sections:{}}))),e=>e.status===507);
    assert.ok(warnings.some(w=>/ALERTA disco/.test(w)));
  }finally{
    console.warn=warn;
    delete process.env.HIDRA_PRINTS_MAX_MB;
  }
  assert.ok(hidra.savePrint(d,jpeg(1),{reason:"periodico"}).id,"padrão de 2000 MB: volta a aceitar");
});

test("pela API: recusa de disco cheio chega ao app como 507 JSON",async()=>{
  const {createHttp}=require("../src/http");
  const {once}=require("node:events");
  process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
  const server=createHttp();if(!server.listening)await once(server,"listening");
  const base="http://127.0.0.1:"+server.address().port;
  const id="2222222222222227399";
  community.syncDiscordProfile({id,username:"API",global_name:"API",avatar:null});
  const {code}=hidra.createPairCode(id);
  const {token}=hidra.pair({code,hwid:{machine:hex("api")},device_name:"PC-API",app_version:"1.0.0"});
  process.env.HIDRA_PRINTS_MAX_MB="100";
  const warn=console.warn;console.warn=()=>{};
  try{
    const r=await fetch(base+"/api/ac/print",{method:"POST",headers:{"Content-Type":"image/jpeg",Authorization:"Bearer "+token,"X-AC-Reason":"achado"},body:jpeg(5)});
    assert.equal(r.status,507);
    assert.equal((await r.json()).error,"storage_full");
  }finally{console.warn=warn;delete process.env.HIDRA_PRINTS_MAX_MB;server.close();}
});
