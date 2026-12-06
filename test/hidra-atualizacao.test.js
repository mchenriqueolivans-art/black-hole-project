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
// Auditoria 2026-12-06: o índice precisa do campo sig (ECDSA P-256 do dono). Aqui, um par de chaves só do teste.
const keys=crypto.generateKeyPairSync("ec",{namedCurve:"P-256"});
const signIdx=(m,key=keys.privateKey)=>crypto.sign("sha256",Buffer.from(up.signedText(m)),{key,dsaEncoding:"ieee-p1363"}).toString("base64");
const INDEX={version:"1.17.0",size:exe.length,sha256:sha,parts:["HidraAC.exe.071","HidraAC.exe.072"]};
const SIG=signIdx(INDEX);
const download=()=>fetch(base+"/api/ac/atualizacao",{headers:{Authorization:"Bearer "+token}});

test.before(async()=>{
  up.setTestPublicKey(keys.publicKey.export({type:"spki",format:"der"}).toString("base64"));
  // Instalador publicado em 2 pedaços, como na Square.
  const hd=path.join(DIR,"hidra");fs.mkdirSync(hd,{recursive:true});
  fs.writeFileSync(path.join(hd,"HidraAC.exe.071"),exe.subarray(0,2000));
  fs.writeFileSync(path.join(hd,"HidraAC.exe.072"),exe.subarray(2000));
  fs.writeFileSync(path.join(hd,"HidraAC.json"),JSON.stringify({...INDEX,sig:SIG}));
  server=createHttp();if(!server.listening)await once(server,"listening");base="http://127.0.0.1:"+server.address().port;
  community.syncDiscordProfile({id:player,username:"Ana Up",global_name:"Ana Up",avatar:null});
  const {code}=hidra.createPairCode(player);
  token=hidra.pair({code,hwid:{machine:crypto.createHash("sha256").update("hidra:up").digest("hex")},device_name:"PC-ANA",app_version:"1.16.0"}).token;
});
test.after(()=>server.close());

test("sinal oferece a versão nova só com o jogo fechado e fora da partida",async()=>{
  const b=await beat();
  assert.deepEqual(b.atualizacao,{version:"1.17.0",sha256:sha,size:exe.length,sig:SIG},"a oferta repassa a assinatura do dono");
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

test("auditoria 2026-12-06: sem assinatura do dono válida, nada de oferta nem de download",async()=>{
  const hd=path.join(DIR,"hidra"),idx=path.join(hd,"HidraAC.json");
  const write=m=>fs.writeFileSync(idx,JSON.stringify(m));
  const warn=console.warn;const warnings=[];console.warn=(...a)=>warnings.push(a.join(" "));
  try{
    const other=crypto.generateKeyPairSync("ec",{namedCurve:"P-256"});
    const cases=[
      ["sem sig",{...INDEX}],
      ["sig de outra chave",{...INDEX,sig:signIdx(INDEX,other.privateKey)}],
      ["sig de outra versão",{...INDEX,version:"1.18.0",sig:SIG}],
      ["sig de outro sha256",{...INDEX,sha256:"f".repeat(64),sig:SIG}],
      ["sig lixo",{...INDEX,sig:"A".repeat(86)+"=="}]];
    for(const [why,m] of cases){
      write(m);up.resetLimits();
      assert.equal(up.installer(hd),null,why);
      assert.equal((await beat()).atualizacao,undefined,why+": sem oferta");
      assert.equal((await download()).status,404,why+": sem download");
    }
    assert.ok(warnings.some(w=>/ALERTA instalador/.test(w)),"fica no log");
    // A chave oficial embutida não aceita a assinatura feita com a chave do teste.
    up.setTestPublicKey(null);
    write({...INDEX,sig:SIG});
    assert.equal(up.installer(hd),null,"chave de produção: assinatura do teste não vale");
    assert.equal(up.signatureOk({version:"1.17.0",sha256:sha,size:exe.length,sig:SIG}),false);
    // .exe inteiro sem índice assinado não é servido.
    fs.renameSync(idx,idx+".bak");fs.writeFileSync(path.join(hd,"HidraAC.exe"),exe);
    assert.equal(up.installer(hd),null,".exe solto não vale");
    fs.rmSync(path.join(hd,"HidraAC.exe"));fs.renameSync(idx+".bak",idx);
  }finally{
    console.warn=warn;
    up.setTestPublicKey(keys.publicKey.export({type:"spki",format:"der"}).toString("base64"));
    write({...INDEX,sig:SIG});up.resetLimits();
  }
  const ok=up.installer(hd);
  assert.ok(ok&&ok.sig===SIG,"assinado de novo: volta a valer");
  assert.equal(up.signatureOk({...ok,size:ok.size+1}),false,"tamanho diferente não vale");
});

test("2ª rodada: a versão do índice é normalizada em 3 partes, como na ferramenta de assinatura e no app",()=>{
  const hd=path.join(DIR,"hidra"),idx=path.join(hd,"HidraAC.json");
  assert.equal(up.normalizeVersion("1.17.0.0"),"1.17.0");
  assert.equal(up.normalizeVersion("1.17"),"1.17.0");
  assert.equal(up.normalizeVersion(" 1.17.0 "),"1.17.0");
  assert.equal(up.normalizeVersion("1.17.0-beta"),"");
  assert.equal(up.normalizeVersion("1"),"");
  // A ferramenta assina "1.17.0" mesmo com o índice dizendo "1.17.0.0", "1.17" ou " 1.17.0 ".
  const warn=console.warn;console.warn=()=>{};
  try{
    for(const raw of ["1.17.0.0","1.17"," 1.17.0 "]){
      fs.writeFileSync(idx,JSON.stringify({...INDEX,version:raw,sig:SIG}));
      const i=up.installer(hd);
      assert.ok(i,raw+": a assinatura confere");
      assert.equal(i.version,"1.17.0",raw+": oferta e download usam a versão normalizada");
    }
    fs.writeFileSync(idx,JSON.stringify({...INDEX,version:"1.17.x",sig:SIG}));
    assert.equal(up.installer(hd),null,"versão que não é número não vale");
  }finally{
    console.warn=warn;
    fs.writeFileSync(idx,JSON.stringify({...INDEX,sig:SIG}));up.resetLimits();
  }
});
