"use strict";
// Segurança (2026-12-06, itens 11/12 da auditoria): a atualização do Hermes só vale com o índice assinado OFFLINE pelo
// dono (assinaturaPublicacao, chave de atualização separada da chave dos recibos). Quem só consegue gravar arquivos em
// data/hermes-app/ não faz o site oferecer nem servir um pacote dele.
const test=require("node:test");
const assert=require("node:assert/strict");
const crypto=require("node:crypto");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {once}=require("node:events");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bhc-sec-hermes-att-"));
process.env.DB_PATH=path.join(temp,"h.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.BIND_HOST="127.0.0.1";
process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup.com.br";
process.env.ADMIN_DISCORD_IDS="7777777777777777777";
process.env.HERMES_API_RATE="1000";
const receiptKeys=crypto.generateKeyPairSync("ec",{namedCurve:"prime256v1"});
process.env.HERMES_LICENSE_KEY=receiptKeys.privateKey.export({type:"pkcs8",format:"der"}).toString("base64");

const community=require("../src/community");
const store=require("../src/store");
const licensing=require("../src/licensing");
const lic=require("../src/hermes-licenca");
const upd=require("../src/hermes-atualizacao");
const {createHttp}=require("../src/http");

const ownerKeys=crypto.generateKeyPairSync("ec",{namedCurve:"prime256v1"});
const ownerSpki=ownerKeys.publicKey.export({type:"spki",format:"der"}).toString("base64");
const hx=b=>crypto.createHash("sha256").update(b).digest("hex");
const text=i=>["BLACKHOLE-ATUALIZACAO-v1",i.version,String(i.size),i.sha256].join("\n");
const signWith=(key,i)=>crypto.sign("sha256",Buffer.from(text(i)),{key,dsaEncoding:"ieee-p1363"}).toString("base64");
const verify=(key,i,sig)=>crypto.verify("sha256",Buffer.from(text(i)),{key,dsaEncoding:"ieee-p1363"},Buffer.from(sig,"base64"));
const PARTS=["Hermes-Optimizer-atualizacao.zip.001","Hermes-Optimizer-atualizacao.zip.002"];

/** Publica um pacote de 2 pedaços em `dir` e devolve o índice (sem gravar o HermesApp.json). */
function publish(dir,version="1.0.9"){
  fs.rmSync(dir,{recursive:true,force:true});fs.mkdirSync(dir,{recursive:true});
  const a=crypto.randomBytes(4000),b=crypto.randomBytes(1500),whole=Buffer.concat([a,b]);
  fs.writeFileSync(path.join(dir,PARTS[0]),a);fs.writeFileSync(path.join(dir,PARTS[1]),b);
  return {index:{version,size:whole.length,sha256:hx(whole),notes:"Teste",parts:PARTS},whole};
}
const writeIndex=(dir,index)=>fs.writeFileSync(path.join(dir,"HermesApp.json"),JSON.stringify(index));
function quietErrors(fn){
  const seen=[];const orig=console.error;console.error=(...a)=>seen.push(a.join(" "));
  try{return {value:fn(),seen};}finally{console.error=orig;}
}

let server,base;
test.before(async()=>{
  upd.setUpdatePublicKeyForTests(ownerSpki);
  server=createHttp();
  if(!server.listening)await once(server,"listening");
  base="http://127.0.0.1:"+server.address().port;
});
test.after(()=>{upd.setUpdatePublicKeyForTests(null);server.close();store.db.close();fs.rmSync(temp,{recursive:true,force:true});});

test("a chave pública oficial de atualização é P-256 e diferente da chave dos recibos",()=>{
  const key=crypto.createPublicKey({key:Buffer.from(upd.UPDATE_PUBLIC_KEY,"base64"),format:"der",type:"spki"});
  assert.equal(key.asymmetricKeyType,"ec");
  assert.equal(key.asymmetricKeyDetails.namedCurve,"prime256v1");
  assert.notEqual(upd.UPDATE_PUBLIC_KEY,lic.publicKeyBase64(),"atualização e recibos usam chaves separadas");
});

test("índice sem assinatura do dono, assinado com outra chave ou adulterado: sem pacote, sem oferta, com alerta no log",()=>{
  const dir=path.join(temp,"att-1");
  const {index}=publish(dir);
  writeIndex(dir,index);
  const missing=quietErrors(()=>upd.pkg(dir));
  assert.equal(missing.value,null,"sem assinaturaPublicacao não vale");
  assert.ok(missing.seen.some(l=>/ALERTA/.test(l)&&/sem assinatura/.test(l)),"avisa no log");
  assert.equal(quietErrors(()=>upd.offer("1.0.0",lic.signText,dir)).value,null,"sem oferta");

  writeIndex(dir,{...index,assinaturaPublicacao:signWith(receiptKeys.privateKey,index)});
  assert.equal(quietErrors(()=>upd.pkg(dir)).value,null,"assinado com a chave dos recibos (a que fica no servidor) não vale");
  const attacker=crypto.generateKeyPairSync("ec",{namedCurve:"prime256v1"});
  writeIndex(dir,{...index,assinaturaPublicacao:signWith(attacker.privateKey,index)});
  assert.equal(quietErrors(()=>upd.pkg(dir)).value,null,"chave de outra pessoa não vale");

  const good=signWith(ownerKeys.privateKey,index);
  writeIndex(dir,{...index,version:"9.9.9",assinaturaPublicacao:good});
  assert.equal(quietErrors(()=>upd.pkg(dir)).value,null,"versão trocada depois da assinatura não vale");
  for(const bad of ["xyz","",good.slice(0,40),Buffer.alloc(64).toString("base64"),Buffer.alloc(72).toString("base64")]){
    writeIndex(dir,{...index,assinaturaPublicacao:bad});
    assert.equal(quietErrors(()=>upd.pkg(dir)).value,null,"assinatura malformada não vale nem derruba");
  }
});

test("pedaço trocado com o mesmo tamanho (índice assinado de verdade): o SHA-256 não bate e o pacote não vale",()=>{
  const dir=path.join(temp,"att-2");
  const {index}=publish(dir);
  writeIndex(dir,{...index,assinaturaPublicacao:signWith(ownerKeys.privateKey,index)});
  assert.ok(upd.pkg(dir),"o pacote certo vale");
  const evil=crypto.randomBytes(1500);
  fs.writeFileSync(path.join(dir,PARTS[1]),evil);
  const later=new Date(Date.now()+5000);fs.utimesSync(path.join(dir,PARTS[1]),later,later);
  const r=quietErrors(()=>upd.pkg(dir));
  assert.equal(r.value,null,"conteúdo trocado não vale");
  assert.ok(r.seen.some(l=>/ALERTA/.test(l)&&/SHA-256/.test(l)));
});

test("índice assinado pelo dono: oferta leva assinaturaPublicacao (app novo) e a assinatura legada dos recibos (apps 1.0.x)",()=>{
  const dir=path.join(temp,"att-3");
  const {index}=publish(dir,"1.0.9");
  const sig=signWith(ownerKeys.privateKey,index);
  writeIndex(dir,{...index,assinaturaPublicacao:sig});
  const o=upd.offer("1.0.8",lic.signText,dir);
  assert.ok(o);
  assert.equal(o.versao,"1.0.9");assert.equal(o.sha256,index.sha256);assert.equal(o.tamanho,index.size);
  assert.equal(o.assinaturaPublicacao,sig);
  assert.ok(verify(ownerKeys.publicKey,index,o.assinaturaPublicacao),"confere com a chave de atualização");
  assert.ok(verify(receiptKeys.publicKey,index,o.assinatura),"legada confere com a chave dos recibos");
  assert.equal(upd.offer("1.0.9",lic.signText,dir),null,"já atualizado: nada");
  assert.equal(upd.offer("1.0.8",()=>null,dir),null,"sem chave dos recibos: sem oferta (os apps 1.0.x não teriam como conferir)");

  upd.setUpdatePublicKeyForTests(null);
  try{assert.equal(quietErrors(()=>upd.pkg(dir)).value,null,"com a chave oficial, uma assinatura de teste não vale");}
  finally{upd.setUpdatePublicKeyForTests(ownerSpki);}
});

test("HTTP: sem assinatura do dono não há oferta na renovação, nem download do app, nem instalador no site",async()=>{
  const id="5555555555555555555";
  community.syncDiscordProfile({id,username:"Caio",global_name:"Caio",avatar:null});
  const s=community.newSession(id,false);
  const cookie="winnerscup_session="+s.token;
  const o=licensing.createOrder(id,"hermes-30-dias");licensing.confirmOrderPayment(o.id,"mp-sec-"+o.id);
  const PC={machine:hx("m9"),board:hx("b9"),disk:hx("d9"),cpu:hx("c9"),gpu:hx("g9")};
  const post=(url,body,token)=>fetch(base+url,{method:"POST",headers:{"Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{})},body:JSON.stringify(body)});
  const act=await (await post("/api/hermes/ativar",{codigo:lic.createLoginCode(id),pc:PC,versao:"1.0.0"})).json();
  assert.ok(act.token);

  const dir=upd.dir();
  const {index,whole}=publish(dir,"1.0.9");
  writeIndex(dir,index);   // como o publish.ps1 de hoje: sem assinaturaPublicacao
  const orig=console.error;console.error=()=>{};
  try{
    const renewed=await (await post("/api/hermes/renovar",{pc:PC,versao:"1.0.0"},act.token)).json();
    assert.equal(renewed.ok,true);
    assert.equal(renewed.atualizacao,undefined,"sem oferta");
    assert.equal((await post("/api/hermes/atualizacao/baixar",{pc:PC},act.token)).status,404,"o app não baixa");
    assert.equal((await fetch(base+"/hermes/baixar/arquivo",{headers:{Cookie:cookie}})).status,503,"o site não serve o instalador");
    assert.match(await (await fetch(base+"/hermes/baixar")).text(),/ainda não foi publicado/);
  }finally{console.error=orig;}

  writeIndex(dir,{...index,assinaturaPublicacao:signWith(ownerKeys.privateKey,index)});
  const offered=await (await post("/api/hermes/renovar",{pc:PC,versao:"1.0.0"},act.token)).json();
  assert.equal(offered.atualizacao.versao,"1.0.9");
  assert.ok(verify(ownerKeys.publicKey,index,offered.atualizacao.assinaturaPublicacao));
  const got=await post("/api/hermes/atualizacao/baixar",{pc:PC},act.token);
  assert.equal(got.status,200);
  assert.deepEqual(Buffer.from(await got.arrayBuffer()),whole);
  fs.rmSync(dir,{recursive:true,force:true});
});
