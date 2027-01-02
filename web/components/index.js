"use strict";
/*
 * BLACK HOLE — componentes de interface (Plano Mestre, Fase 4)
 *
 * Funções que devolvem HTML pronto. Regras:
 *  - Todo texto vindo de fora passa por h() (escape). Parâmetros chamados
 *    `html`/`body`/`content` são HTML já montado por outro componente.
 *  - Nada de estilo ou script inline: a CSP do site bloqueia. Visual vem de
 *    web/ui.css; comportamento, de web/ui/*.js via atributos data-*.
 *  - Páginas novas usam page(); as antigas seguem em web/views.js até migrarem.
 */
const {html:h,money,fmtDate,fmtDayTime}=require("../../src/security");
const {config}=require("../../src/config");
const {assetUrl,modulePreloads}=require("../../src/static-assets");
const requestContext=require("../../src/request-context");
const games=require("../../src/games");

const attrs=map=>Object.entries(map).filter(([,v])=>v!==undefined&&v!==null&&v!==false)
  .map(([k,v])=>v===true?` ${k}`:` ${k}="${h(v)}"`).join("");
let serial=0;
const uid=prefix=>`${prefix}-${++serial}`;

// ---- estrutura da página ---------------------------------------------------
// Abas do menu e quais caminhos acendem cada uma. Página de jogo, guilda e campeonato
// ficam dentro de "Jogos"; resgatar código fica dentro de "Loja".
const NAV=[
  {label:"Início",url:"/",match:p=>p==="/"||p==="/inicio"},
  {label:"Loja",url:"/loja",match:p=>/^\/loja(\/|$)/.test(p)},
  {label:"Jogos",url:"/campeonatos",match:p=>/^\/(campeonatos|jogos|jogo|guildas?|torneio)(\/|$)/.test(p)},
  {label:"Ranking",url:"/ranking",match:p=>p==="/ranking"},
];
function navLinks({compact=false}={}){
  const viewer=requestContext.current();
  const session=viewer?.session||null;
  const path=String(viewer?.path||"");
  // Sem "Guildas" no menu (decisão do dono, 19/11/2026): as guildas ficam na página de
  // cada jogo. A rota /guildas continua existindo para criar e entrar em uma guilda.
  const link=(label,url,on,cls="")=>`<a href="${h(url)}"${cls?` class="${cls}"`:""}${on?' aria-current="page"':""}>${h(label)}</a>`;
  const items=NAV.map(n=>link(n.label,n.url,n.match(path))).join("");
  // Organização (dono, 2026-12-01): quem está em ADMIN_DISCORD_IDS vê Painel e Campeonatos SEMPRE,
  // mesmo quando a sessão de painel caiu (ela cai a cada reinício). O clique continua passando
  // pelo /admin, que pede o login do Discord de novo se a sessão de admin não estiver ativa.
  const isOrg=Boolean(session&&(session.isAdmin||session.adminExpired||config.adminIds.has(String(session.userId))));
  const champOn=/^\/admin\/(campeonatos|torneio|export|pontuacao)(\/|$)/.test(path);
  const hidraArea=path==="/admin/hidra"||path.startsWith("/admin/hidra/");
  const adminOn=path==="/admin"||(path.startsWith("/admin/")&&!champOn&&!hidraArea);
  const admin=isOrg?link("Painel de controle","/admin",adminOn,"bh-mi i-panel"):"";
  const champLink=isOrg?link("Campeonatos","/admin/campeonatos",champOn,"bh-mi i-trophy"):"";
  // "Entrar" (só para visitante) ganha cara de botão, sem crescer.
  if(!session)return items+link("Entrar","/entrar",path==="/entrar","bh-nav-cta");
  const profileOn=path==="/minha-conta"||path==="/perfil/"+session.userId;
  // "Sair" não fica mais solto ao lado das abas: mora dentro do menu do perfil, separado
  // e discreto, para ninguém sair da conta sem querer. Continua sendo POST com token.
  const logout=`<form method="post" action="/sair" class="bh-account-logout"><input type="hidden" name="csrf" value="${h(session.csrf)}"><button type="submit">Sair da conta</button></form>`;
  // Menu do perfil enxuto (dono, 2026-11-24): só "Meu perfil" (a visão pública virou o
  // olhinho "Ver como público" dentro da própria página) e "Minhas guildas", que abre os
  // cards dos jogos em que a pessoa tem guilda. Sem uma linha por guilda no menu.
  const guildsOn=path==="/minhas-guildas",affOn=path==="/afiliados";
  // Mediador do Diário (dono, 30 Dez 2026): painel no site, fora do launcher. Só aparece para quem pode mediar.
  let medLink="";
  try{if(require("../../src/diario").podeMediar(session.userId)){const mj="/jogo/"+require("../../src/jogo-recursos").primeiro("diario")+"/mediador";medLink=link("Mediador do Diário",mj,path===mj,"bh-mi i-trophy");}}catch{}
  const affLink=link("Afiliados","/afiliados",affOn,"bh-mi i-aff");
  // Anti-cheat dos campeonatos (dono, 2026-12-01): "Hidra AC" no menu é SÓ da organização e abre o
  // painel. O jogador chega em /hidra pelo endereço que o próprio app mostra.
  const hidraLink=isOrg?link("Hidra Anti Cheater","/admin/hidra",hidraArea,"bh-mi i-hidra"):"";
  let guildLink="";
  // Sempre no menu: é lá que se cria uma guilda ou entra com convite (dono, 2026-12-01).
  guildLink=link("Minhas guildas","/minhas-guildas",guildsOn,"bh-mi i-guild");
  // Administração (dono, 2026-12-04): sem "Painel" solto no topo; tudo de ADM fica num bloco próprio
  // dentro de "Meu perfil", só para a organização.
  const adminBlock=isOrg?`<div class="bh-account-admin"><p class="bh-account-head">Administração</p>${hidraLink}${admin}${champLink}</div>`:"";
  // Missões (dono, 2026-12-06, opção B): "Nv" ao lado do nome, o XP que falta embaixo e o item
  // "Missões" logo depois de Meu perfil, com o número de prêmios para resgatar.
  let lv=null;
  try{lv=require("../../src/missions").resumo(session.userId);}catch(error){lv=null;}
  const missoesOn=path==="/minha-conta/missoes";
  const missoesLink=`<a href="/minha-conta/missoes" class="bh-mi i-missao"${missoesOn?' aria-current="page"':""}><span class="bh-mi-t">Missões</span>${lv&&lv.prontas>0?`<span class="bh-mi-n" aria-label="${lv.prontas} para resgatar">${lv.prontas}</span>`:""}</a>`;
  // Box ganhas jogando (dono, 2 Jan 2027), com o número das que estão para abrir.
  let boxN=0;
  try{boxN=require("../../src/boxes").paraAbrir(session.userId);}catch{}
  const boxOn=path==="/minha-conta/boxes";
  const boxLink=`<a href="/minha-conta/boxes" class="bh-mi i-box"${boxOn?' aria-current="page"':""}><span class="bh-mi-t">Boxes</span>${boxN?`<span class="bh-mi-n" aria-label="${boxN} para abrir">${boxN}</span>`:""}</a>`;
  const accountOn=profileOn||missoesOn||boxOn||guildsOn||affOn||(isOrg&&(adminOn||champOn||hidraArea));
  // Carteira (dono, 2026-12-03): saldo escondido dentro do menu "Meu perfil" (no celular, no menu); clicar abre a janela (ui/carteira.js).
  // Layout 3 "Carteira com rótulo" (dono, 2026-12-06): ícone de carteira, "Carteira" pequeno em cima do saldo e o olho.
  const WALLET_ICO='<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M19 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0 0 4h14a2 2 0 0 1 2 2v3"/><path d="M3 5v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-3"/><path d="M21 12h-4a2 2 0 0 0 0 4h4z"/></svg>';
  const wallet=`<button type="button" class="bh-wallet-pill bh-wallet-top" data-wallet-open aria-haspopup="dialog" aria-expanded="false" aria-label="Abrir carteira"><span class="bh-wt-ic">${WALLET_ICO}</span><span class="bh-wt-txt"><small>Carteira</small><span data-wallet-pill>R$ •••••</span></span><span class="bh-wallet-pill-eye" aria-hidden="true"></span></button>`;
  // Rank do jogador no topo do menu (dono, 2026-12-04, layout 1; regra nova em 30 Dez 2026, src/rank.js): foto, nome, rank e a barrinha.
  let eloCard="";
  try{
    const e=require("../../src/rank").de(session.userId);
    eloCard=`<div class="bh-elo bh-elo--${e.key}">
      <div class="bh-elo-top">${session.avatar?`<img src="${h(session.avatar)}" alt="" width="40" height="40" referrerpolicy="no-referrer">`:""}
        <span class="bh-elo-who"><span class="bh-elo-line"><b>${h(session.username||"Jogador")}</b>${lv?`<span class="bh-elo-nv">Nv ${lv.nivel}</span>`:""}</span><span class="bh-elo-name"><img src="${assetUrl(e.icone)}" alt="" width="26" height="26">${h(e.name)}</span>${lv?`<span class="bh-elo-xp">${lv.proximo?`Faltam ${Number(lv.falta).toLocaleString("pt-BR")} XP para o Nv ${lv.proximo}`:`${Number(lv.xp).toLocaleString("pt-BR")} XP · passe completo`}</span>`:""}</span></div>
      <progress class="bh-elo-bar" max="100" value="${e.pct}" aria-label="Progresso do rank ${h(e.name)}">${e.pct}%</progress>
      <span class="bh-elo-foot"><span>${h(e.next?e.texto:`Rank máximo · ${e.texto}`)}</span>${e.next?`<b>${h(e.next)}</b>`:""}</span></div>`;
  }catch(error){eloCard="";}
  // Celular (dono, 30 Dez 2026): a carteira já está no topo; as abas só entram no menu das telas que não têm a barra de baixo.
  if(compact)return (temBarra()?"":items)+eloCard+link("Meu perfil","/minha-conta",profileOn,"bh-mi i-user")+missoesLink+boxLink+guildLink+affLink+medLink+adminBlock+'<div class="bh-account-sep" role="separator"></div>'+logout;
  // Dono (2026-12-03): carteira visível no menu do topo, à direita de "Meu perfil".
  return items+`<details class="bh-account"><summary${accountOn?' aria-current="page"':""}>${session.avatar?`<img src="${h(session.avatar)}" alt="" width="22" height="22" referrerpolicy="no-referrer">`:""}<span>Meu perfil</span><svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true" focusable="false"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg></summary>
    <div class="bh-account-menu">${eloCard}${link("Meu perfil","/minha-conta",profileOn,"bh-mi i-user")}${missoesLink}${boxLink}${guildLink}${affLink}${medLink}${adminBlock}<div class="bh-account-sep" role="separator"></div>${logout}</div></details>`+wallet+`<a class="bh-box-top" href="/minha-conta/boxes"${boxOn?' aria-current="page"':""} aria-label="Boxes${boxN?`, ${boxN} para abrir`:""}" title="Boxes"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M5.500 4h13L21 9v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9l2.500-5ZM3 9h18M9.500 9v4.500h5V9"/></svg>${boxN?`<i>${boxN>9?"9+":boxN}</i>`:""}</a>`;
}
// Celular (dono, 30 Dez 2026: "o menu está muito escondido"): a carteira fica à vista no topo, ao lado do botão do menu.
function topoCarteira(){
  if(!requestContext.current()?.session)return "";
  return `<button type="button" class="bh-wallet-pill bh-topo-cart" data-wallet-open aria-haspopup="dialog" aria-expanded="false" aria-label="Abrir carteira"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><path fill="currentColor" d="M4 5h13a3 3 0 0 1 3 3v1h-6a3 3 0 0 0 0 7h6v1a3 3 0 0 1-3 3H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Zm10 6h8v3h-8a1.5 1.5 0 0 1 0-3Z"/></svg><span data-wallet-pill>R$ •••••</span></button>`;
}
/* Barra de baixo do celular (dono, 30 Dez 2026: layout 1 do quadro, ícones de uma cor só). Só nas cinco telas que ela abre:
   as outras têm barras e botões próprios no pé (lobby, sala, afiliados, Hermes). */
