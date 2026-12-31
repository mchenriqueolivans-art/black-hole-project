"use strict";
const test=require("node:test");
const assert=require("node:assert");
const crypto=require("node:crypto");
const gate=require("../src/launcher-gate");

const KEY="k".repeat(40);
function fakeRes(){
  return {status:0,body:"",writeHead(c){this.status=c;},setHeader(){},end(b){if(b)this.body+=String(b);},write(b){this.body+=String(b);return true;}};
}
function req(p,h={},method="GET"){return {method,headers:h,url:p};}
function cab(p,{ts=Math.floor(Date.now()/1000),nonce=crypto.randomBytes(16).toString("base64url"),key=KEY,method="GET"}={}){
  return "v1."+ts+"."+nonce+"."+gate._test.assinar(key,method,p,ts,nonce);
}
async function run(r){const res=fakeRes();const done=await gate.handle(r,res,new URL("https://x"+r.url));return {done,res};}

function com(env,fn){
  const old={o:process.env.LAUNCHER_OBRIGATORIO,k:process.env.LAUNCHER_CHAVE};
  Object.assign(process.env,env);
  return Promise.resolve(fn()).finally(()=>{
    if(old.o===undefined)delete process.env.LAUNCHER_OBRIGATORIO;else process.env.LAUNCHER_OBRIGATORIO=old.o;
    if(old.k===undefined)delete process.env.LAUNCHER_CHAVE;else process.env.LAUNCHER_CHAVE=old.k;
  });
}

test("launcher: desligado não muda nada",()=>com({LAUNCHER_OBRIGATORIO:"off",LAUNCHER_CHAVE:KEY},async()=>{
  const {done}=await run(req("/otimizador/baixar/arquivo",{"sec-fetch-mode":"navigate"}));
  assert.equal(done,false);
}));

test("launcher: ligado sem chave longa fica desligado",()=>com({LAUNCHER_OBRIGATORIO:"on",LAUNCHER_CHAVE:"curta"},async()=>{
  assert.equal(gate._test.ligado(),false);
}));

test("launcher: navegador cai na página do launcher, em todos os instaladores",()=>com({LAUNCHER_OBRIGATORIO:"on",LAUNCHER_CHAVE:KEY},async()=>{
  for(const p of gate.INSTALADORES){
    const {done,res}=await run(req(p,{"sec-fetch-mode":"navigate","sec-fetch-site":"same-origin"}));
    assert.equal(done,true,p);
    assert.equal(res.status,403,p);
    assert.match(res.body,/feito só pelo launcher/);
  }
}));

test("launcher: pedido assinado passa (uma vez só) e segue para a rota de sempre",()=>com({LAUNCHER_OBRIGATORIO:"on",LAUNCHER_CHAVE:KEY},async()=>{
  const p="/hidra-core/baixar";
  const h={"x-blackhole-launcher":cab(p)};
  assert.equal((await run(req(p,h))).done,false);
  const again=await run(req(p,h));
  assert.equal(again.done,true);
  assert.equal(again.res.status,403);
}));

test("launcher: navegador copiando o cabeçalho continua barrado",()=>com({LAUNCHER_OBRIGATORIO:"on",LAUNCHER_CHAVE:KEY},async()=>{
  const p="/otimizador/baixar/arquivo";
  const {done}=await run(req(p,{"x-blackhole-launcher":cab(p),"sec-fetch-mode":"cors"}));
  assert.equal(done,true);
}));

test("launcher: assinatura errada, de outra rota, velha ou com outra chave é barrada",()=>com({LAUNCHER_OBRIGATORIO:"on",LAUNCHER_CHAVE:KEY},async()=>{
  const p="/otimizador/baixar/arquivo";
  for(const h of [cab("/hidra-core/baixar"),cab(p,{ts:Math.floor(Date.now()/1000)-3600}),cab(p,{key:"z".repeat(40)}),"v1.1.2.3","lixo"]){
    const {done}=await run(req(p,{"x-blackhole-launcher":h}));
    assert.equal(done,true,h);
  }
}));

