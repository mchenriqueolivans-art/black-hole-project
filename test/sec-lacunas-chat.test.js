"use strict";
// Auditoria 2026-12-06 (B1): o servidor do chat (chat-server/server.js) não pode segurar POST lento para
// sempre. Sobe o server.js de verdade numa porta livre, com CHAT_SECRET de teste.
const test=require("node:test");
const assert=require("node:assert/strict");
const http=require("node:http");
const net=require("node:net");
const crypto=require("node:crypto");
const {once}=require("node:events");

const SECRET="t".repeat(16)+"-segredo-de-teste-das-lacunas-ok";
process.env.CHAT_SECRET=SECRET;
process.env.ALLOWED_ORIGIN="https://blackholecup.com.br";
process.env.PORT="0";
process.env.CHAT_URL="https://chat.exemplo.test";
const chat=require("../chat-server/server.js");
const realtime=require("../src/realtime");
const DEFAULTS={requestTimeout:chat.server.requestTimeout,headersTimeout:chat.server.headersTimeout,limits:{...(chat.limits||{})}};
let port;
test.before(async()=>{if(!chat.server.listening)await once(chat.server,"listening");port=chat.server.address().port;});
test.after(()=>{chat.server.closeAllConnections?.();chat.server.close();});
const wait=ms=>new Promise(r=>setTimeout(r,ms));

/** POST cru: manda só o cabeçalho e `partial` bytes do corpo, e anota a resposta e o fechamento. */
function rawPost({contentLength,partial=""}){
  const sock=net.connect(port,"127.0.0.1");
  const state={data:"",closed:false,closedAt:0,sock};
  sock.setEncoding("utf8");
  sock.on("data",c=>{state.data+=c;});
  sock.on("error",()=>{});
  sock.on("close",()=>{state.closed=true;state.closedAt=Date.now();});
  sock.write(`POST /publish HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\nContent-Length: ${contentLength}\r\n\r\n${partial}`);
  return state;
}
async function until(fn,ms){const end=Date.now()+ms;while(Date.now()<end){if(fn())return true;await wait(20);}return fn();}
function openStream(token){
  return new Promise((resolve,reject)=>{
    const req=http.get(`http://127.0.0.1:${port}/stream?t=${encodeURIComponent(token)}`,res=>{
      const s={status:res.statusCode,pings:[],events:[],closed:false,close:()=>req.destroy()};
      let buf="";res.setEncoding("utf8");
      res.on("data",c=>{buf+=c;let i;while((i=buf.indexOf("\n\n"))>=0){const block=buf.slice(0,i);buf=buf.slice(i+2);
        if(block===": ping")s.pings.push(Date.now());const ev=/^event: (.+)$/m.exec(block);if(ev)s.events.push(ev[1]);}});
      res.on("close",()=>{s.closed=true;});
      resolve(s);
    });
    req.on("error",reject);
  });
}
async function signedPost(body){
  const raw=JSON.stringify(body),stamp=String(Date.now());
  const sig=crypto.createHmac("sha256",SECRET).update(stamp+"."+raw).digest("base64url");
  const r=await fetch(`http://127.0.0.1:${port}/publish`,{method:"POST",headers:{"Content-Type":"application/json","X-BH-Time":stamp,"X-BH-Sign":sig},body:raw});
  return {status:r.status,body:await r.json().catch(()=>null)};
}
function restore(){
  chat.server.requestTimeout=DEFAULTS.requestTimeout;chat.server.headersTimeout=DEFAULTS.headersTimeout;
  if(chat.limits)Object.assign(chat.limits,DEFAULTS.limits);
}

test("requestTimeout de 15 s e headersTimeout coerente (não fica mais em 0 = nunca fecha)",()=>{
  assert.equal(DEFAULTS.requestTimeout,15000);
  assert.ok(DEFAULTS.headersTimeout>0&&DEFAULTS.headersTimeout<=DEFAULTS.requestTimeout,"headersTimeout entre 1 e o requestTimeout");
  assert.ok(chat.limits&&chat.limits.bodyMs>0&&chat.limits.bodyMs<=DEFAULTS.requestTimeout,"prazo curto para o corpo do /publish");
  assert.ok(chat.limits.maxPublish>0,"teto de /publish simultâneos");
});

