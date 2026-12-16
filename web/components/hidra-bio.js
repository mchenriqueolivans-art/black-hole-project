"use strict";
/*
 * Aba "Crie sua bio" do afiliado HIDRA (dono, 13 Dez 2026): /otimizador/afiliados/bio.
 * Edita a mesma p\u00e1gina de links /@nick do perfil (endere\u00e7o, redes, links extras e cor), no verde do
 * HIDRA, com uma pr\u00e9via de celular. Para quem aceitou os termos, os 2 primeiros bot\u00f5es (Optimizer e Security, 16 Dez) s\u00e3o sempre o
 * link de afiliado do HIDRA, em destaque (links-page.js). Salva em POST /otimizador/afiliados/bio.
 */
const c=require("./index");
const {html:h}=require("../../src/security");
const {assetUrl}=require("../../src/static-assets");
const community=require("../../src/community");
const hubData=require("../../src/player-hub");
const HH=require("../../src/afiliados-hh");
const {config}=require("../../src/config");

const NETS=[["youtube","YouTube"],["tiktok","TikTok"],["twitch","Twitch"],["instagram","Instagram"],["livepix","LivePix"],["discord","Discord"]];
const ACCENT_NAME={roxo:"Roxo",azul:"Azul",rosa:"Rosa",verde:"Verde",laranja:"Laranja",branco:"Branco"};
const copyIcon=`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true" focusable="false"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/></svg>`;

