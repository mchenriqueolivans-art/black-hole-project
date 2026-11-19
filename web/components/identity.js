"use strict";
/*
 * IDENTIDADE do jogador (perfil público e Minha conta): cartão com medalhão
 * (avatar + assinatura Singularity), nome, "Membro desde", guilda com atalho,
 * redes sociais em modal nativo e ficha (idade e títulos em tags).
 * Tudo gerado no servidor, sem style inline (CSP): cor e movimento por
 * web/identity.css e web/ui/identity.js (CSSOM).
 *
 * Formato de dados que o backend pode passar em account.profile (objeto JSON;
 * tudo opcional, nada é obrigatório):
 *   {
 *     birthdate: "AAAA-MM-DD",               // só a idade é mostrada
 *     titles: [{ title: "Campeão X", year: 2026, icon?: "trophy" }],
 *     socials: { youtube, tiktok, twitch, instagram, livepix, discord }  // URLs https
 *   }
 * Títulos são concedidos só pelo ADM: o jogador não edita. "icon" é opcional e
 * só vale se a chave estiver em TITLE_ICONS (ainda vazio: nenhum ícone aparece).
 * Sem esses dados, a ficha mostra o estado vazio e as redes aparecem desabilitadas.
 */
const c=require("./index");
const {assetUrl}=require("../../src/static-assets");
const {html:h}=require("../../src/security");
const {findGame}=require("../../src/games");

const SOCIAL=[
  {key:"youtube",label:"YouTube",icon:"youtube-logo.svg"},
  {key:"tiktok",label:"TikTok",icon:"tiktok-logo.svg"},
  {key:"twitch",label:"Twitch",icon:"twitch-logo.svg"},
  {key:"instagram",label:"Instagram",icon:"instagram-logo.svg"},
  {key:"livepix",label:"LivePix",icon:"broadcast.svg"},
  {key:"discord",label:"Discord",icon:"discord-logo.svg"},
];
// Ícones de título permitidos: chave em account.profile.titles[].icon -> arquivo em vendor/phosphor
// (que precisa estar no allowlist de src/static-assets.js). Vazio até o dono definir o conjunto.
const TITLE_ICONS={};

/**
 * Jogo principal: o jogo da inscrição confirmada mais recente, se o jogador tiver
 * perfil nele; senão, o primeiro perfil. Não há campo "principal" no banco ainda.
 * Não aparece mais no cartão; mantido para quem ainda chama mainProfileView.
 */
function pickMainProfile(profiles=[],registrations=[]){
  if(!profiles.length)return null;
  const confirmed=registrations.find(r=>r.status==="confirmed"&&profiles.some(p=>p.game_id===r.game_id));
  return (confirmed&&profiles.find(p=>p.game_id===confirmed.game_id))||profiles[0];
}

/** Visão do jogo principal: perfil + objeto do jogo. */
function mainProfileView(profiles=[],registrations=[]){
  const p=pickMainProfile(profiles,registrations);
  if(!p)return null;
  return {...p,game:findGame(p.game_id,{includeLegacy:true})};
}

// Semente determinística a partir do Discord ID (FNV-1a) e gerador pequeno (mulberry32).
function seedOf(discordId){
  let x=2166136261;
  for(const ch of String(discordId)){x^=ch.charCodeAt(0);x=Math.imul(x,16777619)>>>0;}
  return x>>>0;
}
function rngFrom(seed){
  let a=seed>>>0;
  return ()=>{a=(a+0x6D2B79F5)>>>0;let t=a;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return ((t^(t>>>14))>>>0)/4294967296;};
}

