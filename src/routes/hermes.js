"use strict";
/*
 * Rotas do login e da licença do Hermes Optimizer (dono, 2026-12-03). Ver src/hermes-licenca.js.
 *  - handleDevice: API do app (/api/hermes/*), sem cookie. Atendida ANTES do portão de sessão (http.js).
 *  - handleMember: /hermes/entrar — o app abre esta página no navegador; quem não está logado vai direto ao
 *    Discord e volta; um clique em "Conectar" leva o código de uso único ao app em 127.0.0.1.
 *  - handleAdmin: /admin/hermes — licenças, PCs, revogar, reativar, dar dias e soltar PC.
 */
const crypto=require("node:crypto");
const {URLSearchParams}=require("node:url");
const {config}=require("../config");
const lic=require("../hermes-licenca");
const {createLimiter}=require("../rate-limit");
const {json,send,redirect,errorPage,readBody,clientIp,ipKey,headers}=require("../http-kit");
const {safeReturnPath}=require("../validate");

// Por IP, por minuto. HERMES_API_RATE só para testes (muitas chamadas do mesmo 127.0.0.1).
const RATE=Math.max(1,Number(process.env.HERMES_API_RATE)||20);
const activateLimiter=createLimiter({limit:RATE});
const renewLimiter=createLimiter({limit:RATE*3});
const codeLimiter=createLimiter({limit:10});      // por conta, por minuto
const API=new Set(["/api/hermes/ativar","/api/hermes/renovar","/api/hermes/sair","/api/hermes/atualizacao/baixar","/api/hermes/telemetria"]);
const telemetryLimiter=createLimiter({limit:process.env.HERMES_API_RATE?RATE:6}); // por IP, por minuto (o app manda no máximo de hora em hora)
const upd=require("../hermes-atualizacao");
const downloadLimiter=createLimiter({limit:5});   // por IP, por minuto: o pacote é grande
const ADMIN_ACTIONS=new Set(["revogar","reativar","dias","tirar-dias","soltar-pc"]);
const PORT=/^\d{4,5}$/;
const STATE=/^[A-Za-z0-9_-]{16,64}$/;
const ID=/^\d{16,22}$/;

async function readJson(req,max=16*1024){
  const type=String(req.headers["content-type"]||"").toLowerCase();
  if(!type.startsWith("application/json"))throw new lic.HermesError(415,"pedido_invalido","Envie JSON.");
  let raw;
  try{raw=await readBody(req,max);}catch{throw new lic.HermesError(413,"pedido_invalido","Envio grande demais.");}
  try{const v=JSON.parse(raw||"{}");if(!v||typeof v!=="object"||Array.isArray(v))throw 0;return v;}
  catch{throw new lic.HermesError(400,"pedido_invalido","JSON inválido.");}
}
function fail(res,error){
  if(error instanceof lic.HermesError)
    return json(res,error.status,{ok:false,erro:error.code,mensagem:error.message,...(error.extra||{})},error.status===429?{"Retry-After":"60"}:{});
  console.error("[HERMES]",error&&error.message);
  return json(res,500,{ok:false,erro:"interno",mensagem:"Falha no servidor. Tente de novo em instantes."});
}
const sameCsrf=(presented,expected)=>/^[a-f0-9]{64}$/.test(String(presented||""))&&/^[a-f0-9]{64}$/.test(String(expected||""))&&
  crypto.timingSafeEqual(Buffer.from(presented,"hex"),Buffer.from(expected,"hex"));

