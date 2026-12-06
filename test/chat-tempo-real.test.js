"use strict";
// Servidor de tempo real do chat (chat-server/) + ponte do site (src/realtime.js), 2026-12-01.
const test=require("node:test");
const assert=require("node:assert/strict");
const http=require("node:http");
const {once}=require("node:events");

const SECRET="s".repeat(16)+"-segredo-de-teste-com-tamanho-ok";
process.env.CHAT_SECRET=SECRET;
process.env.ALLOWED_ORIGIN="https://blackholecup.com.br";
process.env.PORT="0";
const chat=require("../chat-server/server.js");
let base;
test.before(async()=>{if(!chat.server.listening)await once(chat.server,"listening");base="http://127.0.0.1:"+chat.server.address().port;process.env.CHAT_URL="https://chat.exemplo.test";});
test.after(()=>chat.server.close());
const realtime=require("../src/realtime");

/** Abre o stream e devolve {events, close}. */
function open(token){
  return new Promise((resolve,reject)=>{
    const req=http.get(base+"/stream?t="+encodeURIComponent(token),{headers:{Origin:"https://blackholecup.com.br"}},res=>{
      const events=[];let buf="";
      res.setEncoding("utf8");
      res.on("data",c=>{buf+=c;let i;while((i=buf.indexOf("\n\n"))>=0){const block=buf.slice(0,i);buf=buf.slice(i+2);
        const ev=/^event: (.+)$/m.exec(block),data=/^data: (.+)$/m.exec(block);if(ev)events.push({event:ev[1],data:data?JSON.parse(data[1]):null});}});
      resolve({status:res.statusCode,headers:res.headers,events,close:()=>req.destroy()});
    });
    req.on("error",reject);
  });
}
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function post(body,{stamp=String(Date.now()),secret=SECRET}={}){
  const raw=JSON.stringify(body);
  const hmac=data=>require("node:crypto").createHmac("sha256",secret).update(data).digest("base64url");
  // X-BH-Pre (2026-12-06): pré-autorização do site, conferida antes de o chat ocupar vaga e ler o corpo.
  const r=await fetch(base+"/publish",{method:"POST",headers:{"Content-Type":"application/json","X-BH-Time":stamp,
    "X-BH-Pre":hmac("pre."+stamp),"X-BH-Sign":hmac(stamp+"."+raw)},body:raw});
  return {status:r.status,body:await r.json().catch(()=>null)};
}

test("senha do site abre a conexão e o aviso assinado chega só para quem é",async()=>{
  const a="64000000000000001",b="64000000000000002";
  const ta=realtime.token(a),tb=realtime.token(b);
  assert.ok(ta&&ta.token&&ta.url==="https://chat.exemplo.test");
  const sa=await open(ta.token),sb=await open(tb.token);
  assert.equal(sa.status,200);assert.match(sa.headers["content-type"],/text\/event-stream/);
  assert.equal(sa.headers["access-control-allow-origin"],"https://blackholecup.com.br");
  await wait(50);
  const r=await post({users:[a],event:{type:"chat",game:"valorant"}});
  assert.equal(r.status,200);assert.equal(r.body.delivered,1);
  await wait(50);
  assert.ok(sa.events.some(e=>e.event==="aviso"&&e.data.type==="chat"&&e.data.game==="valorant"));
  assert.ok(!sb.events.some(e=>e.event==="aviso"),"b não recebe aviso de a");
  sa.close();sb.close();
});

test("senha falsa ou vencida não conecta; aviso sem assinatura certa é recusado",async()=>{
  const bad=await open("eyJ1IjoiMSJ9.assinatura-falsa");assert.equal(bad.status,401);bad.close();
  const old=realtime.token("64000000000000003",Date.now()-10*60*1000);
  const expired=await open(old.token);assert.equal(expired.status,401);expired.close();
  assert.equal((await post({users:["64000000000000003"],event:{type:"chat"}},{secret:"outra-chave-qualquer-com-mais-de-32-caracteres"})).status,401);
  assert.equal((await post({users:["64000000000000003"],event:{type:"chat"}},{stamp:String(Date.now()-5*60*1000)})).status,401,"aviso velho (repetição) recusado");
  assert.equal((await post({users:["64000000000000003"],event:{type:"<script>"}})).status,400);
});

test("ponte do site: desligada sem configuração; CSP libera só a origem do chat",()=>{
  const saved=process.env.CHAT_URL;
  delete process.env.CHAT_URL;
  assert.equal(realtime.enabled(),false);assert.equal(realtime.token("64000000000000004"),null);
  process.env.CHAT_URL="http://inseguro.test";
  assert.equal(realtime.enabled(),false,"só https");
  process.env.CHAT_URL=saved;
  assert.equal(realtime.origin(),"https://chat.exemplo.test");
});