test("/publish com Content-Length acima de 64 KB é recusado na hora, sem esperar o corpo",async()=>{
  const p=rawPost({contentLength:64*1024+1});
  assert.ok(await until(()=>/^HTTP\/1\.1 413/.test(p.data),1500),"413 logo de cara: "+JSON.stringify(p.data.slice(0,40)));
  assert.ok(await until(()=>p.closed,1500),"conexão fechada depois da recusa");
});

test("corpo do /publish que não termina cai pelo prazo do corpo (408) e a conexão é fechada",async()=>{
  chat.limits.bodyMs=300;
  try{
    const p=rawPost({contentLength:100,partial:'{"users":['});
    assert.ok(await until(()=>p.closed,2500),"POST lento fechado pelo servidor");
    assert.match(p.data,/^HTTP\/1\.1 408/);
  }finally{restore();}
});

test("stream SSE aberto por mais tempo que o requestTimeout continua recebendo ping; POST lento cai",async()=>{
  // Valores pequenos só no teste; o mecanismo é o mesmo dos 15 s de produção.
  chat.server.requestTimeout=700;chat.server.headersTimeout=500;
  chat.limits.pingMs=150;chat.limits.bodyMs=60000;
  let s,p;
  try{
    s=await openStream(realtime.token("64000000000000011").token);
    assert.equal(s.status,200);
    const t0=Date.now();
    p=rawPost({contentLength:100,partial:'{"users":['});
    assert.ok(await until(()=>p.closed,3500),"o requestTimeout fecha o POST que nunca termina");
    await wait(400);
    assert.equal(s.closed,false,"o SSE continua aberto");
    assert.ok(s.pings.some(at=>at-t0>chat.server.requestTimeout+200),"ping chegou depois de passado o requestTimeout");
    const r=await signedPost({users:["64000000000000011"],event:{type:"chat"}});
    assert.equal(r.status,200);assert.equal(r.body.delivered,1);
    await wait(80);
    assert.ok(s.events.includes("aviso"),"o aviso assinado ainda chega pelo mesmo stream");
  }finally{s?.close();p?.sock.destroy();restore();}
});

test("teto de /publish simultâneos: o excedente recebe 503 e a vaga volta quando um termina",async()=>{
  chat.limits.maxPublish=2;chat.limits.bodyMs=60000;
  const slow=[];
  try{
    slow.push(rawPost({contentLength:100,partial:"{"}),rawPost({contentLength:100,partial:"{"}));
    await wait(150);
    const extra=rawPost({contentLength:100,partial:"{"});
    assert.ok(await until(()=>/^HTTP\/1\.1 503/.test(extra.data),1500),"terceiro /publish recusado: "+JSON.stringify(extra.data.slice(0,40)));
    extra.sock.destroy();
    for(const p of slow)p.sock.destroy();
    await wait(150);
    const r=await signedPost({users:["64000000000000012"],event:{type:"chat"}});
    assert.equal(r.status,200,"com as vagas livres o aviso assinado volta a passar");
    // Aviso que termina normal também devolve a vaga (senão o teto travaria depois de 2 avisos).
    for(let i=0;i<5;i++)assert.equal((await signedPost({users:["64000000000000012"],event:{type:"chat"}})).status,200);
  }finally{for(const p of slow)p.sock.destroy();restore();}
});

test("protocolo igual: aviso sem assinatura certa segue 401 e corpo grande sem Content-Length segue cortado",async()=>{
  const stamp=String(Date.now()),raw=JSON.stringify({users:["64000000000000013"],event:{type:"chat"}});
  const r=await fetch(`http://127.0.0.1:${port}/publish`,{method:"POST",headers:{"X-BH-Time":stamp,"X-BH-Sign":"errada"},body:raw});
  assert.equal(r.status,401);
  // Corpo em pedaços (chunked) acima de 64 KB: recusado sem guardar tudo.
  const big=await new Promise(resolve=>{
    const req=http.request({host:"127.0.0.1",port,method:"POST",path:"/publish",headers:{"Transfer-Encoding":"chunked"}},res=>{res.resume();resolve(res.statusCode);});
    req.on("error",()=>resolve("cortado"));
    req.write("x".repeat(40*1024));req.end("x".repeat(40*1024));
  });
  assert.ok(big===413||big==="cortado","corpo grande recusado: "+big);
});
