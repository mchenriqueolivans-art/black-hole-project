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
  // Rede "Extra": nome escolhido pelo jogador; só entra na lista quando tem nome e link válidos.
  const ex=p.socialExtra&&typeof p.socialExtra==="object"?p.socialExtra:null;
  const exUrl=ex?safeUrl(ex.url):null,exName=ex&&typeof ex.name==="string"?ex.name.trim().slice(0,24):"";
  if(exUrl&&exName)socials.push({key:"extra",label:exName,icon:"link.svg",url:exUrl});
  const highlights=(Array.isArray(p.highlights)?p.highlights:[]).slice(0,4)
    .map(item=>item&&highlightView(item.url,item.title)).filter(Boolean);
  return {age:ageFrom(p.birthdate),titles,socials,highlights};
}

// Plataformas reconhecidas nos highlights. A CSP do site não permite <iframe>, então
// o vídeo abre na plataforma (nova aba); o YouTube ganha a miniatura oficial.
const VIDEO_HOSTS=[
  {re:/(^|\.)(youtube\.com|youtu\.be)$/,label:"YouTube",icon:"youtube-logo.svg"},
  {re:/(^|\.)tiktok\.com$/,label:"TikTok",icon:"tiktok-logo.svg"},
  {re:/(^|\.)twitch\.tv$/,label:"Twitch",icon:"twitch-logo.svg"},
  {re:/(^|\.)instagram\.com$/,label:"Instagram",icon:"instagram-logo.svg"},
];
function youtubeId(u){
  const host=u.hostname.replace(/^www\.|^m\./,"");
  let id="";
  if(host==="youtu.be")id=u.pathname.slice(1).split("/")[0];
  else if(/(^|\.)youtube\.com$/.test(host)){
    if(u.pathname==="/watch")id=u.searchParams.get("v")||"";
    else{const m=/^\/(?:shorts|embed|live)\/([^/?#]+)/.exec(u.pathname);if(m)id=m[1];}
  }
  return /^[A-Za-z0-9_-]{6,20}$/.test(id)?id:"";
}
/** Visão de um highlight: {url,title,platform,icon,thumb}. Link inválido vira null. */
function highlightView(url,title=""){
  const href=safeUrl(url);
  if(!href)return null;
  const u=new URL(href);
  const host=u.hostname.toLowerCase();
  const known=VIDEO_HOSTS.find(v=>v.re.test(host));
  const yt=youtubeId(u);
  return {url:href,title:String(title||"").slice(0,60),platform:known?known.label:host.replace(/^www\./,""),
    icon:known?known.icon:"broadcast.svg",thumb:yt?`https://i.ytimg.com/vi/${yt}/hqdefault.jpg`:""};
}
/** Grade de highlights (cartões que abrem o vídeo em nova aba). Vazio mostra aviso. */
function highlightsGrid(highlights,{emptyText="Nenhum highlight publicado ainda."}={}){
  if(!highlights||!highlights.length)return `<p class="bh-hl-empty bh-muted">${h(emptyText)}</p>`;
  return `<ul class="bh-hl-grid">${highlights.map(v=>`<li><a class="bh-hl-card" href="${h(v.url)}" target="_blank" rel="noopener noreferrer">
    <span class="bh-hl-thumb">${v.thumb?`<img src="${h(v.thumb)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-bh-img-fallback>`:""}
      <span class="bh-hl-play" aria-hidden="true">▶</span></span>
    <span class="bh-hl-info"><img class="bh-hl-ico" src="${h(assetUrl("vendor/phosphor/"+v.icon))}" width="16" height="16" alt="" aria-hidden="true">
      <span class="bh-hl-title">${h(v.title||"Highlight em "+v.platform)}</span>
      <span class="bh-hl-platform">${h(v.platform)}<span class="bh-visually-hidden"> (abre em nova aba)</span></span></span></a></li>`).join("")}</ul>`;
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
 * Janela "Compartilhar perfil": o jogador escolhe entre o QR Code (para lives) e o link.
 * A imagem do QR só é pedida ao servidor quando a opção é aberta (ui/identity.js).
 */
function shareModal(account){
  const path="/perfil/"+String(account.discord_id);
  return `<dialog class="bh-modal bh-id-modal bh-share-modal" id="compartilhar-perfil" aria-labelledby="compartilhar-perfil-titulo" data-share data-share-path="${h(path)}">${c.glassCard(
    `<button type="button" class="bh-id-x" data-bh-close aria-label="Fechar">×</button>
     <div class="bh-stack"><h3 id="compartilhar-perfil-titulo">Compartilhar perfil</h3>
     <p class="bh-id-modal-lead">Escolha como quer divulgar o seu perfil.</p>
     <div class="bh-share-options" role="group" aria-label="Como compartilhar">
       <button type="button" class="bh-share-option" data-share-tab="qr" aria-pressed="false"><svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2.5v2.5H14zM17.5 17.5H20V20h-2.5zM14 20h1M20 14h-1"/></svg><strong>QR Code</strong><span>Para lives, vídeos e artes</span></button>
       <button type="button" class="bh-share-option" data-share-tab="link" aria-pressed="false"><svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></svg><strong>Link</strong><span>Para colar em qualquer lugar</span></button>
     </div>
     <div class="bh-share-panel" data-share-panel="qr" hidden>
       <div class="bh-share-qr"><img data-share-qr data-src="${h(path)}/qr.svg" width="220" height="220" alt="QR Code do perfil de ${h(account.display_name)}"></div>
       <p class="bh-hint">Quem apontar a câmera do celular cai direto no seu perfil.</p>
       <a class="bh-btn" href="${h(path)}/qr.png" download="qrcode-perfil-blackhole.png">Baixar QR Code</a>
     </div>
     <div class="bh-share-panel" data-share-panel="link" hidden>
       <label class="bh-visually-hidden" for="compartilhar-perfil-link">Link do perfil</label>
       <input class="bh-input" id="compartilhar-perfil-link" data-share-link readonly value="${h(path)}">
       <div class="bh-share-row"><button type="button" class="bh-btn" data-share-copy>Copiar link</button><span class="bh-share-note" data-share-note role="status" aria-live="polite"></span></div>
     </div></div>`)}</dialog>`;
}

/**
 * Cartão de identidade: medalhão (avatar + assinatura), nome, "Membro desde",
 * guilda com atalho "Ver guilda" e a ação de redes sociais.
 * guild: {id,name,tag} ou null. Os parâmetros stats e mainProfile são aceitos e
 * ignorados (compatibilidade com quem ainda os passa; nível e jogo saíram do cartão).
 */
// Selo de verificado: roseta com um "certo". Concedido só pelo ADM (profile.verified).
const SEAL=(()=>{const p=[];for(let i=0;i<24;i++){const r=i%2?9.1:11,a=Math.PI*i/12-Math.PI/2;p.push((12+r*Math.cos(a)).toFixed(2)+","+(12+r*Math.sin(a)).toFixed(2));}return p.join(" ");})();
function verifiedBadge(account){
  const p=account&&account.profile&&typeof account.profile==="object"?account.profile:{};
  // Líder de guilda com o Pro pago em dia também tem o selo (dono, 15 Dez 2026).
  const pro=p.verified!==true&&Boolean(account&&account.discord_id)&&require("../../src/guild-teams").proLeader(account.discord_id);
  if(p.verified!==true&&!pro)return "";
  const tip=pro?"Verificado · líder de guilda Pro":"Perfil verificado";
  return `<span class="bh-id-verified" role="img" aria-label="${tip}" title="${tip}"><svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false"><polygon class="bh-id-verified-seal" points="${SEAL}"/><path class="bh-id-verified-check" d="M7.6 12.3l3 3 5.8-6.2"/></svg></span>`;
}
// Setup do jogador: tipos de equipamento, na ordem em que aparecem, com ícone de traço.
const SETUP_ITEMS=[
  ["keyboard","Teclado",'<rect x="2.5" y="6.5" width="19" height="11" rx="2"/><path d="M6 10h.01M9 10h.01M12 10h.01M15 10h.01M18 10h.01M6 14h.01M18 14h.01M9 14h6"/>'],
  ["mouse","Mouse",'<rect x="7" y="3" width="10" height="18" rx="5"/><path d="M12 7v3.5"/>'],
  ["mousepad","Mousepad",'<rect x="2.5" y="6" width="19" height="13" rx="2.5"/><rect x="14.5" y="9" width="4" height="6.5" rx="2"/>'],
  ["monitor","Monitor",'<rect x="2.5" y="4" width="19" height="12.5" rx="2"/><path d="M8.5 20.5h7M12 16.5v4"/>'],
  ["headset","Headset",'<path d="M4 14.5v-2.5a8 8 0 0 1 16 0v2.5"/><rect x="2.8" y="13.5" width="4" height="6.5" rx="1.6"/><rect x="17.2" y="13.5" width="4" height="6.5" rx="1.6"/>'],
  ["phone","Celular",'<rect x="6.5" y="2.5" width="11" height="19" rx="2.5"/><path d="M11 18.5h2"/>'],
  ["controller","Controle",'<path d="M7 7.5h10a4.5 4.5 0 0 1 4.4 5.4l-.7 3.6a2.6 2.6 0 0 1-4.6 1.1L14.6 15.5H9.4l-1.5 2.1a2.6 2.6 0 0 1-4.6-1.1l-.7-3.6A4.5 4.5 0 0 1 7 7.5z"/><path d="M7.5 10.5v3M6 12h3M15.5 11h.01M17.5 13h.01"/>'],
];
const setupIcon=paths=>`<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${paths}</svg>`;
/** Equipamentos informados pelo jogador: [{key,label,icon,name}]. */
function setupOf(account){
  const p=account&&account.profile&&typeof account.profile==="object"?account.profile:{};
  const setup=p.setup&&typeof p.setup==="object"?p.setup:{};
  return SETUP_ITEMS.map(([key,label,paths])=>({key,label,icon:setupIcon(paths),name:typeof setup[key]==="string"?setup[key].trim().slice(0,48):""}));
}
/** Bloco "Setup" da ficha. Sem nenhum equipamento: vazio (keepEmpty mantém o lugar para a Minha conta). */
function setupBlock(account,{keepEmpty=false}={}){
  const items=setupOf(account).filter(item=>item.name);
  if(!items.length)return keepEmpty?'<div class="bh-fp-setup" data-fp-setup hidden></div>':"";
  return `<div class="bh-fp-setup" data-fp-setup><ul class="bh-fp-setup-list" aria-label="Setup">${items.map(item=>`<li>${item.icon}<span><small>${h(item.label)}</small><b>${h(item.name)}</b></span></li>`).join("")}</ul></div>`;
}
/** Jogador marcou "Busco guilda" na configuração (só vale enquanto não tem guilda). */
function lookingForGuild(account){
  const p=account&&account.profile&&typeof account.profile==="object"?account.profile:{};
  return Array.isArray(p.roles)&&p.roles.includes("lfg");
}
/** Ícones das redes informadas, direto no cartão (dono, 2026-12-01). Sem nenhuma: nada. */
function socialIcons(account){
  const links=extrasOf(account).socials.filter(s=>s.url);
  if(!links.length)return "";
  return `<ul class="bh-id-socials" aria-label="Redes sociais">${links.map(s=>`<li><a class="bh-id-socials-link" href="${h(s.url)}" target="_blank" rel="noopener noreferrer" title="${h(s.label)}" aria-label="${h(s.label)} (abre em nova aba)"><img src="${h(assetUrl("vendor/phosphor/"+s.icon))}" width="20" height="20" alt="" aria-hidden="true"></a></li>`).join("")}</ul>`;
}
function identityCard({account,avatar="",guild=null,showSocial=true,showCareer=false,showConfig=false,showShare=false}){
  const since=memberSince(account.created_at);
  const socials=showSocial?socialIcons(account):"";

  const guildRow=guild
    ?`<a class="bh-id-guild" href="/guilda/${Number(guild.id)}">
        <span class="bh-pg-tag">${h(guild.tag)}</span>
        <span class="bh-id-guild-name">${h(guild.name)}</span>
        <span class="bh-id-guild-cta">Ver guilda<img src="${h(assetUrl("vendor/phosphor/arrow-right.svg"))}" width="14" height="14" alt="" aria-hidden="true"></span></a>`
    :`<p class="bh-id-guild bh-id-guild--empty" data-id-noguild data-lfg="${lookingForGuild(account)?"1":"0"}"><span class="bh-id-lfg">Busco guilda</span><span class="bh-muted bh-id-noguild">Sem guilda no momento</span></p>`;

  return `<div class="bh-id">
    <div class="bh-id-card" data-id-tilt>
      <div class="bh-id-medallion">
        ${singularityEmblem(account.discord_id)}
        <img class="bh-id-avatar" src="${h(avatar)}" alt="Foto de ${h(account.display_name)}" referrerpolicy="no-referrer">
      </div>
    </div>
    <div class="bh-id-text">
      <h1 class="bh-id-name">${h(account.display_name)}${verifiedBadge(account)}</h1>
      ${since?`<p class="bh-id-meta">Membro desde ${h(since)}</p>`:""}
      ${guildRow}
      ${socials||showCareer||showConfig||showShare?`<div class="bh-id-actions">${socials}${showCareer?`<button type="button" class="bh-id-settings bh-id-career" aria-label="Painel de carreira" title="Painel de carreira" aria-haspopup="dialog" aria-controls="carreira-perfil" data-bh-open="carreira-perfil"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M5 5.5h14v13H5z"/><path d="M8 5.5V3.5h8v2M8.5 10h7M8.5 14h4"/><circle cx="17" cy="16" r="2.2"/></svg></button>`:""}${showConfig?`<button type="button" class="bh-id-settings" aria-label="Configurar perfil" title="Configurar perfil" aria-haspopup="dialog" aria-controls="config-perfil" data-bh-open="config-perfil"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M9.6 2.4h4.8l.6 2.4 2.1 1.2 2.4-.6 2.4 4.2-1.8 1.8v2.4l1.8 1.8-2.4 4.2-2.4-.6-2.1 1.2-.6 2.4H9.6L9 20.4l-2.1-1.2-2.4.6-2.4-4.2 1.8-1.8v-2.4L2.1 9.6l2.4-4.2 2.4.6L9 4.8Z"/><circle cx="12" cy="12" r="3.2"/></svg></button>`:""}${showShare?`<button type="button" class="bh-id-settings bh-id-share" aria-label="Compartilhar meu perfil" title="Compartilhar meu perfil" aria-haspopup="dialog" aria-controls="compartilhar-perfil" data-bh-open="compartilhar-perfil"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="17.5" cy="5.5" r="2.5"/><circle cx="6.5" cy="12" r="2.5"/><circle cx="17.5" cy="18.5" r="2.5"/><path d="M8.7 10.7l6.6-3.9M8.7 13.3l6.6 3.9"/></svg></button>`:""}</div>`:""}
    </div>
  </div>`;
}

module.exports={pickMainProfile,mainProfileView,singularityEmblem,extrasOf,memberSince,socialsModal,identityCard,verifiedBadge,shareModal,setupOf,setupBlock,highlightView,highlightsGrid};