// ---- API do app ---------------------------------------------------------------------------------------
async function handleDevice(req,res,u){
  if(!u.pathname.startsWith("/api/hermes/"))return false;
  if(!API.has(u.pathname)){json(res,404,{ok:false,erro:"nao_encontrado",mensagem:"Rota inexistente."});return true;}
  const ip=clientIp(req,config.trustProxy);
  try{
    if(req.method!=="POST")throw new lic.HermesError(405,"metodo","Use POST.");
    const download=u.pathname==="/api/hermes/atualizacao/baixar";
    const telemetry=u.pathname==="/api/hermes/telemetria";
    const limiter=u.pathname==="/api/hermes/ativar"?activateLimiter:download?downloadLimiter:telemetry?telemetryLimiter:renewLimiter;
    const limit=limiter.hit("hermes:"+ipKey(ip));
    if(!limit.ok)throw new lic.HermesError(429,"muitas_tentativas","Muitas tentativas. Espere um minuto.");
    const body=await readJson(req,telemetry?160*1024:16*1024);
    if(telemetry){
      // Telemetria opcional (dono, 14 Dez): só o app com login e licença ativa deste PC.
      const device=lic.authorizeDevice(req.headers.authorization,body);
      const tel=require("../hermes-telemetria");
      try{const r=tel.record(device,body,{version:String(body?.versao||"")});json(res,200,{ok:true,...r});}
      catch(error){if(error instanceof tel.TelemetryError)throw new lic.HermesError(error.status,error.code,error.message);throw error;}
      return true;
    }
    if(u.pathname==="/api/hermes/ativar"){json(res,200,{ok:true,...lic.activate(body,{ip})});return true;}
    if(u.pathname==="/api/hermes/renovar"){
      const renewed=lic.renew(req.headers.authorization,body,{ip});
      // Versão nova publicada: vai junto, assinada (o app confere a assinatura, o tamanho e o SHA-256). Só sai oferta de
      // índice assinado offline pelo dono (hermes-atualizacao.pkg confere "assinaturaPublicacao" e os pedaços).
      const atualizacao=upd.offer(body?.versao,lic.signText);
      json(res,200,{ok:true,...renewed,...(atualizacao?{atualizacao}:{})});return true;
    }
    if(download){
      const device=lic.authorizeDevice(req.headers.authorization,body);
      const p=upd.pkg();
      if(!p)throw new lic.HermesError(404,"sem_atualizacao","Nenhuma atualização publicada agora.");
      require("../store").audit("hermes.atualizacao.download",String(device.discord_id),String(device.discord_id),p.version);
      upd.stream(res,p,headers);return true;
    }
    json(res,200,{ok:true,...lic.logout(req.headers.authorization)});return true;
  }catch(error){fail(res,error);return true;}
}