function hidraBioPage(session,{error="",saved=false}={}){
  const account=community.account(session.userId)||{};
  const hub=hubData.hub(session.userId);
  const p=account.profile&&typeof account.profile==="object"?account.profile:{};
  const soc=p.socials&&typeof p.socials==="object"?p.socials:{};
  const ex=p.socialExtra&&typeof p.socialExtra==="object"?p.socialExtra:{};
  const code=HH.summary(session.userId).code;
  const base=String(config.publicBaseUrl||"").replace(/\/+$/,"");
  const pageUrl=`${base}/@${hub.handle}`;
  // Overlay das redes (dono, 13 Dez 2026): o QR leva à bio /@nick, com a frase fixa das redes.
  const ovUrl=`${base}/overlay/divulgacao?u=${encodeURIComponent(hub.handle)}&t=${encodeURIComponent("Todas as minhas redes aqui")}`;
  const st=hub.handle?hubData.stats(session.userId,30):{clicks:{},total:0,views:0};
  const links=hubData.linksOf(account,hub);
  const dragon=assetUrl("images/hermes-logo.webp");
  const avatar=community.avatarUrl(account);
  const n=v=>Number(v||0).toLocaleString("pt-BR");

  const field=(id,label,input,hint="")=>`<div class="bh-hxb-field"><label for="${id}">${label}</label>${input}${hint?`<small>${hint}</small>`:""}</div>`;
  const nets=NETS.map(([k,l])=>field("hxb-"+k,l,`<input class="bh-input" id="hxb-${k}" name="social_${k}" type="url" inputmode="url" maxlength="300" value="${h(soc[k]||"")}" placeholder="https://...">`)).join("");
  const rows=Array.from({length:hubData.MAX_LINKS},(_,i)=>{const l=hub.links[i]||{t:"",u:""};const k=i+1;
    return `<div class="bh-hxb-row"><input class="bh-input" name="link_t_${k}" maxlength="32" value="${h(l.t)}" placeholder="Nome (ex.: Meu canal na Kick)" aria-label="Nome do link ${k}"><input class="bh-input" name="link_u_${k}" type="url" inputmode="url" maxlength="300" value="${h(l.u)}" placeholder="https://..." aria-label="Endere\u00e7o do link ${k}"></div>`;}).join("");
  const swatches=hubData.ACCENTS.map(a=>`<label class="bh-hxb-swatch" data-accent="${a}"><input type="radio" name="accent" value="${a}"${hub.accent===a?" checked":""}><i aria-hidden="true"></i><span>${ACCENT_NAME[a]}</span></label>`).join("");

  const preview=`<div class="bh-hxb-phone" data-accent="${h(hub.accent)}" data-hxb-phone aria-label="Pr\u00e9via da sua p\u00e1gina">
      <div class="bh-hxb-phone-in">
        <span class="bh-hxb-pv-ava">${avatar?`<img src="${h(avatar)}" alt="" width="64" height="64" referrerpolicy="no-referrer">`:""}</span>
        <b class="bh-hxb-pv-name">${h(account.display_name||"Voc\u00ea")}</b>
        <span class="bh-hxb-pv-handle">@${h(hub.handle)}</span>
        <ul class="bh-hxb-pv-list" role="list">
          <li class="is-hidra"><img src="${h(dragon)}" alt="" width="20" height="20">HIDRA Optimizer com desconto</li>
          <li class="is-hidra is-sec"><img src="${h(assetUrl("images/hidra-ac-dragao.webp"))}" alt="" width="20" height="20">HIDRA Security com desconto</li>
          ${links.slice(0,6).map(l=>`<li>${h(l.label)}</li>`).join("")}
          ${links.length?"":'<li class="is-ghost">Suas redes aparecem aqui</li>'}
        </ul>
      </div>
    </div>`;

  const body=`<div class="bh-aff is-hidra bh-hxb" data-aff>
  <div class="bh-aff-glow" aria-hidden="true"></div>
  <div class="bh-wrap">
    <p class="bh-hxb-back"><a href="/otimizador/afiliados">\u2190 Afiliados do HIDRA</a></p>
    <header class="bh-aff-head"><span class="bh-aff-eyebrow">HIDRA Optimizer</span><h1>Crie sua bio</h1>
      <p class="bh-hxb-lead">Um link s\u00f3 para a bio do Instagram, TikTok e Twitch. Os <b>2 primeiros bot\u00f5es s\u00e3o sempre os seus links do HIDRA Optimizer e do HIDRA Security</b>, em destaque: quem clica j\u00e1 compra com o seu c\u00f3digo, e a comiss\u00e3o vale para os dois.</p></header>
    ${saved?'<p class="bh-aff-flash" role="status">Bio salva. J\u00e1 est\u00e1 no ar.</p>':""}
    ${error?`<p class="bh-aff-flash is-error" role="alert">${h(error)}</p>`:""}
    <div class="bh-hxb-grid">
      <form class="bh-hxb-form" method="post" action="/otimizador/afiliados/bio">
        <input type="hidden" name="csrf" value="${h(session.csrf)}">
        <section class="bh-hxb-box">
          <h2>Seu endere\u00e7o</h2>
          <div class="bh-hxb-handle"><span>blackholecup.com.br/@</span><input class="bh-input" name="handle" value="${h(hub.handle)}" minlength="3" maxlength="20" pattern="[A-Za-z0-9_.]{3,20}" autocomplete="off" spellcheck="false" aria-label="Seu endere\u00e7o"></div>
          <small class="bh-hxb-hint">3 a 20 letras, n\u00fameros, ponto ou _.</small>
          ${hub.handle?`<div class="bh-hxb-live">
            <img src="/@${h(hub.handle)}/qr.svg" width="96" height="96" alt="QR Code da sua bio" loading="lazy">
            <div><div class="bh-aff-link"><input type="text" readonly value="${h(pageUrl)}" aria-label="Link da sua bio" id="hxb-url" data-aff-link><button type="button" class="bh-aff-copy" data-aff-copy="hxb-url">${copyIcon}<span>Copiar</span></button></div>
              <div class="bh-hxb-btns"><a class="bh-hxb-btn" href="/@${h(hub.handle)}" target="_blank" rel="noopener">Ver minha bio</a><a class="bh-hxb-btn" href="/@${h(hub.handle)}/qr.png" download>Baixar QR</a><button type="button" class="bh-hxb-btn is-ov" data-aff-copy="hxb-ov"><span>Copiar link da overlay</span></button></div><input type="hidden" id="hxb-ov" value="${h(ovUrl)}"><small class="bh-hxb-hint">Overlay com o QR das suas redes para a live: no OBS, adicione uma Fonte de navegador (1920 × 1080) e cole o link.</small></div>
          </div>`:""}
        </section>
        <section class="bh-hxb-box">
          <h2>Links do HIDRA <span class="bh-hxb-tag">fixo no topo</span></h2>
          <div class="bh-hxb-fixed"><img src="${h(dragon)}" alt="" width="28" height="28"><span><b>HIDRA Optimizer com desconto</b><small>${h(base)}/hh/${h(code)}</small></span></div>
          <div class="bh-hxb-fixed is-sec"><img src="${h(assetUrl("images/hidra-ac-dragao.webp"))}" alt="" width="28" height="28"><span><b>HIDRA Security com desconto</b><small>${h(base)}/hh/${h(code)}?ir=security</small></span></div>
        </section>
        <section class="bh-hxb-box">
          <h2>Suas redes</h2>
          ${(()=>{
            // Pedido de jogador (dono, 14 Dez 2026): as redes j\u00e1 v\u00eam do perfil (s\u00e3o as mesmas). Se a pessoa j\u00e1 tem,
            // mostra o que foi puxado e recolhe os campos em "Editar redes"; sem nenhuma, fica o formul\u00e1rio aberto.
            const found=NETS.filter(([k])=>soc[k]).map(([,l])=>l).concat(ex.url?[ex.name||"Extra"]:[]);
            return found.length?`<p class="bh-hxb-pulled"><b>Puxamos as redes do seu perfil.</b> ${found.map(x=>`<span>${h(x)}</span>`).join("")}<small>O que voc\u00ea mudar aqui muda no perfil tamb\u00e9m, e o HIDRA fica sempre no topo.</small></p>
          <details class="bh-hxb-edit"><summary>Editar redes</summary>`:"";
          })()}
          <div class="bh-hxb-nets">${nets}</div>
          <div class="bh-hxb-field"><label for="hxb-exn">Extra <small>Kick, X, site...</small></label><div class="bh-hxb-row"><input class="bh-input" id="hxb-exn" name="social_extra_name" maxlength="24" value="${h(ex.name||"")}" placeholder="Nome (ex.: Kick)"><input class="bh-input" name="social_extra_url" type="url" inputmode="url" maxlength="300" value="${h(ex.url||"")}" placeholder="https://..." aria-label="Link extra"></div></div>
          <small class="bh-hxb-hint">S\u00f3 links https. Deixe em branco para esconder a rede.</small>
          ${NETS.some(([k])=>soc[k])||ex.url?"</details>":""}
        </section>
        <section class="bh-hxb-box">
          <h2>Links extras <small>at\u00e9 ${hubData.MAX_LINKS}</small></h2>
          ${rows}
        </section>
        <section class="bh-hxb-box">
          <h2>Cor da p\u00e1gina</h2>
          <div class="bh-hxb-swatches">${swatches}</div>
        </section>
        <div class="bh-hxb-save"><button type="submit" class="bh-aff-cta">Salvar minha bio</button></div>
      </form>
      <aside class="bh-hxb-side">
        ${preview}
        ${hub.handle?`<div class="bh-hxb-stats"><div><b>${n(st.views)}</b><span>visitas</span></div><div><b>${n(st.total)}</b><span>cliques</span></div><div><b>${n(Number(st.clicks.hidra||0)+Number(st.clicks.security||0))}</b><span>no HIDRA</span></div><p>\u00daltimos 30 dias. S\u00f3 voc\u00ea v\u00ea.</p></div>`:""}
      </aside>
    </div>
  </div>
</div>`;
  return c.page({title:"Crie sua bio",description:"Sua p\u00e1gina de links com o HIDRA em destaque.",body,styles:["referrals.css"],scripts:["ui/afiliados.js"],
    // Logo do cabeçalho (30 px) na versão de 96 px; sem ela registrada, a original.
    brand:{name:"HIDRA OPTIMIZER",href:"/otimizador",logo:(()=>{try{return assetUrl("images/hermes-logo-96.webp");}catch{return assetUrl("images/hermes-logo.webp");}})()}});
}
module.exports={hidraBioPage};
