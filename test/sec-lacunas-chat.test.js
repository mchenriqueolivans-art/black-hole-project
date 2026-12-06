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
const sign=(data,secret=SECRET)=>crypto.createHmac("sha256",secret).update(data).digest("base64url");
/** Pré-autorização do site (R3): X-BH-Pre = HMAC de "pre."+hora, conferida antes de ocupar vaga. */
const preHeaders=(stamp=String(Date.now()))=>({"X-BH-Time":stamp,"X-BH-Pre":sign("pre."+stamp)});
const headerLines=h=>Object.entries(h).map(([k,v])=>`${k}: ${v}\r\n`).join("");

/** POST cru: manda só o cabeçalho e `partial` bytes do corpo, e anota a resposta e o fechamento.
 *  pre=true manda a pré-autorização certa (como o site); headers acrescenta/troca cabeçalhos. */
function rawPost({contentLength,partial="",pre=true,headers={}}){
  const sock=net.connect(port,"127.0.0.1");
  const state={data:"",closed:false,closedAt:0,sock};
  sock.setEncoding("utf8");
  sock.on("data",c=>{state.data+=c;});
  sock.on("error",()=>{});
  sock.on("close",()=>{state.closed=true;state.closedAt=Date.now();});
  const extra=headerLines({...(pre?preHeaders():{}),...headers});
  sock.write(`POST /publish HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\n${extra}Content-Length: ${contentLength}\r\n\r\n${partial}`);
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
  const r=await fetch(`http://127.0.0.1:${port}/publish`,{method:"POST",
    headers:{"Content-Type":"application/json",...preHeaders(stamp),"X-BH-Sign":sign(stamp+"."+raw)},body:raw});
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
  assert.equal(DEFAULTS.limits.bodyMs,2000,"R3: prazo do corpo de 2 s (o site manda tudo de uma vez)");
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
    assert.equal(chat.busy(),0,"a vaga do aviso que caiu por prazo voltou");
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
  // Com a pré-autorização certa, a assinatura de "hora.corpo" continua sendo conferida depois.
  const r2=await fetch(`http://127.0.0.1:${port}/publish`,{method:"POST",headers:{...preHeaders(stamp),"X-BH-Sign":"errada"},body:raw});
  assert.equal(r2.status,401);
  const r3=await fetch(`http://127.0.0.1:${port}/publish`,{method:"POST",headers:{...preHeaders(stamp),"X-BH-Sign":sign(stamp+"."+raw+" ")},body:raw});
  assert.equal(r3.status,401,"assinatura de outro corpo");
  // Corpo em pedaços (chunked) acima de 64 KB: recusado sem guardar tudo.
  const big=await new Promise(resolve=>{
    const req=http.request({host:"127.0.0.1",port,method:"POST",path:"/publish",headers:{"Transfer-Encoding":"chunked",...preHeaders()}},res=>{res.resume();resolve(res.statusCode);});
    req.on("error",()=>resolve("cortado"));
    req.write("x".repeat(40*1024));req.end("x".repeat(40*1024));
  });
  assert.ok(big===413||big==="cortado","corpo grande recusado: "+big);
});

// R3 (revisão): a vaga do teto de 32 era ocupada ANTES de conferir qualquer credencial; 32 conexões lentas
// sem senha negavam todos os avisos do site. Agora o site manda X-BH-Pre e o chat confere antes da vaga.
test("40 POST lentos sem a pré-autorização levam 401 na hora e não impedem o aviso assinado do site",async()=>{
  chat.limits.bodyMs=60000; // teto de produção (32); prazo longo para o POST lento ficar preso se pegasse vaga
  const slow=[];
  try{
    for(let i=0;i<40;i++)slow.push(rawPost({contentLength:100,partial:"{",pre:false}));
    await wait(200);
    const r=await signedPost({users:["64000000000000014"],event:{type:"chat"}});
    assert.equal(r.status,200,"o aviso assinado passa mesmo com 40 conexões lentas sem senha");
    assert.ok(await until(()=>slow.every(p=>p.closed),3000),"as 40 foram fechadas sem esperar o corpo");
    for(const p of slow)assert.match(p.data,/^HTTP\/1\.1 401/);
    assert.equal(chat.busy(),0,"nenhuma vaga ocupada por quem não tem a pré-autorização");
  }finally{for(const p of slow)p.sock.destroy();restore();}
});

