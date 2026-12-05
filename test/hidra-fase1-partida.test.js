"use strict";
// Hidra AC Fase 1 (2026-12-05): vigia da partida ligado à senha da sala e aviso no Discord com entrega conferida.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bh-partida-")),"t.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.HIDRA_MIN_APP_VERSION="1.0.0";
const store=require("../src/store");
const community=require("../src/community");
const hidra=require("../src/hidra-ac");
const portao=require("../src/hidra-portao");

let n=0;
function user(){const id="65000000000000"+String(1000+(++n));community.syncDiscordProfile({id,username:"p"+n,global_name:"Jogador "+n});return id;}
const hex=s=>crypto.createHash("sha256").update("partida:"+s).digest("hex");
const T0=Date.now();
function paired(){
  const id=user(),tag=String(n);
  const {code}=hidra.createPairCode(id,T0);
  const r=hidra.pair({code,hwid:{machine:hex("m"+tag),board:hex("b"+tag),disk:hex("d"+tag)},device_name:"PC "+tag,app_version:"1.9.0"},{now:T0+1000});
  return {id,device:()=>hidra.authDevice("Bearer "+r.token)};
}
let seq=0;
const beat=(p,now,game=false)=>hidra.heartbeat(p.device(),{seq:++seq,boot_id:"boot-part-"+p.id.slice(-4),state:"protegido",app_version:"1.9.0",
  services:[],...(game?{game:{id:"superhero",running:true}}:{})},{now});
const codes=p=>store.all("SELECT code,severity FROM hidra_findings WHERE discord_id=? ORDER BY id",p.id).map(r=>({code:r.code,severity:r.severity}));
const T={id:77,game_id:"superhero"};

test("senha saiu e o jogo não abriu no PC do Hidra em 5 min: alerta médio uma vez só",()=>{
  const sent=[];hidra.setNotifier(a=>{sent.push(a);return true;});
  const p=paired();beat(p,T0+2000);
  portao.recordDelivery(T,p.id,p.device(),{now:T0+2000});
  portao.recordDelivery(T,p.id,p.device(),{now:T0+60000}); // abrir a sala de novo não reinicia o relógio
  beat(p,T0+4*60000);portao.matchWatch({now:T0+4*60000});
  assert.equal(codes(p).length,0,"antes de 5 min, nada");
  beat(p,T0+6*60000);portao.matchWatch({now:T0+6*60000});
  beat(p,T0+8*60000);portao.matchWatch({now:T0+8*60000});
  assert.deepEqual(codes(p),[{code:"GAME_NOT_SEEN",severity:"medium"}]);
});

test("jogo apareceu: vigia da partida fica quieto",()=>{
  const p=paired();beat(p,T0+2000);
  portao.recordDelivery(T,p.id,p.device(),{now:T0+2000});
  beat(p,T0+60000,true);portao.matchWatch({now:T0+60000});
  beat(p,T0+7*60000,true);portao.matchWatch({now:T0+7*60000});
  assert.equal(codes(p).filter(c=>c.code==="GAME_NOT_SEEN"||c.code==="APP_OFFLINE_IN_MATCH").length,0);
});

test("Hidra sumiu depois da senha e antes do jogo: grave",()=>{
  const p=paired();beat(p,T0+2000);
  portao.recordDelivery(T,p.id,p.device(),{now:T0+2000});
  portao.matchWatch({now:T0+3*60000});
  assert.deepEqual(codes(p),[{code:"APP_OFFLINE_IN_MATCH",severity:"high"}]);
});

test("Discord: falha fica registrada e tenta de novo; sucesso limpa",async()=>{
  let ok=false;const sent=[];hidra.setNotifier(a=>{sent.push(a);return ok;});
  const p=paired();beat(p,T0+2000);
  hidra.addFindings(p.device(),{findings:[{code:"APP_DISCONNECTED",severity:"medium",label:"Desconectou",detail:"botão"}]},{now:T0+3000});
  await new Promise(r=>setTimeout(r,20));
  assert.equal(sent.length,1,"médio da partida também avisa");
  assert.match(sent[0].title,/alerta na partida/);
  assert.ok(hidra.discordFail(),"falha aparece no painel");
  ok=true;
  hidra.addFindings(p.device(),{findings:[{code:"PROCESS_MATCH",severity:"high",label:"cheat",detail:"x.exe"}]},{now:T0+3000+61000});
  await new Promise(r=>setTimeout(r,20));
  assert.equal(sent.length,2,"tentou de novo porque o primeiro não saiu");
  assert.equal(hidra.discordFail(),null);
});

test("prova presa ao ban: alerta antigo de conta banida não vence; desbanido, vence",()=>{
  const p=paired();beat(p,T0+2000);
  hidra.addFindings(p.device(),{findings:[{code:"PROCESS_MATCH",severity:"high",label:"cheat velho",detail:"velho.exe"}]},{now:T0+3000});
  const later=T0+90*86400000;
  hidra.ban("5555555555555555999",p.id,"Cheat na final",{now:T0+4000});
  hidra.purgeOld(later);
  assert.equal(store.row("SELECT COUNT(*) n FROM hidra_findings WHERE discord_id=? AND label='cheat velho'",p.id).n,1,"banido: fica");
  hidra.liftBan("5555555555555555999",p.id,{now:T0+5000});
  hidra.purgeOld(later);
  assert.equal(store.row("SELECT COUNT(*) n FROM hidra_findings WHERE discord_id=? AND label='cheat velho'",p.id).n,0,"sem ban: sai como sempre");
});
