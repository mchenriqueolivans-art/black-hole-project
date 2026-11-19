"use strict";
// Rotas de conta/Discord OAuth: primeiro login cadastra, login futuro recupera.
// Acessos persistentes no SQLite com cookie aleatorio cujo hash e salvo no banco.
const crypto=require("node:crypto");
const {URLSearchParams}=require("node:url");
const {config}=require("./config");
const community=require("./community");
const social=require("../web/community");
const store=require("./store");
const siteRegistration=require("./site-registration");
const games=require("./games");
const profiles=require("./profiles");
const {safeReturnPath}=require("./validate");
// Fase 7: paginas publicas de conta/guildas/perfil no visual novo.
const newAccount=require("../web/components/account");
const newGuilds=require("../web/components/guilds");
const newProfile=require("../web/components/profile");
const newShop=require("../web/components/shop");
const {loginScreen}=require("../web/components/login");
const licensing=require("./licensing");
const API="https://discord.com/api/v10";
const SESSION_COOKIE="winnerscup_session",STATE_COOKIE="winnerscup_oauth";
const validId=x=>/^\d{16,22}$/.test(String(x||""));
const htmlType="text/html; charset=utf-8";
function createAccountRoutes({send,redirect,errorPage,readBody,cookies,cookie,refreshAnnouncement}) {
  const syncDiscordAnnouncement=tournamentId=>{
    if(typeof refreshAnnouncement!=="function")return;
    queueMicrotask(()=>Promise.resolve().then(()=>refreshAnnouncement(tournamentId))
      .catch(error=>console.warn("[site registration announcement]",String(error?.message||"Erro").slice(0,160))));
  };
  const getSession=req=>community.getSession(cookies(req)[SESSION_COOKIE]);
  const invalid=(res,message)=>errorPage(res,403,message);
  // Para onde ir depois do login. returnTo já chega validado como caminho interno.
  // Quem não é da organização nunca é devolvido para dentro de /admin.
  function afterLogin(destination,isAdmin,returnTo) {
    const wantsAdmin=Boolean(returnTo)&&(returnTo==="/admin"||returnTo.startsWith("/admin/"));
    if(isAdmin&&(destination==="admin"||wantsAdmin)) return wantsAdmin?returnTo:"/admin";
    return returnTo&&!wantsAdmin?returnTo:"/";
  }
  const loginUrl=u=>"/entrar?next="+encodeURIComponent(u.pathname+u.search);
  async function begin(res,destination,returnTo=null) {
    if(!config.clientSecret || !config.clientId || !config.publicBaseUrl)
      return errorPage(res,503,"Login Discord indisponivel; tente mais tarde.");
    const state=community.oauthBegin(destination,returnTo);
    const params=new URLSearchParams({
      client_id:config.clientId,
      redirect_uri:config.publicBaseUrl+"/admin/callback",
      response_type:"code",scope:"identify guilds",state
    });
    return redirect(res,"https://discord.com/oauth2/authorize?"+params,{
      "Set-Cookie":cookie(STATE_COOKIE,state,300)
    });
  }
  async function callback(req,res,u) {
    const queryState=u.searchParams.get("state");
    const expected=cookies(req)[STATE_COOKIE];
    if(!queryState||!expected||!/^[a-f0-9]{64}$/.test(queryState)||!/^[a-f0-9]{64}$/.test(expected)||
       !crypto.timingSafeEqual(Buffer.from(queryState),Buffer.from(expected)))
      return invalid(res,"Autenticação expirada. Comece um novo login com Discord.");
    const login=community.oauthFinish(queryState);
    if(!login||!u.searchParams.get("code"))
      return invalid(res,"Login expirado ou não autorizado. Entre novamente pelo Discord.");
    const {destination,returnTo}=login;
    const response=await fetch(API+"/oauth2/token",{
      method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},
      body:new URLSearchParams({client_id:config.clientId,client_secret:config.clientSecret,
        grant_type:"authorization_code",code:u.searchParams.get("code"),
        redirect_uri:config.publicBaseUrl+"/admin/callback"}),
      signal:AbortSignal.timeout(10000)
    });
    if(!response.ok) return invalid(res,"Discord não autorizou o login. Confira a configuração OAuth2.");
    const auth=await response.json();
    if(typeof auth.access_token!=="string") return invalid(res,"Resposta inválida do Discord.");
    const discordHeaders={Authorization:"Bearer "+auth.access_token};
    const userResponse=await fetch(API+"/users/@me",{headers:discordHeaders,signal:AbortSignal.timeout(10000)});
    if(!userResponse.ok) return invalid(res,"Não foi possível verificar sua identidade no Discord.");
    const user=await userResponse.json();
    if(!validId(user?.id)||typeof user.username!=="string")
      return invalid(res,"Identidade do Discord inválida.");
    let isAdmin=config.adminIds.has(user.id);
    // O acesso ao painel de organização depende de permissões do servidor,
    // independentemente do direito de ter uma conta no site.
    try {
      const guildsResponse=await fetch(API+"/users/@me/guilds",{
        headers:discordHeaders,signal:AbortSignal.timeout(10000)
      });
      if(guildsResponse.ok) {
        const guilds=await guildsResponse.json();
        const g=Array.isArray(guilds)?guilds.find(x=>x.id===config.guildId):null;
        const perms=/^\d+$/.test(String(g?.permissions||""))?BigInt(g.permissions):0n;
        isAdmin=isAdmin||Boolean(g&&(g.owner||(perms&0x20n)!==0n||(perms&0x8n)!==0n));
      }
    }catch {/* Contas normais continuam podendo entrar sem a lista de servidores. */}
    community.syncDiscordProfile(user);
    const authSession=community.newSession(user.id,isAdmin);
    return redirect(res,afterLogin(destination,isAdmin,returnTo),{
      "Set-Cookie":[cookie(SESSION_COOKIE,authSession.token,14*86400),cookie(STATE_COOKIE,"",0)]
    });
  }
  function checkCsrf(req,res,session,form) {
    const token=form.get("csrf")||"";
    if(!session||!/^[a-f0-9]{64}$/.test(token)||
       !crypto.timingSafeEqual(Buffer.from(token,"hex"),Buffer.from(session.csrf,"hex"))) {
      invalid(res,"Sessão ou token de segurança expirado. Entre novamente.");
      return false;
    }
    if(req.headers["sec-fetch-site"]==="cross-site") {
      invalid(res,"Solicitação externa não permitida.");
      return false;
    }
    return true;
  }
  async function handle(req,res,u) {
    const path=u.pathname;
    const method=req.method;
    if(method==="GET"&&["/entrar","/login","/cadastrar","/admin/login","/entrar/discord"].includes(path)) {
      const returnTo=safeReturnPath(u.searchParams.get("next"));
      // Levar o destino administrativo até begin() não concede permissão:
      // callback e afterLogin continuam verificando a identidade no Discord.
      const destination=path==="/admin/login"||
        (path==="/entrar/discord"&&u.searchParams.get("destination")==="admin")?"admin":"account";
      if(destination!=="admin"&&getSession(req))return redirect(res,returnTo||"/"),true;
      if(path==="/entrar/discord")await begin(res,destination,returnTo);
      else send(res,200,loginScreen({next:returnTo,destination}));
      return true;
    }
    if(method==="GET"&&path==="/admin/callback"){await callback(req,res,u);return true;}
    if(method==="GET"&&path==="/recuperar-conta"){send(res,200,social.recovery());return true;}
    if(path==="/sair"||path==="/admin/logout") {
      const session=getSession(req);
      if(!session){redirect(res,"/entrar");return true;}
      // Links antigos continuam chegando a uma confirmação, sem mudar sessão
      // por GET. O botão atual e a confirmação enviam o mesmo POST com CSRF.
      if(method==="GET"){send(res,200,newAccount.logoutConfirmation(session));return true;}
      if(method!=="POST"){errorPage(res,405,"Método não permitido.");return true;}
      if(!String(req.headers["content-type"]||"").toLowerCase().startsWith("application/x-www-form-urlencoded")){
        errorPage(res,415,"Formulário inválido.");return true;
      }
      const form=new URLSearchParams(await readBody(req,8000));
      if(!checkCsrf(req,res,session,form))return true;
      community.dropSession(cookies(req)[SESSION_COOKIE]);
      redirect(res,"/entrar",{"Set-Cookie":[cookie(SESSION_COOKIE,"",0),cookie(STATE_COOKIE,"",0)]});
      return true;
    }
    const publicProfile=/^\/perfil\/(\d{16,22})$/.exec(path);
    if(method==="GET"&&publicProfile){send(res,200,newProfile.playerProfile(publicProfile[1]));return true;}
    const publicGuild=/^\/guilda\/(\d+)$/.exec(path);
    if(method==="GET"&&publicGuild) {
      const g=community.guild(Number(publicGuild[1]));
      if(!g){errorPage(res,404,"Guilda inexistente.");return true;}
      send(res,200,newGuilds.guildPage(g,getSession(req)));return true;
    }
    const siteSignup=/^\/inscricao\/(\d+)$/.exec(path);
    const isAccount=Boolean(siteSignup)||path==="/minha-conta"||path==="/guildas"||path==="/loja"||path==="/resgatar"||
      ["/perfil/editar","/perfil/jogo","/perfil/jogo/remover","/guildas/criar","/guildas/entrar",
        "/guildas/convite","/guildas/sair","/guildas/remover",
        "/guildas/editar","/guildas/transferir","/guildas/excluir",
        "/jogador/solicitar","/jogador/aprovar","/jogador/rejeitar","/jogador/cancelar",
        "/inscricao/confirmar","/inscricao/cancelar","/resgatar","/loja/comprar"].includes(path);
    if(!isAccount)return false;
    const session=getSession(req);
    // Login contextual: ao abrir uma área que exige conta, a pessoa entra pelo
    // Discord e volta para a mesma página. Um POST sem sessão não é repetido depois.
    if(!session){redirect(res,method==="GET"?loginUrl(u):"/entrar");return true;}
    if(method==="GET") {
      if(siteSignup) {
        try {
          const event=siteRegistration.findEvent(siteSignup[1]);
          send(res,200,social.freeRegistrationPage(event,session));
        }catch(error) {errorPage(res,404,String(error.message||"Campeonato indisponível."));}
        return true;
      }
      if(path==="/minha-conta") {send(res,200,newAccount.myAccount(session));return true;}
      if(path==="/guildas") {send(res,200,newGuilds.guildDirectory(session,u.searchParams.get("game")||""));return true;}
      if(path==="/loja") {send(res,200,newShop.shopPage(session));return true;}
      if(path==="/resgatar") {send(res,200,newShop.redeemPage(session));return true;}
    }
    if(method!=="POST") {errorPage(res,405,"Método não permitido.");return true;}
    if(!String(req.headers["content-type"]||"").toLowerCase().startsWith("application/x-www-form-urlencoded")) {
      errorPage(res,415,"Formulário inválido.");return true;
    }
    const raw=await readBody(req,8000),form=new URLSearchParams(raw);
    if(!checkCsrf(req,res,session,form))return true;
    try {
      const guildId=Number(form.get("id"));
      if(path==="/inscricao/confirmar") {
        const result=await siteRegistration.enroll(session,form);
        if(!result.already)syncDiscordAnnouncement(result.event.id);
        // Pago: redireciona ao checkout do Mercado Pago (link salvo/idempotente).
        // Gratuito: volta para a página da inscrição (já confirmada).
        if(result.checkoutUrl){redirect(res,result.checkoutUrl);return true;}
        redirect(res,"/inscricao/"+result.event.id);
        return true;
      }
      if(path==="/inscricao/cancelar") {
        const canceled=siteRegistration.cancel(session,form);
        syncDiscordAnnouncement(canceled.tournament_id);
        redirect(res,"/minha-conta");
        return true;
      }
      if(path==="/jogador/solicitar") {
        community.requestPlayerClaim(session.userId,form.get("registration_id"),form.get("game_name"));
        redirect(res,"/minha-conta");return true;
      }
      if(path==="/jogador/aprovar"||path==="/jogador/rejeitar") {
        community.decidePlayerClaim(session.userId,form.get("id"),path==="/jogador/aprovar");
        redirect(res,"/minha-conta");return true;
      }
      if(path==="/jogador/cancelar") {
        community.cancelPlayerClaim(session.userId,form.get("id"));
        redirect(res,"/minha-conta");return true;
      }
      if(path==="/perfil/editar") {
        community.editProfile(session.userId,{gameName:form.get("game_name"),bio:form.get("bio")});
        redirect(res,"/minha-conta");return true;
      }
      // Perfil competitivo por jogo (Fase 7). A validacao real esta em profiles.js.
      if(path==="/perfil/jogo") {
        profiles.saveProfile(session.userId,form.get("game"),{nickname:form.get("nickname"),
          ingameId:form.get("ingame_id"),platform:form.get("platform"),region:form.get("region")});
        redirect(res,"/minha-conta");return true;
      }
      if(path==="/perfil/jogo/remover") {
        profiles.removeProfile(session.userId,form.get("game"));
        redirect(res,"/minha-conta");return true;
      }
      // Compra do Otimizador (Fase 11): cria pedido + checkout do Mercado Pago.
      // Só funciona com pagamentos ligados (homologados); senão, bloqueia aqui.
      if(path==="/loja/comprar") {
        if(!config.paymentsEnabled) throw new Error("A compra abre quando o Mercado Pago for ativado. Nenhuma cobrança foi iniciada.");
        const created=licensing.createOrder(session.userId,form.get("slug"));
        const mp=require("./mercadopago");
        const checkout=await mp.checkoutOrder(licensing.product(created.product_id),created);
        licensing.attachCheckout(created.id,{paymentId:null,checkoutUrl:checkout.url});
        redirect(res,checkout.url);
        return true;
      }
      // Resgate sem JavaScript (fallback): valida no servidor e mostra o resultado.
      // Erros de licensing.redeemCode caem no catch abaixo (errorPage 400).
      if(path==="/resgatar") {
        const result=licensing.redeemCode(form.get("code"),session.userId);
        send(res,200,newShop.redeemDone(session,result.product?result.product.name:"Otimizador"));
        return true;
      }
      if(path==="/guildas/criar") {
        const created=community.createGuild(session.userId,form.get("name"),form.get("tag"),form.get("description"),games.requireGame(form.get("game")));
        send(res,201,newGuilds.guildPage(created.guild,session,{invite:created.invite}),htmlType);return true;
      }
      if(path==="/guildas/entrar") {
        const result=community.joinGuild(session.userId,form.get("invite"));
        redirect(res,"/guilda/"+result.guild.id);return true;
      }
      if(path==="/guildas/editar") {
        community.editGuild(guildId,session.userId,{name:form.get("name"),tag:form.get("tag"),description:form.get("description"),gameId:games.requireGame(form.get("game"))});
        redirect(res,"/guilda/"+guildId);return true;
      }
      if(path==="/guildas/transferir") {
        community.transferGuild(guildId,session.userId,form.get("target"));
        redirect(res,"/guilda/"+guildId);return true;
      }
      if(path==="/guildas/excluir") {
        community.disbandGuild(guildId,session.userId,form.get("confirm_tag"));
        redirect(res,"/guildas");return true;
      }
      if(path==="/guildas/convite") {
        const invitation=community.rotateInvite(guildId,session.userId);
        send(res,200,newGuilds.guildPage(community.guild(guildId),session,{invite:invitation}),htmlType);return true;
      }
      if(path==="/guildas/sair") {
        community.leaveGuild(guildId,session.userId);
        redirect(res,"/guildas");return true;
      }
      if(path==="/guildas/remover") {
        community.removeMember(guildId,session.userId,form.get("user"));
        redirect(res,"/guilda/"+guildId);return true;
      }
    } catch(error) {
      // Nao revelar stack, SQL ou tokens ao navegador.
      const errorText=String(error.message||"Erro ao salvar.").slice(0,240);
      errorPage(res,400,errorText);
      return true;
    }
    errorPage(res,404,"Ação inexistente.");
    return true;
  }
  return {handle,getSession};
}
module.exports={createAccountRoutes};