test("launcher: HEAD e rotas de atualização não passam pela trava",()=>com({LAUNCHER_OBRIGATORIO:"on",LAUNCHER_CHAVE:KEY},async()=>{
  assert.equal((await run(req("/otimizador/baixar/arquivo",{},"HEAD"))).done,false);
  assert.equal((await run(req("/api/hermes/atualizacao/baixar",{}))).done,false);
  assert.equal((await run(req("/otimizador",{"sec-fetch-mode":"navigate"}))).done,false);
}));

test("launcher: /launcher abre para todos e /launcher/baixar avisa quando não há instalador",()=>com({LAUNCHER_OBRIGATORIO:"off"},async()=>{
  const page=await run(req("/launcher"));
  assert.equal(page.res.status,200);
  assert.match(page.res.body,/Sua central de competição/);
  const old=process.env.DB_PATH;process.env.DB_PATH=require("node:path").join(require("node:os").tmpdir(),"nao-existe-"+Date.now(),"x.sqlite");
  const s=await run(req("/launcher/baixar"));
  if(old===undefined)delete process.env.DB_PATH;else process.env.DB_PATH=old;
  assert.equal(s.res.status,503);
}));

test("launcher: /launcher/baixar junta os pedaços em ordem",()=>com({LAUNCHER_OBRIGATORIO:"off"},async()=>{
  const fs=require("node:fs"),path=require("node:path"),os=require("node:os");
  const base=fs.mkdtempSync(path.join(os.tmpdir(),"lg-")),dir=path.join(base,"launcher");fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir,"BLACK-HOLE-Setup.exe.001"),"abc");fs.writeFileSync(path.join(dir,"BLACK-HOLE-Setup.exe.002"),"de");
  fs.writeFileSync(path.join(dir,"BLACK-HOLE-Setup.json"),JSON.stringify({version:"1.0.0",size:5,parts:["BLACK-HOLE-Setup.exe.001","BLACK-HOLE-Setup.exe.002"]}));
  const old=process.env.DB_PATH;process.env.DB_PATH=path.join(base,"x.sqlite");
  const {PassThrough}=require("node:stream");
  const res=new PassThrough();let status=0,out="";res.writeHead=c=>{status=c;};res.on("data",c=>{out+=c;});
  await gate.handle({method:"GET",headers:{},url:"/launcher/baixar",socket:{remoteAddress:"1.2.3.4"}},res,new URL("https://x/launcher/baixar"));
  if(old===undefined)delete process.env.DB_PATH;else process.env.DB_PATH=old;
  assert.equal(status,200);assert.equal(out,"abcde");
}));

test("launcher: versoes.json mostra a versão e o sha do instalador do launcher",()=>com({LAUNCHER_OBRIGATORIO:"off"},async()=>{
  const fs=require("node:fs"),path=require("node:path"),os=require("node:os");
  const base=fs.mkdtempSync(path.join(os.tmpdir(),"lv-")),dir=path.join(base,"launcher");fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir,"BLACK-HOLE-Setup.exe.001"),"abc");
  fs.writeFileSync(path.join(dir,"BLACK-HOLE-Setup.json"),JSON.stringify({version:"1.0.1",size:3,sha256:"a".repeat(64),sig:"A".repeat(86)+"==",parts:["BLACK-HOLE-Setup.exe.001"]}));
  const old=process.env.DB_PATH;process.env.DB_PATH=path.join(base,"x.sqlite");
  const {res}=await run(req("/launcher/versoes.json"));
  if(old===undefined)delete process.env.DB_PATH;else process.env.DB_PATH=old;
  const v=JSON.parse(res.body);
  assert.equal(v.launcher.version,"1.0.1");assert.equal(v.launcher.sha256,"a".repeat(64));assert.equal(v.launcher.sig,"A".repeat(86)+"==");
  assert.equal(typeof v.apps,"object");
}));

test("launcher: recusa diz o motivo (relógio, assinatura) e aceita relógio até 15 min fora",()=>com({LAUNCHER_OBRIGATORIO:"on",LAUNCHER_CHAVE:KEY},async()=>{
  const p="/otimizador/baixar/arquivo";
  const now=Math.floor(Date.now()/1000);
  assert.equal(gate._test.doLauncher(req(p,{"x-blackhole-launcher":cab(p,{ts:now-600})}),p),true,"10 min atrasado passa");
  const old=req(p,{"x-blackhole-launcher":cab(p,{ts:now-3600})});
  const res=fakeRes();const heads={};res.writeHead=(c,h)=>{res.status=c;Object.assign(heads,h);};
  const warn=console.warn;console.warn=()=>{};
  await gate.handle(old,res,new URL("https://x"+p));
  console.warn=warn;
  assert.equal(res.status,403);assert.equal(heads["X-BlackHole-Motivo"],"relogio");
}));

