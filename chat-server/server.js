"use strict";
/*
 * BLACK HOLE · servidor de tempo real do chat (dono, 2026-12-01).
 *
 * Roda separado do site, como outro app da Square Cloud, para o chat não pesar no site.
 * Ele NÃO guarda mensagens nem vê o texto delas: só mantém uma conexão aberta (SSE) com
 * cada pessoa e repassa avisos curtos ("chegou mensagem na conversa X") que o site manda.
 * Ao receber o aviso, o navegador busca a mensagem no próprio site, que continua sendo
 * quem guarda, protege e mostra o chat.
 *
 *  GET  /stream?t=<senha temporária>  -> conexão do navegador (text/event-stream)
 *  POST /publish                      -> aviso do site (assinado com CHAT_SECRET)
 *  GET  /saude                        -> conferência simples (sem dados)
 *
 * Variáveis: CHAT_SECRET (obrigatória, a mesma do site), ALLOWED_ORIGIN (ex.:
 * https://blackholecup.com.br), PORT (a Square Cloud usa 80).
 * Sem dependências: só módulos do Node.
 */
const http=require("node:http");
const crypto=require("node:crypto");

const SECRET=String(process.env.CHAT_SECRET||"");
const ORIGINS=String(process.env.ALLOWED_ORIGIN||"https://blackholecup.com.br").split(",").map(s=>s.trim()).filter(Boolean);
const PORT=Number(process.env.PORT||80);
const MAX_PER_USER=6;            // abas abertas por pessoa
const MAX_TOTAL=5000;            // conexões no total
const PING_MS=25000;             // comentário vazio para a conexão não ser cortada por inatividade
const MAX_BODY=64*1024;
// Auditoria 2026-12-06: POST lento não pode ficar preso para sempre (milhares deles levavam o app aos 512 MB).
// Os testes trocam estes valores em tempo de execução; em produção ficam os padrões.
const limits={
  pingMs:PING_MS,
  bodyMs:2000,                   // prazo para o corpo do /publish chegar inteiro (o site manda tudo de uma vez e desiste em 3 s)
  maxPublish:32,                 // /publish ao mesmo tempo (só quem passou na pré-autorização); o excedente recebe 503
};
let publishing=0;
const STAMP_MS=60000;            // hora do site com mais de 60 s de diferença é recusada (contra repetição)

if(SECRET.length<32){console.error("[CHAT] CHAT_SECRET ausente ou curta demais (mínimo 32 caracteres). Encerrando.");process.exit(1);}

const sign=data=>crypto.createHmac("sha256",SECRET).update(data).digest("base64url");
function safeEqual(a,b){const x=Buffer.from(String(a)),y=Buffer.from(String(b));return x.length===y.length&&crypto.timingSafeEqual(x,y);}
const freshStamp=(stamp,now=Date.now())=>/^\d{10,14}$/.test(stamp)&&Math.abs(now-Number(stamp))<=STAMP_MS;

/**
 * Pré-autorização do /publish (revisão de 2026-12-06): o site manda X-BH-Pre = HMAC("pre."+X-BH-Time).
 * Conferida só com os cabeçalhos, ANTES de ocupar vaga do teto e antes de ler o corpo: quem não tem a
 * CHAT_SECRET leva 401 na hora e não consegue mais lotar as 32 vagas com POST lento.
 * ORDEM DE PUBLICAÇÃO: o site sobe primeiro (o chat antigo ignora o cabeçalho a mais) e o chat depois;
 * na ordem contrária todo aviso do site leva 401 até o site novo subir.
 */
function preAuthorized(req){
  const stamp=String(req.headers["x-bh-time"]||"");
  return freshStamp(stamp)&&safeEqual(sign("pre."+stamp),String(req.headers["x-bh-pre"]||""));
}

/** Senha temporária do site: base64url(JSON {u,exp}) + "." + assinatura. */
function readToken(token,now=Date.now()){
  const [body,sig]=String(token||"").split(".");
  if(!body||!sig||!safeEqual(sign(body),sig))return null;
  let data;try{data=JSON.parse(Buffer.from(body,"base64url").toString("utf8"));}catch{return null;}
  if(!data||!/^\d{16,22}$/.test(String(data.u))||!Number.isFinite(data.exp)||data.exp<now)return null;
  return {user:String(data.u)};
}

const clients=new Map(); // userId -> Set(res)
let total=0;
function send(res,event,data){try{res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);}catch{/* conexão já caiu */}}
function drop(user,res){const set=clients.get(user);if(set&&set.delete(res)){total--;if(!set.size)clients.delete(user);}}

function cors(req,res){
  const origin=req.headers.origin;
  if(origin&&ORIGINS.includes(origin)){res.setHeader("Access-Control-Allow-Origin",origin);res.setHeader("Vary","Origin");}
}
function head(res,code,type="text/plain; charset=utf-8",extra={}){
  res.writeHead(code,{"Content-Type":type,"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer",...extra});
}

