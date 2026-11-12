"use strict";
/*
 * Tela de LOGIN — PROMPT-LOGIN-DASHBOARD-BLACK-HOLE.md (Passos 2 a 4).
 *
 * O login continua sendo só o OAuth do Discord. Esta tela é a CAMADA VISUAL na
 * frente dele: GET /entrar (e /login, /cadastrar) mostra a tela com o buraco
 * negro no modo "login"; o botão "Continuar com Discord" aponta para
 * /entrar/discord, que é quem dispara o OAuth (src/account-http.js, begin()),
 * levando o mesmo ?next= (só caminho interno). NADA do fluxo de segurança
 * muda: state cookie, callback, afterLogin e a validação do next são os mesmos.
 */
const c=require("./index");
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
  const hero=c.blackHoleHero(`<span class="bh-eyebrow">BLACK HOLE ESPORTS · THE VOID</span>
    <h1>Entrar<br>no VOID</h1>
    <p class="bh-lead">Sua conta é a do Discord. Entre uma vez e o site reconhece você: perfil por jogo, guildas e campeonatos — sem senha para guardar.</p>
    <div class="bh-row">${c.button({label:"Continuar com Discord",variant:"gold",size:"lg",href:target})}${c.button({label:"Voltar ao início",variant:"ghost",size:"lg",href:"/"})}</div>
    <p class="bh-muted bh-login-note">Ao continuar, você autoriza o site a ler seu perfil e a lista de servidores do Discord (identify, guilds). Primeira vez? A conta é criada na hora.</p>`,
    {tall:true,mode:"login",overlay:true});

  const porque=`<section class="bh-section" id="porque"><div class="bh-wrap">
    <div class="bh-stack" data-reveal><span class="bh-label">Por que entrar</span><h2>Um login. Todo o universo.</h2></div>
    <div class="bh-grid" data-reveal-group>
      <article class="bh-card"><span class="bh-label">01</span><h4>Identidade competitiva</h4><p class="bh-muted">Um perfil por jogo, com apelido, plataforma e região.</p></article>
      <article class="bh-card"><span class="bh-label">02</span><h4>Guildas</h4><p class="bh-muted">Crie a sua ou entre com um convite e jogue com a comunidade.</p></article>
      <article class="bh-card"><span class="bh-label">03</span><h4>Campeonatos</h4><p class="bh-muted">Inscreva sua equipe e acompanhe resultados homologados.</p></article>
    </div>
  </div></section>`;

  const body=`${preview?'<div class="bh-preview-flag">Pré-visualização da tela de login — ainda não publicada</div>':""}${hero}${porque}`;
  return c.page({title:"Entrar",description:"Entre no VOID com sua conta do Discord.",body,modules:["motion/blackhole.js"]});
}
module.exports={loginScreen,safeNext,loginUrl};
