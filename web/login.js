"use strict";
// Página pública de recepção do BLACK HOLE CUP. Cadastro e login
// passam sempre pelo MESMO OAuth2 Discord, sem senha interna.
const {config}=require("../src/config");
const {assetUrl}=require("../src/static-assets");
const {html:h}=require("../src/security");
function loginLanding() {
  return `<!doctype html>
<html lang="pt-BR"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#090810">
<meta name="description" content="Entre no VOID. Crie sua conta BLACK HOLE CUP usando o Discord e faça parte da comunidade de competidores.">
<title>BLACK HOLE</title><link rel="icon" type="image/png" sizes="64x64" href="${assetUrl("images/icone-blackhole-64.png")}"><link rel="icon" type="image/png" sizes="192x192" href="${assetUrl("images/icone-blackhole-192.png")}"><link rel="apple-touch-icon" href="${assetUrl("images/icone-blackhole-192.png")}">
<link rel="stylesheet" href="${assetUrl("login.css")}">
</head><body class="void-login">
<a class="skip" href="#acesso">Ir para o cadastro</a>
<div class="void-page">
  <header class="void-top">
    <a class="void-brand" href="/" aria-label="BLACK HOLE CUP - início">
      <span class="void-brand-mark" aria-hidden="true"><span></span></span>
      <span class="void-brand-name">${h(config.brand)}</span>
      <span class="void-brand-divider" aria-hidden="true"></span>
      <span class="void-brand-sub">BLACK HOLE ESPORTS</span>
    </a>
    <span class="void-secure"><span class="secure-dot" aria-hidden="true"></span> ACESSO EXCLUSIVO VIA DISCORD</span>
  </header>
  <main id="acesso" class="void-main">
    <div class="void-copy">
      <div class="void-kicker"><span class="kicker-line" aria-hidden="true"></span> A ARENA COMEÇA AQUI <span class="kicker-index">/ 001</span></div>
      <h1>Bem-vindo<br>ao <em>VOID.</em></h1>
      <p class="void-lead">Seu lugar na competição começa com uma identidade. Crie seu perfil, forme sua guilda e entre nos próximos campeonatos.</p>
      <div class="void-auth">
        <a class="void-primary" href="/cadastrar" id="register-discord">
          <span class="void-discord-glyph" aria-hidden="true">
            <svg width="26" height="21" viewBox="0 0 26 21" role="presentation">
              <path fill="currentColor" d="M21.1 2.4A20 20 0 0 0 16.2.9l-.6 1.2a18 18 0 0 0-5.2 0L9.8.9a20 20 0 0 0-4.9 1.5C1.8 6.7.9 10.8 1.3 16.2a20 20 0 0 0 6.1 3.1l1.3-2.1c-.7-.3-1.3-.6-1.9-1a15 15 0 0 0 12.4 0c-.6.4-1.2.7-1.9 1l1.3 2.1a20 20 0 0 0 6.1-3.1c.6-6.2-.9-10.2-3.6-13.8ZM9.3 13.7c-1.1 0-1.9-1-1.9-2.1 0-1.2.8-2.2 1.9-2.2s1.9 1 1.9 2.2c0 1.1-.8 2.1-1.9 2.1Zm7.4 0c-1.1 0-1.9-1-1.9-2.1 0-1.2.8-2.2 1.9-2.2s1.9 1 1.9 2.2c0 1.1-.8 2.1-1.9 2.1Z"/>
            </svg>
          </span>
          <span>Criar conta com Discord</span>
          <span class="void-action-arrow" aria-hidden="true">↗</span>
        </a>
        <p class="void-return">Já faz parte do VOID? <a href="/entrar" id="login-discord">Acessar minha conta <span aria-hidden="true">↗</span></a></p>
      </div>
      <div class="void-trust">
        <span class="trust-icon" aria-hidden="true">✳</span>
        <span>Sem senha adicional. Sua conta é vinculada com segurança ao Discord.</span>
      </div>
    </div>
    <div class="void-stage" aria-hidden="true">
      <div class="void-grid"></div>
      <div class="void-orbit void-orbit-a"></div>
      <div class="void-orbit void-orbit-b"></div>
      <div class="void-orbit void-orbit-c"></div>
      <div class="void-disc void-disc-far"></div>
      <div class="void-halo"></div>
      <div class="void-disc void-disc-near"></div>
      <div class="void-core"><span class="void-core-shade"></span></div>
      <div class="void-shine"></div>
      <div class="void-star star-a"></div>
      <div class="void-star star-b"></div>
      <div class="void-star star-c"></div>
      <div class="void-coordinate">SINGULARIDADE<br>00° 00' 00.000"</div>
      <div class="void-visual-caption"><span>BLACK HOLE</span><span>THE VOID IS CALLING</span></div>
    </div>
  </main>
  <footer class="void-foot">
    <span>© ${new Date().getFullYear()} ${h(config.brand)}</span>
    <span>COMPITA. EVOLUA. DOMINE.</span>
    <span class="void-foot-end">DESENVOLVIDO PARA A COMUNIDADE</span>
  </footer>
</div>
</body></html>`;
}
module.exports={loginLanding};
