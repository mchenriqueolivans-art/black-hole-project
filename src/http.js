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
const {servePlayerProfilePhoto}=require("./player-profile-uploads");
const store=require("./store");
const mp=require("./mercadopago");
const pages=require("../web/views");
const {home,homeEstatica}=require("../web/components/home");
const {gamesPage}=require("../web/components/games");
const {refreshAnnouncement,notifyPayment}=require("./discord");
const {createWebhookProcessor}=require("./webhook-processor");
const {createAccountRoutes}=require("./account-http");
const {createAdminRoutes}=require("./routes/admin");
const {createPublicRoutes}=require("./routes/public");
const {createApiRoutes}=require("./routes/api");
const {createWebhookRoute}=require("./routes/webhook");
const hidraRoutes=require("./routes/hidra");
const hermesRoutes=require("./routes/hermes");
const seoRoutes=require("./routes/seo");
const {createSquadPages}=require("./routes/squad-pages");
const {createCofreRoutes}=require("./routes/cofre");
const {createOverlayRoutes}=require("./routes/overlay");
const painelPath=require("./painel-path");
const {createLimiter}=require("./rate-limit");
const requestContext=require("./request-context");
const {safeReturnPath}=require("./validate");
const {headers,send,json,redirect,errorPage,cookie,cookies,readBody,clientIp,ipKey}=require("./http-kit");

// Rotas de login que o visitante pode abrir sem sessão (portão abaixo).
const LOGIN_PATHS=new Set(["/entrar","/login","/cadastrar","/entrar/discord","/admin/login","/admin/callback"]);
// Só /entrar/discord grava um state de OAuth: é a única com limite por IP. A tela de
// login não custa nada e /admin/callback só chama o Discord depois de consumir um state.
const OAUTH_LIMITED=new Set(["/entrar/discord"]);

const loginLimiter=createLimiter({limit:config.rateLoginPerMinute});
const writeLimiter=createLimiter({limit:config.rateWritePerMinute});
const processMercadoPagoEvent=createWebhookProcessor({store,mp,notifyPayment,licensing:require("./licensing"),wallet:require("./wallet")});
const RANKING_GAME_COOKIE="bh_rk_jogo";
const accountRoutes=createAccountRoutes({send,redirect,errorPage,readBody,cookies,cookie,refreshAnnouncement});
const adminRoutes=createAdminRoutes({send,redirect,errorPage,readBody,refreshAnnouncement});
const publicRoutes=createPublicRoutes({send,json,errorPage,redirect});
const apiRoutes=createApiRoutes({json,readBody,getSession:req=>accountRoutes.getSession(req),limiter:writeLimiter});
const squadPages=createSquadPages({send,redirect,errorPage});
const onWebhook=createWebhookRoute({send,readBody,processMercadoPagoEvent});
async function onAsaas(req,res,u){
  const asaas=require("./asaas");
  if(!asaas.ready())return send(res,503,"Asaas desligado.","text/plain");
  if(!asaas.tokenOk(req.headers["asaas-access-token"]))return send(res,401,"Invalid webhook","text/plain");
  let body;
  try{body=JSON.parse(await readBody(req,64000));}catch{return send(res,400,"Bad request","text/plain");}
  if(u.pathname==="/webhooks/asaas/saque")return json(res,200,asaas.validateWithdrawal(body));
  // Auditoria 2026-12-12: processa ANTES de responder. Se a consulta ao Asaas falhar, responde 503 e esquece
  // o evento, e o Asaas reenvia (antes respondia 200 e o pagamento/estorno se perdia).
  if(!asaas.firstTime(body&&body.id))return send(res,200,"OK","text/plain");
  let result;
  try{result=await asaas.processEvent(body);}
  catch(error){
    asaas.forget(body&&body.id);
    console.error("[Asaas webhook]",String(error&&error.message||error).slice(0,160));
    return send(res,503,"Retry","text/plain");
  }
  send(res,200,"OK","text/plain");
  if(result&&result.order&&["code-issued","revoked","review"].includes(result.kind))
    require("./discord").notifyPayment(result).catch(()=>{});
  if(result&&result.kind==="deposit-reversed")require("./discord").notifyPayment(result).catch(()=>{});
  if(result&&String(result.kind).startsWith("payout-"))console.info("[Asaas] saque",result.wid,result.kind);
}
// Stripe (2026-12-19): aviso assinado (Stripe-Signature); o site confere o pagamento na API antes de mexer no pedido.
async function onStripe(req,res){
  const stripe=require("./stripe");
  if(!stripe.ready())return send(res,503,"Stripe desligado.","text/plain");
  let raw;
  try{raw=await readBody(req,256000);}catch{return send(res,400,"Bad request","text/plain");}
  if(!stripe.signatureOk(req.headers["stripe-signature"],raw))return send(res,400,"Invalid signature","text/plain");
  let ev;
  try{ev=JSON.parse(raw);}catch{return send(res,400,"Bad request","text/plain");}
  if(!stripe.firstTime(ev&&ev.id))return send(res,200,"OK","text/plain");
  let result;
  try{result=await stripe.processEvent(ev);}
  catch(error){
    stripe.forget(ev&&ev.id);
    console.error("[Stripe webhook]",String(error&&error.message||error).slice(0,160));
    return send(res,503,"Retry","text/plain");
  }
  send(res,200,"OK","text/plain");
  if(result&&result.order&&["code-issued","revoked","review"].includes(result.kind))
    require("./discord").notifyPayment(result).catch(()=>{});
}
const session=req=>accountRoutes.getSession(req);
const cofreRoutes=createCofreRoutes({send,redirect,errorPage,readBody,cookies});
// Overlay de divulgação para lives (2026-12-05): /overlay/divulgacao e /overlay/cena (OBS) e /overlay (gerador).
const overlayRoutes=createOverlayRoutes({send,errorPage});