const BARRA=[
  ["inicio","Início","/","M3 11 12 3l9 8v10h-6v-6H9v6H3V11Z"],
  ["jogos","Jogos","/campeonatos","M7 7h10a5 5 0 0 1 5 5.5c0 3-1 5.5-3 5.5-1.7 0-2.3-1.2-3.3-2.500H8.300C7.3 16.8 6.7 18 5 18c-2 0-3-2.5-3-5.500A5 5 0 0 1 7 7Zm0 3v1.500H5.500v2H7V15h2v-1.500h1.500v-2H9V10H7Zm9 0a1.3 1.3 0 1 0 0 2.600A1.3 1.3 0 0 0 16 10Zm2 2.600a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.600Z"],
  ["loja","Loja","/loja","M7 8V7a5 5 0 0 1 10 0v1h3l1 13H3L4 8h3Zm2 0h6V7a3 3 0 0 0-6 0v1Z"],
  ["ranking","Ranking","/ranking","M4 20v-8h4v8H4Zm6 0V4h4v16h-4Zm6 0v-11h4v11h-4Z"],
  ["perfil","Perfil","/minha-conta","M12 12a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9Zm0 2c-5 0-8.5 2.5-8.5 6v1h17v-1c0-3.5-3.5-6-8.5-6Z"],
];
const DO_JOGO=/^\/jogo\/[a-z0-9-]+\/campeonatos$/;   // campeonatos de um jogo: a aba Jogos fica acesa
const temBarra=()=>{const p=String(requestContext.current()?.path||"");return BARRA.some(x=>x[2]===p)||DO_JOGO.test(p);};
function barra(){
  if(!temBarra())return "";
  const ctx=requestContext.current(),path=ctx.path;
  return `<div class="bh-barra-vao" aria-hidden="true"></div><nav class="bh-barra" aria-label="Menu principal">${BARRA.map(([id,nome,url,desenho])=>{
    const entrar=id==="perfil"&&!ctx.session;
    return `<a href="${entrar?"/entrar":url}"${url===path?' aria-current="page"':id==="jogos"&&DO_JOGO.test(path)?' aria-current="true"':""}><svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true" focusable="false"><path fill="currentColor" fill-rule="evenodd" d="${desenho}"/></svg><span>${entrar?"Entrar":nome}</span></a>`;}).join("")}</nav>`;
}
// brand (dono, 13 Dez 2026): p\u00e1ginas do otimizador mostram "HIDRA OPTIMIZER" no topo em vez de BLACK HOLE ESPORTS.
function header(brand=null){
  const mark=brand&&brand.logo?`<img class="bh-brand-img" src="${h(brand.logo)}" alt="" width="30" height="30">`:'<span class="bh-mark" aria-hidden="true"></span>';
  return `<header class="bh-header"><div class="bh-wrap bh-header-inner">
    <a class="bh-brand" href="${h(brand&&brand.href||"/")}">${mark}${h(brand&&brand.name||config.subtitle||config.brand)}</a>
    <nav class="bh-nav" aria-label="Principal">${navLinks()}</nav>
    ${topoCarteira()}${temBarra()&&!requestContext.current()?.session?'<a class="bh-topo-entrar" href="/entrar">Entrar</a>':`<details class="bh-menu"><summary aria-label="Abrir menu"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="M4 6.5h16M4 12h16M4 17.5h16" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/></svg><span>Menu</span></summary><nav class="bh-nav" aria-label="Principal, versão compacta">${navLinks({compact:true})}</nav></details>`}
  </div></header>`;
}
function footer(cls=""){
  // Sem botão de reduzir animações: decisão do dono (2026-11-19), o site anima sempre.
  return `<footer class="bh-footer${cls}"><div class="bh-wrap">
    <span>© ${new Date().getFullYear()} ${h(config.subtitle||config.brand)}</span>
    <span>VOID CUP</span><button type="button" class="bh-som" data-bh-som hidden>Desligar sons</button></div></footer>`;
}
const script=file=>`<script defer src="${assetUrl(file)}"></script>`;
const moduleScript=file=>`<script type="module" src="${assetUrl(file)}"></script>`;
// No <head>: o módulo e tudo o que ele importa (three.module, three.core) começam a
// baixar juntos, já no início, em vez de um depois do outro. O <script type="module">
// continua no fim do body.
const modulePreloadLinks=modules=>[...new Set(modules.flatMap(file=>[assetUrl(file),...modulePreloads(file)]))]
  .map(href=>`<link rel="modulepreload" href="${href}">`).join("");
