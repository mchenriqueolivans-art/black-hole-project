"use strict";
/*
 * Página de links /@nick (dono, 2026-12-05): estilo Linktree para criadores de conteúdo.
 * Foto, nome, selos, bio, botões grandes (LivePix em destaque), vitrine de conquistas e o
 * perfil completo. Cada botão passa por /@nick/ir/:chave para contar o clique; o dono vê os
 * números dos últimos 30 dias numa faixa que só ele enxerga. Visual em web/player-hub.css.
 */
const c=require("./index");
const {html:h}=require("../../src/security");
const {assetUrl}=require("../../src/static-assets");
const community=require("../../src/community");
const hubData=require("../../src/player-hub");
const identity=require("./identity");
const ph=require("./player-hub");

const ICON={livepix:"broadcast.svg",twitch:"twitch-logo.svg",youtube:"youtube-logo.svg",tiktok:"tiktok-logo.svg",instagram:"instagram-logo.svg",discord:"discord-logo.svg",link:"link.svg"};

function linksPage(account,{own=false}={}){
  const hub=hubData.hub(account.discord_id);
  // Afiliado HIDRA (dono, 13 e 16 Dez 2026): no topo, os 2 links em destaque, HIDRA Optimizer e HIDRA Security.
  // O cadastro e o c\u00f3digo s\u00e3o os mesmos: a comiss\u00e3o vale para os dois produtos.
  const HH=require("../../src/afiliados-hh");
  const links=[...(HH.termsAccepted(account.discord_id)?[{key:"hidra",label:"HIDRA Optimizer com desconto",net:"hidra",featured:true},{key:"security",label:"HIDRA Security com desconto",net:"security",featured:true}]:[]),...hubData.linksOf(account,hub)];
  const roles=Array.isArray(account.profile&&account.profile.roles)?account.profile.roles:[];
  const guild=community.guildsFor(account.discord_id)[0]||null;
  const achievements=hubData.achievementsFor(account.discord_id);
  const showcase=hubData.showcaseFor(achievements,hub.showcase).filter(a=>a.unlocked);
  const avatar=community.avatarUrl(account);
    const st=own?hubData.stats(account.discord_id,30):null;
  const badges=[
    roles.includes("creator")?'<span class="bh-lp-badge is-creator">Criador</span>':"",
    roles.includes("pro")?'<span class="bh-lp-badge">Jogador pro</span>':"",
    roles.includes("lfg")&&!guild?'<span class="bh-lp-badge is-lfg">Procurando time</span>':"",
  ].join("");
  const button=l=>`<li><a class="bh-lp-btn${l.featured?" is-featured":""}${l.net==="hidra"?" is-hidra":l.net==="security"?" is-sec":""}" href="/@${h(hub.handle)}/ir/${h(l.key)}" target="_blank" rel="noopener noreferrer">
      <img src="${h(l.net==="hidra"?assetUrl("images/hermes-logo.webp"):l.net==="security"?assetUrl("images/hidra-ac-dragao.webp"):assetUrl("vendor/phosphor/"+(ICON[l.net]||ICON.link)))}" width="22" height="22" alt="" aria-hidden="true">
      <span>${h(l.label)}</span>${own&&st?`<small class="bh-lp-n" title="Cliques em 30 dias (só você vê)">${Number(st.clicks[l.key]||0)}</small>`:""}
      <span class="bh-visually-hidden">(abre em nova aba)</span></a></li>`;
  const ownerBar=own?`<div class="bh-lp-owner" role="note"><span>Só você vê: <b>${Number(st.views)}</b> ${st.views===1?"visita":"visitas"} e <b>${Number(st.total)}</b> ${st.total===1?"clique":"cliques"} nos últimos 30 dias.</span><a href="/minha-conta#links">Editar página</a></div>`:"";
  const body=`<div class="bh-lp" data-accent="${h(hub.accent)}">
    <div class="bh-lp-glow" aria-hidden="true"></div>
    <div class="bh-lp-col">
      ${ownerBar}
      <header class="bh-lp-head">
        <span class="bh-lp-avatar">${avatar?`<img src="${h(avatar)}" alt="" width="112" height="112" referrerpolicy="no-referrer">`:""}</span>
        <h1 class="bh-lp-name">${h(account.display_name||"Jogador")}${identity.verifiedBadge(account)}</h1>
        <p class="bh-lp-handle">@${h(hub.handle)}${guild?` · <a href="/guilda/${Number(guild.id)}">[${h(guild.tag)}] ${h(guild.name)}</a>`:""}</p>
        ${badges?`<div class="bh-lp-badges">${badges}</div>`:""}
        ${account.bio?`<p class="bh-lp-bio">${h(account.bio)}</p>`:""}
      </header>
      ${links.length?`<ul class="bh-lp-list">${links.map(button).join("")}</ul>`:`<p class="bh-lp-empty">${own?"Sua página ainda não tem links. Preencha suas redes na engrenagem ou adicione links na aba Links.":"Ainda não tem links aqui."}</p>`}
      ${showcase.length?`<div class="bh-lp-medals" aria-label="Conquistas em destaque">${showcase.map(a=>`<span class="bh-lp-medal" title="${h(a.name)} · ${h(a.tierName)}">${ph.medal(a,44)}<small>${h(a.name)}</small></span>`).join("")}</div>`:""}
      <a class="bh-lp-full" href="/perfil/${h(account.discord_id)}">
        <span class="bh-lp-full-ava"><img src="${h(avatar)}" width="48" height="48" alt="" referrerpolicy="no-referrer"></span>
        <span class="bh-lp-full-t"><small>HOLE LIST</small><b>Ver perfil completo</b><span>Ficha, conquistas, redes e campeonatos de ${h(account.display_name)}</span></span>
        <span class="bh-lp-full-go" aria-hidden="true">→</span>
      </a>
      <footer class="bh-lp-foot"><a href="/"><img src="${h(assetUrl("images/icone-blackhole-64.png"))}" width="20" height="20" alt="">BLACK HOLE</a><span>Crie a sua página de links grátis</span></footer>
    </div>
  </div>`;
  return c.page({title:`${account.display_name} (@${hub.handle})`,description:`Links de ${account.display_name} na BLACK HOLE.`,body,
    // Sem identity.css: desta folha a página só usa o selo de verificado, que também está em player-hub.css.
    styles:["player-hub.css"],scripts:["ui/player-hub.js"]});
}
module.exports={linksPage};
