"use strict";
process.env.HIDRA_MIN_APP_VERSION="1.0.0";
// Hidra AC — fechar pelo menu (dono, 2026-12-05): no roteiro de burla, a "Hidra AC Guarda" reabria o Hidra em até
// 1 min com o jogo aberto e o vigia (45 s de silêncio) nunca chegava a acusar. Agora o "Sair" acusa na hora:
// com o jogo aberto é médio; sem jogo fica anotado como leve ("deve funcionar com ou sem o jogo").
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bh-hidra-sair-")),"t.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
require("../src/store");
const community=require("../src/community");
const hidra=require("../src/hidra-ac");
const upd=require("../src/hidra-atualizacao");

let n=0;
function user(){const id="64000000000000"+String(1000+(++n));community.syncDiscordProfile({id,username:"s"+n,global_name:"Jogador "+n});return id;}
const hex=s=>crypto.createHash("sha256").update("hidra:"+s).digest("hex");
const T0=Date.UTC(2027,0,12,15,0,0);
function paired(tag){
  const id=user();
  const {code}=hidra.createPairCode(id,T0);
  const r=hidra.pair({code,hwid:{machine:hex("m"+tag),board:hex("b"+tag),disk:hex("d"+tag)},device_name:"PC "+tag,app_version:"1.0.0",build_hash:hex("exe")},{now:T0+1000});
  return {id,token:r.token,dev:()=>hidra.authDevice("Bearer "+r.token)};
}
const sinal=(p,seq,now,game=null)=>hidra.heartbeat(p.dev(),{seq,boot_id:"boot-sair-"+p.id.slice(-4)+"-"+seq,app_version:"1.0.0",
  ...(game?{game:{id:game,running:true}}:{})},{now});
const codes=(p,code)=>hidra.findings({status:"all",discordId:p.id}).filter(f=>f.code===code);

test("Sair com o jogo aberto acusa na hora (médio) e o vigia não repete",()=>{
  const p=paired("jogo");
  sinal(p,1,T0+2000,"fortnite");
  hidra.stop(p.dev(),{now:T0+5000});
  const f=codes(p,"APP_CLOSED_IN_GAME");
  assert.equal(f.length,1,"acusa antes do vigia rodar");
  assert.equal(f[0].severity,"medium");
  assert.match(f[0].detail,/Fortnite · fechou pelo menu às/);
  hidra.watchdog(T0+5000+60000);hidra.watchdog(T0+5000+120000);
  assert.equal(codes(p,"APP_CLOSED_IN_GAME").length,1,"o vigia não acusa de novo");
  assert.equal(codes(p,"APP_SILENT_IN_GAME").length,0,"fechar pelo menu não vira 'parou de responder'");
  assert.equal(codes(p,"APP_CLOSED").length,0);
});

test("fechar e a Guarda reabrir em segundos ainda deixa o aviso",()=>{
  const p=paired("guarda");
  sinal(p,1,T0+2000,"valorant");
  hidra.stop(p.dev(),{now:T0+3000});
  sinal(p,2,T0+24000,"valorant"); // a Guarda reabriu o Hidra 21 s depois
  hidra.watchdog(T0+60000);
  assert.equal(codes(p,"APP_CLOSED_IN_GAME").length,1);
});

test("Sair sem jogo aberto fica anotado como leve",()=>{
  const p=paired("semjogo");
  sinal(p,1,T0+2000);
  hidra.stop(p.dev(),{now:T0+5000});
  const f=codes(p,"APP_CLOSED");
  assert.equal(f.length,1);
  assert.equal(f[0].severity,"low");
  assert.equal(f[0].label,"Fechou o Hidra AC (sem jogo aberto)");
  assert.equal(codes(p,"APP_CLOSED_IN_GAME").length,0,"sem jogo não é 'com o jogo aberto'");
});

test("fechar para se atualizar sozinho não conta; Desconectar já tem aviso próprio",()=>{
  const a=paired("update");
  sinal(a,1,T0+2000);
  // Instalador assinado com uma chave de teste (auditoria 2026-12-06: sem assinatura não há download).
  const {publicKey,privateKey}=crypto.generateKeyPairSync("ec",{namedCurve:"P-256"});
  upd.setTestPublicKey(publicKey.export({type:"spki",format:"der"}).toString("base64"));
  const inst={version:"9.9.9",sha256:hex("novo"),size:1};
  inst.sig=crypto.sign("sha256",Buffer.from(upd.signedText(inst)),{key:privateKey,dsaEncoding:"ieee-p1363"}).toString("base64");
  try{upd.startDownload(a.dev(),{now:T0+3000,inst});}finally{upd.setTestPublicKey(null);}
  hidra.stop(a.dev(),{now:T0+40000});
  assert.equal(codes(a,"APP_CLOSED").length,0,"saída da atualização automática");
  const b=paired("desc");
  sinal(b,1,T0+2000,"fortnite");
  hidra.stop(b.dev(),{now:T0+5000,motivo:"desconectado"});
  assert.equal(codes(b,"APP_DISCONNECTED").length,1);
  assert.equal(codes(b,"APP_CLOSED_IN_GAME").length+codes(b,"APP_CLOSED").length,0,"não acusa duas vezes");
});
