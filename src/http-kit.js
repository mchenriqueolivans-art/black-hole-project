"use strict";
// Utilitários de resposta HTTP compartilhados por todas as rotas.
// Qualquer resposta do site passa por headers(): os cabeçalhos de segurança
// ficam em um único lugar.
const net=require("node:net");
const pages=require("../web/views");
const JSON_TYPE="application/json; charset=utf-8";

// CSP única para todo o site. Fonte própria (font-src) e, para o buraco negro 3D
// da Fase 5, o Three.js cria workers/texturas via blob: — nada externo é liberado.
// Chat em tempo real (2026-12-01): o servidor do chat (outro app) entra em connect-src quando configurado.
const CHAT_ORIGIN=require("./realtime").origin();
const CSP=["default-src 'none'","style-src 'self'","script-src 'self'","img-src 'self' https: data:",
  "media-src 'self'","font-src 'self'","worker-src 'self' blob:","connect-src 'self'"+(CHAT_ORIGIN?" "+CHAT_ORIGIN:""),"form-action 'self'","base-uri 'none'","frame-ancestors 'none'"].join("; ");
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
// Faixas publicadas pela Cloudflare (cloudflare.com/ips). Só um pedido que chega
// de uma delas pode trazer o IP verdadeiro do visitante em CF-Connecting-IP.
const CF_NETS=new net.BlockList();
for(const cidr of ["173.245.48.0/20","103.21.244.0/22","103.22.200.0/22","103.31.4.0/22","141.101.64.0/18","108.162.192.0/18",
  "190.93.240.0/20","188.114.96.0/20","197.234.240.0/22","198.41.128.0/17","162.158.0.0/15","104.16.0.0/13","104.24.0.0/14",
  "172.64.0.0/13","131.0.72.0/22"]){const [a,p]=cidr.split("/");CF_NETS.addSubnet(a,Number(p),"ipv4");}
for(const cidr of ["2400:cb00::/32","2606:4700::/32","2803:f800::/32","2405:b500::/32","2405:8100::/32","2a06:98c0::/29","2c0f:f248::/32"]){
  const [a,p]=cidr.split("/");CF_NETS.addSubnet(a,Number(p),"ipv6");
}
const IPV4=/^\d{1,3}(?:\.\d{1,3}){3}$/;
/** Normaliza um IP vindo de fora: tira colchetes, porta e ::ffff:. Devolve "" quando não é IP. */
function normIp(value){
  let v=String(value||"").trim().slice(0,64);
  const bracket=/^\[([^\]]+)\](?::\d{1,5})?$/.exec(v);
  if(bracket)v=bracket[1];
  else if(/^\d{1,3}(?:\.\d{1,3}){3}:\d{1,5}$/.test(v))v=v.replace(/:\d+$/,"");
  const mapped=/^::ffff:(.+)$/i.exec(v);
  if(mapped&&IPV4.test(mapped[1]))v=mapped[1];
  return net.isIP(v)?v:"";
}
const fromCloudflare=ip=>{const kind=net.isIP(ip);return kind?CF_NETS.check(ip,kind===6?"ipv6":"ipv4"):false;};
/**
 * IP do cliente. Com TRUST_PROXY=true vale o ÚLTIMO item do X-Forwarded-For (o que
 * o proxy da hospedagem acrescentou); o primeiro item é do cliente e nunca é usado.
 * Se esse último item é a borda da Cloudflare, vale CF-Connecting-IP (ou o penúltimo item).
 */
function clientIp(req,trustProxy=false){
  const socket=normIp(req.socket?.remoteAddress)||"desconhecido";
  if(!trustProxy)return socket;
  // Na Square Cloud TODO acesso entra pela borda da Cloudflare (Cloudflare for SaaS), que
  // sempre sobrescreve CF-Connecting-IP com o IP real do visitante: é o valor mais confiável
  // e não depende de quantos proxies internos a Square acrescenta ao X-Forwarded-For.
  const cfDirect=normIp(req.headers["cf-connecting-ip"]);
  if(cfDirect)return cfDirect;
  // Corta pelo FIM: o item que o proxy acrescentou nunca pode ser descartado pelo teto.
  const chain=String(req.headers["x-forwarded-for"]||"").slice(-2048).split(",").map(normIp);
  const edge=chain[chain.length-1];
  if(!edge)return socket;
  if(fromCloudflare(edge)){
    const cf=normIp(req.headers["cf-connecting-ip"]);
    if(cf)return cf;
    const previous=chain.length>1?chain[chain.length-2]:"";
    if(previous)return previous;
  }
  return edge;
}
/** Expande um IPv6 para 8 grupos hexadecimais. */
function ipv6Groups(ip){
  let s=String(ip).split("%")[0];
  const tail=/(\d{1,3}(?:\.\d{1,3}){3})$/.exec(s);
  if(tail){const p=tail[1].split(".").map(Number);s=s.slice(0,-tail[1].length)+((p[0]<<8)|p[1]).toString(16)+":"+((p[2]<<8)|p[3]).toString(16);}
  const double=s.indexOf("::");
  const head=double<0?s:s.slice(0,double),rest=double<0?"":s.slice(double+2);
  const h=head?head.split(":"):[],t=rest?rest.split(":"):[];
  const fill=double<0?[]:Array(Math.max(0,8-h.length-t.length)).fill("0");
  return [...h,...fill,...t].map(x=>parseInt(x,16).toString(16));
}
/** Chave de limite por IP: um IPv6 vale pelo seu /64 (um cliente costuma ter o bloco inteiro). */
function ipKey(ip){
  const v=String(ip||"");
  if(net.isIP(v)!==6||/^::ffff:/i.test(v))return v;
  return ipv6Groups(v).slice(0,4).join(":")+"::/64";
}
/*
 * Envia arquivos grandes (instaladores em pedaços) em ordem, um depois do outro. Quem chama já mandou o writeHead.
 * Auditoria 2026-12-06: o laço antigo (write + esperar "drain") travava para sempre quando o cliente cancelava e o
 * arquivo ficava aberto até reiniciar o site. O pipeline fecha o arquivo quando a conexão cai. Devolve a promessa
 * (os testes esperam por ela); nunca rejeita.
 */
function streamFiles(res,files,tag){
  const fs=require("node:fs");
  const {pipeline}=require("node:stream/promises");
  async function* parts(){for(const file of files)yield* fs.createReadStream(file);}
  return pipeline(parts(),res).catch(error=>{
    if(error?.code!=="ERR_STREAM_PREMATURE_CLOSE")console.error(tag,error?.message||error);
    res.destroy();
  });
}

module.exports={JSON_TYPE,headers,send,json,redirect,errorPage,cookie,cookies,readBody,clientIp,ipKey,normIp,streamFiles};
