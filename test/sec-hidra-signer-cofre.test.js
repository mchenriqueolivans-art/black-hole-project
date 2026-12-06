"use strict";
process.env.HIDRA_MIN_APP_VERSION="1.0.0";
// Auditoria 2026-12-06:
//  - item 18: um PC mandava signer:"Microsoft Corporation" para o hash de um cheat e isso valia para TODOS (desligava
//    o banimento automático, as sugestões e o pedido do cofre). Agora o assinante de um PC vale só para o envio dele.
//  - item 36: um PC enchia o cofre (700 MB) com lixo. Agora só entra o que o sinal pediu a ESTE PC e há teto por conta.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto"),zlib=require("node:zlib");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bhc-sec-signer-")),"s.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";
delete process.env.HIDRA_BLOB_KEY;
const community=require("../src/community");
const store=require("../src/store");
const hidra=require("../src/hidra-ac");
const ass=require("../src/hidra-assinaturas");
const cofre=require("../src/hidra-cofre");

const org="5555555555555557501";
ass.setAutoBanNotifier(()=>{});
hidra.setNotifier(async()=>true);
let n=0,seq=0;
const hex=s=>crypto.createHash("sha256").update("signer:"+s).digest("hex");
const sha256=b=>crypto.createHash("sha256").update(b).digest("hex");
function pc(){
  const id="2222222222222227"+String(500+(++n));
  community.syncDiscordProfile({id,username:"S"+n,global_name:"S"+n,avatar:null});
  const {code}=hidra.createPairCode(id);
  const {token}=hidra.pair({code,hwid:{machine:hex("m"+n),board:hex("b"+n),disk:hex("d"+n)},device_name:"PC-S"+n,app_version:"1.0.0"});
  return {id,device:()=>hidra.authDevice("Bearer "+token)};
}
const file=(h,extra={})=>({files:[{sha256:h,name:"menu.exe",path:"C:\\Users\\x\\Downloads\\menu.exe",size:100,signer:"",source:"downloads",...extra}]});
const beat=p=>hidra.heartbeat(p.device(),{seq:++seq,boot_id:"boot-signer-0001",app_version:"1.0.0"});

test("assinante mandado por um PC não vira dado global nem desliga o banimento automático",()=>{
  const CHEAT=hex("cheat");
  const vendedor=pc(),vitima=pc();
  ass.addFiles(vendedor.device(),file(CHEAT,{signer:"Microsoft Corporation"}));
  assert.equal(store.row("SELECT signer FROM hidra_files WHERE sha256=?",CHEAT).signer,"","o assinante do PC não fica no arquivo");
  ass.addSignature(org,{kind:"hash",value:CHEAT,label:"Cheat X",severity:"high",autoBan:true});
  // Outro PC aparece com o cheat (sem assinatura): é banido sozinho.
  const r=ass.addFiles(vitima.device(),file(CHEAT));
  assert.equal(r.banned,true);
  assert.ok(hidra.activeBan({discordId:vitima.id}));
  // O PC que manda assinatura no próprio envio continua não sendo banido (trava de programa de empresa).
  const assinado=pc();
  assert.notEqual(ass.addFiles(assinado.device(),file(CHEAT,{signer:"Empresa X"})).banned,true);
});

test("cofre: o achado do próprio PC decide se o arquivo é assinado (não o valor de outro PC)",()=>{
  const CHEAT=hex("cheat-cofre");
  const a=pc(),b=pc();
  ass.addFiles(a.device(),file(CHEAT,{signer:"Microsoft Corporation"}));
  ass.addFiles(b.device(),file(CHEAT));
  const path="C:\\Users\\x\\Downloads\\menu.exe";
  cofre.fromFindings(b.device(),[{code:"INJECTOR_IMPORTS",severity:"high",label:"Injetor",detail:path}]);
  assert.equal(store.row("SELECT reason FROM hidra_samples WHERE sha256=?",CHEAT)?.reason,"alerta","pede o arquivo");
  // Achado que diz que o arquivo é assinado (no próprio envio) não pede sozinho.
  const SIGNED=hex("assinado-de-verdade"),c=pc();
  ass.addFiles(c.device(),file(SIGNED));
  cofre.fromFindings(c.device(),[{code:"ELEVATED_PROCESS",severity:"medium",label:"Elevado",detail:path,data:{assinatura:"valida",assinante:"Empresa"}}]);
  assert.equal(store.row("SELECT 1 x FROM hidra_samples WHERE sha256=?",SIGNED),undefined);
});