/** Assinatura Singularity: emblema SVG único por jogador (mesmo ID = mesmo desenho). */
function singularityEmblem(discordId){
  const r=rngFrom(seedOf(discordId));
  const segs=(rad,n)=>{const L=2*Math.PI*rad/n;return `${(L*0.55).toFixed(2)} ${(L*0.45).toFixed(2)}`;};
  const outerN=3+Math.floor(r()*6);
  const midN=8+Math.floor(r()*9);
  const innerN=2+Math.floor(r()*3);
  const rot=[0,1,2].map(()=>Math.round(r()*359));
  const ticks=[];
  for(let i=0;i<midN;i++){
    const a=(i*360/midN).toFixed(2);
    ticks.push(`<line x1="60" y1="16" x2="60" y2="${i%2?22:19}" transform="rotate(${a} 60 60)"/>`);
  }
  return `<svg class="bh-sig" viewBox="0 0 120 120" aria-hidden="true" focusable="false">
    <circle class="bh-sig-outer" cx="60" cy="60" r="56" fill="none" stroke-dasharray="${segs(56,outerN)}" transform="rotate(${rot[0]} 60 60)"/>
    <g class="bh-sig-mid">${ticks.join("")}</g>
    <circle class="bh-sig-inner" cx="60" cy="60" r="36" fill="none" stroke-dasharray="${segs(36,innerN)}" transform="rotate(${rot[1]} 60 60)"/>
    <circle class="bh-sig-core" cx="60" cy="60" r="18" fill="none" transform="rotate(${rot[2]} 60 60)"/>
    <circle class="bh-sig-event" cx="60" cy="60" r="9"/>
  </svg>`;
}

function ageFrom(iso){
  const s=String(iso||"");
  if(!/^\d{4}-\d{2}-\d{2}$/.test(s))return null;
  const [y,m,d]=s.split("-").map(Number);
  const now=new Date();
  let age=now.getFullYear()-y;
  const beforeBirthday=(now.getMonth()+1)<m||((now.getMonth()+1)===m&&now.getDate()<d);
  if(beforeBirthday)age--;
  return age>=0&&age<120?age:null;
}
function safeUrl(v){
  if(typeof v!=="string"||v.length>300)return null;
  try{const u=new URL(v);return u.protocol==="https:"?u.href:null;}catch(_){return null;}
}
/** Lê account.profile (ver formato no topo). Nunca lança: campo inválido vira vazio. */
function extrasOf(account){
  const p=account&&account.profile&&typeof account.profile==="object"?account.profile:{};
  const titles=Array.isArray(p.titles)
    ?p.titles.filter(t=>t&&typeof t.title==="string").slice(0,20)
        .map(t=>({
          title:t.title.slice(0,120),
          year:Number.isInteger(t.year)?t.year:null,
          icon:typeof t.icon==="string"&&TITLE_ICONS[t.icon]?TITLE_ICONS[t.icon]:null,
        }))
    :[];
  const socials=SOCIAL.map(s=>({...s,url:safeUrl(p.socials&&p.socials[s.key])}));
  return {age:ageFrom(p.birthdate),titles,socials};
}
/** "Membro desde": created_at do SQLite (UTC) em mês e ano. */
function memberSince(createdAt){
  const d=new Date(String(createdAt||"").replace(" ","T")+"Z");
  if(Number.isNaN(d.getTime()))return "";
  return d.toLocaleDateString("pt-BR",{month:"long",year:"numeric",timeZone:"UTC"});
}

/**
 * Modal de redes sociais: <dialog> nativo (foco preso, Esc e X fecham, o foco volta
 * ao botão). Redes sem link aparecem desabilitadas, sem chance de clique.
 */
function socialsModal(extras){
  const withLink=extras.socials.filter(s=>s.url).length;
  const items=extras.socials.map(s=>s.url
    ?`<li><a class="bh-id-social" href="${h(s.url)}" target="_blank" rel="noopener noreferrer">
        <img class="bh-id-social-ico" src="${h(assetUrl("vendor/phosphor/"+s.icon))}" width="22" height="22" alt="" aria-hidden="true">
        <span class="bh-id-social-name">${h(s.label)}</span>
        <span class="bh-visually-hidden">(abre em nova aba)</span>
        <img class="bh-id-social-go" src="${h(assetUrl("vendor/phosphor/arrow-up-right.svg"))}" width="16" height="16" alt="" aria-hidden="true"></a></li>`
    :`<li><span class="bh-id-social is-off" aria-disabled="true">
        <img class="bh-id-social-ico" src="${h(assetUrl("vendor/phosphor/"+s.icon))}" width="22" height="22" alt="" aria-hidden="true">
        <span class="bh-id-social-name">${h(s.label)}</span>
        <span class="bh-id-social-state">Não informado</span></span></li>`).join("");
  const lead=withLink
    ?`<p class="bh-id-modal-lead" id="redes-sociais-desc">${withLink} ${withLink===1?"rede":"redes"} ${withLink===1?"informada":"informadas"}.</p>`
    :`<p class="bh-id-modal-lead" id="redes-sociais-desc">Nenhuma rede informada ainda.</p>`;
  return `<dialog class="bh-modal bh-id-modal" id="redes-sociais" aria-labelledby="redes-sociais-titulo" aria-describedby="redes-sociais-desc">${c.glassCard(
    `<button type="button" class="bh-id-x" data-bh-close aria-label="Fechar">×</button>
     <div class="bh-stack"><h3 id="redes-sociais-titulo">Redes sociais</h3>${lead}
     <ul class="bh-id-social-list">${items}</ul></div>
     <div class="bh-modal-actions">${c.button({label:"Fechar",variant:"ghost",data:{"bh-close":""}})}</div>`)}</dialog>`;
}

