"use strict";
// Utilitários de resposta HTTP compartilhados por todas as rotas.
// Qualquer resposta do site passa por headers(): os cabeçalhos de segurança
// ficam em um único lugar.
const pages=require("../web/views");
const JSON_TYPE="application/json; charset=utf-8";

// CSP única para todo o site. Fonte própria (font-src) e, para o buraco negro 3D
// da Fase 5, o Three.js cria workers/texturas via blob: — nada externo é liberado.
const CSP=["default-src 'none'","style-src 'self'","script-src 'self'","img-src 'self' https: data:",
  "media-src 'self'","font-src 'self'","worker-src 'self' blob:","connect-src 'self'","form-action 'self'","base-uri 'none'","frame-ancestors 'none'"].join("; ");
function headers(extra={}){
  return {"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","X-Frame-Options":"DENY",
    "Referrer-Policy":"no-referrer","Content-Security-Policy":CSP,
    // Em produção o site é HTTPS (Square Cloud): força HTTPS por 1 ano.
    "Strict-Transport-Security":"max-age=31536000; includeSubDomains",
    // Reduz a superfície de APIs do navegador que o site nem usa.
    "Permissions-Policy":"camera=(), microphone=(), geolocation=(), payment=()",
    "Cross-Origin-Opener-Policy":"same-origin",
    ...extra};
}
function send(res,code,body,contentType="text/html; charset=utf-8",additional={}){
  res.writeHead(code,headers({"Content-Type":contentType,...additional}));res.end(body);
}
function json(res,code,payload,additional={}){
  send(res,code,JSON.stringify(payload),JSON_TYPE,additional);
}
function redirect(res,target,additional={}){
  res.writeHead(302,headers({Location:target,...additional}));res.end();
}
function errorPage(res,code,message){
  send(res,code,pages.message(code===403?"Acesso negado":"Não foi possível concluir",message));
}
function cookie(name,value,age){
  return `${name}=${encodeURIComponent(value)}; Max-Age=${age}; Path=/; HttpOnly; Secure; SameSite=Lax`;
}
function cookies(req){
  // Cabeçalho vem de fora: valor mal codificado (ex.: "%") é ignorado, nunca lança.
  const out=Object.create(null);
  for(const part of String(req.headers.cookie||"").slice(0,8192).split(";")){
    const v=part.trim(),i=v.indexOf("=");
    if(i<1)continue;
    try{out[v.slice(0,i)]=decodeURIComponent(v.slice(i+1));}catch{/* cookie inválido: descarta */}
  }
  return out;
}
async function readBody(req,max=65536){
  let size=0;const chunks=[];
  for await(const chunk of req){
    size+=chunk.length;
    if(size>max){const e=new Error("Requisição muito grande.");e.status=413;throw e;}
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}
/** IP do cliente. X-Forwarded-For só é considerado com TRUST_PROXY=true. */
function clientIp(req,trustProxy=false){
  if(trustProxy){
    const first=String(req.headers["x-forwarded-for"]||"").split(",")[0].trim();
    if(first)return first.slice(0,64);
  }
  return String(req.socket?.remoteAddress||"desconhecido");
}

module.exports={JSON_TYPE,headers,send,json,redirect,errorPage,cookie,cookies,readBody,clientIp};