/**
 * Documento completo no visual novo.
 * motion: carrega Lenis (rolagem suave) + motor de animação; GSAP + ScrollTrigger
 * entram só quando o corpo tem [data-reveal]/[data-reveal-group] (ou reveal:true;
 * reveal:false força sem GSAP). scripts: arquivos .js clássicos.
 * modules: arquivos ES Module (ex.: motion/blackhole.js, que importa Three.js).
 * seo (2026-12-06, divulgação do Hermes): {path, title, image:{file,w,h,alt}, jsonLd}. path vira o endereço
 * canônico; title só vale para a prévia do link e para o Google (a aba continua "BLACK HOLE", regra do dono).
 */
// Prévia de link (WhatsApp, Discord, X) e endereço canônico. Endereço absoluto só com PUBLIC_BASE_URL.
function seoHead(description,seo){
  const base=String(config.publicBaseUrl||"").replace(/\/+$/,"");
  const abs=p=>base?base+p:"";
  const url=seo.path?abs(seo.path):"";
  const img=seo.image?abs(assetUrl(seo.image.file)):"";
  const meta=(k,v,attr="property")=>v?`<meta ${attr}="${k}" content="${h(v)}">`:"";
  // JSON dentro de <script>: "<" vira \u003c para nenhum texto fechar a tag.
  const ld=[seo.jsonLd,...(seo.jsonLdExtra||[])].filter(Boolean)
    .map(d=>`<script type="application/ld+json">${JSON.stringify(d).replace(/</g,"\\u003c")}</script>`).join("");
  // C\u00f3digo de verifica\u00e7\u00e3o do Google Search Console e do Bing (dono cola na Square). S\u00f3 letras, n\u00fameros, - e _.
  const verify=(env,name)=>{const v=String(process.env[env]||"").trim();return /^[A-Za-z0-9_-]{10,100}$/.test(v)?`<meta name="${name}" content="${v}">`:"";};
  return verify("GOOGLE_SITE_VERIFICATION","google-site-verification")+verify("BING_SITE_VERIFICATION","msvalidate.01")
    +(url?`<link rel="canonical" href="${h(url)}">`:"")
    +meta("og:site_name","BLACK HOLE")+meta("og:locale","pt_BR")+meta("og:type","website")
    +meta("og:title",seo.title||"BLACK HOLE")+meta("og:description",description)+meta("og:url",url)
    +(img?meta("og:image",img)+meta("og:image:width",String(seo.image.w||""))+meta("og:image:height",String(seo.image.h||""))+meta("og:image:alt",seo.image.alt||""):"")
    +meta("twitter:card",img?"summary_large_image":"summary","name")+ld;
}
/** Rank de quem está vendo: o ui/elo.js compara com o último visto e comemora a subida. */
function eloMeta(viewer){try{const r=require("../../src/rank");return `<meta name="bh-elo" content="${r.de(viewer.userId).level}" data-visto="${r.visto(viewer.userId)??""}">`;}catch{return "";}}
function page({title,description="",body,motion=true,reveal,scripts=[],modules=[],styles=[],top=null,seo={},brand=null,bare=false,rodape=true}){
  // Com sessão: o popup de convite de sala (15 s) fica atento em qualquer página do site.
  const viewer=requestContext.current()?.session||null;
  // O balão do chat não aparece na página inicial (dono, 2026-12-03); o popup de convite continua.
  const semBalao=["/","/inicio","/loja","/afiliados","/otimizador"].includes(requestContext.current()?.path);
  // social.css só estiliza o popup de convite e o chat, que o JS cria depois: vai no fim do <body> (não trava a
  // primeira pintura). carteira.css fica no <head> porque a pílula da carteira já vem no cabeçalho.
  const lateStyles=viewer&&viewer.csrf?["social.css"]:[];
  if(viewer&&viewer.csrf){styles=[...styles,"carteira.css"];scripts=[...scripts.filter(x=>x!=="ui/chat.js"),"ui/convites.js","ui/carteira.js",...(semBalao?[]:["ui/chat.js"])];}
  const csrfMeta=viewer&&viewer.csrf?`<meta name="bh-csrf" content="${h(viewer.csrf)}"><meta name="bh-me" content="${h(viewer.userId)}">${eloMeta(viewer)}`:"";
  // GSAP + ScrollTrigger só servem às revelações [data-reveal]/[data-reveal-group]; o Lenis (rolagem suave) vai sempre.
  const needsReveal=reveal===undefined?/\bdata-reveal/.test(String(body)):Boolean(reveal);
  const libs=motion?[...(needsReveal?["vendor/gsap.min.js","vendor/ScrollTrigger.min.js"]:[]),"vendor/lenis.min.js","motion/core.js"]:[];
  return `<!doctype html><html lang="pt-BR" class="bh-lite"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#000000">${csrfMeta}${description?`<meta name="description" content="${h(description)}">`:""}${seoHead(description,seo)}
<title>${h(seo.tabTitle||"BLACK HOLE")}</title><link rel="icon" type="image/png" sizes="64x64" href="${assetUrl("images/icone-blackhole-64.png")}"><link rel="icon" type="image/png" sizes="192x192" href="${assetUrl("images/icone-blackhole-192.png")}"><link rel="apple-touch-icon" href="${assetUrl("images/icone-blackhole-192.png")}">
<link rel="preload" href="${assetUrl("fonts/archivo-latin.woff2")}" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${assetUrl("tokens.css")}"><link rel="stylesheet" href="${assetUrl("ui.css")}">${styles.map(s=>`<link rel="stylesheet" href="${assetUrl(s)}">`).join("")}${modulePreloadLinks(modules)}
</head><body class="bh"><a class="bh-skip" href="#conteudo">Pular para o conteúdo</a>
${bare?"":top==null?header(brand):top}<main id="conteudo">${body}</main>${bare?"":(rodape?footer(top==null&&temBarra()?" so-pc":""):"")+(top==null?barra():"")}
${lateStyles.map(s=>`<link rel="stylesheet" href="${assetUrl(s)}">`).join("")}${[...libs,"ui/interactions.js","ui/adianta.js","ui/sons.js",...(viewer&&viewer.csrf?["ui/elo.js"]:[]),...scripts].map(script).join("")}${modules.map(moduleScript).join("")}</body></html>`;
}
/**
 * Hero com o buraco negro 3D ao fundo. Sem WebGL vira o fundo estático do CSS.
 * `content` é HTML (título, botões). Quem usar deve passar modules:["motion/blackhole.js"].
 * tall=true: "palco fixo" (estilo sites grandes) — o canvas fica preso enquanto
 * a pessoa rola e o buraco negro desliza para o canto direito.
 * mode: coreografia de scroll da cena (data-bh-mode: home | login | dashboard);
 * sem mode, a cena usa a da home. overlay=true (só com tall): o texto já começa
 * SOBRE o buraco negro no topo, em vez de subir de baixo ao rolar.
 * O texto leva data-reveal="fade", então a página que usa o hero recebe GSAP
 * (page() detecta) e o buraco negro anda no ticker do GSAP.
 */