function stream(req,res,url){
  const who=readToken(url.searchParams.get("t"));
  if(!who){head(res,401);return res.end("Sessão inválida ou vencida.");}
  const set=clients.get(who.user)||new Set();
  if(set.size>=MAX_PER_USER||total>=MAX_TOTAL){head(res,429);return res.end("Muitas conexões.");}
  head(res,200,"text/event-stream; charset=utf-8",{"Connection":"keep-alive","X-Accel-Buffering":"no"});
  res.write("retry: 5000\n\n");
  set.add(res);clients.set(who.user,set);total++;
  send(res,"pronto",{ok:true});
  const ping=setInterval(()=>{try{res.write(": ping\n\n");}catch{}},limits.pingMs);
  const close=()=>{clearInterval(ping);drop(who.user,res);};
  req.on("close",close);res.on("error",close);
}

/** Recusa o /publish e fecha a conexão depois da resposta (não espera o resto do corpo). */
function refuse(res,code,text,extra={}){
  if(res.headersSent)return;
  head(res,code,undefined,{"Connection":"close",...extra});
  res.end(text);
}
function publish(req,res){
  if(!preAuthorized(req))return refuse(res,401,"Assinatura inválida.");
  const declared=req.headers["content-length"];
  if(declared!==undefined&&!(Number(declared)<=MAX_BODY))return refuse(res,413,"Aviso grande demais.");
  if(publishing>=limits.maxPublish)return refuse(res,503,"Muitos avisos ao mesmo tempo.",{"Retry-After":"1"});
  publishing++;
  // A vaga volta quando o corpo termina de chegar, o pedido fecha ou o prazo/tamanho o derruba (o que vier
  // primeiro), uma vez só. Não espera o "close" da resposta: com HTTP pipelining ela fica na fila atrás de
  // um stream SSE que nunca termina, e uma conexão só seguraria as vagas para sempre.
  let held=true;
  const release=()=>{if(!held)return;held=false;publishing--;clearTimeout(timer);};
  const timer=setTimeout(()=>{release();refuse(res,408,"Tempo esgotado.");},limits.bodyMs);
  req.once("close",release);
  res.once("close",release);
  const chunks=[];let size=0;
  req.on("data",c=>{if(res.headersSent)return;size+=c.length;if(size>MAX_BODY){release();return refuse(res,413,"Aviso grande demais.");}chunks.push(c);});
  req.on("end",()=>{
    release();
    if(res.headersSent)return;
    const raw=Buffer.concat(chunks).toString("utf8");
    const stamp=String(req.headers["x-bh-time"]||"");
    // Assinatura do site sobre "hora.corpo" (a mesma de antes); aviso com mais de 60 s é recusado (contra repetição).
    if(!freshStamp(stamp)||!safeEqual(sign(stamp+"."+raw),String(req.headers["x-bh-sign"]||""))){head(res,401);return res.end("Assinatura inválida.");}
    let msg;try{msg=JSON.parse(raw);}catch{head(res,400);return res.end("Corpo inválido.");}
    const users=Array.isArray(msg.users)?msg.users.map(String).filter(u=>/^\d{16,22}$/.test(u)).slice(0,500):[];
    const event=msg.event&&typeof msg.event==="object"?msg.event:null;
    if(!event||!/^[a-z_]{1,32}$/.test(String(event.type||""))){head(res,400);return res.end("Aviso inválido.");}
    let delivered=0;
    for(const u of new Set(users)){const set=clients.get(u);if(!set)continue;for(const r of set){send(r,"aviso",event);delivered++;}}
    head(res,200,"application/json");res.end(JSON.stringify({ok:true,delivered}));
  });
}

// connectionsCheckingInterval: de quanto em quanto tempo o Node confere os prazos abaixo (padrão 30 s).
const server=http.createServer({connectionsCheckingInterval:1000},(req,res)=>{
  let url;try{url=new URL(req.url,"http://local");}catch{head(res,400);return res.end();}
  cors(req,res);
  if(req.method==="GET"&&url.pathname==="/stream")return stream(req,res,url);
  if(req.method==="POST"&&url.pathname==="/publish")return publish(req,res);
  if(req.method==="GET"&&url.pathname==="/saude"){head(res,200,"application/json");return res.end(JSON.stringify({ok:true,conexoes:total}));}
  if(req.method==="OPTIONS"){head(res,204,"text/plain",{"Access-Control-Allow-Methods":"GET","Access-Control-Max-Age":"600"});return res.end();}
  head(res,404);res.end("Não encontrado.");
});
// O requestTimeout só conta até o pedido chegar inteiro: o GET /stream não tem corpo, então o SSE segue
// aberto (a Square corta em ~1 h; o navegador reconecta). Já um POST que nunca termina cai em 15 s.
server.headersTimeout=10000;
server.requestTimeout=15000;
server.keepAliveTimeout=65000;
server.listen(PORT,"0.0.0.0",()=>console.info("[CHAT] tempo real na porta",PORT));
module.exports={server,readToken,sign,clients,limits,busy:()=>publishing};
