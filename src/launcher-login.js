"use strict";
/*
 * Login do launcher BLACK HOLE pelo navegador da pessoa (dono, 30 Dez 2026). Mesmo desenho do HIDRA Optimizer:
 *  1. o launcher abre /launcher/entrar?porta&estado&desafio no navegador padrão;
 *  2. sem conta, vai ao Discord e volta; com conta, a pessoa confirma "Entrar no launcher" (POST com CSRF);
 *  3. o site leva um código de uso único a http://127.0.0.1:<porta> (o launcher está esperando ali);
 *  4. o launcher troca código + verificador em POST /launcher/sessao e recebe uma sessão só dele.
 * O código sozinho não serve: a troca exige o verificador (nunca passa pelo navegador) e a assinatura do launcher.
 * A sessão criada aqui é sempre de conta comum: nunca abre o painel da organização.
 */
const crypto=require("node:crypto");
const {send,json,redirect,errorPage,cookie,readBody,clientIp,ipKey}=require("./http-kit");
const {createLimiter}=require("./rate-limit");
const gate=require("./launcher-gate");

const PAGINA="/launcher/entrar",TROCA="/launcher/sessao";
const SESSION_COOKIE="winnerscup_session"; // o mesmo de account-http.js
const VALIDADE=2*60*1000,MAX_CODIGOS=5000;
const TEXTO43=/^[A-Za-z0-9_-]{43}$/; // 32 bytes em base64url
const codigos=new Map(); // sha256(código) -> {userId,desafio,expira}. Na memória: vale 2 min, reinício só pede para tentar de novo.
const porConta=createLimiter({limit:10}),porIp=createLimiter({limit:20});

const sha=v=>crypto.createHash("sha256").update(String(v)).digest("base64url");
const iguais=(a,b)=>{const x=Buffer.from(String(a)),y=Buffer.from(String(b));return x.length===y.length&&crypto.timingSafeEqual(x,y);};

/** Porta local, estado e desafio pedidos pelo launcher; null se algo estiver fora do formato. */
function pedido(p){
  const porta=String(p.get("porta")||""),estado=String(p.get("estado")||""),desafio=String(p.get("desafio")||"");
  if(!/^\d{4,5}$/.test(porta)||Number(porta)<1024||Number(porta)>65535||!TEXTO43.test(estado)||!TEXTO43.test(desafio))return null;
  return {porta,estado,desafio};
}
function criarCodigo(userId,desafio,agora=Date.now()){
  for(const [k,v] of codigos)if(v.expira<=agora)codigos.delete(k);
  while(codigos.size>=MAX_CODIGOS)codigos.delete(codigos.keys().next().value);
  const codigo=crypto.randomBytes(32).toString("base64url");
  codigos.set(sha(codigo),{userId:String(userId),desafio,expira:agora+VALIDADE});
  return codigo;
}
/** Devolve a conta do código, ou null. O código morre na primeira tentativa, certa ou errada. */
function usarCodigo(codigo,verificador,agora=Date.now()){
  if(!TEXTO43.test(String(codigo||""))||!TEXTO43.test(String(verificador||"")))return null;
  const k=sha(codigo),c=codigos.get(k);
  if(!c)return null;
  codigos.delete(k);
  return c.expira>agora&&iguais(sha(verificador),c.desafio)?c.userId:null;
}

async function handle(req,res,u,session){
  if(u.pathname===TROCA)return trocar(req,res);
  if(u.pathname!==PAGINA)return false;
  const view=require("../web/components/launcher-login");
  const semCache={"Cache-Control":"no-store","Referrer-Policy":"no-referrer","X-Robots-Tag":"noindex"};
  if(req.method==="GET"){
    const alvo=pedido(u.searchParams);
    if(!alvo){send(res,400,view.erro("Abra esta página pelo botão Entrar pelo navegador, no launcher BLACK HOLE."),undefined,semCache);return true;}
    if(!session){redirect(res,"/entrar/discord?next="+encodeURIComponent(PAGINA+"?"+new URLSearchParams(alvo)));return true;}
    send(res,200,view.confirmar({session,alvo}),undefined,semCache);return true;
  }
  if(req.method!=="POST"){errorPage(res,405,"Método não permitido.");return true;}
  if(!session){send(res,403,view.erro("Sua sessão expirou. Volte ao launcher e tente de novo."),undefined,semCache);return true;}
  const form=new URLSearchParams(await readBody(req,4096));
  if(!iguais(form.get("csrf")||"",session.csrf)||req.headers["sec-fetch-site"]==="cross-site"){
    send(res,403,view.erro("Pedido expirado. Volte ao launcher e tente de novo."),undefined,semCache);return true;}
  const alvo=pedido(form);
  if(!alvo){send(res,400,view.erro("Pedido inválido. Volte ao launcher e tente de novo."),undefined,semCache);return true;}
  if(!porConta.hit("launcher-login:"+session.userId).ok){send(res,429,view.erro("Muitas tentativas. Espere um minuto e tente de novo."),undefined,semCache);return true;}
  const codigo=criarCodigo(session.userId,alvo.desafio);
  // form-action 'self' (CSP) barra redirecionar o POST para fora: a página leva ao launcher pelo meta refresh + link.
  send(res,200,view.voltar(`http://127.0.0.1:${alvo.porta}/entrar?codigo=${codigo}&estado=${alvo.estado}`),undefined,semCache);
  return true;
}

/** O launcher (não o navegador) troca o código pela sessão dele. */
async function trocar(req,res){
  const nao=(status,erro)=>{json(res,status,{ok:false,erro},{"Cache-Control":"no-store"});return true;};
  if(req.method!=="POST")return nao(405,"metodo");
  if(!porIp.hit("launcher-sessao:"+(ipKey(clientIp(req,require("./config").config.trustProxy))||"x")).ok)return nao(429,"muitas-tentativas");
  const motivo=gate.motivoRecusa(req,TROCA);
  if(motivo)return nao(403,motivo==="relogio"?"relogio":"launcher");
  const form=new URLSearchParams(await readBody(req,2048));
  const userId=usarCodigo(form.get("codigo"),form.get("verificador"));
  if(!userId)return nao(400,"codigo");
  const s=require("./community").newSession(userId,false);
  json(res,200,{ok:true},{"Cache-Control":"no-store","Set-Cookie":cookie(SESSION_COOKIE,s.token,14*86400)});
  return true;
}

module.exports={handle,_test:{pedido,criarCodigo,usarCodigo,sha,codigos,VALIDADE}};