function blackHoleHero(content,{tall=false,mode=null,overlay=false}={}){
  const bh=`<div class="bh-bh" data-blackhole${mode?` data-bh-mode="${h(mode)}"`:""} aria-hidden="true"></div>`;
  if(tall){
    return `<section class="bh-void-stage" data-bh-stage${overlay?" data-bh-overlay":""}>
      ${bh}
      <div class="bh-void-content"><div class="bh-wrap bh-bh-hero-inner" data-reveal="fade">${content}</div></div>
    </section>`;
  }
  return `<section class="bh-bh-hero">${bh}
    <div class="bh-wrap bh-bh-hero-inner" data-reveal="fade">${content}</div></section>`;
}

// ---- peças -----------------------------------------------------------------
/** Botão ou link com aparência de botão (quando recebe href). */
function button({label,href,variant,size,type="button",block=false,disabled=false,data={}}){
  const common={class:"bh-btn","data-variant":variant,"data-size":size,"data-block":block,...Object.fromEntries(Object.entries(data).map(([k,v])=>["data-"+k,v]))};
  return href
    ?`<a${attrs({...common,href,"aria-disabled":disabled?"true":undefined})}>${h(label)}</a>`
    :`<button${attrs({...common,type,disabled})}>${h(label)}</button>`;
}
/** Cartão de vidro com cantos chanfrados. tone:"solid" para fundo opaco. */
function glassCard(content,{tone,tag="div",id}={}){
  return `<${tag}${attrs({class:"bh-glass",id,"data-tone":tone})}>${content}</${tag}>`;
}
const STATUS={draft:"Rascunho",open:"Inscrições abertas",closed:"Inscrições encerradas",cancelled:"Cancelado",live:"Ao vivo"};
function status(state){
  return `<span class="bh-status" data-state="${h(state)}">${h(STATUS[state]||state)}</span>`;
}
// Arte de capa de cada jogo, sempre a partir de material OFICIAL (pertence às
// desenvolvedoras; serve só para identificar o jogo): Fate Trigger e SuperHero vêm do
// site antigo do dono; VALORANT é o retrato oficial da Jett sobre o vermelho do jogo;
// GTA 6 é o papel de parede "Jason e Lucia" da página de mídia da Rockstar.
// Jogo sem arte continua com a sigla grande ao fundo e os contadores. Com arte, o
// cartão fica só com nome e frase (decisão do dono, 19/11/2026): os números de
// campeonatos e guildas aparecem na página do jogo.
// thumb: miniatura de 400px de largura (mesma arte, sem recorte) para listas pequenas como o /ranking.
const GAME_ART={"fate-trigger":{src:"images/jogo-fate-trigger.webp",w:760,h:1072,thumb:{src:"images/jogo-fate-trigger-thumb.webp",w:400,h:564}},
  valorant:{src:"images/jogo-valorant.webp",w:900,h:1200,thumb:{src:"images/jogo-valorant-thumb.webp",w:400,h:533}},
  superhero:{src:"images/jogo-superhero.webp",w:800,h:1200,thumb:{src:"images/jogo-superhero-thumb.webp",w:400,h:600}},
  "gta-vi":{src:"images/jogo-gta-vi.webp",w:810,h:1080,thumb:{src:"images/jogo-gta-vi-thumb.webp",w:400,h:533}},
  // Free Fire: arte oficial da página de personagens da Garena (ff.garena.com). Fortnite: arte
  // oficial da temporada na loja da Epic (cdn2.unrealengine.com). Baixadas em 2026-11-23.
  "free-fire":{src:"images/jogo-free-fire.webp",w:764,h:1020,thumb:{src:"images/jogo-free-fire-thumb.webp",w:400,h:534}},
  fortnite:{src:"images/jogo-fortnite.webp",w:900,h:1200,thumb:{src:"images/jogo-fortnite-thumb.webp",w:400,h:533}},
  // El Rush sem corte (dono, 1 Jan 2027): a arte do topo de elrush.com.br com as bordas completadas, na proporção da carta.
  "el-rush":{src:"images/jogo-el-rush.webp",w:1000,h:1500,thumb:{src:"images/jogo-el-rush-thumb.webp",w:400,h:600}},
  // Capa Hero: logo oficial (o dono enviou em 2026-11-23).
  "capa-hero":{src:"images/jogo-capa-hero.webp",w:1000,h:1339,thumb:{src:"images/jogo-capa-hero-thumb.webp",w:400,h:536}}};