function tooMany(res,limit,isApi,isGuildAjax=false){
  const retry={"Retry-After":String(limit.retryAfter)};
  if(isGuildAjax)return json(res,429,{ok:false,error:"Muitas requisições. Aguarde um minuto e tente novamente."},retry);
  if(isApi)return json(res,429,{error:"rate_limited",message:"Muitas requisições. Aguarde e tente de novo."},retry);
  return send(res,429,pages.message("Não foi possível concluir","Muitas tentativas em pouco tempo. Aguarde um minuto e tente de novo."),undefined,retry);
}

/*
 * Site aberto para conhecer (decisão do dono, 2026-11-20): o visitante LÊ as
 * páginas de vitrine listadas em visitorCanRead. Todo o resto — qualquer
 * escrita, a API, minha conta, inscrição, o campeonato por dentro e o painel —
 * continua exigindo sessão. Saúde e webhook técnico são tratados antes
 * deste portão; a ponte Cloudflare usa outro servidor e autenticação Bearer.
 * Depois da sessão, cada grupo mantém seus controles de papel, CSRF e dados
 * homologados. Uma escrita recusada nunca vira ação para repetir após login.
 */
// Páginas que o visitante pode ler sem conta. Só leitura (GET/HEAD); nada aqui muda estado.
const VISITOR_PAGES=new Set(["/inicio","/","/campeonatos","/loja","/guildas","/ranking","/otimizador/afiliados","/otimizador/afiliados/termos","/security","/security/afiliados","/hidra/termos"]);
// /c/CODIGO: link de convite do programa de afiliados (só guarda o código num cookie e leva ao início).
// /hh/CODIGO: link do afiliado HH (Hermes + Hidra): guarda o código para a loja preencher sozinha (2026-12-06).
const VISITOR_PATTERNS=[/^\/c\/[A-Za-z0-9]{6}(?:\/qr\.(?:svg|png))?$/,/^\/hh\/@?[A-Za-z0-9_.]{3,20}$/,/^\/jogo\/[a-z0-9-]{1,40}(?:\/(?:guildas|campeonatos))?$/,/^\/guilda\/\d{1,15}$/,/^\/perfil\/\d{16,22}(?:\/qr\.(?:svg|png)|\/cartao\.png)?$/,/^\/torneio\/\d{1,15}$/,/^\/@[A-Za-z0-9_.]{3,20}(?:\/(?:ir\/[A-Za-z0-9]{1,12}|qr\.(?:svg|png)|cartao\.png))?$/,/^\/uploads\/guildas\/[A-Za-z0-9._-]{1,120}$/,/^\/overlay\/(?:divulgacao|cena)$/];
const visitorCanRead=path=>VISITOR_PAGES.has(path)||VISITOR_PATTERNS.some(pattern=>pattern.test(path));
async function route(req,res,u,current) {
  const method=req.method;
  const isApi=u.pathname.startsWith("/api/");
  const isGuildAjax=u.pathname.startsWith("/guildas/")&&String(req.headers["x-requested-with"]||"").toLowerCase()==="fetch";
  // Cofre (endereço secreto): antes de tudo, para que visitante e conta sem permissão vejam o 404 comum.
  if(await cofreRoutes.handle(req,res,u,current)) return;
  // Launcher obrigatório (13 Dez 2026): instalador dos apps só sai para o launcher; /launcher e /launcher/baixar.
  if(await require("./launcher-gate").handle(req,res,u)) return;
  // Login do launcher pelo navegador da pessoa (30 Dez 2026): /launcher/entrar e /launcher/sessao.
  if(await require("./launcher-login").handle(req,res,u,current)) return;
  // Hermes Optimizer: /hermes/entrar leva quem não está logado direto ao Discord (sem a tela de login) e volta.
  if(await hermesRoutes.handleMember(req,res,u,current)) return;
  // HIDRA Security (dono, 16 Dez 2026): p\u00e1gina de venda e de afiliados, abertas a visitantes.
  if((method==="GET"||method==="HEAD")&&(u.pathname==="/security"||u.pathname==="/security/afiliados")){
    const sec=require("../web/components/security");
    // Quem j\u00e1 \u00e9 afiliado v\u00ea a mesma tela do Optimizer (cart\u00e3o, link, ganhos), em roxo (dono, 16 Dez 2026).
    if(u.pathname==="/security/afiliados"&&current&&require("./afiliados-hh").termsAccepted(current.userId)){res.writeHead(302,{Location:"/afiliados#sec"});return res.end();}
    return send(res,200,u.pathname==="/security"?sec.landingPage():sec.affiliatesPage(current));}
  // Termos de Uso e Privacidade do HIDRA Security (botão TERMOS do launcher, 16 Dez 2026), aberto a visitantes.
  if((method==="GET"||method==="HEAD")&&u.pathname==="/hidra/termos")return send(res,200,require("../web/components/security-termos").termsPage());
  // HIDRA CORE: download pelo painel do bot (login + cargo de download).
  if(await require("./routes/hidra-core").handle(req,res,u,current)) return;
  // robots.txt e sitemap.xml: abertos a todos, para o Google achar as páginas de vitrine (2026-12-06).
  if(seoRoutes.handle(req,res,u)) return;
  // Resumo da conta para o launcher (14 Dez 2026): só nome, foto e CSRF, em JSON. Fica antes do portão
  // para responder 401 em JSON (não redirecionar). Não tem os efeitos da /minha-conta (dica de boas-vindas etc.).
  // Vencedores do último campeonato (dono, 19 Dez 2026): a tela inicial do launcher mostra o campeão, o time, o pódio
  // e o MVP. Aberto a visitantes (é o mesmo que a página pública do campeonato mostra); null quando ainda não há campeão.
  if(u.pathname==="/launcher/vencedores.json"){
    if(method!=="GET"&&method!=="HEAD")return json(res,405,{error:"method"},{Allow:"GET, HEAD"});
    return json(res,200,{vencedores:require("./vencedores").ultimo()},{"Cache-Control":"public, max-age=60"});
  }
  if((method==="GET"||method==="HEAD")&&u.pathname.startsWith("/launcher/foto/")){
    const jpg=await require("./vencedores").fotoJpg(u.pathname);
    if(!jpg){res.writeHead(404,{"Content-Type":"text/plain; charset=utf-8","Cache-Control":"no-store"});return res.end("Foto não encontrada.");}
    res.writeHead(200,{"Content-Type":"image/jpeg","Content-Length":jpg.length,"Cache-Control":"public, max-age=86400","X-Content-Type-Options":"nosniff"});
    return res.end(method==="HEAD"?undefined:jpg);
  }
  // Avisos do launcher (30 Dez 2026): fila encontrada e campeão do Diário.
  if(u.pathname==="/conta/avisos.json"){
    if(method!=="GET"&&method!=="HEAD")return json(res,405,{error:"method"},{Allow:"GET, HEAD"});
    if(!current)return json(res,401,{error:"login"},{"Cache-Control":"no-store"});
    return json(res,200,require("./avisos-launcher").para(current.userId,u.searchParams.get("jogo")),{"Cache-Control":"no-store"});
  }
  const logoAviso=/^\/conta\/avisos-logo\/(\d{1,12})\.png$/.exec(u.pathname);
  if(logoAviso){
    if(method!=="GET")return json(res,405,{error:"method"},{Allow:"GET"});
    if(!current)return json(res,401,{error:"login"},{"Cache-Control":"no-store"});
    const png=await require("./avisos-launcher").logo(logoAviso[1]);
    if(!png)return json(res,404,{error:"logo"},{"Cache-Control":"no-store"});
    res.writeHead(200,{"Content-Type":"image/png","Content-Length":png.length,"Cache-Control":"private, max-age=300","X-Content-Type-Options":"nosniff"});
    return res.end(png);
  }
  if(u.pathname==="/conta/resumo.json"){
    if(method!=="GET"&&method!=="HEAD")return json(res,405,{error:"method"},{Allow:"GET, HEAD"});
    if(!current)return json(res,401,{error:"login"},{"Cache-Control":"no-store"});
    const sala=require("./sala-ativa").salaAtiva(current.userId);
    // criou (dono, 18 Dez 2026): o botão PAINEL HIDRA CONTROLE do launcher fica bloqueado até a conta criar um campeonato.
    const criou=Boolean(store.row(`SELECT 1 x FROM campeonato_jogador c JOIN tournaments t ON t.id=c.tournament_id WHERE c.owner_id=? AND t.status<>'cancelled' LIMIT 1`,String(current.userId)));
    // ativo (dono, 18 Dez 2026): campeonato publicado e não encerrado/cancelado -> o launcher trava CRIAR CAMPEONATO e libera o painel.
    const ativo=require("./painel-campeonato").temAtivo(current.userId);
    return json(res,200,{user:{display_name:current.username,avatar_url:current.avatar},csrf:current.csrf,sala:sala?{url:"/launcher/sala",titulo:sala.titulo}:null,criou,ativo,boxes:require("./boxes").paraAbrir(current.userId)},{"Cache-Control":"no-store"});
  }
  if(!current&&!(((method==="GET"||method==="HEAD")&&LOGIN_PATHS.has(u.pathname))||(method==="GET"&&visitorCanRead(u.pathname)))){
    if(isGuildAjax)return json(res,401,{ok:false,error:"Sua sessão expirou. Entre com Discord novamente."});
    if(isApi)return json(res,401,{error:"authentication_required",message:"Entre com Discord para continuar."});
    const admin=u.pathname==="/admin"||u.pathname.startsWith("/admin/");
    const login=admin?"/admin/login":"/entrar";
    const next=(method==="GET"||method==="HEAD")?safeReturnPath(u.pathname+u.search):null;
    return redirect(res,login+(next?"?next="+encodeURIComponent(next):""));
  }
  // Fase 7: a home publica agora usa o visual novo (design system + buraco negro 3D).
  // Início estático e leve; a página completa (buraco negro conduzido pela rolagem) fica em /inicio (dono, 20 Dez 2026).
  // Jogo padrão (dono, 29 Dez 2026): quem ABRE o site (endereço, favorito ou link de fora) cai no jogo escolhido.
  // Clicar em "Início" dentro do site vem como same-origin e continua mostrando o Início.
  if(method==="GET"&&u.pathname==="/"&&current&&["none","cross-site"].includes(String(req.headers["sec-fetch-site"]||""))){
    const padrao=require("./player-hub").paginaPadrao(current.userId);
    if(padrao)return redirect(res,padrao);
  }
  // No launcher o início é a tela do jogador (dono, 2 Jan 2027); no navegador, a de sempre.
  if(method==="GET"&&u.pathname==="/"){const il=require("../web/components/inicio-launcher");return send(res,200,il.doLauncher(req)?il.inicioLauncher():homeEstatica());}
  if(method==="GET"&&u.pathname==="/inicio") return send(res,200,home());
  if(method==="GET"&&u.pathname==="/campeonatos") return send(res,200,gamesPage());
  // Link de convite do programa de afiliados: guarda o código por 30 dias e leva ao início.
  // Só vale para quem ainda vai criar a conta (ver o login em account-http.js).
  {const invite=method==="GET"&&u.pathname.match(/^\/c\/([A-Za-z0-9]{6})$/);
  if(invite){const referrals=require("./referrals");const code=invite[1].toUpperCase();
    const known=referrals.ownerOfCode(code);
    // ?ir=hermes|hidra (QR dos overlays de live, 2026-12-05): cai direto no produto. Só destinos da lista.
    const {PRODUTO_DESTINO}=require("./routes/overlay"),ir=u.searchParams.get("ir")||"";
    const destino=Object.hasOwn(PRODUTO_DESTINO,ir)?PRODUTO_DESTINO[ir]:"/";
    // O mesmo dono tem o código HH: a loja já preenche o desconto (afiliados HH, 2026-12-06).
    return redirect(res,destino,known?{"Set-Cookie":[cookie("bh_ref",code,30*86400),cookie("bh_hh",require("./afiliados-hh").codeOf(known),30*86400)]}:{});}}
  // Link do afiliado HH: /hh/codigo[?ir=hidra]. Guarda o código (a loja preenche) e, para quem ainda vai
  // criar a conta, também o convite do mesmo dono. Código desconhecido só leva à página.
  {const hhLink=method==="GET"&&u.pathname.match(/^\/hh\/@?([A-Za-z0-9_.]{3,20})$/);
  if(hhLink){const hh=require("./afiliados-hh");const code=hh.normalize(hhLink[1]);const owner=hh.ownerOf(code);
    const destino=u.searchParams.get("ir")==="security"?"/security":u.searchParams.get("ir")==="hidra"?"/hidra":"/otimizador";
    // Abrir o próprio link não grava o próprio código (a compra falharia com "Este código é seu").
    const set=owner&&owner!==String(current?.userId||"")?[cookie("bh_hh",code,30*86400),...(current?[]:[cookie("bh_ref",require("./referrals").inviteCode(owner),30*86400)])]:[];
    return redirect(res,destino,set.length?{"Set-Cookie":set}:{});}}
  if(method==="GET"&&u.pathname==="/ranking") {
    // O site lembra o último jogo escolhido no ranking (dono, 2026-11-24): voltar para
    // /ranking sem ?jogo= abre nele de novo; só a classificação é atualizada.
    const {findGame}=require("./games");
    // ?jogo=todos volta ao geral e esquece a escolha (dono, 30 Dez 2026). Página pedida só para adiantar não conta como escolha.
    const todos=u.searchParams.get("jogo")==="todos",adiantando=req.headers["x-bh-adiantar"]==="1";
    const asked=findGame(u.searchParams.get("jogo")||"")?.id||"";
    const saved=findGame(cookies(req)[RANKING_GAME_COOKIE]||"")?.id||"";
    const extra=adiantando?{}:todos&&saved?{"Set-Cookie":cookie(RANKING_GAME_COOKIE,"",0)}:asked&&asked!==saved?{"Set-Cookie":cookie(RANKING_GAME_COOKIE,asked,365*86400)}:{};
    return send(res,200,require("../web/components/ranking").rankingPage(todos?"":asked||saved,u.searchParams.get("tipo")||""),undefined,extra);
  }
  if(OAUTH_LIMITED.has(u.pathname)) {
    const limit=loginLimiter.hit("login:"+ipKey(clientIp(req,config.trustProxy)));
    if(!limit.ok) return tooMany(res,limit,false,isGuildAjax);
  }
  // Formulários (conta, guildas, painel). As escritas da API JSON são limitadas em routes/api.js.
  if(method==="POST"&&current&&!isApi) {
    const limit=writeLimiter.hit("write:"+current.userId);
    if(!limit.ok) return tooMany(res,limit,false,isGuildAjax);
  }
  // Sala do time e chave (2026-12-01); /inscricao/:id agora leva para a sala.
  if(squadPages.handle(req,res,u,current)) return;
  // Pix da carteira com o QR no site (29 Dez 2026): só para quem abriu o depósito.
  if(await require("./routes/pix-carteira").handle(req,res,u,current)) return;
  // Hidra AC: página do jogador (/hidra) para parear o PC com a conta.
  if(await hidraRoutes.handleMember(req,res,u,current)) return;
  if(overlayRoutes.handle(req,res,u,current)) return;
  if(publicRoutes.handle(req,res,u)) return;
  if(await apiRoutes.handle(req,res,u)) return;
  if(await accountRoutes.handle(req,res,u)) return;

  if(u.pathname==="/admin"||u.pathname.startsWith("/admin/")) {
    // Quem abre o painel sem sessão entra pelo Discord e volta para a mesma tela.
    if(!current) return redirect(res,method==="GET"?"/admin/login?next="+encodeURIComponent(u.pathname+u.search):"/admin/login");
    // A hora de painel venceu: volta ao login do Discord e retorna para a mesma tela.
    if(!current.isAdmin&&current.adminExpired&&method==="GET") return redirect(res,"/admin/login?next="+encodeURIComponent(u.pathname+u.search));
    // Sessão de painel vencida (30 min sem uso) ou de antes de entrar na lista. Quem está em ADMIN_DISCORD_IDS
    // volta ao login do Discord em vez de ver "Acesso negado" (dono, 2026-12-01). Sem laço: o
    // callback confirma a lista e devolve a sessão já como organização.
    if(!current.isAdmin&&method==="GET"&&config.adminIds.has(String(current.userId))) return redirect(res,"/admin/login?next="+encodeURIComponent(u.pathname+u.search));
    // Enviou um formulário com a hora de painel vencida: avisa o motivo em vez de parecer falta de permissão.
    if(!current.isAdmin&&current.adminExpired) return errorPage(res,403,"O seu acesso ao painel venceu (cai após 30 minutos sem uso, por segurança). Abra o Painel de novo para entrar pelo Discord e repita o envio.");
    if(!current.isAdmin) return errorPage(res,403,"Acesso exclusivo da organização. Seu perfil pessoal está em Minha conta.");
    if(await hidraRoutes.handleAdmin(req,res,u,current)) return;
    if(await hermesRoutes.handleAdmin(req,res,u,current)) return;
    if(await require("./routes/admin-security").handle(req,res,u,current)) return;
    if(await require("./routes/admin-jogos").handle(req,res,u,current)) return;
    if(await adminRoutes.handle(req,res,u,current)) return;
  }
  return errorPage(res,404,"Página não encontrada.");
}