test("pré-autorização inválida (errada, sem 'pre.', outra chave, hora velha ou sem hora) é recusada sem ocupar vaga",async()=>{
  chat.limits.bodyMs=60000;chat.limits.maxPublish=1;
  const stamp=String(Date.now()),other="o".repeat(40);
  const cases={
    errada:{"X-BH-Time":stamp,"X-BH-Pre":"errada"},
    semPrefixo:{"X-BH-Time":stamp,"X-BH-Pre":sign(stamp)},
    outraChave:{"X-BH-Time":stamp,"X-BH-Pre":sign("pre."+stamp,other)},
    horaVelha:preHeaders(String(Date.now()-61000)),
    horaFutura:preHeaders(String(Date.now()+61000)),
    semHora:{"X-BH-Pre":sign("pre."+stamp)},
    semPre:{"X-BH-Time":stamp},
  };
  const open={};
  try{
    for(const [k,h] of Object.entries(cases))open[k]=rawPost({contentLength:100,partial:"{",pre:false,headers:h});
    for(const [k,p] of Object.entries(open)){
      assert.ok(await until(()=>p.closed,1500),k+": fechado sem esperar o corpo");
      assert.match(p.data,/^HTTP\/1\.1 401/,k);
    }
    assert.equal(chat.busy(),0,"nenhuma vaga ocupada");
    assert.equal((await signedPost({users:["64000000000000015"],event:{type:"chat"}})).status,200,"a única vaga seguiu livre");
  }finally{for(const p of Object.values(open))p.sock.destroy();restore();}
});

test("aviso normal do site (src/realtime.js) leva a pré-autorização e chega no stream",async()=>{
  const user="64000000000000016";
  const s=await openStream(realtime.token(user).token);
  const realFetch=globalThis.fetch;
  let sent=null;
  // O site só fala com https; aqui o endereço de teste é trocado pela porta local do chat.
  globalThis.fetch=(url,opts)=>(sent=realFetch(String(url).replace("https://chat.exemplo.test",`http://127.0.0.1:${port}`),opts));
  try{
    realtime.publish([user],{type:"chat",game:"valorant"});
    assert.ok(sent,"o site mandou o aviso");
    const r=await sent;
    assert.equal(r.status,200);
    assert.equal((await r.json()).delivered,1);
    await wait(80);
    assert.ok(s.events.includes("aviso"));
  }finally{globalThis.fetch=realFetch;s.close();}
});

// R3 (revisão): a vaga só voltava no "close" da resposta. Com HTTP pipelining a resposta fica na fila atrás
// de um stream SSE que nunca termina, e uma conexão só segurava as vagas para sempre.
test("pipelining atrás de um stream: a vaga volta quando o corpo termina de chegar, e uma vez só",async()=>{
  // Limites de produção (teto 32). Uma conexão: GET /stream + 40 POST /publish completos com pré-autorização.
  const sock=net.connect(port,"127.0.0.1");
  sock.on("error",()=>{});sock.on("data",()=>{});
  try{
    let req=`GET /stream?t=${encodeURIComponent(realtime.token("64000000000000017").token)} HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n`;
    for(let i=0;i<40;i++)req+=`POST /publish HTTP/1.1\r\nHost: 127.0.0.1\r\n${headerLines(preHeaders())}Content-Length: 2\r\n\r\n{}`;
    sock.write(req);
    await wait(300);
    assert.equal(chat.busy(),0,"nenhuma vaga presa pelas respostas na fila");
    assert.equal((await signedPost({users:["64000000000000018"],event:{type:"chat"}})).status,200,"o aviso do site passa");
    sock.destroy();
    await wait(200);
    assert.equal(chat.busy(),0,"fechar a conexão não devolve a vaga de novo (contador não fica negativo)");
  }finally{sock.destroy();restore();}
});

test("vaga volta uma vez só também quando o cliente cai no meio do corpo",async()=>{
  chat.limits.bodyMs=60000;
  const p=rawPost({contentLength:100,partial:"{"});
  try{
    assert.ok(await until(()=>chat.busy()===1,1500),"o POST com pré-autorização ocupa a vaga enquanto o corpo chega");
    p.sock.destroy();
    assert.ok(await until(()=>chat.busy()===0,1500),"a vaga voltou quando o pedido fechou");
    await wait(150);
    assert.equal(chat.busy(),0);
    for(let i=0;i<3;i++)assert.equal((await signedPost({users:["64000000000000019"],event:{type:"chat"}})).status,200);
    assert.equal(chat.busy(),0,"avisos normais devolvem a vaga uma vez só");
  }finally{p.sock.destroy();restore();}
});