function gameCard(game,{tournaments=0,guilds=0}={}){
  const plural=(n,one,many)=>`<span><b class="bh-num">${Number(n)}</b>${n===1?one:many}</span>`;
  const art=GAME_ART[game.id];
  return `<a class="bh-game${art?" bh-game--art":""}" href="/jogo/${h(game.id)}" data-tag="${h(game.tag)}">
    ${art?`<img class="bh-game-art" src="${assetUrl(art.src)}" alt="" width="${art.w}" height="${art.h}" decoding="async">`:""}
    <h3>${h(game.name)}</h3><p class="bh-muted">${h(game.intro)}</p>
    ${art?"":`<div class="bh-game-counts">${plural(tournaments,"campeonato","campeonatos")}${plural(guilds,"guilda","guildas")}</div>`}</a>`;
}
/**
 * Card de capa no formato da aba Jogos (.bh-gc, estilos em ui.css): arte do jogo, tipo e
 * sigla no topo, nome e chamada embaixo. Reaproveitado pelo seletor do /ranking e por
 * "Minhas guildas". small: versão compacta (.bh-gc--sm). selected: borda na cor do jogo.
 */
const typeLabel=text=>{const t=String(text||"").toLowerCase().replace(/\bfps\b/g,"FPS");return t.charAt(0).toUpperCase()+t.slice(1);};
function coverCard(game,{href,title=game.name,intro=game.intro,cta="",badge="",small=false,selected=false,extra=""}={}){
  const art=GAME_ART[game.id],img=art&&(small&&art.thumb?art.thumb:art);
  return `<a class="bh-gc${art?"":" bh-gc--mono"}${small?" bh-gc--sm":""}${selected?" is-on":""}" href="${h(href)}" data-game="${h(game.id)}"${selected?' aria-current="page"':""}${extra}>
    ${art?`<img class="bh-gc-art" src="${assetUrl(img.src)}" alt="" width="${img.w}" height="${img.h}" loading="lazy" decoding="async">`
      :`<span class="bh-gc-cover" aria-hidden="true"><i></i><i></i><i></i><b>${h(game.tag)}</b></span>`}
    <span class="bh-gc-shade" aria-hidden="true"></span>
    <span class="bh-gc-top"><span class="bh-gc-type">${h(typeLabel(game.type))}</span><span class="bh-gc-tag">${h(game.tag)}</span></span>
    <span class="bh-gc-body">${badge}<strong>${h(title)}</strong>${intro?`<span class="bh-gc-intro">${h(intro)}</span>`:""}${cta?`<span class="bh-gc-go">${h(cta)} <i aria-hidden="true">→</i></span>`:""}</span></a>`;
}
/**
 * Barra de busca de jogos (pílula de vidro com lupa, limpar e contador).
 * scope: seletor CSS do bloco que contém os itens marcados com data-game-search-item
 * (ver gameSearchAttrs). total: quantos itens existem (para o contador inicial).
 * Comportamento em ui/interactions.js; visual em ui.css (.bh-search).
 */