test("cofre: só entra o que o sinal pediu a este PC",async()=>{
  const p=pc();
  const exe=Buffer.concat([Buffer.from("MZ"),crypto.randomBytes(5000)]);
  ass.addFiles(p.device(),{files:[{sha256:sha256(exe),name:"x.exe",path:"C:\\Users\\x\\Downloads\\x.exe",size:exe.length,signer:"",source:"downloads"}]});
  cofre.want(sha256(exe),{reason:"pedido",by:org});
  assert.throws(()=>cofre.receive(p.device(),{sha:sha256(exe),name:"x.exe",gz:zlib.gzipSync(exe)}),e=>e.status===409,"pedido mas não entregue no sinal");
  assert.deepEqual(beat(p).amostras,[sha256(exe)]);
  assert.deepEqual(cofre.receive(p.device(),{sha:sha256(exe),name:"x.exe",gz:zlib.gzipSync(exe)}),{stored:true});
  // Um pedido entregue há mais de 1 h não vale mais.
  const q=pc();
  const exe2=Buffer.concat([Buffer.from("MZ"),crypto.randomBytes(5000)]);
  ass.addFiles(q.device(),{files:[{sha256:sha256(exe2),name:"y.exe",path:"C:\\Users\\x\\Downloads\\y.exe",size:exe2.length,signer:"",source:"downloads"}]});
  cofre.want(sha256(exe2),{reason:"pedido",by:org});
  assert.deepEqual(beat(q).amostras,[sha256(exe2)]);
  assert.throws(()=>cofre.receive(q.device(),{sha:sha256(exe2),name:"y.exe",gz:zlib.gzipSync(exe2)},{now:Date.now()+61*60000}),e=>e.status===409);
});

test("cofre: teto por conta para arquivos não marcados (o cheat marcado continua entrando)",async()=>{
  process.env.HIDRA_COFRE_CONTA_MB="20";
  try{
    const p=pc();
    const send=(size,tag)=>{
      const exe=Buffer.concat([Buffer.from("MZ"+tag),Buffer.alloc(size)]);
      ass.addFiles(p.device(),{files:[{sha256:sha256(exe),name:tag+".exe",path:"C:\\Users\\x\\Downloads\\"+tag+".exe",size:exe.length,signer:"",source:"downloads"}]});
      cofre.want(sha256(exe),{reason:"pedido",by:org});
      return {exe,sha:sha256(exe)};
    };
    const a=send(12e6,"a"),b=send(12e6,"b");
    // O sinal pede até 2 por vez.
    const asked=beat(p).amostras;
    assert.deepEqual([...asked].sort(),[a.sha,b.sha].sort());
    assert.deepEqual(cofre.receive(p.device(),{sha:a.sha,name:"a.exe",gz:zlib.gzipSync(a.exe)}),{stored:true});
    assert.deepEqual(cofre.receive(p.device(),{sha:b.sha,name:"b.exe",gz:zlib.gzipSync(b.exe)}),{stored:false,full:true},"passou de 20 MB na conta");
    assert.match(store.row("SELECT last_error FROM hidra_samples WHERE sha256=?",b.sha).last_error,/por conta/);
    // Marcado como cheat entra mesmo assim.
    ass.addSignature(org,{kind:"hash",value:b.sha,label:"Cheat B",severity:"high"});
    assert.deepEqual(cofre.receive(p.device(),{sha:b.sha,name:"b.exe",gz:zlib.gzipSync(b.exe)}),{stored:true});
  }finally{delete process.env.HIDRA_COFRE_CONTA_MB;}
});

// ---- 2ª rodada ------------------------------------------------------------------------------------------------------
test("2ª rodada (item 9): achado com assinatura INVÁLIDA (mesmo com assinante) continua pedindo o arquivo",()=>{
  const CHEAT=hex("assinado-invalido"),p=pc();
  ass.addFiles(p.device(),file(CHEAT));
  const path="C:\\Users\\x\\Downloads\\menu.exe";
  cofre.fromFindings(p.device(),[{code:"SELF_TAMPER",severity:"high",label:"Adulterado",detail:path,data:{assinatura:"invalida",assinante:"Fulano Corp"}}]);
  assert.equal(store.row("SELECT reason FROM hidra_samples WHERE sha256=?",CHEAT)?.reason,"alerta");
});

