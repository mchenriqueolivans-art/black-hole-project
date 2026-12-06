"use strict";
/*
 * Ponte do site com o servidor de tempo real do chat (dono, 2026-12-01).
 *
 * O servidor do chat (pasta chat-server/, outro app da Square Cloud) só repassa AVISOS curtos
 * ("chegou algo na conversa X"); as mensagens continuam guardadas e protegidas aqui no site.
 *  - token(userId): senha temporária (2 min) para o navegador abrir a conexão lá;
 *  - publish(users,event): avisa essas pessoas. Fogo-e-esquece: se o servidor do chat estiver
 *    fora, nada quebra — o navegador volta a consultar o site de tempos em tempos.
 * Desligado enquanto CHAT_URL e CHAT_SECRET não estiverem configurados.
 */
const crypto=require("node:crypto");

const TOKEN_MS=2*60*1000;
const cfg=()=>({url:String(process.env.CHAT_URL||"").replace(/\/+$/,""),secret:String(process.env.CHAT_SECRET||"")});
function enabled(){const c=cfg();return /^https:\/\/[a-z0-9.-]+$/i.test(c.url)&&c.secret.length>=32;}
const sign=(secret,data)=>crypto.createHmac("sha256",secret).update(data).digest("base64url");

function token(userId,now=Date.now()){
  if(!enabled())return null;
  const {secret,url}=cfg();
  const body=Buffer.from(JSON.stringify({u:String(userId),exp:now+TOKEN_MS})).toString("base64url");
  return {url,token:body+"."+sign(secret,body),expiresAt:now+TOKEN_MS};
}

/** Avisa as pessoas (ids do Discord). event: {type, ...dados curtos, sem texto de mensagem}. */
function publish(users,event){
  if(!enabled())return;
  const list=[...new Set((users||[]).map(String))].filter(u=>/^\d{16,22}$/.test(u));
  if(!list.length)return;
  const {url,secret}=cfg();
  const body=JSON.stringify({users:list,event});
  const stamp=String(Date.now());
  // X-BH-Pre: pré-autorização barata que o chat confere só pelos cabeçalhos, antes de ocupar vaga e ler o corpo.
  // X-BH-Sign: a assinatura de sempre sobre "hora.corpo". O chat antigo ignora o X-BH-Pre (o site sobe primeiro).
  fetch(url+"/publish",{method:"POST",headers:{"Content-Type":"application/json","X-BH-Time":stamp,
    "X-BH-Pre":sign(secret,"pre."+stamp),"X-BH-Sign":sign(secret,stamp+"."+body)},
    body,signal:AbortSignal.timeout(3000)}).catch(()=>{/* chat fora do ar: o navegador volta a consultar */});
}
/** Origem do servidor do chat, para a CSP (connect-src). */
function origin(){if(!enabled())return "";try{return new URL(cfg().url).origin;}catch{return "";}}

module.exports={enabled,token,publish,origin,TOKEN_MS};
