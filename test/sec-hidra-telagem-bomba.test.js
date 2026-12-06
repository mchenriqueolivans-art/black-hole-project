"use strict";
process.env.HIDRA_MIN_APP_VERSION="1.0.0";
// Auditoria 2026-12-06 (item 5): 40 KB de gzip viravam 40 MB de "[{},{},...]" e o JSON.parse travava o site com
// ~1 GB de memória. Agora: teto de 16 MB descomprimido, teto de '{'/'[' antes do parse e toda tentativa conta no
// limite de 12 por hora do PC (inclusive as recusadas).
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto"),zlib=require("node:zlib");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bhc-sec-bomba-")),"b.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";
const community=require("../src/community");
const store=require("../src/store");
const hidra=require("../src/hidra-ac");
const telagem=require("../src/hidra-telagem");

let n=0;
const hex=s=>crypto.createHash("sha256").update("bomba:"+s).digest("hex");
function pc(){
  const id="2222222222222227"+String(100+(++n));
  community.syncDiscordProfile({id,username:"B"+n,global_name:"B"+n,avatar:null});
  const {code}=hidra.createPairCode(id);
  const {token}=hidra.pair({code,hwid:{machine:hex("m"+n)},device_name:"PC-B"+n,app_version:"1.0.0"});
  return hidra.authDevice("Bearer "+token);
}
const good=name=>zlib.gzipSync(JSON.stringify({reason:"inicio",sections:{usn:[{t:"2026-12-02T01:00:00Z",name,reason:"FILE_CREATE"}]}}));

test("bomba de objetos vazios é recusada antes do JSON.parse (rápido e sem gastar memória)",()=>{
  const d=pc();
  const raw=Buffer.from('{"x":['+"{},".repeat(200000)+"{}]}");
  const gz=zlib.gzipSync(raw,{level:9});
  assert.ok(gz.length<raw.length/50,"comprime muito");
  const parse=JSON.parse;let parsed=false;
  JSON.parse=(...a)=>{parsed=true;return parse(...a);};
  const t=Date.now();
  try{assert.throws(()=>telagem.saveReport(d,gz,{now:Date.now()}),e=>e.status===413&&e.code==="too_large");}
  finally{JSON.parse=parse;}
  assert.equal(parsed,false,"nem chegou a montar o objeto");
  assert.ok(Date.now()-t<2000);
  // Listas vazias também contam.
  assert.throws(()=>telagem.saveReport(d,zlib.gzipSync(Buffer.from("["+"[],".repeat(70000)+"[]]")),{now:Date.now()+1}),e=>e.status===413);
});

test("mais de 16 MB descomprimido: recusado com 413",()=>{
  const d=pc();
  const raw=Buffer.alloc(17*1024*1024,0x20);
  assert.throws(()=>telagem.saveReport(d,zlib.gzipSync(raw),{now:Date.now()}),e=>e.status===413);
});

test("toda tentativa conta no limite por hora, inclusive as recusadas",()=>{
  const d=pc();
  const T=Date.now();
  for(let i=0;i<12;i++)assert.throws(()=>telagem.saveReport(d,zlib.gzipSync(Buffer.from('{"x":[')),{now:T+i}),e=>e.status===400);
  assert.equal(store.row("SELECT COUNT(*) n FROM hidra_reports WHERE device_id=?",d.id).n,0,"nada gravado");
  assert.throws(()=>telagem.saveReport(d,good("ok.exe"),{now:T+100}),e=>e.status===429,"13ª tentativa na hora: recusada");
  assert.ok(telagem.saveReport(d,good("ok.exe"),{now:T+3600000+1}).id,"na hora seguinte volta a aceitar");
});

test("relatório normal continua passando",()=>{
  const d=pc();
  const rows=Array.from({length:5000},(_,i)=>({t:"2026-12-02T01:00:00Z",name:"arq"+i+".txt",path:"C:\\Users\\x\\arq"+i+".txt",reason:"FILE_CREATE"}));
  const r=telagem.saveReport(d,zlib.gzipSync(JSON.stringify({reason:"inicio",sections:{usn:rows,prefetch:[{name:"A.EXE-12345678.pf",exe:"a.exe",runs:1}]}})),{now:Date.now()});
  assert.ok(r.id);
});
