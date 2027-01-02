"use strict";
// Rotas de conta/Discord OAuth: primeiro login cadastra, login futuro recupera.
// Acessos persistentes no SQLite com cookie aleatorio cujo hash e salvo no banco.
const crypto=require("node:crypto");
const {URLSearchParams}=require("node:url");
const {config}=require("./config");
const qr=require("./qr");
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
const newRegistration=require("../web/components/registration");
const {loginScreen}=require("../web/components/login");
const licensing=require("./licensing");
const guildUploads=require("./guild-uploads");
const playerProfileUploads=require("./player-profile-uploads");
const {createLimiter}=require("./rate-limit");
const API="https://discord.com/api/v10";
const SESSION_COOKIE="winnerscup_session",STATE_COOKIE="winnerscup_oauth";
const validId=x=>/^\d{16,22}$/.test(String(x||""));
const htmlType="text/html; charset=utf-8";
/*
 * Pagamento fora do site (2026-12-12): a CSP tem form-action 'self', e o Chrome bloqueia em silêncio o redirect
 * de um formulário para outro domínio. Por isso a compra responde uma página curta que segue sozinha
 * (meta refresh, que não é envio de formulário) e tem um link para clicar. Só aceita URL https já conferida.
 */
function payHandoff(send,res,url,where){
  const {html:h}=require("./security");
  const safe=h(String(url));
  const body=`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><meta http-equiv="refresh" content="0;url=${safe}"><title>BLACK HOLE</title><link rel="stylesheet" href="${h(require("./static-assets").assetUrl("pay-handoff.css"))}"></head>
<body><main><span class="bh-ph-spin" aria-hidden="true"></span><p>Indo para o ${h(where)}…</p><p><a href="${safe}">Clique aqui se não abrir sozinho</a></p></main></body></html>`;
  send(res,200,body,htmlType,{"Cache-Control":"no-store","Referrer-Policy":"no-referrer"});
}
const UPLOAD_BUSY="Já há um envio de imagem em andamento. Aguarde terminar.";
// Mensagens de erro do painel de carreira: a URL só carrega a chave, nunca o texto.
// Map (e não objeto) para "constructor", "__proto__" etc. não acharem nada.
const SETTINGS="/minha-conta/configuracoes";
const SETTINGS_ACCENT="/minha-conta/configura%C3%A7%C3%B5es";
// Meu perfil › Aparência (dono, 2026-12-06): fundo, moldura, efeito do nome e 3 medalhas.
const APARENCIA="/minha-conta/aparencia";
// Meu perfil › Missões (dono, 2026-12-06): XP, missões com Resgatar e o passe da temporada.
const MISSOES="/minha-conta/missoes";
const BOXES="/minha-conta/boxes";   // Box ganhas jogando (dono, 2 Jan 2027)
const CAREER_ERRORS=new Map([
  ["tamanho",`A imagem deve ter no máximo ${Math.round(playerProfileUploads.PLAYER_MAX_IMAGE_BYTES/1048576)} MB.`],
  ["formato","Envie uma imagem PNG, JPEG ou WebP válida."],
  ["formulario","Não foi possível ler o formulário. Tente de novo."],
  ["ocupado",UPLOAD_BUSY],
  ["lotado","Muitos envios de imagem agora. Tente de novo em instantes."]
]);
const referrals=require("./referrals");
// ?erro= da Loja, dos Afiliados e da página de links (auditoria, 2026-12-06): mesma regra do
// painel de carreira. A URL leva só a CHAVE; o texto sai deste mapa fixo. Chave desconhecida
// não mostra nada, então ninguém monta um link oficial com aviso falso ("faça o Pix para...").
const FLASH_ERRORS={
  loja:new Map([
    ["produto","Produto indisponível para compra com a carteira."],
    ["saldo","Saldo insuficiente para este plano. Deposite pela carteira e tente de novo."],
    ["codigo-seu","Este código é seu: use o código de outra pessoa ou deixe o campo vazio."],
    ["codigo","Código de afiliado não encontrado. Confira ou deixe o campo vazio."],
    ["vitalicio","Você já tem o plano vitalício: não precisa comprar de novo. Nenhuma cobrança foi feita."],
    ["repetida","Esta compra já foi feita agora há pouco. Confira seus planos antes de comprar de novo."],
    ["falha","Não foi possível pagar com a carteira. Tente de novo."]
  ]),
  saque:new Map([
    ["valor","Valor inválido. Use reais, por exemplo 25 ou 25,50."],
    ["minimo",`O saque mínimo é ${referrals.money(referrals.MIN_WITHDRAWAL_CENTS)}.`],
    ["cpf","Informe um CPF válido. Por enquanto o saque é só para chave Pix CPF."],
    ["cpf-ligado","Sua conta já está ligada a outro CPF. O saque só vai para o CPF cadastrado."],
    ["cpf-outra-conta","Esse CPF já está ligado a outra conta."],
    ["em-andamento","Você já tem um saque em andamento. Espere ele ser pago para pedir outro."],
    ["saldo","O valor é maior que o seu saldo disponível."],
    // Texto fixo (os dias e o valor sacável aparecem na própria página, calculados no servidor).
    ["carencia","Dinheiro depositado só pode ser sacado alguns dias depois do depósito. Até lá você pode usar esse valor no site."],
    ["pausado",require("./situacoes").PAUSADO],
    ["senha","Senha de saque errada. Depois de 5 erros seguidos ela trava por 1 hora."],
    ["senha-vazia","Digite sua senha de saque."],
    ["senha-travada","Muitas senhas erradas. Espere 1 hora e tente de novo."],
    ["sem-senha","Primeiro cadastre seu CPF e sua senha de saque na carteira."],
    ["espera","Por segurança, o saldo ainda não pode sair. Veja na carteira quando libera."],
    ["falha","Não foi possível pedir o saque. Tente de novo."]
  ]),
  links:new Map([
    ["conta","Conta não encontrada."],
    ["handle-vazio","Escolha um endereço: a página de links fica sempre no ar."],
    ["handle-formato","Use de 3 a 20 letras, números, ponto ou _ (sem começar nem terminar com eles)."],
    ["handle-reservado","Esse @ é reservado. Escolha outro."],
    ["handle-em-uso","Esse @ já está em uso."],
    ["handle-recente","Esse @ foi usado por outra conta há pouco tempo. Escolha outro."],
    ["link-https","Cada link precisa começar com https://"],
    ["link-nome","Dê um nome para cada link."],
    ["falha","Não foi possível salvar. Tente de novo."]
  ])
};
// Mensagem conhecida dos módulos -> chave. Erro fora da lista vira "falha" e fica no log do servidor.
const FLASH_MATCH={
  loja:[[/^Produto indisponível/,"produto"],[/^Saldo insuficiente/,"saldo"],[/^Este código é seu/,"codigo-seu"],[/^Código não encontrado/,"codigo"],[/^Voc\u00ea já tem o plano vitalício/,"vitalicio"],[/^Esta compra já foi feita agora/,"repetida"]],
  saque:[[/^Valor inválido/,"valor"],[/^O saque mínimo/,"minimo"],[/^Informe um CPF válido/,"cpf"],
    [/^Sua conta já está ligada ao CPF/,"cpf-ligado"],[/^Esse CPF já está ligado a outra conta/,"cpf-outra-conta"],
    [/^Você já tem um saque em andamento/,"em-andamento"],[/^O valor é maior que o seu saldo/,"saldo"],
    [/^Dinheiro depositado só pode ser sacado/,"carencia"],[/^Seu saque está pausado/,"pausado"],
    [/^Senha errada/,"senha"],[/^Digite sua senha/,"senha-vazia"],[/^Muitas senhas erradas/,"senha-travada"],[/^Primeiro cadastre/,"sem-senha"],[/^Por segurança, o saldo/,"espera"]],
  links:[[/^Conta não encontrada/,"conta"],[/^Escolha um endereço/,"handle-vazio"],[/^Use de 3 a 20/,"handle-formato"],
    [/reservado/,"handle-reservado"],[/já está em uso/,"handle-em-uso"],[/^Esse @ foi usado por outra conta/,"handle-recente"],[/precisa começar com https/,"link-https"],[/^Dê um nome/,"link-nome"]]
};
function flashKey(kind,error){
  const text=String(error&&error.message||"");
  const found=FLASH_MATCH[kind].find(([re])=>re.test(text));
  if(found)return found[1];
  console.warn(`[${kind}] erro sem mensagem conhecida:`,text.slice(0,200));
  return "falha";
}
const flashText=(kind,key)=>FLASH_ERRORS[kind].get(String(key||""))||"";
const playerCard=require("./player-card");
const REF_COOKIE="bh_ref";
function createAccountRoutes({send,redirect,errorPage,readBody,cookies,cookie,refreshAnnouncement}) {
  const uploadLimiter=createLimiter({limit:10});
  // Pedidos de vínculo de jogador: no máximo 10 por conta a cada hora.
  const claimLimiter=createLimiter({limit:10,windowMs:3600000});
  // Envios multipart em leitura por conta e os únicos endereços que aceitam arquivo.
  const activeUploads=new Map();
  const MULTIPART_PATHS=new Set(["/guildas/criar","/guildas/logo","/perfil/jogo"]);
  const qrCache=new Map();
  // Cartão de jogador em PNG (src/player-card.js guarda a imagem por 5 minutos).
  // Aberto ao visitante, então tem limite por IP (o desenho custa CPU) e, em player-card.js,
  // no máximo 2 desenhos ao mesmo tempo no processo: o excesso recebe 503 com Retry-After.
  const cardLimiter=createLimiter({limit:30,maxKeys:20000});
  const cardBusy=(res,status,retry)=>send(res,status,require("../web/views").message("Não foi possível concluir",
    "Muitos pedidos de cartão agora. Aguarde alguns segundos e tente de novo."),undefined,{"Retry-After":String(retry)});
  async function sendCard(req,res,discordId,u){
    const kit=require("./http-kit");
    const limit=cardLimiter.hit(kit.ipKey(kit.clientIp(req,config.trustProxy))||"x");
    if(!limit.ok){cardBusy(res,429,limit.retryAfter);return;}
    if(!community.account(discordId)){errorPage(res,404,"Perfil inexistente.");return;}
    if(!playerCard.available()){errorPage(res,503,"O cartão está indisponível agora. Tente de novo em alguns minutos.");return;}
    let png;
    try{png=await playerCard.pngFor(discordId);}catch(e){
      if(e&&e.busy){cardBusy(res,503,5);return;}
      console.warn("[cartão] falha ao desenhar:",e.message);
      errorPage(res,503,"O cartão está indisponível agora. Tente de novo em alguns minutos.");return;
    }
    if(!png){errorPage(res,404,"Perfil inexistente.");return;}
    const headers={"Cache-Control":"public, max-age=300"};
    if(u.searchParams.has("baixar"))headers["Content-Disposition"]=`attachment; filename="cartao-blackhole-${discordId}.png"`;
    send(res,200,png,"image/png",headers);
  }
  // QR em PNG (auditoria, 2026-12-06): o desenho é feito em JS e as rotas são abertas ao visitante.
  // Limite por IP em TODAS as rotas que desenham QR em PNG (convite, perfil e @nick), como o cartão.
  const qrPngLimiter=createLimiter({limit:30,maxKeys:20000});
  function qrPngBlocked(req,res){
    const kit=require("./http-kit");
    const limit=qrPngLimiter.hit(kit.ipKey(kit.clientIp(req,config.trustProxy))||"x");
    if(limit.ok)return false;
    send(res,429,require("../web/views").message("Não foi possível concluir",
      "Muitos pedidos de QR Code agora. Aguarde um minuto e tente de novo."),undefined,{"Retry-After":String(limit.retryAfter)});
    return true;
  }
  const previewLimiter=createLimiter({limit:60});
  // Página de links: cada pessoa conta 1 visita / 1 clique por link a cada 30 min.
  const hubCountLimiter=createLimiter({limit:1,windowMs:1800000,maxKeys:50000});
  const guildPosts=new Set(["/guildas/criar","/guildas/plano/pagar","/guildas/plano/pix","/guildas/entrar","/guildas/logo","/guildas/editar",
    "/guildas/transferir","/guildas/excluir","/guildas/convite","/guildas/convite/criar",
    "/guildas/convite/revogar","/guildas/membro/cargo","/guildas/membro/jogos","/guildas/jogos","/guildas/sair","/guildas/remover",
    "/guildas/pedido","/guildas/pedido/decidir","/guildas/pedido/cancelar","/guildas/entrada","/guildas/entrar-aberta",
    // Times, sublíderes, taxa e plano da guilda (dono, 2026-12-05).
    "/guildas/time/salvar","/guildas/time/excluir","/guildas/sublider","/guildas/taxa","/guildas/plano",
    // Pedir jogador emprestado (dono, 15 Dez).
    "/guildas/emprestimo","/guildas/emprestimo/decidir","/guildas/emprestimo/cancelar"]);
  const wantsJson=req=>String(req.headers["x-requested-with"]||"").toLowerCase()==="fetch";
  const guildJson=(res,status,data)=>send(res,status,JSON.stringify(data),"application/json; charset=utf-8");
  const guildError=(req,res,status,message)=>wantsJson(req)?guildJson(res,status,{ok:false,error:message}):errorPage(res,status,message);
  const guildDone=(req,res,destination,data={},status=200)=>wantsJson(req)?
    guildJson(res,status,{ok:true,redirect:destination,...data}):redirect(res,destination);
  function ownedGuild(id,userId){
    const g=community.guild(id);
    if(!g||g.owner_discord_id!==userId){const error=new Error("Somente o líder pode configurar esta guilda.");error.statusCode=403;throw error;}
    return g;
  }
  function checkUploadRate(userId){
    const result=uploadLimiter.hit(userId);
    if(!result.ok){const error=new Error("Muitos envios de imagem. Aguarde um minuto e tente novamente.");error.statusCode=429;throw error;}
  }
  function editLogo(g,userId,file){
    const logo=guildUploads.saveGuildLogo(g.id,file);
    try {community.editGuild(g.id,userId,{name:g.name,tag:g.tag,description:g.description,gameId:g.game_id,logoUrl:logo});}
    catch(error){guildUploads.removeGuildLogo(logo);throw error;}
    if(g.logo_url!==logo)guildUploads.removeGuildLogo(g.logo_url);
    return logo;
  }
  const syncDiscordAnnouncement=tournamentId=>{
    if(typeof refreshAnnouncement!=="function")return;
    queueMicrotask(()=>Promise.resolve().then(()=>refreshAnnouncement(tournamentId))
      .catch(error=>console.warn("[site registration announcement]",String(error?.message||"Erro").slice(0,160))));
  };
  // Só ação da pessoa segura a sessão de painel aberta (dono, 30 Dez 2026): envio ou abrir página. Busca em segundo plano
  // (chat, convites, salas, avisos) não conta; recarga automática também não: a tela marca com o cookie bh_auto antes de recarregar.
  const usoDaPessoa=req=>{
    if(req.method!=="GET"&&req.method!=="HEAD")return true;
    if(cookies(req).bh_auto)return false;
    const q=req.headers||{},modo=q["sec-fetch-mode"],alvo=q["sec-fetch-dest"];
    return modo?modo==="navigate"&&(!alvo||alvo==="document"):/text\/html/i.test(String(q.accept||""));
  };
  const getSession=req=>community.getSession(cookies(req)[SESSION_COOKIE],{uso:usoDaPessoa(req)});
  const invalid=(res,message)=>errorPage(res,403,message);
  // Para onde ir depois do login. returnTo já chega validado como caminho interno.
  // Quem não é da organização nunca é devolvido para dentro de /admin.
  // Compara só o CAMINHO: "/admin?x" e "/admin#x" também são painel (senão a conta comum era
  // devolvida para lá e o Location saía com o endereço secreto do painel).
  const panelTarget=returnTo=>{
    const p=String(returnTo||"").split(/[?#]/)[0];
    return Boolean(p)&&(p==="/admin"||p.startsWith("/admin/")||require("./cofre").isCofrePath(p));
  };
  // Jogo padrão (dono, 29 Dez 2026): quem escolheu um jogo cai nele; os outros, no próprio perfil.
  const paginaInicial=userId=>require("./player-hub").paginaPadrao(userId)||"/minha-conta";
  function afterLogin(destination,isAdmin,returnTo,userId) {
    const wantsAdmin=panelTarget(returnTo);
    if(isAdmin&&(destination==="admin"||wantsAdmin)) return wantsAdmin?returnTo:"/admin";
    // Regra do dono (2026-11-20): quem cria a conta ou entra cai direto no próprio perfil.
    // Só segue para outro lugar quando o login foi pedido no meio de uma ação (inscrição, guilda...).
    return returnTo&&!wantsAdmin?returnTo:paginaInicial(userId);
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
    // Admin por ID (lista fixa/ADMIN_DISCORD_IDS) só com verificação em duas etapas ligada na
    // conta do Discord (dono, 2026-12-01: "ninguém se passar por mim"). O ID vem do próprio
    // Discord pelo OAuth, nunca do navegador; a 2FA protege se a senha do Discord vazar.
    // A regra vale para TODO caminho que dá painel: lista de admins e dono do servidor (auditoria,
    // 2026-12-06). Sem 2FA a pessoa entra como conta comum; quem pediu o painel recebe a instrução.
    const adminById=config.adminIds.has(user.id);
    const mfaOk=user.mfa_enabled===true;
    let ownerOfGuild=false;
    const wantsPanel=destination==="admin"||panelTarget(returnTo);
    // O acesso ao painel de organização depende de permissões do servidor,
    // independentemente do direito de ter uma conta no site.
    let loginGuilds=null;
    try {
      const guildsResponse=await fetch(API+"/users/@me/guilds",{
        headers:discordHeaders,signal:AbortSignal.timeout(10000)
      });
      if(guildsResponse.ok) {
        const guilds=await guildsResponse.json();
        loginGuilds=Array.isArray(guilds)?guilds:null;
        const g=Array.isArray(guilds)?guilds.find(x=>x.id===config.guildId):null;
        // Painel só para o DONO do servidor (ou quem está em ADMIN_DISCORD_IDS). Cargo com
        // "Gerenciar servidor"/"Administrador" NÃO abre o painel: isso liberava para gente demais.
        ownerOfGuild=Boolean(g&&g.owner===true);
      }
    }catch {/* Contas normais continuam podendo entrar sem a lista de servidores. */}
    const orgCandidate=adminById||ownerOfGuild;
    if(orgCandidate&&!mfaOk&&wantsPanel)
      return invalid(res,"Para abrir o painel, ative a verificação em duas etapas (2FA) na sua conta do Discord: Configurações > Minha conta > Ativar autenticação em duas etapas. Depois entre de novo.");
    const isAdmin=orgCandidate&&mfaOk;
    // Programa de afiliados: conta NOVA criada depois de abrir um link /c/CODIGO fica ligada
    // a quem convidou. Quem já tinha conta não muda de "padrinho".
    const isNewAccount=!community.account(user.id);
    community.syncDiscordProfile(user);
    // Aba Discord do Hidra AC (dono, 2026-12-02): guarda os servidores da conta para a staff procurar servidor de cheat.
    if(loginGuilds){try{require("./hidra-discord").saveGuilds(user.id,loginGuilds);}catch(error){console.error("[HIDRA] servidores do Discord:",error.message);}}
    const refCode=cookies(req)[REF_COOKIE];
    if(isNewAccount&&refCode){try{referrals.attachReferral(user.id,refCode);}catch{/* convite inválido: segue o login */}}
    // Contas ligadas (dono, 2026-12-03): marca do navegador + internet, embaralhadas, para achar conta secundária.
    const links=require("./contas-ligadas");
    const navMark=links.validBrowserId(cookies(req)[links.BROWSER_COOKIE])?cookies(req)[links.BROWSER_COOKIE]:links.newBrowserId();
    try{const kit=require("./http-kit");links.record(user.id,{browserId:navMark,ip:kit.ipKey(kit.clientIp(req,config.trustProxy))});}
    catch(error){console.error("[CONTAS] marca do login:",error.message);}
    // Banido da plataforma (dono, 29 Dez 2026): não entra. O ADM desfaz em Resolver situação.
    if(require("./situacoes").banido(user.id)){errorPage(res,403,"Esta conta foi banida da Black Hole. Para contestar, fale com a staff no Discord.");return true;}
    const authSession=community.newSession(user.id,isAdmin);
    // Endereço secreto do painel no Location só para quem acabou de entrar como organização.
    req.__painel=isAdmin;
    return redirect(res,afterLogin(destination,isAdmin,returnTo,user.id),{
      "Set-Cookie":[cookie(SESSION_COOKIE,authSession.token,14*86400),cookie(STATE_COOKIE,"",0),cookie(links.BROWSER_COOKIE,navMark,links.BROWSER_MAX_AGE),...(refCode?[cookie(REF_COOKIE,"",0)]:[])]
    });
  }
  function checkCsrf(req,res,session,form) {
    const token=form.get("csrf")||"";
    if(!session||!/^[a-f0-9]{64}$/.test(token)||
       !crypto.timingSafeEqual(Buffer.from(token,"hex"),Buffer.from(session.csrf,"hex"))) {
      if(req.url?.startsWith("/guildas/"))guildError(req,res,403,"Sessão ou token de segurança expirado. Entre novamente.");
      else invalid(res,"Sessão ou token de segurança expirado. Entre novamente.");
      return false;
    }
    if(req.headers["sec-fetch-site"]==="cross-site") {
      if(req.url?.startsWith("/guildas/"))guildError(req,res,403,"Solicitação externa não permitida.");
      else invalid(res,"Solicitação externa não permitida.");
      return false;
    }
    return true;
  }
  async function handle(req,res,u) {
    const path=u.pathname;
    const method=req.method;
    if(path.startsWith("/uploads/guildas/")){
      // Logo de guilda aparece nas páginas abertas ao visitante.
      if(guildUploads.serveGuildLogo(req,res,path))return true;
      errorPage(res,404,"Imagem inexistente.");return true;
    }
    if(path==="/guildas/preview"){
      if(!getSession(req)){guildJson(res,401,{ok:false,error:"Entre com Discord para continuar."});return true;}
      if(method!=="GET"){guildJson(res,405,{ok:false,error:"Método não permitido."});return true;}
      const limit=previewLimiter.hit(getSession(req).userId);
      if(!limit.ok){guildJson(res,429,{ok:false,error:"Muitas consultas. Aguarde um minuto."});return true;}
      try {guildJson(res,200,{ok:true,guild:community.peekInvite(u.searchParams.get("c"))});}
      catch {guildJson(res,400,{ok:false,error:"Convite inválido, expirado ou revogado."});}
      return true;
    }
    if(method==="GET"&&["/entrar","/login","/cadastrar","/admin/login","/entrar/discord"].includes(path)) {
      const returnTo=safeReturnPath(u.searchParams.get("next"));
      // Levar o destino administrativo até begin() não concede permissão:
      // callback e afterLogin continuam verificando a identidade no Discord.
      const destination=path==="/admin/login"||
        (path==="/entrar/discord"&&u.searchParams.get("destination")==="admin")?"admin":"account";
      if(destination!=="admin"&&getSession(req))return redirect(res,returnTo||paginaInicial(getSession(req).userId)),true;
      if(path==="/entrar/discord")await begin(res,destination,returnTo);
      else send(res,200,loginScreen({next:returnTo,destination}));
      return true;
    }
    if(method==="GET"&&path==="/admin/callback"){await callback(req,res,u);return true;}
    if(method==="GET"&&path==="/recuperar-conta"){send(res,200,social.recovery());return true;}
    if(path==="/sair"||path==="/admin/logout") {
      const session=getSession(req);
      if(!session){redirect(res,"/");return true;}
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
      // Site aberto: quem sai volta para a página inicial, não para a tela de login.
      redirect(res,"/",{"Set-Cookie":[cookie(SESSION_COOKIE,"",0),cookie(STATE_COOKIE,"",0)]});
      return true;
    }
    // Cartão de jogador em PNG (dono, 2026-12-06): o mesmo desenho do site e do /perfil do bot.
    const profileCard=/^\/perfil\/(\d{16,22})\/cartao\.png$/.exec(path);
    if(method==="GET"&&profileCard){await sendCard(req,res,profileCard[1],u);return true;}
    // QR Code do perfil público (SVG para a tela, PNG para baixar e usar em lives).
    const profileQr=/^\/perfil\/(\d{16,22})\/qr\.(svg|png)$/.exec(path);
    if(method==="GET"&&profileQr){
      if(profileQr[2]!=="svg"&&qrPngBlocked(req,res))return true;
      if(!community.account(profileQr[1])){errorPage(res,404,"Perfil inexistente.");return true;}
      const host=String(req.headers.host||"");
      const origin=config.publicBaseUrl||(/^[a-z0-9.-]+(?::\d+)?$/i.test(host)?"http://"+host:"");
      if(!origin){errorPage(res,400,"Endereço do site indisponível.");return true;}
      const target=origin+"/perfil/"+profileQr[1];
      const cache={"Cache-Control":"public, max-age=3600"};
      const key=profileQr[2]+":"+target;
      let image=qrCache.get(key);
      if(!image){
        image=profileQr[2]==="svg"?qr.svg(target):qr.png(target,16);
        if(qrCache.size>=200)qrCache.delete(qrCache.keys().next().value);
        qrCache.set(key,image);
      }
      if(profileQr[2]==="svg")send(res,200,image,"image/svg+xml; charset=utf-8",cache);
      else send(res,200,image,"image/png",{...cache,"Content-Disposition":'attachment; filename="qrcode-perfil-blackhole.png"'});
      return true;
    }
    // QR do link de convite de afiliado (dono, 2026-12-04): /c/CODIGO/qr.svg|png.
    const inviteQr=/^\/c\/([A-HJ-NP-Z2-9]{6})\/qr\.(svg|png)$/.exec(path);
    if(method==="GET"&&inviteQr){
      if(inviteQr[2]!=="svg"&&qrPngBlocked(req,res))return true;
      // Só desenha o QR de convite que existe (como o overlay faz): código inventado = 404, sem desenho.
      if(!referrals.ownerOfCode(inviteQr[1])){errorPage(res,404,"Convite inexistente.");return true;}
      const host=String(req.headers.host||"");
      const origin=config.publicBaseUrl||(/^[a-z0-9.-]+(?::\d+)?$/i.test(host)?"http://"+host:"");
      if(!origin){errorPage(res,400,"Endereço do site indisponível.");return true;}
      const target=origin.replace(/\/+$/,"")+"/c/"+inviteQr[1];
      const cache={"Cache-Control":"public, max-age=3600"};
      const key=inviteQr[2]+":"+target;
      let image=qrCache.get(key);
      if(!image){
        image=inviteQr[2]==="svg"?qr.svg(target):qr.png(target,16);
        if(qrCache.size>=200)qrCache.delete(qrCache.keys().next().value);
        qrCache.set(key,image);
      }
      if(inviteQr[2]==="svg")send(res,200,image,"image/svg+xml; charset=utf-8",cache);
      else send(res,200,image,"image/png",{...cache,"Content-Disposition":'attachment; filename="convite-blackhole.png"'});
      return true;
    }
    // Página de links /@nick (estilo Linktree, dono 2026-12-05): visitas e cliques contados
    // uma vez por pessoa a cada 30 min (o próprio dono não conta), QR para lives.
    const atPage=/^\/@([a-z0-9_.]{3,20})(?:\/(?:ir\/([a-z0-9]{1,12})|qr\.(svg|png)|(cartao)\.png))?$/i.exec(path);
    if(method==="GET"&&atPage){
      const hubMod=require("./player-hub");
      const id=hubMod.byHandle(atPage[1]);
      const account=id&&community.account(id);
      if(!account){errorPage(res,404,"Essa página de links não existe.");return true;}
      // @ antigo (trocado há menos de 90 dias, auditoria 2026-12-06): 301 para o @ novo, mesmo complemento.
      // Sem cache no navegador: depois dos 90 dias o @ pode ser de outra conta.
      const currentHandle=hubMod.hub(id).handle;
      if(currentHandle&&currentHandle!==atPage[1].toLowerCase()){
        send(res,301,"",undefined,{Location:"/@"+currentHandle+path.slice(2+atPage[1].length)+u.search});return true;
      }
      if(atPage[4]){await sendCard(req,res,id,u);return true;}
      const handle=atPage[1].toLowerCase();
      const viewer=getSession(req);
      const own=Boolean(viewer&&viewer.userId===id);
      const kit=require("./http-kit");
      const who=kit.ipKey(kit.clientIp(req,config.trustProxy))||"x";
      if(atPage[2]){
        const hhMod=require("./afiliados-hh");
        const ir=atPage[2].toLowerCase();
        // Os 2 bot\u00f5es do afiliado (16 Dez 2026): mesmo c\u00f3digo, um leva ao Optimizer e o outro ao Security.
        const link=(ir==="hidra"||ir==="security")&&hhMod.termsAccepted(id)?{key:ir,url:"/hh/"+hhMod.summary(id).code+(ir==="security"?"?ir=security":"")}
          :hubMod.linksOf(account).find(l=>l.key===atPage[2].toLowerCase());
        if(!link){redirect(res,"/@"+handle);return true;}
        if(!own&&hubCountLimiter.hit("c|"+who+"|"+id+"|"+link.key).ok)hubMod.trackClick(id,link.key);
        redirect(res,link.url,{"Cache-Control":"no-store","Referrer-Policy":"no-referrer"});return true;
      }
      if(atPage[3]){
        if(atPage[3]!=="svg"&&qrPngBlocked(req,res))return true; // "PNG" maiúsculo também desenha PNG
        const host=String(req.headers.host||"");
        const origin=config.publicBaseUrl||(/^[a-z0-9.-]+(?::\d+)?$/i.test(host)?"http://"+host:"");
        if(!origin){errorPage(res,400,"Endereço do site indisponível.");return true;}
        const target=origin.replace(/\/+$/,"")+"/@"+handle;
        const key=atPage[3]+":"+target;
        let image=qrCache.get(key);
        if(!image){
          image=atPage[3]==="svg"?qr.svg(target):qr.png(target,16);
          if(qrCache.size>=200)qrCache.delete(qrCache.keys().next().value);
          qrCache.set(key,image);
        }
        const cache={"Cache-Control":"public, max-age=3600"};
        if(atPage[3]==="svg")send(res,200,image,"image/svg+xml; charset=utf-8",cache);
        else send(res,200,image,"image/png",{...cache,"Content-Disposition":`attachment; filename="qrcode-${handle.replace(/[^a-z0-9_]/g,"_")}.png"`});
        return true;
      }
      if(!own&&hubCountLimiter.hit("v|"+who+"|"+id).ok)hubMod.trackView(id);
      send(res,200,require("../web/components/links-page").linksPage(account,{own}));return true;
    }
    const publicProfile=/^\/perfil\/(\d{16,22})$/.exec(path);
    if(method==="GET"&&publicProfile){send(res,200,newProfile.playerProfile(publicProfile[1]));return true;}
    // Planos da guilda (dono, 2026-12-05): aberto para ver; assinar é só do líder (POST /guildas/plano).
    const guildPlan=/^\/guilda\/(\d+)\/plano$/.exec(path);
    if(method==="GET"&&guildPlan){
      const g=community.guild(Number(guildPlan[1]));
      if(!g){errorPage(res,404,"Guilda inexistente.");return true;}
      send(res,200,require("../web/components/guild-teams").planPage(g,getSession(req)));return true;
    }
    const publicGuild=/^\/guilda\/(\d+)$/.exec(path);
    if(method==="GET"&&publicGuild) {
      const g=community.guild(Number(publicGuild[1]));
      if(!g){errorPage(res,404,"Guilda inexistente.");return true;}
      send(res,200,newGuilds.guildPage(g,getSession(req),{teamId:u.searchParams.get("time"),tab:u.searchParams.get("aba"),selectedGame:u.searchParams.get("jogo"),loanSent:u.searchParams.get("emprestimo")==="enviado"}));return true;
    }
    const siteSignup=/^\/inscricao\/(\d+)$/.exec(path);
    const isGuildPost=guildPosts.has(path);
    const isPlayerProfilePost=path==="/perfil/jogo";
    const isAccount=isGuildPost||Boolean(siteSignup)||path==="/minha-conta"||path===SETTINGS||path===SETTINGS_ACCENT||path===APARENCIA||path===MISSOES||path===BOXES||path==="/minhas-guildas"||path==="/launcher/guilda"||path==="/afiliados"||path==="/otimizador/afiliados"||path==="/otimizador/afiliados/termos"||path==="/otimizador/afiliados/bio"||path==="/guildas"||path==="/loja"||path==="/loja/checkout"||path==="/loja/pix-criar"||require("./routes/criar").isCriarPath(path)||require("./routes/valendo").isPath(path)||require("./routes/diario").isPath(path)||
      ["/perfil/editar","/perfil/ficha","/perfil/handle","/perfil/links","/perfil/hub","/perfil/jogo-padrao","/perfil/jogo","/perfil/jogo/remover","/guildas/criar","/guildas/entrar",
        "/guildas/convite","/guildas/sair","/guildas/remover",
        "/guildas/editar","/guildas/transferir","/guildas/excluir",
        "/jogador/solicitar","/jogador/aprovar","/jogador/rejeitar","/jogador/cancelar",
        "/inscricao/confirmar","/inscricao/cancelar","/loja/comprar","/loja/carteira","/loja/afiliado","/afiliados/saque","/afiliados/hermes/aceitar"].includes(path);
    if(!isAccount)return false;
    const session=getSession(req);
    // Vitrine aberta: o visitante vê a loja e a lista de guildas; agir pede login.
    if(!session&&method==="GET"&&path==="/guildas") {send(res,200,newGuilds.guildDirectory(null,u.searchParams.get("game")||""));return true;}
    if(method==="GET"&&path==="/otimizador/afiliados/termos") {send(res,200,require("../web/components/referrals").hidraAffTerms());return true;}
    if(!session&&method==="GET"&&path==="/otimizador/afiliados") {send(res,200,require("../web/components/referrals").hidraAffVisitor());return true;}
    if(!session&&method==="GET"&&path==="/loja") {send(res,200,newShop.shopPage(null,{}));return true;}
    // Código HH guardado pelo link /hh/… ou /c/… (afiliados, 2026-12-06): a loja preenche o campo.
    const hhRaw=require("./afiliados-hh").normalize(cookies(req).bh_hh||"");
    const hhCode=hhRaw&&require("./afiliados-hh").ownerOf(hhRaw)!==String(session?.userId||"")?hhRaw:"";
    // Login contextual: ao abrir uma área que exige conta, a pessoa entra pelo
    // Discord e volta para a mesma página. Um POST sem sessão não é repetido depois.
    if(!session){if(isGuildPost&&wantsJson(req))guildJson(res,401,{ok:false,error:"Entre com Discord para continuar."});
      else redirect(res,method==="GET"?loginUrl(u):"/entrar");return true;}
    if(method==="GET") {
      if(siteSignup) {
        try {
          const event=siteRegistration.findEvent(siteSignup[1]);
          // Já inscrito: a vaga aparece na própria página do campeonato.
          if(store.activeRegistration(event.id,session.userId)){redirect(res,"/torneio/"+event.id+"#minha-vaga");return true;}
          send(res,200,newRegistration.registrationPage(event,session));
        }catch(error) {errorPage(res,404,String(error.message||"Campeonato indisponível."));}
        return true;
      }
      if(path==="/minha-conta") {send(res,200,newAccount.myAccount(session,{careerError:CAREER_ERRORS.get(String(u.searchParams.get("career_error")||""))||"",hubSaved:String(u.searchParams.get("salvo")||"").slice(0,20),hubError:flashText("links",u.searchParams.get("erro"))}));return true;}
      // Configurações do perfil (dono, 2026-12-06). O endereço com acento abre a mesma página.
      if(path===SETTINGS_ACCENT){redirect(res,SETTINGS+(u.search||""));return true;}
      if(path===SETTINGS){send(res,200,newAccount.settingsPage(session,{careerError:CAREER_ERRORS.get(String(u.searchParams.get("career_error")||""))||"",hubSaved:String(u.searchParams.get("salvo")||"").slice(0,20),hubError:flashText("links",u.searchParams.get("erro"))}));return true;}
      if(path===MISSOES){
        const ok=Number(u.searchParams.get("xp")||0);
        const erros={feita:"Você já resgatou essa missão.",cedo:"Essa missão ainda não terminou.",
          saldo:"Saldo insuficiente para o Passe Elite. Deposite pela carteira e tente de novo.",elite:"Você já tem o Passe Elite. Dá para renovar nos últimos 7 dias."};
        const flash=u.searchParams.get("elite")==="1"?"Passe Elite ativo por 30 dias! Seus 10 Sem Taxa, o selo de verificado e as Box já estão liberados.":ok>0?`+${Math.min(ok,9999)} XP resgatados.`:"";
        send(res,200,require("../web/components/missions-page").missionsPage(session,{flash,error:erros[String(u.searchParams.get("erro")||"")]||""}));return true;
      }
      if(path===BOXES){
        send(res,200,require("../web/components/boxes-page").boxesPage(session,{error:String(u.searchParams.get("erro")||"").slice(0,200),
          aberta:Number(u.searchParams.get("aberta")||0)}));return true;
      }
      if(path===APARENCIA){
        const erros={medalhas:"Escolha no máximo 3 medalhas.",nivel:"Esse item ainda está trancado: ele libera no passe da temporada, em Missões.",
          elite:"Esse item é do Passe Elite: libere em Missões.",caixa:"Esse item só sai nas Box."};
        const erro=erros[String(u.searchParams.get("erro")||"")]||"";
        send(res,200,require("../web/components/appearance").appearancePage(session,{saved:u.searchParams.get("salvo")==="1",error:erro}));return true;
      }
      if(path==="/minhas-guildas") {send(res,200,newGuilds.myGuildsPage(session));return true;}
      // Aba GUILDA do launcher (15 Dez 2026): só a guilda e o chat dela, sem o topo do site.
      // Quem já tem guilda cai direto nela (dono, 2 Jan 2027: "sempre aparecer a guilda que ele já tá"); ?novo=1 mostra criar/convite.
      if(path==="/launcher/guilda"&&!u.searchParams.get("g")&&!u.searchParams.get("novo")){const gs=require("./community").guildsFor(session.userId)||[];if(gs.length){const jg=String(u.searchParams.get("jogo")||"");const g=(jg&&gs.find(x=>x.game_id===jg))||gs[0];res.writeHead(302,{Location:"/guilda/"+g.id,"Cache-Control":"no-store"});res.end();return true;}}
      if(path==="/launcher/guilda") {send(res,200,require("../web/components/launcher-guilda").launcherGuildPage(session,u.searchParams.get("g")));return true;}
      if(path==="/afiliados") {
        const q=u.searchParams;
        const flash=q.get("saque")==="pedido"?"ok":q.get("hermes")==="ok"?"hermes":q.get("bio")==="ok"?"bio":"";
        const error=flashText("saque",q.get("erro"));
        send(res,200,require("../web/components/referrals").referralsPage(session,{flash,error,openTerms:q.get("termos")==="1"}));return true;
      }
      // Crie sua bio (dono, 13 Dez 2026): só para quem já aceitou os termos do afiliado HIDRA.
      if(path==="/otimizador/afiliados/bio") {
        if(!require("./afiliados-hh").termsAccepted(session.userId)){redirect(res,"/otimizador/afiliados?termos=1");return true;}
        send(res,200,require("../web/components/hidra-bio").hidraBioPage(session,{saved:u.searchParams.get("salvo")==="1"}));return true;
      }
      if(path==="/otimizador/afiliados") {
        // Dono, 16 Dez 2026: tudo em /afiliados (aba HIDRA Otimizador); o endere\u00e7o antigo s\u00f3 leva para l\u00e1.
        const q=u.searchParams;
        const keep=q.get("termos")==="1"?"?termos=1":q.get("hermes")==="ok"?"?hermes=ok":q.get("bio")==="ok"?"?bio=ok":"";
        redirect(res,"/afiliados"+keep+"#hh");return true;
      }
      if(path==="/guildas") {send(res,200,newGuilds.guildDirectory(session,u.searchParams.get("game")||""));return true;}
      // Criar campeonato pelo jogador (dono, 17 Dez 2026).
      if(await require("./routes/criar").get(res,path,u,session,{send,errorPage}))return true;
      // Partida Valendo do El Rush (dono, 20 Dez 2026).
      if(await require("./routes/valendo").get(res,path,u,session,{send,errorPage}))return true;
      // Diário do El Rush (dono, 30 Dez 2026).
      if(require("./routes/diario").get(res,path,u,session,{send,json:require("./http-kit").json,errorPage,redirect}))return true;
      // Taxa do CRIAR com Pix (dono, 19 Dez 2026): o launcher abre esta página no navegador; o POST sai daqui.
      if(path==="/loja/pix-criar") {
        const C=require("./criar-campeonato");
        send(res,200,require("../web/components/criar").pixCriarPage(session,{preco:Number((C.produto()||{}).price_cents||100),pago:Boolean(C.creditoLivre(session.userId)),ligado:config.paymentsEnabled}));
        return true;
      }
      // Checkout (dono, 2026-12-06): a loja escolhe o plano e manda pra cá; pagar continua em /loja/carteira e /loja/comprar.
      if(path==="/loja/checkout") {
        const hh=require("./afiliados-hh");
        const licensing=require("./licensing");
        // Hidra Controle (16 Dez 2026): plano próprio, sem misturar com os planos do Optimizer.
        const wantCtl=require("../web/components/checkout").isControle(u.searchParams.get("plano"));
        const plans=wantCtl?["hidra-controle-7-dias","hidra-controle-vitalicio"].map(s=>licensing.product(s)).filter(p=>p&&p.active)
          :require("../web/components/checkout").ORDER.map(s=>licensing.product(s)).filter(p=>p&&p.active);
        const product=plans.find(p=>p.slug===String(u.searchParams.get("plano")||""))||plans.find(p=>p.slug==="hermes-30-dias")||plans[0];
        if(!product||(!wantCtl&&!newShop.HERMES_VISIBLE)){redirect(res,wantCtl?"/hidra/controle":"/loja");return true;}
        const typed=u.searchParams.has("codigo")?String(u.searchParams.get("codigo")||"").slice(0,40):hhCode;
        const quote={...hh.quote(session.userId,product.slug,typed),typed};
        const balance=require("./referrals").balance(session.userId).available;
        // Brasil x Internacional (dono, 2026-12-19): ?regiao= vence; sen\u00e3o o pa\u00eds da Cloudflare; sem ele, o idioma do navegador.
        const region=require("../web/components/checkout").buyerRegion(u.searchParams.get("regiao"),req.headers["cf-ipcountry"],req.headers["accept-language"]);
        send(res,200,require("../web/components/checkout").checkoutPage(session,{product,plans,quote,balance,error:flashText("loja",u.searchParams.get("erro")),region,done:u.searchParams.get("compra")==="ok"}));return true;
      }
      if(path==="/loja") {send(res,200,newShop.shopPage(session,{affiliateSent:u.searchParams.get("afiliado")==="enviado",error:flashText("loja",u.searchParams.get("erro")),bought:u.searchParams.get("compra")==="carteira",hhCode}));return true;}
    }
    if(method!=="POST") {errorPage(res,405,"Método não permitido.");return true;}
    let form,file=null;
    if(isGuildPost||isPlayerProfilePost){
      // Decide antes de ler o corpo: multipart só nos endereços de imagem e no
      // máximo 2 envios em leitura por conta. Recusa fecha a conexão e descarta o resto.
      const multipart=/^\s*multipart\//i.test(String(req.headers["content-type"]||""));
      if(multipart&&!MULTIPART_PATHS.has(path)){
        res.setHeader("Connection","close");req.resume();
        guildError(req,res,415,"Envie a imagem pelo formulário de logo.");return true;
      }
      const uploadKey=String(session.userId);
      if(multipart&&(activeUploads.get(uploadKey)||0)>=2){
        res.setHeader("Connection","close");req.resume();
        if(isGuildPost)guildError(req,res,429,UPLOAD_BUSY);
        else redirect(res,"/minha-conta/configuracoes?career_error=ocupado");
        return true;
      }
      if(multipart)activeUploads.set(uploadKey,(activeUploads.get(uploadKey)||0)+1);
      try {
        const parsed=isGuildPost?await guildUploads.readGuildForm(req):await playerProfileUploads.readPlayerProfileForm(req);
        form=parsed.form;file=parsed.file;
        if(isGuildPost&&file&&!['/guildas/criar','/guildas/logo'].includes(path)){
          guildError(req,res,415,"Envie a imagem pelo formulário de logo.");return true;
        }
      }catch(error){
        const status=error.statusCode||error.status||400;
        if(isGuildPost)guildError(req,res,status,String(error.message||"Formulário inválido."));
        else redirect(res,"/minha-conta/configuracoes?career_error="+(status===413?"tamanho":status===415?"formato":status===503?"lotado":"formulario"));
        return true;
      }finally{
        if(multipart){
          const left=(activeUploads.get(uploadKey)||1)-1;
          if(left>0)activeUploads.set(uploadKey,left);else activeUploads.delete(uploadKey);
        }
      }
    }else{
    if(!String(req.headers["content-type"]||"").toLowerCase().startsWith("application/x-www-form-urlencoded")) {
      errorPage(res,415,"Formulário inválido.");return true;
    }
    const raw=await readBody(req,path==="/perfil/ficha"?16000:8000);form=new URLSearchParams(raw);
    }
    if(!checkCsrf(req,res,session,form))return true;
    // Salvou algo do perfil ou da guilda: o cartão em imagem é redesenhado no próximo pedido.
    playerCard.forget(session.userId);
    try {
      if(require("./routes/criar").isCriarPath(path)){await require("./routes/criar").post(res,path,form,session,{send,redirect,payHandoff:(url,where)=>payHandoff(send,res,url,where)});return true;}
      if(require("./routes/valendo").isPath(path)){if(await require("./routes/valendo").post(res,path,form,session,{redirect,payHandoff:(url,where)=>payHandoff(send,res,url,where)}))return true;}
      if(require("./routes/diario").isPath(path)){if(require("./routes/diario").post(res,path,form,session,{redirect}))return true;}
      const guildId=Number(form.get("guild_id")||form.get("id"));
      if(path==="/inscricao/confirmar") {
        const result=await siteRegistration.enroll(session,form);
        if(!result.already)syncDiscordAnnouncement(result.event.id);
        // Pago: redireciona ao checkout do Mercado Pago (link salvo/idempotente).
        // Gratuito: vai para a página do campeonato, que já mostra a vaga confirmada.
        if(result.checkoutUrl){redirect(res,result.checkoutUrl);return true;}
        redirect(res,"/torneio/"+result.event.id+"#minha-vaga");
        return true;
      }
      if(path==="/inscricao/cancelar") {
        const canceled=siteRegistration.cancel(session,form);
        syncDiscordAnnouncement(canceled.tournament_id);
        redirect(res,"/torneio/"+canceled.tournament_id);
        return true;
      }
      if(path==="/jogador/solicitar") {
        if(!claimLimiter.hit(String(session.userId)).ok){errorPage(res,429,"Muitas solicitações de vínculo. Tente novamente mais tarde.");return true;}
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
      // Ficha profissional (bio/idade/aparelho/país/estado/atuação/redes). Títulos só o ADM.
      // Em AJAX (X-Requested-With: fetch) responde JSON pra feedback inline sem recarregar;
      // sem JS, segue o POST normal (redirect) e o erro cai no tratamento padrão (errorPage).
      if(path==="/perfil/ficha") {
        const wantsJson=String(req.headers["x-requested-with"]||"").toLowerCase()==="fetch";
        try {
          const socials=Object.fromEntries(community.SOCIAL_KEYS.map(key=>[key,form.get("social_"+key)]));
          // Highlights: campos highlight_url_N / highlight_title_N (N=1..4). Sem os campos, mantém os atuais.
          const slots=Array.from({length:community.MAX_HIGHLIGHTS},(_,i)=>i+1);
          const highlights=slots.some(n=>form.has("highlight_url_"+n))
            ?slots.map(n=>({url:form.get("highlight_url_"+n)||"",title:form.get("highlight_title_"+n)||""}))
            :undefined;
          community.updateFicha(session.userId,{
            bio:form.get("bio"),birthdate:form.get("birthdate"),
            device:form.get("device"),country:form.get("country"),state:form.get("state"),
            creator:form.get("creator"),pro:form.get("pro"),lfg:form.get("lfg"),socials,
            socialExtra:{name:form.get("social_extra_name"),url:form.get("social_extra_url")},
            // Só vale o equipamento cujo ícone está marcado; desmarcar apaga o item.
            setup:Object.fromEntries(community.SETUP_KEYS.map(key=>[key,form.get("setup_on_"+key)?form.get("setup_"+key):""])),
            highlights
          });
          if(wantsJson){send(res,200,JSON.stringify({ok:true}),"application/json; charset=utf-8");return true;}
          redirect(res,"/minha-conta/configuracoes");return true;
        } catch(error) {
          if(wantsJson){send(res,400,JSON.stringify({ok:false,error:String(error&&error.message||"Não foi possível salvar.")}),"application/json; charset=utf-8");return true;}
          throw error;
        }
      }
      if(path===BOXES){
        // ui/box.js pede JSON e anima até o prêmio; sem JavaScript, volta para a página com ele no topo.
        const json=/application\/json/i.test(String(req.headers.accept||""));
        const caixas=require("./boxes");
        try{
          const acao=form.get("acao");
          const aberta=acao==="gratis"?caixas.abrirGratis(session.userId)
            :acao==="comprar"?caixas.comprar(session.userId,form.get("raridade"),{pedido:form.get("pedido"),visto:form.get("visto")})
            :acao==="livre"?caixas.abrirLivre(session.userId,form.get("raridade"),{pedido:form.get("pedido")})
            :caixas.abrir(session.userId,form.get("box"));
          if(json)send(res,200,JSON.stringify(require("../web/components/boxes-page").resposta(aberta,session.userId)),"application/json; charset=utf-8");
          else redirect(res,BOXES+"?aberta="+aberta.id);
        }catch(error){
          if(!error||!error.expose)throw error;
          if(json)send(res,Number(error.status)||400,JSON.stringify({ok:false,error:String(error.message)}),"application/json; charset=utf-8");
          else redirect(res,BOXES+"?erro="+encodeURIComponent(String(error.message)));
        }
        return true;
      }
      if(path===MISSOES){
        // ui/missoes.js pede JSON (resgate sem recarregar a página); sem JavaScript, volta com aviso.
        const json=/application\/json/i.test(String(req.headers.accept||""));
        const missoes=require("./missions");
        try{
          const qual=String(form.get("missao")||"");
          // Passe Elite (dono, 2026-12-11): compra com o saldo da carteira, pelo mesmo endereço.
          if(qual==="elite"){
            try{missoes.comprarElite(session.userId);redirect(res,MISSOES+"?elite=1");}
            catch(error){if(error&&error.expose){redirect(res,MISSOES+"?erro="+(/Saldo/.test(String(error.message))?"saldo":"elite"));return true;}throw error;}
            return true;
          }
          const xp=qual==="todas"?missoes.resgatarTodas(session.userId):missoes.resgatar(session.userId,qual);
          require("./boxes").conferir(session.userId);
          if(json){const p=missoes.painel(session.userId);send(res,200,JSON.stringify({ok:true,xp,total:p.xp,nivel:p.nivel,prontas:p.prontas}),"application/json; charset=utf-8");}
          else redirect(res,MISSOES+"?xp="+xp);
        }catch(error){
          if(error&&error.expose){
            if(json){send(res,400,JSON.stringify({ok:false,error:String(error.message)}),"application/json; charset=utf-8");return true;}
            redirect(res,MISSOES+"?erro="+(/já resgatou/.test(String(error.message))?"feita":"cedo"));return true;
          }
          throw error;
        }
        return true;
      }
      if(path===APARENCIA){
        try{
          require("./player-hub").saveLook(session.userId,{fundo:form.get("fundo"),moldura:form.get("moldura"),efeito:form.get("efeito"),titulo:form.get("titulo")||undefined,medalhas:form.getAll("medalha")});
          redirect(res,APARENCIA+"?salvo=1");
        }catch(error){
          if(error&&error.expose){const m=String(error.message);redirect(res,APARENCIA+"?erro="+(/Elite/.test(m)?"elite":/nas Box/.test(m)?"caixa":/nível/.test(m)?"nivel":"medalhas"));return true;}
          throw error;
        }
        return true;
      }
      // Jogo padrão: um clique no cartão do jogo já salva (Configurações › Jogo padrão).
      if(path==="/perfil/jogo-padrao") {
        try{require("./player-hub").salvarJogoPadrao(session.userId,form.get("jogo"));redirect(res,SETTINGS+"?salvo=padrao#padrao");}
        catch(error){if(error&&error.expose){errorPage(res,400,String(error.message));return true;}throw error;}
        return true;
      }
      // Perfil v2: @nick, links, funções e horários (src/player-hub.js).
      // Volta para a aba certa com um aviso curto; erro de validação também volta (sem tela de erro).
      if(path==="/perfil/handle"||path==="/perfil/links"||path==="/perfil/hub") {
        const hubMod=require("./player-hub");
        const tab=path==="/perfil/hub"?"time":"links";
        const back=(key,value)=>redirect(res,`/minha-conta/configuracoes?${key}=${encodeURIComponent(value)}#${tab}`);
        try {
          if(path==="/perfil/handle")hubMod.setHandle(session.userId,form.get("handle"));
          else if(path==="/perfil/links"){
            const links=Array.from({length:hubMod.MAX_LINKS},(_,i)=>({t:form.get("link_t_"+(i+1))||"",u:form.get("link_u_"+(i+1))||""}));
            hubMod.saveHub(session.userId,{links,accent:form.get("accent")||"roxo"});
          }
          else hubMod.saveHub(session.userId,{funcoes:form.getAll("funcao"),horarios:form.getAll("horario")});
          back("salvo",tab);return true;
        } catch(error) {
          if(error&&error.expose){back("erro",flashKey("links",error));return true;}
          throw error;
        }
      }
      // Perfil competitivo por jogo (Fase 7). A validacao real esta em profiles.js.
      if(path==="/perfil/jogo") {
        const gameId=form.get("game");
        const previous=profiles.profile(session.userId,gameId);
        // Só foto enviada como arquivo: link externo não é mais aceito.
        let photoUrl=playerProfileUploads.localPlayerPhoto(previous?.photo_url),savedPhoto="";
        if(String(form.get("photo_url")||"").trim())throw new Error("Envie a foto como arquivo PNG, JPEG ou WebP.");
        if(file){
          checkUploadRate(session.userId);
          savedPhoto=playerProfileUploads.savePlayerProfilePhoto(session.userId,file);
          photoUrl=savedPhoto;
        }else if(String(form.get("remove_photo")||"")==="1")photoUrl="";
        try {
          // profiles.saveProfile apaga do disco a foto anterior desta conta quando ela muda.
          profiles.saveProfile(session.userId,gameId,{nickname:form.get("nickname"),
            ingameId:form.get("ingame_id"),platform:form.get("platform"),region:form.get("region"),photoUrl});
        }catch(error){
          if(savedPhoto)playerProfileUploads.removePlayerProfilePhoto(savedPhoto);
          throw error;
        }
        redirect(res,"/minha-conta/configuracoes");return true;
      }
      if(path==="/perfil/jogo/remover") {
        // profiles.removeProfile também apaga a foto local desta conta.
        profiles.removeProfile(session.userId,form.get("game"));
        redirect(res,"/minha-conta/configuracoes");return true;
      }
      // Programa de afiliados: pedido de saque via Pix (a organização paga e marca no painel).
      // Afiliado do Hermes: aceite dos termos libera o código e o link (dono, 2026-12-07).
      // Crie sua bio do afiliado HIDRA: redes, links extras, cor e o @ num formulário só.
      // Cada parte valida antes de gravar; erro de validação volta para a tela com o aviso.
      if(path==="/otimizador/afiliados/bio") {
        if(!require("./afiliados-hh").termsAccepted(session.userId)){redirect(res,"/otimizador/afiliados?termos=1");return true;}
        const hubMod=require("./player-hub");
        try{
          community.updateSocials(session.userId,{socials:Object.fromEntries(community.SOCIAL_KEYS.map(k=>[k,form.get("social_"+k)])),
            socialExtra:{name:form.get("social_extra_name"),url:form.get("social_extra_url")}});
          hubMod.saveHub(session.userId,{links:Array.from({length:hubMod.MAX_LINKS},(_,i)=>({t:form.get("link_t_"+(i+1))||"",u:form.get("link_u_"+(i+1))||""})),accent:form.get("accent")||"roxo"});
          const want=String(form.get("handle")||"").trim().replace(/^@/,"").toLowerCase();
          if(want&&want!==hubMod.hub(session.userId).handle)hubMod.setHandle(session.userId,want);
          redirect(res,"/otimizador/afiliados?bio=ok");
        }catch(error){
          if(error&&error.expose){send(res,400,require("../web/components/hidra-bio").hidraBioPage(session,{error:String(error.message)}));return true;}
          throw error;
        }
        return true;
      }
      if(path==="/afiliados/hermes/aceitar") {
        const sec=form.get("volta")==="security";
        if(form.get("aceito")!=="sim"){redirect(res,sec?"/security/afiliados":"/afiliados#hh");return true;}
        require("./afiliados-hh").acceptTerms(session.userId);
        redirect(res,sec?"/afiliados#sec":"/afiliados?hermes=ok#hh");return true;
      }
      if(path==="/afiliados/saque") {
        try{require("./wallet").requireMove(session.userId);referrals.requestWithdrawal(session.userId,{amount:form.get("amount"),pixKey:form.get("pix_key"),senha:form.get("senha")});redirect(res,"/afiliados?saque=pedido");}
        catch(error){redirect(res,"/afiliados?erro="+flashKey("saque",error));}
        return true;
      }
      // Pedido de afiliado do P3ninha: valida e o bot publica no canal da organização.
      // WhatsApp e e-mail não são gravados no banco; só o registro de quem pediu.
      if(path==="/loja/afiliado") {
        const json=wantsJson(req);
        try {
          const affiliates=require("./affiliates");
          const data=affiliates.validate({name:form.get("name"),social:form.get("social"),whatsapp:form.get("whatsapp"),email:form.get("email"),consent:form.get("consent")});
          // O registro de auditoria sobrevive a reinícios; a reserva em memória
          // fecha a corrida de pedidos simultâneos (nenhum await entre checar e reservar).
          // A checagem em memória vem antes para a repetição não varrer o banco.
          affiliates.checkCooldown(session.userId);
          if(store.row("SELECT 1 AS x FROM audit_logs WHERE event='affiliate.application' AND actor=? AND created_at>datetime('now','-10 minutes') LIMIT 1",String(session.userId)))
            throw new Error("Você já enviou um pedido. Tente de novo em alguns minutos.");
          const stamp=affiliates.reserve(session.userId);
          const who=community.account(session.userId);
          try {await affiliates.send(data,{userId:session.userId,displayName:who?.display_name||""});}
          catch(error){affiliates.release(session.userId,stamp);throw error;}
          store.audit("affiliate.application",0,session.userId);
          if(json) guildJson(res,200,{ok:true}); else redirect(res,"/loja?afiliado=enviado");
        } catch(error) {
          const text=String(error?.message||"Não foi possível enviar. Tente novamente.").slice(0,200);
          if(json) guildJson(res,400,{ok:false,error:text}); else errorPage(res,400,text);
        }
        return true;
      }
      // Pagar com a carteira (dono, 2026-12-03): o plano do Hermes sai do saldo, sem Mercado Pago.
      if(path==="/loja/carteira") {
        try{
          require("./wallet").buyWithWallet(session.userId,form.get("slug"),{allowed:slug=>(newShop.isHermes(slug)&&newShop.HERMES_VISIBLE)||require("./hidra-painel").SLUGS.includes(slug)||slug===require("./criar-campeonato").SLUG,code:String(form.get("codigo")||"").slice(0,40)});
          const back=form.get("origem")==="checkout"?"/loja/checkout?plano="+encodeURIComponent(String(form.get("slug")||""))+(form.get("codigo")?"&codigo="+encodeURIComponent(String(form.get("codigo")).slice(0,40)):""):"";
          if(form.get("origem")==="criar"){redirect(res,"/criar?pago=1");return true;}
          redirect(res,back?back+"&compra=ok":"/loja?compra=carteira#destaque");
        }catch(error){
          const back=form.get("origem")==="checkout"?"/loja/checkout?plano="+encodeURIComponent(String(form.get("slug")||""))+(form.get("codigo")?"&codigo="+encodeURIComponent(String(form.get("codigo")).slice(0,40)):""):"";
          if(form.get("origem")==="criar"){redirect(res,"/criar?erro=pagamento");return true;}
          redirect(res,back?back+"&erro="+flashKey("loja",error):"/loja?erro="+flashKey("loja",error)+"#destaque");
        }
        return true;
      }
      // Compra do Otimizador (Fase 11): cria pedido + checkout do Mercado Pago.
      // Só funciona com pagamentos ligados (homologados); senão, bloqueia aqui.
      if(path==="/loja/comprar") {
        const viaAsaas=String(form.get("metodo")||"")==="cartao-asaas";
        const asaas=require("./asaas");
        if(viaAsaas&&!asaas.ready()) throw new Error("O cartão pelo Asaas ainda não está ligado. Nenhuma cobrança foi iniciada.");
        if(viaAsaas&&!require("./referrals").validCpf(String(form.get("cpf")||"").replace(/\D/g,""))) throw new Error("Informe um CPF válido para pagar no cartão. Nenhuma cobrança foi iniciada.");
        // Stripe (2026-12-19): cart\u00e3o internacional, paga na p\u00e1gina do Stripe (moeda local de quem compra).
        const viaStripe=String(form.get("metodo")||"")==="cartao-stripe";
        const stripe=require("./stripe");
        if(viaStripe&&!stripe.ready()) throw new Error("O cart\u00e3o internacional ainda n\u00e3o est\u00e1 ligado. Nenhuma cobran\u00e7a foi iniciada.");
        if(!viaAsaas&&!viaStripe&&!config.paymentsEnabled) throw new Error("A compra abre quando o Mercado Pago for ativado. Nenhuma cobrança foi iniciada.");
        // Auditoria 2026-12-12: esta rota só vende o otimizador (planos hermes-*); outros itens não passam por aqui.
        // Hidra Controle (16 Dez 2026) também passa por aqui (assinatura de 30 dias do painel do campeonato).
        // Semanal e vitalício (16 Dez 2026).
        const isCtl=require("./hidra-painel").SLUGS.includes(String(form.get("slug")||""))||String(form.get("slug")||"")===require("./criar-campeonato").SLUG;
        if(!isCtl&&!newShop.isHermes(String(form.get("slug")||""))) throw new Error("Produto indisponível. Nenhuma cobrança foi iniciada.");
        if(newShop.isHermes(String(form.get("slug")||""))&&!newShop.HERMES_VISIBLE) throw new Error("O Hermes Optimizer ainda não está à venda. Nenhuma cobrança foi iniciada.");
        // Código de afiliado/cupom (2026-12-12): mesmo cálculo da carteira; o desconto nunca vem do navegador.
        const hh=require("./afiliados-hh");
        const q=hh.quote(session.userId,String(form.get("slug")||""),String(form.get("codigo")||"").slice(0,40));
        if(q.error) throw new Error(q.error);
        const created=store.tx(()=>{
          const o=licensing.createOrder(session.userId,form.get("slug"),{discountCents:q.discount,affiliateId:q.affiliate});
          if(q.cupom)hh.usarCupom(q.code,session.userId,o.id); // cupom do suporte: 1 uso por conta
          return o;
        });
        // Auditoria 2026-12-12: se abrir o pagamento falhar, o pedido é cancelado (e o cupom volta para a conta).
        const dropOrder=()=>{try{store.run("UPDATE orders SET status='cancelled' WHERE id=? AND status='pending'",created.id);}catch{}};
        if(viaAsaas){
          const who=community.account(session.userId)||{};
          let card;
          try{card=await asaas.checkoutOrderCard(licensing.product(created.product_id),created,{discordId:session.userId,name:who.display_name||who.username,cpf:form.get("cpf")});}
          catch(error){dropOrder();throw error;}
          licensing.attachCheckout(created.id,{paymentId:null,checkoutUrl:card.url});
          payHandoff(send,res,card.url,"Asaas");
          return true;
        }
        if(viaStripe){
          const back="/loja/checkout?plano="+encodeURIComponent(String(form.get("slug")||""))+(form.get("codigo")?"&codigo="+encodeURIComponent(String(form.get("codigo")).slice(0,40)):"");
          let card;
          try{card=await stripe.checkoutOrderCard(licensing.product(created.product_id),created,{discordId:session.userId,backUrl:back});}
          catch(error){dropOrder();throw error;}
          licensing.attachCheckout(created.id,{paymentId:null,checkoutUrl:card.url});
          payHandoff(send,res,card.url,"Stripe");
          return true;
        }
        const mp=require("./mercadopago");
        let checkout;
        try{checkout=await mp.checkoutOrder(licensing.product(created.product_id),created);}
        catch(error){dropOrder();throw error;}
        licensing.attachCheckout(created.id,{paymentId:null,checkoutUrl:checkout.url});
        payHandoff(send,res,checkout.url,"Mercado Pago");
        return true;
      }
      if(path==="/guildas/criar") {
        if(file)checkUploadRate(session.userId);
        // Logo só como arquivo enviado: nem link externo nem caminho local digitado.
        if(String(form.get("logo_url")||"").trim())throw new Error("Envie a logo como arquivo PNG, JPG ou WebP.");
        const created=community.createGuild(session.userId,form.get("name"),form.get("tag"),form.get("description"),games.requireGame(form.get("game_id")||form.get("game")),"");
        if(file){
          try {editLogo(created.guild,session.userId,file);}
          catch(error){community.disbandGuild(created.guild.id,session.userId,created.guild.tag);throw error;}
        }
        guildDone(req,res,"/guilda/"+created.guild.id,{},201);return true;
      }
      if(path==="/guildas/entrar") {
        const result=community.joinByInvite(session.userId,form.get("invite"));
        guildDone(req,res,"/guilda/"+result.guild.id);return true;
      }
      if(path==="/guildas/logo") {
        const g=ownedGuild(guildId,session.userId);
        if(!file)throw new Error("Escolha uma imagem PNG, JPEG ou WebP.");
        checkUploadRate(session.userId);
        const logo=editLogo(g,session.userId,file);
        guildDone(req,res,"/guilda/"+g.id,{logo});return true;
      }
      if(path==="/guildas/convite/criar"){
        ownedGuild(guildId,session.userId);
        const single=form.get("single_use")||"";
        if(!["","0","1","true","false","on"].includes(single))throw new Error("Opção de uso único inválida.");
        const invite=community.createInvite(guildId,session.userId,{expiresIn:form.get("expires_in")||null,singleUse:["1","true","on"].includes(single)});
        const link="/guildas?c="+encodeURIComponent(invite.code);
        if(wantsJson(req))guildJson(res,200,{ok:true,...invite,link});
        else send(res,200,newGuilds.guildPage(community.guild(guildId),session,{invite:invite.code}),htmlType);
        return true;
      }
      if(path==="/guildas/convite/revogar"){
        ownedGuild(guildId,session.userId);community.revokeInvite(guildId,session.userId,Number(form.get("invite_id")));
        guildDone(req,res,"/guilda/"+guildId);return true;
      }
      if(path==="/guildas/membro/cargo"){
        ownedGuild(guildId,session.userId);
        const flag=form.get("is_staff")||"";
        if(!["","0","1","true","false","on"].includes(flag))throw new Error("Opção de staff inválida.");
        // "section" (novo): membros | staff | code_vibe | streamer. Sem ele, vale o is_staff antigo.
        const section=form.get("section");
        if(section!==null&&section!==undefined&&section!==""){
          if(!["membros","staff","code_vibe","streamer"].includes(section))throw new Error("Grupo inválido.");
          community.setMemberRole(guildId,session.userId,form.get("target_id"),{customRole:form.get("custom_role"),
            isStaff:section==="staff",memberGroup:section==="code_vibe"||section==="streamer"?section:""});
        }else
        community.setMemberRole(guildId,session.userId,form.get("target_id"),{customRole:form.get("custom_role"),isStaff:["1","true","on"].includes(flag)});
        guildDone(req,res,"/guilda/"+guildId);return true;
      }
      if(path==="/guildas/membro/jogos"){
        community.setGuildMemberGames(guildId,session.userId,form.get("target_id"),games.GAMES.filter(game=>form.get("game_"+game.id.replace(/-/g,"_"))==="1").map(game=>game.id));
        guildDone(req,res,"/guilda/"+guildId+"?aba=jogos");return true;
      }
      if(path==="/guildas/jogos"){
        const current=community.guild(guildId),chosen=games.GAMES.filter(game=>form.get("game_"+game.id.replace(/-/g,"_"))==="1").map(game=>game.id);
        if(current?.game_id==="legacy"&&form.get("game_legacy")==="1")chosen.push("legacy");
        community.setGuildGames(guildId,session.userId,chosen);
        guildDone(req,res,"/guilda/"+guildId+"?aba=jogos");return true;
      }
      if(path==="/guildas/editar") {
        const old=ownedGuild(guildId,session.userId);
        const values={name:form.get("name"),tag:form.get("tag"),description:form.get("description"),gameId:games.requireGame(form.get("game_id")||form.get("game"),{allowLegacy:old.game_id==="legacy"})};
        // A logo muda só pelo envio de arquivo (/guildas/logo); aqui, apenas remover.
        if(String(form.get("logo_url")||"").trim())throw new Error("Envie a logo como arquivo PNG, JPG ou WebP.");
        if(form.get("remove_logo")==="1")values.logoUrl="";
        const updated=community.editGuild(guildId,session.userId,values);
        if(old.logo_url!==updated.logo_url)guildUploads.removeGuildLogo(old.logo_url);
        guildDone(req,res,"/guilda/"+guildId);return true;
      }
      if(path==="/guildas/transferir") {
        ownedGuild(guildId,session.userId);
        community.transferGuild(guildId,session.userId,form.get("target"));
        guildDone(req,res,"/guilda/"+guildId);return true;
      }
      if(path==="/guildas/excluir") {
        const old=ownedGuild(guildId,session.userId);
        community.disbandGuild(guildId,session.userId,form.get("confirm_tag"));
        guildUploads.removeGuildLogo(old.logo_url);
        guildDone(req,res,"/guildas");return true;
      }
      if(path==="/guildas/convite") {
        ownedGuild(guildId,session.userId);
        const invitation=community.rotateInvite(guildId,session.userId);
        if(wantsJson(req)){guildJson(res,200,{ok:true,code:invitation,link:"/guildas?c="+encodeURIComponent(invitation)});return true;}
        send(res,200,newGuilds.guildPage(community.guild(guildId),session,{invite:invitation}),htmlType);return true;
      }
      // Modo de entrada (só o líder): somente convite, pedir para entrar ou pública.
      if(path==="/guildas/entrada") {
        community.setJoinMode(guildId,session.userId,form.get("join_mode"));
        guildDone(req,res,"/guilda/"+guildId);return true;
      }
      // Guilda pública: entra na hora, sem pedido nem convite.
      if(path==="/guildas/entrar-aberta") {
        community.joinOpen(session.userId,guildId);
        guildDone(req,res,"/guilda/"+guildId);return true;
      }
      // Pedidos de entrada: o visitante pede, o líder decide, quem pediu pode cancelar.
      if(path==="/guildas/pedido") {
        community.requestJoin(session.userId,guildId,{nickname:form.get("nickname"),playRole:form.get("play_role"),
          schedule:form.get("schedule"),message:form.get("message"),whatsapp:form.get("whatsapp")});
        guildDone(req,res,"/guilda/"+guildId+"?aba=recrutamento");return true;
      }
      if(path==="/guildas/pedido/cancelar") {
        community.cancelJoinRequest(guildId,session.userId);
        guildDone(req,res,"/guilda/"+guildId+"?aba=recrutamento");return true;
      }
      if(path==="/guildas/pedido/decidir") {
        const decision=String(form.get("decision")||"");
        if(decision!=="accept"&&decision!=="reject")throw new Error("Decisão inválida.");
        community.decideJoinRequest(guildId,session.userId,form.get("request_id"),decision==="accept");
        guildDone(req,res,"/guilda/"+guildId+"?aba=notificacoes");return true;
      }
      if(path==="/guildas/emprestimo") {
        require("./guild-loans").request(session.userId,guildId,form.get("player_id"),{teamId:form.get("team_id"),
          duration:form.get("duration"),unit:form.get("unit"),message:form.get("message"),kind:form.get("kind"),price:form.get("price"),senha:form.get("senha")});
        guildDone(req,res,"/guilda/"+guildId+"?emprestimo=enviado");return true;
      }
      if(path==="/guildas/emprestimo/cancelar") {
        require("./guild-loans").cancel(session.userId,form.get("loan_id"));
        guildDone(req,res,"/guilda/"+guildId);return true;
      }
      if(path==="/guildas/emprestimo/decidir") {
        const decision=String(form.get("decision")||"");
        if(decision!=="accept"&&decision!=="reject")throw new Error("Decisão inválida.");
        require("./guild-loans").decide(guildId,session.userId,form.get("loan_id"),decision==="accept");
        guildDone(req,res,"/guilda/"+guildId+"?aba=notificacoes");return true;
      }
      if(path.startsWith("/guildas/time/")||path==="/guildas/sublider"||path==="/guildas/taxa"||path==="/guildas/plano"||path==="/guildas/plano/pagar"||path==="/guildas/plano/pix"){
        const gt=require("./guild-teams"),gtUi=require("../web/components/guild-teams");
        const g=community.guild(guildId);
        if(!g){const e=new Error("Guilda inexistente.");e.statusCode=404;throw e;}
        if(path==="/guildas/time/salvar")gt.saveTeam(g.id,session.userId,gtUi.teamFromForm(form,g.game_id));
        else if(path==="/guildas/time/excluir")gt.deleteTeam(g.id,session.userId,form.get("team_id"));
        else if(path==="/guildas/sublider")gt.setVice(g.id,session.userId,form.get("target_id"),form.get("on")==="1");
        else if(path==="/guildas/taxa")gt.setFee(g.id,session.userId,form.get("fee_pct"),gtUi.splitFromForm(form));
        // Pro pago (15 Dez 2026): saldo da carteira na hora, ou Pix que cai na carteira e paga sozinho.
        else if(path==="/guildas/plano/pagar"){require("./wallet").requireMove(session.userId);gt.payPro(g.id,session.userId);guildDone(req,res,"/guilda/"+g.id+"/plano");return true;}
        else if(path==="/guildas/plano/pix"){
          require("./wallet").requireMove(session.userId);
          if(g.owner_discord_id!==String(session.userId))throw new Error("Só o líder paga o plano da guilda.");
          const out=await require("./wallet").startDeposit(String(session.userId),gt.proPriceCents(),{planGuildId:g.id,minCents:100});
          guildDone(req,res,"/guilda/"+g.id+"/plano",out.url?{url:out.url}:{});return true;
        }
        else if(path==="/guildas/plano"){gt.subscribe(g.id,session.userId,form.get("plan"));guildDone(req,res,"/guilda/"+g.id+"/plano");return true;}
        guildDone(req,res,"/guilda/"+g.id);return true;
      }
      if(path==="/guildas/sair") {
        community.leaveGuild(guildId,session.userId);
        guildDone(req,res,"/guildas");return true;
      }
      if(path==="/guildas/remover") {
        ownedGuild(guildId,session.userId);
        community.removeMember(guildId,session.userId,form.get("user"));
        guildDone(req,res,"/guilda/"+guildId);return true;
      }
    } catch(error) {
      // Nao revelar stack, SQL ou tokens ao navegador.
      const errorText=String(error.message||"Erro ao salvar.").slice(0,240);
      if(isGuildPost){guildError(req,res,error.statusCode||400,/SQLITE|constraint|database|ENOENT|EACCES|ENOSPC|EPERM/i.test(errorText)?"Não foi possível salvar a guilda. Verifique os dados e tente novamente.":errorText);return true;}
      errorPage(res,400,/SQLITE|constraint|database|ENOENT|EACCES|ENOSPC|EPERM|no such|syntax error/i.test(errorText)?"Não foi possível salvar. Verifique os dados e tente novamente.":errorText);
      return true;
    }
    errorPage(res,404,"Ação inexistente.");
    return true;
  }
  return {handle,getSession};
}
module.exports={createAccountRoutes};