// ---- navegador: conectar o app à conta ------------------------------------------------------------------
function loopbackTarget(form){
  const porta=String(form.get("porta")||""),estado=String(form.get("estado")||"");
  if(!PORT.test(porta)||Number(porta)<1024||Number(porta)>65535||!STATE.test(estado))return null;
  return {porta,estado};
}
// Endere\u00e7o p\u00fablico novo (dono, 12 Dez 2026): /otimizador. As p\u00e1ginas de vitrine antigas (/hermes, /baixar,
// /termos) redirecionam com 301 para o Google e os links velhos acharem o novo. /hermes/entrar,
// /hermes/baixar/arquivo e /hermes/teste/baixar seguem valendo: o app instalado e bot\u00f5es antigos abrem esses.
const OTIM="/otimizador";
const VITRINE_ANTIGA={"/hermes":OTIM,"/hermes/":OTIM,"/hermes/baixar":OTIM+"/baixar","/hermes/termos":OTIM+"/termos"};
function internalPath(p){
  if(p===OTIM)return "/hermes";
  if(p.startsWith(OTIM+"/"))return "/hermes"+p.slice(OTIM.length);
  return p;
}
async function handleMember(req,res,u,session){
  if((req.method==="GET"||req.method==="HEAD")&&Object.hasOwn(VITRINE_ANTIGA,u.pathname)){res.writeHead(301,headers({Location:VITRINE_ANTIGA[u.pathname]}));res.end();return true;}
  if(u.pathname!==OTIM&&!u.pathname.startsWith(OTIM+"/")&&!u.pathname.startsWith("/hermes/"))return false;
  u={pathname:internalPath(u.pathname),search:u.search,searchParams:u.searchParams,real:u.pathname};
  if(u.pathname==="/hermes/teste/baixar")return downloadTest(req,res,u,session);
  if(u.pathname==="/hermes/baixar/arquivo")return downloadInstaller(req,res,session);
  // /hermes: página de apresentação aberta a todos (divulgação, 2026-12-06).
  // Com barra no fim (link colado ou digitado): leva ao endereço certo, sem repassar a query.
  if(u.pathname==="/hermes/"&&(req.method==="GET"||req.method==="HEAD")){res.writeHead(301,headers({Location:OTIM}));res.end();return true;}
  if(u.pathname==="/hermes"){
    if(req.method!=="GET"&&req.method!=="HEAD"){errorPage(res,405,"Método não permitido.");return true;}
    send(res,200,require("../../web/components/hermes").landingPage());
    return true;
  }
  if(u.pathname==="/hermes/baixar"||u.pathname==="/hermes/termos"){
    if(req.method!=="GET"&&req.method!=="HEAD"){errorPage(res,405,"Método não permitido.");return true;}
    const view=require("../../web/components/hermes");
    send(res,200,u.pathname==="/hermes/termos"?view.termsPage():view.downloadPage({session,pkg:upd.pkg(),licensed:Boolean(session)&&lic.licenseOf(String(session.userId)).active}));
    return true;
  }
  if(u.pathname!=="/hermes/entrar")return false;
  const view=require("../../web/components/hermes");
  if(req.method==="GET"){
    const target=loopbackTarget(u.searchParams);
    if(!target){send(res,400,view.connectPage({error:"Abra esta página pelo botão Entrar com Discord do HIDRA Optimizer."}));return true;}
    // Sem sessão: direto para o Discord (sem a tela intermediária) e volta para cá.
    if(!session){redirect(res,"/entrar/discord?next="+encodeURIComponent(safeReturnPath(u.real+u.search)||"/hermes/entrar"));return true;}
    const license=lic.licenseOf(String(session.userId));
    send(res,200,view.connectPage({session,target,who:lic.profile(String(session.userId)),license}));return true;
  }
  if(req.method!=="POST"){errorPage(res,405,"Método não permitido.");return true;}
  if(!session){redirect(res,"/entrar/discord");return true;}
  const form=new URLSearchParams(await readBody(req,4096));
  if(!sameCsrf(form.get("csrf"),session.csrf)||req.headers["sec-fetch-site"]==="cross-site"){errorPage(res,403,"Sessão ou token de segurança expirado. Clique em Entrar com Discord no HIDRA de novo.");return true;}
  const target=loopbackTarget(form);
  if(!target){send(res,400,view.connectPage({error:"Pedido inválido. Clique em Entrar com Discord no HIDRA de novo."}));return true;}
  const limit=codeLimiter.hit("hermes-code:"+session.userId);
  if(!limit.ok){send(res,429,view.connectPage({error:"Muitas tentativas. Espere um minuto e tente de novo."}));return true;}
  const code=lic.createLoginCode(String(session.userId));
  // form-action 'self' (CSP) barra redirecionar o POST para fora: a página leva o app pelo meta refresh + link.
  const url=`http://127.0.0.1:${target.porta}/hermes-login?codigo=${encodeURIComponent(code)}&estado=${encodeURIComponent(target.estado)}`;
  send(res,200,view.handoffPage(url),undefined,{"Cache-Control":"no-store"});
  return true;
}

// ---- versão de teste (amigos): só login + cargo de download; o link vem do painel do bot ---------------------
async function downloadTest(req,res,u,session){
  if(req.method!=="GET"&&req.method!=="HEAD"){errorPage(res,405,"Método não permitido.");return true;}
  if(!session){redirect(res,"/entrar/discord?next="+encodeURIComponent(OTIM+"/teste/baixar"));return true;}
  const teste=require("../hermes-teste");
  if(!(await require("../hidra-acesso").podeBaixar(String(session.userId)))){errorPage(res,403,"Você não tem acesso para baixar a versão de teste do HIDRA Optimizer.");return true;}
  const inst=teste.installer();
  if(!inst){errorPage(res,503,"A versão de teste ainda não foi publicada. Avise a organização.");return true;}
  if(req.method==="HEAD"){res.writeHead(200,headers({"Content-Type":"application/octet-stream","Content-Length":String(inst.size)}));res.end();return true;}
  require("../store").audit("hermes.teste.download",String(session.userId),String(session.userId),inst.version||"");
  teste.stream(res,inst,headers);
  return true;
}