function gameSearch({scope,id="busca-jogo",label="Buscar jogo",placeholder="Buscar jogo pelo nome ou sigla…",total=null}){
  const count=total==null?"":`${Number(total)} ${Number(total)===1?"jogo":"jogos"}`;
  return `<div class="bh-search" role="search" data-game-search-box>
    <label class="bh-visually-hidden" for="${h(id)}">${h(label)}</label>
    <svg class="bh-search-ico" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true" focusable="false"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m20 20-4.6-4.6"/></svg>
    <input class="bh-search-input" id="${h(id)}" type="search" autocomplete="off" spellcheck="false" enterkeyhint="search" placeholder="${h(placeholder)}" data-game-search="${h(scope)}" aria-describedby="${h(id)}-status">
    <button type="button" class="bh-search-clear" data-game-search-clear aria-label="Limpar busca" hidden><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
    <span class="bh-search-count" data-game-search-total="${total==null?"":Number(total)}" aria-hidden="true">${h(count)}</span>
    <span class="bh-visually-hidden" id="${h(id)}-status" data-game-search-status aria-live="polite"></span></div>`;
}
/** Estado vazio da busca: aparece quando nenhum jogo combina com o texto. */
function gameSearchEmpty(text="Nenhum jogo encontrado"){
  return `<div class="bh-search-empty" data-game-search-empty hidden><svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true" focusable="false"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m20 20-4.6-4.6M8 10.5h5"/></svg>
    <strong>${h(text)} para “<span data-game-search-query></span>”</strong><span>Confira a grafia ou tente a sigla do jogo (ex.: VLR, FT).</span>
    <button type="button" class="bh-btn" data-variant="ghost" data-size="sm" data-game-search-clear>Limpar busca</button></div>`;
}
/** Atributos para um item filtrável pela busca (nome, TAG e id do jogo). count=false: não entra na contagem. */
function gameSearchAttrs(game,{count=true}={}){
  if(!game)return "";
  return ` data-game-search-item data-game-search-name="${h([game.name,game.tag,game.id].join(" "))}"${count?" data-game-search-count":""}`;
}
function guildCard(g){
  const game=games.findGame(g.game_id,{includeLegacy:true});
  const members=Number(g.member_count)||0;
  return `<a class="bh-card" href="/guilda/${Number(g.id)}">
    <div class="bh-row"><span class="bh-tag">${h(g.tag)}</span><h4>${h(g.name)}</h4></div>
    ${g.description?`<p class="bh-muted">${h(g.description)}</p>`:""}
    <div class="bh-card-foot bh-card-meta"><span>${h(game?.name||"Jogo não definido")}</span><span class="bh-num">${members} ${members===1?"membro":"membros"}</span></div></a>`;
}
/** t: linha de torneio; counts: {confirmed,pending}. */
function tournamentCard(t,counts={confirmed:0,pending:0}){
  const taken=Number(counts.confirmed||0)+Number(counts.pending||0);
  const capacity=Math.max(1,Number(t.capacity)||1);
  const game=games.findGame(t.game_id,{includeLegacy:true});
  const percent=Math.min(100,Math.round(100*taken/capacity));
  return `<a class="bh-card" href="/torneio/${Number(t.id)}">
    ${status(t.status)}<h4>${h(t.title)}</h4>
    <div class="bh-card-meta"><span>${h(game?.name||"Jogo não definido")}</span><span>${h(fmtDayTime(t.starts_at))}</span><span>${h(String(t.mode||"").toUpperCase())}</span></div>
    <div><div class="bh-row bh-card-meta"><span class="bh-num">${taken} de ${capacity} vagas</span></div>
      <progress class="bh-visually-hidden" value="${taken}" max="${capacity}">${percent}%</progress>
      <div class="bh-meter" aria-hidden="true" data-fill="${Math.round(percent/5)*5}"><span></span></div></div>
    <div class="bh-card-foot"><span class="bh-label">${Number(t.fee_cents)>0?h(money(t.fee_cents)):"Inscrição gratuita"}</span></div></a>`;
}
/** rows: [{team_name,rounds_played,wins,kills,deaths,points}] já ordenadas. */
function rankingTable(rows,{caption="Classificação"}={}){
  if(!rows.length)return emptyState({title:"Ainda sem resultados",text:"A classificação aparece aqui assim que a organização lançar a primeira partida."});
  const body=rows.map((r,i)=>`<tr data-rank="${i+1}"><td class="is-rank">${i+1}</td><td>${h(r.team_name)}</td>
    <td class="is-num">${Number(r.rounds_played)}</td><td class="is-num">${Number(r.wins)}</td><td class="is-num">${Number(r.kills)}</td>
    <td class="is-num">${Number(r.deaths)}</td><td class="is-num is-points">${Number(r.points)}</td></tr>`).join("");
  return `<div class="bh-table-scroll" tabindex="0" role="region" aria-label="${h(caption)}"><table class="bh-table"><caption>${h(caption)}</caption>
    <thead><tr><th scope="col">#</th><th scope="col">Equipe</th><th scope="col" class="is-num">Partidas</th><th scope="col" class="is-num">Vitórias</th>
    <th scope="col" class="is-num">Abates</th><th scope="col" class="is-num">Mortes</th><th scope="col" class="is-num">Pontos</th></tr></thead><tbody>${body}</tbody></table></div>`;
}
/** Tela vazia que diz o que fazer em seguida. action: HTML de um button(). */
function emptyState({title,text,action=""}){
  return `<div class="bh-empty"><h4>${h(title)}</h4><p>${h(text)}</p>${action}</div>`;
}
/** Modal nativo (<dialog>). Abre com <button data-bh-open="id">. */
function modal({id,title,body,actions=""}){
  return `<dialog class="bh-modal" id="${h(id)}" aria-labelledby="${h(id)}-titulo">${glassCard(
    `<div class="bh-stack"><h3 id="${h(id)}-titulo">${h(title)}</h3>${body}</div><div class="bh-modal-actions">${actions}</div>`)}</dialog>`;
}
/**
 * Campo de código em células. groups define os blocos (ex.: [4,4,4]).
 * Sem JavaScript funciona como um campo de texto comum com o mesmo name.
 */