/**
 * Quem chega pelo subdomínio padrão da hospedagem (*.squareweb.app) vai para o
 * domínio oficial (PUBLIC_BASE_URL), mantendo caminho e consulta. Devolve ""
 * quando não há o que redirecionar.
 */
function legacyHostRedirect(req,base=config.publicBaseUrl) {
  if(req.method!=="GET"&&req.method!=="HEAD")return "";
  if(!base)return "";
  // Atrás do proxy da hospedagem, o endereço que a pessoa digitou pode vir em X-Forwarded-Host.
  const forwarded=String(req.headers["x-forwarded-host"]||"").split(",")[0].trim();
  const host=String(forwarded||req.headers.host||"").toLowerCase().replace(/:\d+$/,"");
  if(!host.endsWith(".squareweb.app"))return "";
  let official;
  try {official=new URL(base);} catch {return "";}
  if(official.hostname.toLowerCase()===host)return "";
  const target=String(req.url||"/");
  // Só caminhos locais: nada de "//outro-site" virar destino.
  if(!target.startsWith("/")||target.startsWith("//")||/[\r\n\\]/.test(target))return official.origin+"/";
  return official.origin+target;
}

function createHttp() {
  // Prazos do servidor: conexão lenta ou parada não prende o processo (Slowloris).
  const server=http.createServer({requestTimeout:120000,headersTimeout:20000,keepAliveTimeout:5000,connectionsCheckingInterval:5000},(req,res)=>{
    // Rede de segurança: qualquer falha inesperada responde 500 em vez de deixar a conexão pendurada.
    handleRequest(req,res).catch(error=>{
      console.error("[HTTP] falha inesperada:",error&&error.message);
      try{if(!res.headersSent)errorPage(res,500,"Houve uma falha ao processar a solicitação.");else res.end();}catch{res.destroy();}
    });
  });
  server.timeout=120000;
  server.maxConnections=Math.max(200,Number(process.env.HTTP_MAX_CONNECTIONS)||2000);
  async function handleRequest(req,res){
    let u;
    try {
      u=new URL(req.url,"http://localhost");
      // Painel em endereço secreto (PAINEL_PATH): /admin direto some; links saem trocados para a organização.
      req.__viaPainel=painelPath.inbound(u);
      // /admin/callback NÃO liga a troca aqui: o próprio callback liga só para quem entrou como organização
      // (senão qualquer conta lia o endereço secreto no Location ou na página de erro).
      if(req.__viaPainel)req.__painel=true;
      painelPath.attach(req,res);
      require("./adianta").adianta(req,res,u);
      if(req.method==="GET"&&u.pathname==="/health") return json(res,200,{status:"ok"});
      // Endereço antigo da hospedagem: leva as páginas para o domínio oficial.
      // Só GET/HEAD; saúde (acima) e webhooks (POST) continuam atendidos aqui.
      const legacy=legacyHostRedirect(req);
      if(legacy){res.writeHead(301,headers({Location:legacy}));return res.end();}
      if(servePlayerProfilePhoto(req,res,u.pathname))return;
      // Capas de campeonato guardadas no site (antes eram links do Discord que expiravam), 2026-12-12.
      if(require("./banner-cache").serveBanner(req,res,u.pathname))return;
      // One allowlisted handler for all versioned public CSS/JS files.
      if(serveAsset(req,res,u.pathname,u.searchParams,send))return;
      if(req.method==="POST"&&u.pathname==="/webhooks/mercadopago") return await onWebhook(req,res,u);
      // Saque automático (22 Dez 2026): o aviso só dispara a conferência na API do Mercado Pago; o corpo não é usado.
      if(req.method==="POST"&&u.pathname==="/webhooks/mercadopago/saque"){
        try{await readBody(req,64000);}catch{}
        require("./mp-saque").onNotification();
        return send(res,200,"OK","text/plain");
      }
      // Asaas (2026-12-12): eventos de cobrança/transferência e a validação de saque. Token no cabeçalho asaas-access-token.
      if(req.method==="POST"&&(u.pathname==="/webhooks/asaas"||u.pathname==="/webhooks/asaas/saque")) return await onAsaas(req,res,u);
      if(req.method==="POST"&&u.pathname==="/webhooks/stripe") return await onStripe(req,res);
      // Hidra AC (anti-cheat): o app do jogador fala com /api/ac/* por token de aparelho, sem cookie.
      if(await hidraRoutes.handleDevice(req,res,u)) return;
      // Cofre colaborativo do Hidra (dono, 2026-12-07): enviar e consultar arquivos com a chave pessoal, sem cookie.
      if(await hidraRoutes.handleColabApi(req,res,u)) return;
      // Hermes Optimizer: o app troca o código do navegador por token e recibo (/api/hermes/*), sem cookie.
      if(await hermesRoutes.handleDevice(req,res,u)) return;
      // API de resultados dos jogos (dono, 2026-12-12): o jogo publica a queda com a pr\u00f3pria chave, sem cookie.
      if(await require("./routes/resultados-api").handle(req,res,u)) return;
    } catch(error) {
      console.error("[HTTP]",error.message);
      if(!res.headersSent) return errorPage(res,400,"Requisição inválida.");
      return res.end();
    }
    let current=null;
    // Ler a sessão toca em dados vindos de fora: uma falha aqui vira "sem sessão", nunca um erro solto.
    try {current=session(req);} catch(error) {console.error("[HTTP] sessão:",error.message);}
    const orgAccount=Boolean(current&&(current.isAdmin||current.adminExpired||config.adminIds.has(String(current.userId))||require("./cofre").allowed(current.userId)));
    if(orgAccount)req.__painel=true;
    // Conta comum que chegou ao endereço secreto do painel: mesma página inexistente de qualquer endereço.
    else if(current&&req.__viaPainel&&!u.pathname.startsWith("/admin/login"))u.pathname=painelPath.HIDDEN;
    // O layout lê este contexto para montar o menu de visitante, membro ou organização.
    // hdSide: menu do Hidra recolhido pela pessoa (cookie bh_hd_side), para a página já vir recolhida, sem pulo ao carregar.
    // ip: chave por IP (segue CF-Connecting-IP) para limites dentro das rotas da API, que não recebem o req.
    await requestContext.run({session:current,path:u.pathname,ip:ipKey(clientIp(req,config.trustProxy)),hdSide:/(?:^|;\s*)bh_hd_side=fechado(?:;|$)/.test(String(req.headers.cookie||""))?"fechado":""},async()=>{
      try {
        await route(req,res,u,current);
      } catch(error) {
        console.error("[HTTP]",error.message);
        if(!res.headersSent) return errorPage(res,error.status||500,error.status===413?error.message:"Houve uma falha ao processar a solicitação.");
        return res.end();
      }
    });
  }
  server.listen(config.port,config.bindHost,()=>console.info(`[HTTP] http://${config.bindHost}:${config.port}`));
  let lastPurge=0;
  const clear=setInterval(()=>{
    store.expirePending();
    // Partida Valendo: quem não pagou no prazo cancela e devolve mesmo com o site de todos fechado (dono, 29 Dez 2026).
    try{require("./partida-valendo").expirar(true);}catch(error){console.error("[valendo] prazo:",error.message);}
    // Sala do time: quem não confirmou presença até 5 min antes sai da chave (dono, 2026-12-10).
    try{const gone=require("./squads").sweepNoShows();if(gone.length)console.info("[SALA] times sem presença removidos:",gone.join(", "));}catch(error){console.error("[SALA] presença:",error.message);}
    // Uma vez por hora: campeonatos encerrados há mais de 7 dias saem do banco (fica o registro leve).
    if(Date.now()-lastPurge>3600000){lastPurge=Date.now();try{const gone=store.purgeFinishedTournaments();if(gone.length)console.info("[ARQUIVO] campeonatos apagados:",gone.join(", "));}catch(error){console.error("[ARQUIVO]",error.message);}
      // Chat: mensagens com mais de 90 dias saem; convites de guilda vencidos e silêncios acabados também.
      try{const n=require("./social").purgeOld();if(n)console.info("[CHAT] mensagens antigas apagadas:",n);}catch(error){console.error("[CHAT]",error.message);}
      // Hidra AC: prints com mais de 7 dias e códigos vencidos.
      try{const n=require("./hidra-ac").purgeOld();if(n)console.info("[HIDRA] prints antigos apagados:",n);}catch(error){console.error("[HIDRA]",error.message);}
      try{const n=require("./hidra-telagem").purgeOld();if(n)console.info("[HIDRA] relatórios antigos apagados:",n);}catch(error){console.error("[HIDRA]",error.message);}
      // Telemetria do HIDRA Optimizer: 30 dias.
      try{const n=require("./hermes-telemetria").purgeOld();if(n)console.info("[TELEMETRIA] relatórios antigos apagados:",n);}catch(error){console.error("[TELEMETRIA]",error.message);}}
    // Hidra AC: Hidra fechado ou parado de responder com o jogo aberto vira alerta (a cada minuto).
    try{require("./hidra-ac").watchdog();}catch(error){console.error("[HIDRA] vigia:",error.message);}
    // Auditoria do Hidra zera à meia-noite de Brasília (dono, 2026-12-03).
    try{const n=require("./hidra-ac").auditMidnight();if(n)console.info("[HIDRA] auditoria zerada à meia-noite:",n);}catch(error){console.error("[HIDRA] auditoria:",error.message);}
    loginLimiter.sweep();
    writeLimiter.sweep();
    require("./routes/resultados-api").sweep();
  },60000);
  clear.unref();
  // Backup automatico do SQLite (Fase 12), se configurado.
  const backups=require("./backup").scheduleBackups({
    db:store.db,dir:require("node:path").join(require("node:path").dirname(config.dbPath),"backups"),
    intervalHours:config.backupIntervalHours,keep:config.backupKeep
  });
  // VirusTotal do Hidra: só liga com VIRUSTOTAL_API_KEY na Square (consulta só impressão digital, até 4/min).
  const vt=require("./hidra-virustotal");vt.start();
  // Análise semanal do cofre (dono, 2026-12-07): separa os arquivos novos para a análise de segunda baixar sozinha.
  const analise=require("./hidra-analise");analise.start();
  const close=server.close.bind(server);
  server.close=cb=>{backups.stop();vt.stop();analise.stop();return close(cb);};
  return server;
}
module.exports={createHttp,processMercadoPagoEvent,legacyHostRedirect};