// ---- instalador oficial (3 Dez 2026): qualquer conta logada; é o mesmo pacote da atualização automática ------
const installerLimiter=createLimiter({limit:3});  // por conta, por minuto: o arquivo tem ~70 MB
async function downloadInstaller(req,res,session){
  if(req.method!=="GET"&&req.method!=="HEAD"){errorPage(res,405,"Método não permitido.");return true;}
  if(!session){redirect(res,"/entrar/discord?next="+encodeURIComponent(OTIM+"/baixar"));return true;}
  // Venda (12 Dez 2026): o app real só baixa com licença ativa; sem plano, volta para a página de venda.
  if(!lic.licenseOf(String(session.userId)).active){redirect(res,OTIM);return true;}
  const p=upd.pkg();
  if(!p){errorPage(res,503,"O instalador ainda não foi publicado. Volte em breve.");return true;}
  if(req.method==="HEAD"){res.writeHead(200,headers({"Content-Type":"application/zip","Content-Length":String(p.size)}));res.end();return true;}
  if(!installerLimiter.hit("hermes-baixar:"+session.userId).ok){errorPage(res,429,"Muitos downloads seguidos. Espere um minuto.");return true;}
  require("../store").audit("hermes.instalador.download",String(session.userId),String(session.userId),p.version);
  upd.stream(res,p,headers,"HIDRA-Optimizer-"+p.version+".zip");
  return true;
}

// ---- painel ----------------------------------------------------------------------------------------------
async function handleAdmin(req,res,u,session){
  const p=u.pathname;
  if(p!=="/admin/hermes"&&p!=="/admin/hermes/acao"&&p!=="/admin/hermes/telemetria")return false;
  const view=require("../../web/components/hermes");
  if(p==="/admin/hermes/telemetria"){
    if(req.method!=="GET"){errorPage(res,405,"Método não permitido.");return true;}
    const tel=require("../hermes-telemetria");
    const id=u.searchParams.get("id");
    if(id){const item=tel.adminGet(id);if(!item){errorPage(res,404,"Relatório não encontrado.");return true;}send(res,200,view.telemetryDetail(session,item));return true;}
    send(res,200,view.telemetryList(session,tel.adminList()));return true;
  }
  if(p==="/admin/hermes"&&req.method==="GET"){
    send(res,200,view.adminPage(session,{q:u.searchParams.get("q")||"",ok:u.searchParams.get("ok")||"",publicKey:lic.publicKeyBase64()}));return true;
  }
  if(p==="/admin/hermes/acao"&&req.method==="POST"){
    const form=new URLSearchParams(await readBody(req,4096));
    if(!sameCsrf(form.get("csrf"),session.csrf)||req.headers["sec-fetch-site"]==="cross-site"){errorPage(res,403,"Token de segurança expirado. Abra o painel de novo.");return true;}
    const action=String(form.get("acao")||""),id=String(form.get("conta")||"");
    if(!ADMIN_ACTIONS.has(action)||!ID.test(id)){errorPage(res,400,"Ação inválida.");return true;}
    try{lic.adminAction(action,id,{days:form.get("dias"),reason:form.get("motivo")||"",actor:String(session.userId)});}
    catch(error){if(error instanceof lic.HermesError){errorPage(res,400,error.message);return true;}throw error;}
    const q=String(form.get("q")||"").slice(0,60);
    redirect(res,"/admin/hermes?ok="+encodeURIComponent(action)+(q?"&q="+encodeURIComponent(q):""));return true;
  }
  errorPage(res,405,"Método não permitido.");return true;
}

module.exports={handleDevice,handleMember,handleAdmin};