function codeInput({name="code",label="Código",hint="",groups=[4,4,4],mode="text"}={}){
  const id=uid("codigo");
  const total=groups.reduce((a,b)=>a+b,0);
  const numeric=mode==="numeric";
  const unit=numeric?"Dígito":"Caractere";
  let position=0;
  // Cada grupo de 4 fica num bloco que não se quebra; a quebra só acontece ENTRE grupos.
  const cells=groups.map((size,g)=>(g?'<span class="bh-code-sep" aria-hidden="true"></span>':"")+
    '<span class="bh-code-group">'+Array.from({length:size},()=>{position++;return `<input class="bh-code-cell" id="${id}-${position}" inputmode="${numeric?"numeric":"text"}"${numeric?' pattern="[0-9]*"': ' autocapitalize="characters"'} autocomplete="off" spellcheck="false" aria-label="${unit} ${position} de ${total}">`;}).join("")+'</span>').join("");
  return `<div class="bh-code" data-bh-code data-state="idle"${numeric?' data-mode="numeric"':""}>
    <label class="bh-label" for="${id}">${h(label)}</label>
    <input class="bh-input bh-code-plain" id="${id}" name="${h(name)}" required autocomplete="off"${numeric?' inputmode="numeric" pattern="[0-9]*"':' autocapitalize="characters"'} spellcheck="false" minlength="${total}" maxlength="${numeric?total:total+groups.length-1}">
    <div class="bh-code-cells" role="group" aria-label="${h(label)}, ${total} ${numeric?"dígitos":"caracteres"}" hidden>${cells}</div>
    <p class="bh-code-message" aria-live="polite">${h(hint)}</p></div>`;
}

module.exports={GAME_ART,page,blackHoleHero,header,footer,button,glassCard,status,gameCard,coverCard,guildCard,tournamentCard,rankingTable,emptyState,modal,codeInput,gameSearch,gameSearchEmpty,gameSearchAttrs};