test("só no launcher: /criar e /launcher/guilda pelo navegador caem na página do launcher",()=>com({LAUNCHER_OBRIGATORIO:"on",LAUNCHER_CHAVE:KEY},async()=>{
  for(const p of ["/criar","/criar/meu/5","/launcher/guilda","/launcher/sala"]){
    const {done,res}=await run(req(p,{"sec-fetch-mode":"navigate","sec-fetch-site":"none"}));
    assert.equal(done,true,p);assert.equal(res.status,403,p);
    assert.match(res.body,/abre só dentro do launcher/,p);
  }
  // POST direto (sem o launcher) também é barrado.
  const {done}=await run(req("/criar",{"sec-fetch-mode":"navigate"},"POST"));
  assert.equal(done,true);
}));

test("só no launcher: assinatura do launcher passa mesmo com Sec-Fetch e deixa o cookie bh_app",()=>com({LAUNCHER_OBRIGATORIO:"on",LAUNCHER_CHAVE:KEY},async()=>{
  const set=[];const res=fakeRes();res.setHeader=(k,v)=>set.push([k,v]);
  const r=req("/criar",{"sec-fetch-mode":"navigate","x-blackhole-launcher":cab("/criar")});
  assert.equal(await gate.handle(r,res,new URL("https://x/criar")),false);
  const ck=set.find(([k])=>k==="Set-Cookie");assert.ok(ck);assert.match(String(ck[1]),/^bh_app=/);
  // Com o cookie, o redirecionamento e o envio do formulário seguem (sem cabeçalho).
  const val=String(ck[1]).split(";")[0].slice("bh_app=".length);
  const {done}=await run(req("/criar/meu/7",{"sec-fetch-mode":"navigate",cookie:"bh_app="+val}));
  assert.equal(done,false);
  const post=await run(req("/criar",{"sec-fetch-mode":"navigate",cookie:"bh_app="+val},"POST"));
  assert.equal(post.done,false);
}));

test("só no launcher: assinatura de outra página, repetida ou cookie forjado não passam",()=>com({LAUNCHER_OBRIGATORIO:"on",LAUNCHER_CHAVE:KEY},async()=>{
  assert.equal((await run(req("/criar",{"x-blackhole-launcher":cab("/hidra-core/baixar")}))).done,true);
  const h=cab("/criar");
  assert.equal((await run(req("/criar",{"x-blackhole-launcher":h}))).done,false);
  assert.equal((await run(req("/criar",{"x-blackhole-launcher":h}))).done,true);
  const ts=Math.floor(Date.now()/1000);
  assert.equal((await run(req("/criar",{cookie:"bh_app="+ts+"."+"A".repeat(43)}))).done,true);
  const velho=gate._test.marcaApp(Date.now()-31*86400*1000);
  assert.equal(gate._test.marcaValida(velho),false);
}));

test("só no launcher: com a trava desligada, /criar abre normal",()=>com({LAUNCHER_OBRIGATORIO:"off",LAUNCHER_CHAVE:KEY},async()=>{
  assert.equal((await run(req("/criar",{"sec-fetch-mode":"navigate"}))).done,false);
}));

test("botão de fila do Discord: Windows tenta o app; celular e launcher vão direto ao site",async()=>{
  const win={"user-agent":"Mozilla/5.0 (Windows NT 10.0; Win64; x64)"},a=await run(req(gate.FILA,win));
  assert.equal(a.res.status,200);assert.match(a.res.body,/data-abrir="blackhole-launcher:\/\/fila"/);assert.match(a.res.body,/data-site="\/jogo\/el-rush\/valendo"/);
  assert.equal((await run(req(gate.FILA,{"user-agent":"Mozilla/5.0 (Linux; Android 15)"}))).res.status,302);
  assert.equal((await run(req(gate.FILA,win,"POST"))).res.status,405);
});
