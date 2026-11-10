"use strict";
/*
 * Servidor HTTP: só o roteamento de primeiro nível e as regras transversais
 * (portão de sessão, limite de requisições, tratamento de erro).
 * As rotas em si ficam em:
 *   routes/public.js  páginas de leitura e /api/public/* (API antiga)
 *   routes/api.js     API JSON nova (/api/*)
 *   account-http.js   login Discord, conta, guildas, inscrições
 *   routes/admin.js   painel da organização
 *   routes/webhook.js notificações do Mercado Pago
 * A ORDEM das checagens abaixo faz parte do comportamento; não reordenar sem teste.
 */
const http=require("node:http");
const {URL}=require("node:url");
const {config}=require("./config");
const {serveAsset}=require("./static-assets");
const store=require("./store");
const mp=require("./mercadopago");
const pages=require("../web/views");
const loginPage=require("../web/login");
const {refreshAnnouncement,notifyPayment}=require("./discord");
const {createWebhookProcessor}=require("./webhook-processor");
const {createAccountRoutes}=require("./account-http");
const {createAdminRoutes}=require("./routes/admin");
const {createPublicRoutes}=require("./routes/public");
const {createApiRoutes}=require("./routes/api");
const {createWebhookRoute}=require("./routes/webhook");
const {createLimiter}=require("./rate-limit");
const {send,json,redirect,errorPage,cookie,cookies,readBody,clientIp}=require("./http-kit");

// Rotas abertas sem sessão: recepção e fluxo de login/logout.
const AUTH_GATEWAY=new Set(["/entrar","/login","/cadastrar","/admin/login","/admin/callback","/recuperar-conta","/sair","/admin/logout"]);
// Rotas que iniciam ou concluem OAuth (a conclusão faz chamadas ao Discord).
const LOGIN_PATHS=new Set(["/entrar","/login","/cadastrar","/admin/login","/admin/callback"]);

const loginLimiter=createLimiter({limit:config.rateLoginPerMinute});
const writeLimiter=createLimiter({limit:config.rateWritePerMinute});
const processMercadoPagoEvent=createWebhookProcessor({store,mp,notifyPayment});
const accountRoutes=createAccountRoutes({send,redirect,errorPage,readBody,cookies,cookie,refreshAnnouncement});
const adminRoutes=createAdminRoutes({send,redirect,errorPage,readBody,refreshAnnouncement});
const publicRoutes=createPublicRoutes({send,json,errorPage});
const apiRoutes=createApiRoutes({json,readBody,getSession:req=>accountRoutes.getSession(req),limiter:writeLimiter});
const onWebhook=createWebhookRoute({send,readBody,processMercadoPagoEvent});
const session=req=>accountRoutes.getSession(req);

function tooMany(res,limit,isApi){
  const retry={"Retry-After":String(limit.retryAfter)};
  if(isApi)return json(res,429,{error:"rate_limited",message:"Muitas requisições. Aguarde e tente de novo."},retry);
  return send(res,429,pages.message("Não foi possível concluir","Muitas tentativas em pouco tempo. Aguarde um minuto e tente de novo."),undefined,retry);
}

function createHttp() {
  const server=http.createServer(async(req,res)=>{
    try {
      const u=new URL(req.url,"http://localhost");
      const method=req.method;
      const isApi=u.pathname.startsWith("/api/");
      if(method==="GET"&&u.pathname==="/health") return json(res,200,{status:"ok"});
      // One allowlisted handler for all versioned public CSS/JS files.
      if(serveAsset(req,res,u.pathname,u.searchParams,send))return;
      if(method==="POST"&&u.pathname==="/webhooks/mercadopago") return await onWebhook(req,res,u);
      // Portal privado: só a tela de recepção e o OAuth ficam abertos.
      if(method==="GET"&&u.pathname==="/")
        return send(res,200,session(req)?pages.home():loginPage.loginLanding());
      const current=session(req);
      if(!current&&!AUTH_GATEWAY.has(u.pathname)) {
        if(isApi) return json(res,401,{error:"authentication_required"});
        return redirect(res,"/");
      }
      if(LOGIN_PATHS.has(u.pathname)) {
        const limit=loginLimiter.hit("login:"+clientIp(req,config.trustProxy));
        if(!limit.ok) return tooMany(res,limit,false);
      }
      // Formulários (conta, guildas, painel). As escritas da API JSON são limitadas em routes/api.js.
      if(method==="POST"&&current&&!isApi) {
        const limit=writeLimiter.hit("write:"+current.userId);
        if(!limit.ok) return tooMany(res,limit,false);
      }
      if(publicRoutes.handle(req,res,u)) return;
      if(await apiRoutes.handle(req,res,u)) return;
      if(await accountRoutes.handle(req,res,u)) return;

      if(u.pathname.startsWith("/admin")) {
        if(!current) return redirect(res,"/admin/login");
        if(!current.isAdmin) return errorPage(res,403,"Acesso exclusivo da organização. Seu perfil pessoal está em Minha conta.");
        if(await adminRoutes.handle(req,res,u,current)) return;
      }
      return errorPage(res,404,"Página não encontrada.");
    } catch(error) {
      console.error("[HTTP]",error.message);
      if(!res.headersSent) return errorPage(res,error.status||500,error.status===413?error.message:"Houve uma falha ao processar a solicitação.");
      return res.end();
    }
  });
  server.listen(config.port,config.bindHost,()=>console.info(`[HTTP] http://${config.bindHost}:${config.port}`));
  const clear=setInterval(()=>{
    store.expirePending();
    loginLimiter.sweep();
    writeLimiter.sweep();
  },60000);
  clear.unref();
  return server;
}
module.exports={createHttp,processMercadoPagoEvent};
