"use strict";
/*
 * Portal de LOGIN independente — site privado por decisão do dono em 12/11.
 *
 * O login continua sendo só o OAuth do Discord. Esta tela é a CAMADA VISUAL na
 * frente dele: GET /entrar (e /login, /cadastrar) mostra uma tela dedicada,
 * com arte raster e efeitos CSS; o botão "Continuar com Discord" aponta para
 * /entrar/discord, que é quem dispara o OAuth (src/account-http.js, begin()),
 * levando o mesmo ?next= (só caminho interno). NADA do fluxo de segurança
 * muda: state cookie, callback, afterLogin e a validação do next são os mesmos.
 */
const {html:h}=require("../../src/security");
const {config}=require("../../src/config");
const {assetUrl}=require("../../src/static-assets");
const {safeReturnPath}=require("../../src/validate");

// Só caminho interno: começa com "/" (e não com "//"), sem espaço/controle.
// Qualquer outra coisa é ignorada — nunca mandamos a pessoa para fora do site.
function safeNext(next){
  return safeReturnPath(next);
}
// Rota que inicia o OAuth (o servidor valida o next de novo, com a regra dele).
function loginUrl(next,destination="account"){
  const n=safeNext(next);
  const params=new URLSearchParams();
  if(n)params.set("next",n);
  if(destination==="admin")params.set("destination","admin");
  return "/entrar/discord"+(params.size?"?"+params:"");
}

function loginScreen({next=null,destination="account",preview=false}={}){
  const target=loginUrl(next,destination);
  const icon=(name,extra="")=>`<img class="bh-login-icon ${extra}" src="${assetUrl("vendor/phosphor/"+name+".svg")}" width="24" height="24" alt="" aria-hidden="true">`;
  return `<!doctype html><html lang="pt-BR"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#08090b"><meta name="description" content="Entre na Black Hole Esports com sua conta do Discord.">
<title>Entrar no VOID • ${h(config.brand)}</title>
<link rel="preload" href="${assetUrl("fonts/archivo-latin.woff2")}" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${assetUrl("tokens.css")}"><link rel="stylesheet" href="${assetUrl("login-gateway.css")}">
<script defer src="${assetUrl("ui/login.js")}"></script>
</head><body class="bh bh-login-page">
<a class="bh-login-skip" href="#conteudo">Pular para o acesso</a>
${preview?'<div class="bh-login-preview">Pré-visualização da tela de login — ainda não publicada</div>':""}
<div class="bh-login-topbar">
  <div class="bh-login-brand"><span class="bh-login-mark" aria-hidden="true"></span><span>BLACK HOLE <b>ESPORTS</b></span></div>
  <span class="bh-login-private">${icon("lock-key")}ACESSO RESERVADO</span>
</div>
<main id="conteudo" class="bh-login-layout">
  <section class="bh-login-visual" aria-label="Bem-vindo ao VOID">
    <div class="bh-login-cosmos" aria-hidden="true">
      <div class="bh-login-art"><img src="${assetUrl("images/void-gateway.png")}" width="1145" height="1374" alt="" fetchpriority="high"></div>
      <div class="bh-login-orbit bh-login-orbit-a"><i></i></div>
      <div class="bh-login-orbit bh-login-orbit-b"><i></i></div>
      <span class="bh-login-star bh-login-star-a"></span><span class="bh-login-star bh-login-star-b"></span>
    </div>
    <div class="bh-login-manifesto"><span>O SEU PRÓXIMO CAPÍTULO</span><p>Entre em órbita.<br><strong>Encontre o seu lugar.</strong></p></div>
  </section>
  <section class="bh-login-access" aria-labelledby="login-title">
    <div class="bh-login-panel">
      <div class="bh-login-panel-top"><span class="bh-login-entry-symbol" aria-hidden="true">${icon("shield-check")}</span><span class="bh-login-eyebrow">ÁREA DO JOGADOR</span></div>
      <h1 id="login-title">Bem-vindo<br>ao <em>VOID.</em></h1>
      <p class="bh-login-intro">Conecte sua conta do Discord<br class="bh-login-desktop-break"> e entre na nossa comunidade.</p>
      <a class="bh-login-discord" href="${h(target)}" data-login-discord>
        ${icon("discord-logo")}<span data-login-label>Continuar com Discord</span>${icon("arrow-right","bh-login-button-arrow")}
      </a>
      <p class="bh-login-first">Primeira vez? Sua conta é criada automaticamente.</p>
      <div class="bh-login-trust">${icon("lock-key")}<p>Seu login acontece no Discord.<br>Não temos acesso à sua senha.</p></div>
      <details class="bh-login-permissions"><summary>Quais dados são compartilhados?</summary>
        <p>Usamos seu perfil e a lista de servidores do Discord (<span lang="en">identify, guilds</span>) para reconhecer você e sua comunidade.</p>
      </details>
      <p class="bh-login-status" role="status" aria-live="polite" data-login-status></p>
    </div>
    <p class="bh-login-caption"><span aria-hidden="true"></span>UMA CONEXÃO. TODO O SEU UNIVERSO.</p>
  </section>
</main>
<div class="bh-login-bottom"><span>© ${new Date().getFullYear()} Black Hole Esports</span>
  <button type="button" class="bh-login-motion" data-bh-motion-toggle aria-pressed="false">Reduzir animações</button>
</div>
</body></html>`;
}
module.exports={loginScreen,safeNext,loginUrl};
