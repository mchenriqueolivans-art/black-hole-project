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
 * Documento isolado (não usa page()): carrega só tokens.css + auth.css e o
 * buraco negro VOID (motion/void-hole.js: WebGL com reserva 2D, fixo e
 * animado, roxo e preto, sem Three.js). Visual em web/auth.css.
 *
 * Decisão do dono (2026-11-19): o site inteiro NÃO tem botão nem modo de
 * reduzir animações; a animação começa sozinha e roda sempre.
 *
 * Abertura (~3 s, só aqui): [data-void-intro] + motion/void-intro.js — o
 * pequeno buraco negro suga tudo, implode e a câmera mergulha nele; aí o login
 * entra. O tempo é do CSS (web/auth.css), então ela some mesmo sem JavaScript.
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
<title>BLACK HOLE</title><link rel="icon" type="image/png" sizes="64x64" href="${assetUrl("images/icone-blackhole-64.png")}"><link rel="icon" type="image/png" sizes="192x192" href="${assetUrl("images/icone-blackhole-192.png")}"><link rel="apple-touch-icon" href="${assetUrl("images/icone-blackhole-192.png")}">
<link rel="preload" href="${assetUrl("fonts/archivo-latin.woff2")}" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${assetUrl("tokens.css")}"><link rel="stylesheet" href="${assetUrl("auth.css")}">
<script type="module" src="${assetUrl("motion/void-intro.js")}"></script>
<script type="module" src="${assetUrl("motion/void-hole.js")}"></script>
</head><body class="bh bh-login-page bh-auth">
<a class="bh-auth-skip" href="#conteudo">Pular para o acesso</a>
<div class="bh-intro" data-void-intro aria-hidden="true">
  <div class="bh-intro-stage">
    <div class="bh-intro-emblem" data-intro-anchor>
      <span class="bh-intro-orbit bh-intro-orbit--b"></span>
      <span class="bh-intro-orbit bh-intro-orbit--a"></span>
      <span class="bh-intro-ring"></span>
      <span class="bh-intro-mark"></span>
    </div>
    <div class="bh-intro-brand">
      <p class="bh-intro-eyebrow">Seu universo competitivo</p>
      <p class="bh-intro-name">Black Hole</p>
      <p class="bh-intro-sub">Esports</p>
      <div class="bh-intro-status"><span class="bh-intro-track"><span class="bh-intro-bar"></span></span>Entrando no VOID</div>
    </div>
  </div>
</div>
<div class="bh-auth-scene" aria-hidden="true">
  <div class="bh-auth-bh" data-void-hole data-void-clear=".bh-auth-card" data-void-link="[data-login-discord]"></div>
</div>
<div class="bh-auth-scrim" aria-hidden="true"></div>
${preview?'<div class="bh-auth-preview">Pré-visualização da tela de login — ainda não publicada</div>':""}
<header class="bh-auth-top"><span class="bh-auth-wordmark">Black Hole<span>Esports</span></span></header>
<main id="conteudo" class="bh-auth-main">
  <div class="bh-auth-card">
    <span class="bh-auth-mark" aria-hidden="true"></span>
    <h1 class="bh-auth-title">Entre no <span class="bh-auth-title-void">VOID</span></h1>
    <p class="bh-auth-lead">Sua conta para competir na BLACK HOLE.</p>
    <a class="bh-auth-cta" href="${h(target)}" data-login-discord><span class="bh-auth-cta-ico" aria-hidden="true"></span>Continuar com Discord</a>
    <div class="bh-auth-foot-note">
      <span class="bh-auth-note">Sem senha. Você entra com o Discord.</span>
      <details class="bh-auth-disc">
        <summary>Saiba mais</summary>
        <p>Compartilhamos só o seu perfil e a lista de servidores (<span lang="en">identify, guilds</span>). Criamos a sua conta na primeira vez, e o login acontece no Discord: não vemos a sua senha.</p>
      </details>
    </div>
  </div>
  <p class="bh-auth-sr" role="status" aria-live="polite" data-void-status></p>
</main>
<footer class="bh-auth-foot">
  <span>© ${new Date().getFullYear()} Black Hole Esports</span>
</footer>
</body></html>`;
}
module.exports={loginScreen,safeNext,loginUrl};
