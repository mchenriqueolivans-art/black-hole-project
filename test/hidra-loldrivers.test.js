"use strict";
process.env.HIDRA_MIN_APP_VERSION="1.0.0";
// Hidra AC (2026-12-06): drivers do LOLDrivers conferidos no servidor; malicioso alerta grave e vai ao cofre,
// vulnerável só avisa; nenhum bane sozinho.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bhc-lol-")),"l.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";
const community=require("../src/community");
const hidra=require("../src/hidra-ac");
const ass=require("../src/hidra-assinaturas");
const lol=require("../src/hidra-loldrivers");
const store=require("../src/store");

const data=require("../src/hidra-loldrivers.json");
const entries=Object.entries(data.hashes);
const MAL=entries.find(([,v])=>v[0]==="m")[0];
const VUL=entries.find(([,v])=>v[0]==="v")[0];
const hex=s=>crypto.createHash("sha256").update("lol:"+s).digest("hex");
let n=0;
function pc(){
  const id="2222222222222277"+String(100+(++n));
  community.syncDiscordProfile({id,username:"Lol "+n,global_name:"Lol "+n,avatar:null});
  const {code}=hidra.createPairCode(id);
  const {token}=hidra.pair({code,hwid:{machine:hex("m"+n)},device_name:"PC-"+n,app_version:"1.16.1"});
  return {id,device:()=>hidra.authDevice("Bearer "+token)};
}

test("a lista do LOLDrivers vem no site e separa malicioso de vulnerável",()=>{
  const i=lol.info();
  assert.ok(i.drivers>=500&&i.maliciosos>0&&i.vulneraveis>0);
  assert.equal(lol.lookup(MAL).severity,"high");
  assert.equal(lol.lookup(VUL).severity,"medium");
  assert.equal(lol.lookup(MAL.toUpperCase()).severity,"high");
  assert.equal(lol.lookup(hex("nada")),null);
});

test("driver malicioso: alerta grave e o cofre pede o arquivo; não bane",()=>{
  const p=pc();
  const r=ass.addFiles(p.device(),{files:[{sha256:MAL,name:"mau.sys",path:"C:\\Windows\\Temp\\mau.sys",source:"driver",signer:""}]});
  assert.equal(r.known,1);assert.ok(!r.banned);
  assert.ok(store.row("SELECT 1 x FROM hidra_samples WHERE sha256=? AND status='wanted'",MAL));
  assert.equal(hidra.activeBan({discordId:p.id}),null);
});

test("driver só vulnerável: aviso médio, sem pedir arquivo ao cofre",()=>{
  const p=pc();
  const r=ass.addFiles(p.device(),{files:[{sha256:VUL,name:"oc.sys",path:"C:\\Program Files\\OC\\oc.sys",source:"driver",signer:"Fabricante"}]});
  assert.equal(r.known,1);assert.ok(!r.banned);
  assert.equal(store.row("SELECT 1 x FROM hidra_samples WHERE sha256=?",VUL),undefined);
});

test("cheat recompilado: dois programas comuns parecidos só anotam; parecido com cheat conhecido alerta",()=>{
  const p=pc();
  const near=(a,b,detail)=>({code:"FINGERPRINT_NEAR",severity:"medium",label:"Cheat recompilado ou renomeado",detail,data:{sha_a:a,sha_b:b}});
  hidra.addFindings(p.device(),{findings:[near(hex("py1"),hex("py2"),"venv\Scripts\blender-mcp.exe quase igual a venv\Scripts\python.exe")]});
  let rows=hidra.findings({status:"all",discordId:p.id}).filter(f=>f.code==="FINGERPRINT_NEAR");
  assert.equal(rows.length,1);assert.equal(rows[0].severity,"info");
  hidra.addFindings(p.device(),{findings:[near(hex("novo"),MAL,"menu2.exe quase igual a mau.sys")]});
  rows=hidra.findings({status:"all",discordId:p.id}).filter(f=>f.code==="FINGERPRINT_NEAR"&&f.severity==="medium");
  assert.equal(rows.length,1);assert.equal(rows[0].label,"Parecido com um cheat conhecido");
});

test("gravidade calma: relógio e limpeza leves fora do jogo, médio com jogo, grave na análise; cheat segue grave",()=>{
  const p=pc();const id=p.device().id;const now=Date.now();
  const send=(code,label,detail)=>hidra.addFindings(p.device(),{findings:[{code,severity:"high",label,detail}]},{now});
  const sev=code=>store.row("SELECT severity FROM hidra_findings WHERE device_id=? AND code=? ORDER BY id DESC LIMIT 1",id,code).severity;
  send("TIME_CHANGED","Relógio mudado","a");assert.equal(sev("TIME_CHANGED"),"low");
  send("CLEANUP_BURST","Muitos arquivos apagados","b");assert.equal(sev("CLEANUP_BURST"),"low");
  send("HASH_MATCH","Cheat conhecido","c");assert.equal(sev("HASH_MATCH"),"high");
  store.run("UPDATE hidra_devices SET game_id='valorant' WHERE id=?",id);
  send("CLEANUP_BURST","Muitos arquivos apagados","b2");assert.equal(sev("CLEANUP_BURST"),"medium");
  store.run("UPDATE hidra_devices SET review_from=?,review_until=? WHERE id=?",now-60000,now+600000,id);
  send("CLEANUP_BURST","Muitos arquivos apagados","b3");assert.equal(sev("CLEANUP_BURST"),"high");
});

test("aviso grave no Discord leva o dashboard em imagem (encontrado + desabilitado)",async()=>{
  const p=pc();const got=[];
  hidra.setNotifier(a=>{got.push(a);return true;},{image:true});
  try{
    store.run("UPDATE hidra_devices SET services_json=? WHERE id=?",JSON.stringify([{name:"PcaSvc",label:"Assistente de compatibilidade",running:false,start:"disabled"}]),p.device().id);
    hidra.addFindings(p.device(),{findings:[{code:"HASH_MATCH",severity:"high",label:"Arquivo de cheat já conhecido",detail:"C:/x/menu.exe"}]});
    for(let i=0;i<80&&!got.length;i++)await new Promise(r=>setTimeout(r,50));
    assert.equal(got.length,1);
    if(require("../src/player-card").available()){assert.ok(Buffer.isBuffer(got[0].image));assert.ok(got[0].image.length>5000);}
    assert.deepEqual(require("../src/hidra-card").disabledOn(p.device().id),["Assistente de compatibilidade (desativado)"]);
  }finally{hidra.setNotifier(null);}
});