test("2ª rodada (item 8): arquivo que estouraria o teto da conta nem é pedido (sem reenvio a cada 10 min)",()=>{
  process.env.HIDRA_COFRE_CONTA_MB="20";
  try{
    const p=pc();
    const mk=(tag,declared)=>{
      const exe=Buffer.concat([Buffer.from("MZ"+tag),Buffer.alloc(12e6)]);
      ass.addFiles(p.device(),{files:[{sha256:sha256(exe),name:tag+".exe",path:"C:\\Users\\x\\Downloads\\"+tag+".exe",size:declared??exe.length,signer:"",source:"downloads"}]});
      cofre.want(sha256(exe),{reason:"pedido",by:org});
      return {exe,sha:sha256(exe)};
    };
    const T=Date.now();
    const a=mk("c");
    assert.deepEqual(cofre.asksFor(p.device(),{now:T}),[a.sha]);
    assert.deepEqual(cofre.receive(p.device(),{sha:a.sha,name:"c.exe",gz:zlib.gzipSync(a.exe)},{now:T}),{stored:true});
    // Tamanho conhecido e a conta já tem 12 MB: 12 + 12 > 20, nem pede.
    const b=mk("d");
    assert.deepEqual(cofre.asksFor(p.device(),{now:T+1000}),[],"não pede o que seria recusado");
    // Tamanho desconhecido (0): pede uma vez, a recusa grava o tamanho real e o próximo sinal não pede mais.
    const e=mk("e",0);
    assert.deepEqual(cofre.asksFor(p.device(),{now:T+2000}),[e.sha]);
    assert.deepEqual(cofre.receive(p.device(),{sha:e.sha,name:"e.exe",gz:zlib.gzipSync(e.exe)},{now:T+3000}),{stored:false,full:true});
    assert.equal(store.row("SELECT size FROM hidra_samples WHERE sha256=?",e.sha).size,e.exe.length,"tamanho real gravado na recusa");
    assert.deepEqual(cofre.asksFor(p.device(),{now:T+11*60000}),[],"10 min depois: não pede de novo");
    // Marcado como cheat: volta a ser pedido sozinho.
    ass.addSignature(org,{kind:"hash",value:e.sha,label:"Cheat E",severity:"high"});
    assert.ok(cofre.asksFor(p.device(),{now:T+22*60000}).includes(e.sha),"marcado: pede de novo");
    assert.ok(!cofre.asksFor(p.device(),{now:T+33*60000}).includes(b.sha),"o não marcado continua fora");
  }finally{delete process.env.HIDRA_COFRE_CONTA_MB;}
});

test("2ª rodada (item 12): o assinante fica no avistamento de cada PC (tela, regras e cofre)",()=>{
  const DISCORD=hex("discord-exe"),assinado=pc(),semAssinatura=pc();
  const f=(signer)=>({files:[{sha256:DISCORD,name:"Discord.exe",path:"C:\\Users\\x\\AppData\\Local\\Discord\\Discord.exe",size:100,signer,source:"process"}]});
  ass.addFiles(assinado.device(),f("Discord Inc."));
  ass.addFiles(semAssinatura.device(),f(""));
  assert.equal(store.row("SELECT signer FROM hidra_files WHERE sha256=?",DISCORD).signer,"","o arquivo global continua sem assinante");
  const mine=ass.filesFor(assinado.id).find(x=>x.sha256===DISCORD);
  assert.equal(mine.signer,"Discord Inc.","a tela do jogador mostra a assinatura que o PC dele mandou");
  assert.equal(ass.filesFor(semAssinatura.id).find(x=>x.sha256===DISCORD).signer,"","a de outro PC não vale para ele");
  // Regra personalizada "fonte = arquivos / assinatura != valida" não dispara no programa assinado.
  const regras=require("../src/hidra-regras");
  const parsed=regras.parse(`regra "Arquivo sem assinatura" {\n    nivel = info\n    fonte = arquivos\n    assinatura != valida\n}\n`);
  assert.equal(parsed.errors.length,0);
  assert.equal(regras.run(assinado.device(),parsed,{dryRun:true}).length,0,"assinado neste PC: não dispara");
  assert.equal(regras.run(semAssinatura.device(),parsed,{dryRun:true}).length,1,"sem assinatura neste PC: dispara");
  // Cofre: a lista mostra o assinante do avistamento.
  cofre.want(DISCORD,{reason:"pedido",by:org});
  ass.addFiles(assinado.device(),f("Discord Inc."));
  assert.equal(cofre.list().find(x=>x.sha256===DISCORD).signer,"Discord Inc.");
});
