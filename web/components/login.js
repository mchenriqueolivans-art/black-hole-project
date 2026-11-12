"use strict";
/*
 * Tela de ENTRADA (login) — a porta de entrada do site privado.
 *
 * O login continua sendo só o OAuth do Discord. Esta é a camada VISUAL na
 * frente dele: GET /entrar (e /login, /cadastrar, /admin/login) mostra esta
 * tela; o botão "Continuar com Discord" aponta para /entrar/discord, que é
 * quem dispara o OAuth (src/account-http.js, begin()), levando o mesmo ?next=
 * (só caminho interno). NADA do fluxo de segurança muda: state cookie,
 * callback, afterLogin e a validação do next são os mesmos.
 *
 * Documento isolado (não usa page()): carrega só tokens.css + auth.css, a cena
 * 3D real (motion/blackhole.js no modo "login") e um script mínimo de
 * acessibilidade (ui/auth.js). Visual em web/auth.css.
 */
const {html:h}=require("../../src/security");
const {config}=require("../../src/config");
const {assetUrl}=require("../../src/static-assets");
const {safeReturnPath}=require("../../src/validate");

// Só caminho interno: qualquer coisa que possa levar para fora do site vira null.
function safeNext(next){
  return safeReturnPath(next);
}
// Rota que inicia o OAuth (o servidor revalida o next com a regra dele).
function loginUrl(next,destination="account"){
  const n=safeNext(next);
  const params=new URLSearchParams();
  if(n)params.set("next",n);
  if(destination==="admin")params.set("destination","admin");
  return "/entrar/discord"+(params.size?"?"+params:"");
}

function loginScreen({next=null,destination="account",preview=false}={}){
  const target=loginUrl(next,destination);
  return `<!doctype html><html lang="pt-BR"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#000000">
<meta name="description" content="Entre na BLACK HOLE ESPORTS com a sua conta do Discord.">
<title>Entre no VOID • ${h(config.brand)}</title>
<link rel="preload" href="${assetUrl("fonts/archivo-latin.woff2")}" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${assetUrl("tokens.css")}"><link rel="stylesheet" href="${assetUrl("auth.css")}">
<script defer src="${assetUrl("ui/auth.js")}"></script>
<script type="module" src="${assetUrl("motion/blackhole.js")}"></script>
</head><body class="bh bh-login-page bh-auth">
<a class="bh-auth-skip" href="#conteudo">Pular para o acesso</a>
<div class="bh-auth-scene" data-bh-stage aria-hidden="true">
  <div class="bh-auth-bh" data-blackhole data-bh-mode="login"></div>
</div>
<div class="bh-auth-scrim" aria-hidden="true"></div>
${preview?'<div class="bh-auth-preview">Pré-visualização da tela de login — ainda não publicada</div>':""}
<header class="bh-auth-top"><span class="bh-auth-wordmark">Black Hole<span>Esports</span></span></header>
<main id="conteudo" class="bh-auth-main">
  <div class="bh-auth-col">
    <h1 class="bh-auth-title">Entre no<br>VOID</h1>
    <p class="bh-auth-lead">Uma conta para competir, criar e pertencer à BLACK HOLE ESPORTS.</p>
    <a class="bh-auth-cta" href="${h(target)}" data-login-discord><span class="bh-auth-cta-ico" aria-hidden="true"></span>Continuar com Discord</a>
    <p class="bh-auth-note">Sem senha — você entra pelo Discord. Criamos a sua conta na primeira vez.</p>
    <details class="bh-auth-disc">
      <summary>O que compartilhamos com o Discord?</summary>
      <p>Só o seu perfil e a lista de servidores (<span lang="en">identify, guilds</span>), para reconhecer você e a sua comunidade. O seu login acontece no Discord — não vemos a sua senha.</p>
    </details>
  </div>
</main>
<footer class="bh-auth-foot">
  <span>© ${new Date().getFullYear()} Black Hole Esports</span>
  <button type="button" class="bh-auth-motion" data-bh-motion-toggle aria-pressed="false">Reduzir animações</button>
</footer>
</body></html>`;
}
module.exports={loginScreen,safeNext,loginUrl};
