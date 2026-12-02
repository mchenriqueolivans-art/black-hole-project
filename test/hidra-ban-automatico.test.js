"use strict";
process.env.HIDRA_MIN_APP_VERSION="1.0.0";
// Hidra AC — banimento automático só por arquivo marcado como "Hacker confirmado" (dono, 2026-12-02).
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bhc-autoban-")),"s.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";
const community=require("../src/community");
const hidra=require("../src/hidra-ac");
const ass=require("../src/hidra-assinaturas");

const org="5555555555555555402";
const sha=s=>crypto.createHash("sha256").update("autoban:"+s).digest("hex");
const sent=[];
ass.setAutoBanNotifier(a=>{sent.push(a);});
let n=0;
function pc(){
  const id="2222222222222225"+String(10+(++n)).padStart(3,"0");
  community.syncDiscordProfile({id,username:"J"+n,global_name:"J"+n,avatar:null});
  const {code}=hidra.createPairCode(id);
  const {token}=hidra.pair({code,hwid:{machine:sha("m"+n),board:sha("b"+n),disk:sha("d"+n)},device_name:"PC-"+n,app_version:"1.0.0"});
  return {id,token,device:()=>hidra.authDevice("Bearer "+token)};
}
const file=(h,extra={})=>({files:[{sha256:h,name:"menu.exe",path:"C:\\Users\\x\\Downloads\\menu.exe",size:100,signer:"",source:"downloads",...extra}]});

test("arquivo marcado como cheat grave reaparece: bane sozinho, grava motivo, avisa a staff, e o PC fica travado",async()=>{
  const h=sha("cheat-1");
  ass.addSignature(org,{kind:"hash",value:h,label:"Mod menu Z",severity:"high",autoBan:true});
  const p=pc();
  const r=ass.addFiles(p.device(),file(h));
  assert.equal(r.banned,true);
  const ban=hidra.activeBan({discordId:p.id});
  assert.match(ban.reason,/Banido sozinho: cheat conhecido \(Mod menu Z\)/);
  assert.equal(ban.created_by,"hidra-auto");
  await new Promise(r=>setImmediate(r));
  assert.ok(sent.some(a=>/BANIDO SOZINHO/.test(a.title)&&a.fields.some(([,v])=>/Mod menu Z/.test(v))));
  assert.throws(()=>p.device(),"o app do banido não volta a funcionar");
  // Desbanir funciona normal.
  assert.ok(hidra.liftBan(org,p.id)>0);
  assert.equal(hidra.activeBan({discordId:p.id}),null);
});

test("travas: assinatura digital, pasta do Hidra, só “Marcar como cheat” (mesmo grave), análise pausada → só alerta, nunca bane",()=>{
  const h=sha("cheat-2");
  ass.addSignature(org,{kind:"hash",value:h,label:"Suspeito",severity:"high",autoBan:true});
  const signed=pc();
  assert.equal(ass.addFiles(signed.device(),file(h,{signer:"Empresa Ltda"})).banned,undefined);
  assert.equal(hidra.activeBan({discordId:signed.id}),null);

  const h2=sha("cheat-3");
  ass.addSignature(org,{kind:"hash",value:h2,label:"Nosso app",severity:"high",autoBan:true});
  const own=pc();
  assert.equal(ass.addFiles(own.device(),file(h2,{path:"C:\\Program Files\\HidraAC\\HidraAC.exe"})).banned,undefined);
  assert.equal(hidra.activeBan({discordId:own.id}),null);

  const h3=sha("cheat-4");
  ass.addSignature(org,{kind:"hash",value:h3,label:"Grave mas não confirmado",severity:"high"});
  const med=pc();
  const r=ass.addFiles(med.device(),file(h3));
  assert.equal(r.known,1,"continua virando alerta");
  assert.equal(hidra.activeBan({discordId:med.id}),null);

  const h4=sha("cheat-5");
  ass.addSignature(org,{kind:"hash",value:h4,label:"Mod menu W",severity:"high",autoBan:true});
  hidra.setPaused(org,true);
  const paused=pc();
  assert.equal(ass.addFiles(paused.device(),file(h4)).banned,undefined);
  assert.equal(hidra.activeBan({discordId:paused.id}),null);
  hidra.setPaused(org,false);
});

test("arquivo comum (visto em mais de 5 contas) não bane ninguém mesmo marcado",()=>{
  const h=sha("comum");
  const pcs=Array.from({length:ass.AUTO_BAN_MAX_ACCOUNTS},()=>pc());
  for(const p of pcs)ass.addFiles(p.device(),file(h));
  ass.addSignature(org,{kind:"hash",value:h,label:"Marcado por engano",severity:"high",autoBan:true});
  for(const p of pcs)assert.equal(hidra.activeBan({discordId:p.id}),null,"marcar não bane quem já tinha");
  const late=pc();
  assert.equal(ass.addFiles(late.device(),file(h)).banned,undefined,"6ª conta: arquivo comum demais para banir sozinho");
  assert.equal(hidra.activeBan({discordId:late.id}),null);
});

test("arquivo marcado só como cheat pode virar Hacker confirmado depois; texto e nome nunca banem",()=>{
  const h=sha("promover");
  const id=ass.addSignature(org,{kind:"hash",value:h,label:"Mod menu P",severity:"high"});
  const a=pc();
  assert.equal(ass.addFiles(a.device(),file(h)).banned,undefined,"só marcado: alerta");
  assert.equal(hidra.activeBan({discordId:a.id}),null);
  assert.equal(ass.addSignature(org,{kind:"hash",value:h,autoBan:true}),id,"mesma assinatura, agora confirmada");
  const b=pc();
  assert.equal(ass.addFiles(b.device(),file(h)).banned,true);
  assert.equal(hidra.activeBan({discordId:a.id}),null,"quem já tinha antes da confirmação não é banido sozinho");
  ass.addSignature(org,{kind:"string",value:"aimbot_teste",label:"T",severity:"high",autoBan:true});
  assert.equal(require("../src/store").row("SELECT auto_ban FROM hidra_signatures WHERE kind='string' AND value='aimbot_teste'").auto_ban,0);
});

test("nome de cheat em arquivo: política manda file_names e o aviso CHEAT_FILE_NAME entra (nunca bane)",()=>{
  const pol=hidra.policy();
  assert.ok(pol.signatures.file_names.some(s=>s.match==="xiater"&&s.severity==="medium"),"lista fixa vai para os apps");
  assert.ok(!pol.signatures.file_names.some(s=>s.match.length<4),"nada com menos de 4 letras");
  const p=pc();
  hidra.addFindings(p.device(),{findings:[{code:"CHEAT_FILE_NAME",severity:"medium",label:"Arquivo com nome de cheat",detail:"C:\\Users\\p\\Downloads\\Cheater Xiater Hacker"}]});
  assert.ok(hidra.findings({status:"all",discordId:p.id}).some(f=>f.code==="CHEAT_FILE_NAME"&&/Xiater/.test(f.detail)));
  assert.equal(hidra.activeBan({discordId:p.id}),null,"nome nunca bane");
});