/**
 * Cartão de identidade: medalhão (avatar + assinatura), nome, "Membro desde",
 * guilda com atalho "Ver guilda" e a ação de redes sociais.
 * guild: {id,name,tag} ou null. Os parâmetros stats e mainProfile são aceitos e
 * ignorados (compatibilidade com quem ainda os passa; nível e jogo saíram do cartão).
 */
function identityCard({account,avatar="",guild=null,showSocial=true,showCareer=false,showConfig=false}){
  const since=memberSince(account.created_at);

  const guildRow=guild
    ?`<a class="bh-id-guild" href="/guilda/${Number(guild.id)}">
        <span class="bh-pg-tag">${h(guild.tag)}</span>
        <span class="bh-id-guild-name">${h(guild.name)}</span>
        <span class="bh-id-guild-cta">Ver guilda<img src="${h(assetUrl("vendor/phosphor/arrow-right.svg"))}" width="14" height="14" alt="" aria-hidden="true"></span></a>`
    :`<p class="bh-id-guild bh-id-guild--empty"><span class="bh-muted">Sem guilda no momento</span></p>`;

  return `<div class="bh-id">
    <div class="bh-id-card" data-id-tilt>
      <div class="bh-id-medallion">
        ${singularityEmblem(account.discord_id)}
        <img class="bh-id-avatar" src="${h(avatar)}" alt="Foto de ${h(account.display_name)}" referrerpolicy="no-referrer">
      </div>
    </div>
    <div class="bh-id-text">
      <h1 class="bh-id-name">${h(account.display_name)}</h1>
      ${since?`<p class="bh-id-meta">Membro desde ${h(since)}</p>`:""}
      ${guildRow}
      ${showSocial||showCareer||showConfig?`<div class="bh-id-actions">${showSocial?`<button type="button" class="bh-btn" data-variant="ghost" data-size="sm" aria-haspopup="dialog" aria-controls="redes-sociais" data-bh-open="redes-sociais">Redes sociais</button>`:""}${showCareer?`<button type="button" class="bh-id-settings bh-id-career" aria-label="Painel de carreira" title="Painel de carreira" aria-haspopup="dialog" aria-controls="carreira-perfil" data-bh-open="carreira-perfil"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M5 5.5h14v13H5z"/><path d="M8 5.5V3.5h8v2M8.5 10h7M8.5 14h4"/><circle cx="17" cy="16" r="2.2"/></svg></button>`:""}${showConfig?`<button type="button" class="bh-id-settings" aria-label="Configurar perfil" title="Configurar perfil" aria-haspopup="dialog" aria-controls="config-perfil" data-bh-open="config-perfil"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M9.6 2.4h4.8l.6 2.4 2.1 1.2 2.4-.6 2.4 4.2-1.8 1.8v2.4l1.8 1.8-2.4 4.2-2.4-.6-2.1 1.2-.6 2.4H9.6L9 20.4l-2.1-1.2-2.4.6-2.4-4.2 1.8-1.8v-2.4L2.1 9.6l2.4-4.2 2.4.6L9 4.8Z"/><circle cx="12" cy="12" r="3.2"/></svg></button>`:""}</div>`:""}
    </div>
  </div>`;
}

module.exports={pickMainProfile,mainProfileView,singularityEmblem,extrasOf,memberSince,socialsModal,identityCard};
