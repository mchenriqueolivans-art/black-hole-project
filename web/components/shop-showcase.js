"use strict";
/*
 * Vitrine nova da loja (dono, 2026-12-03, layout "pg01"): fundo cosmos com nebulosa roxa, um destaque que troca
 * entre os cartõezinhos embaixo (Hermes, Hidra AC e o espaço "Seu anúncio aqui") e, abaixo, todos os
 * produtos em cards grandes — roupas e acessórios primeiro, programas por último.
 *  - Hermes: 4 planos, "Comprar" (Mercado Pago, quando ativo) e "Pagar com a carteira" (saldo da conta).
 *  - Hidra AC: grátis nos campeonatos; o download continua pelo cargo no Discord.
 *  - Roupas e acessórios: só na grade, "Em breve" (sem preço), com setas para trocar de foto.
 * Sem JavaScript aparece só o destaque do Hermes e a grade inteira (ui/loja-vitrine.js troca os destaques).
 */
const {html:h,money}=require("../../src/security");
const {config}=require("../../src/config");
const {assetUrl}=require("../../src/static-assets");

const HERMES_PLANS=["hermes-15-dias","hermes-30-dias","hermes-3-meses","hermes-1-ano"];
const MONTHS={"hermes-15-dias":.5,"hermes-30-dias":1,"hermes-3-meses":3,"hermes-6-meses":6,"hermes-1-ano":12};
// Grade: roupas e acessórios primeiro, programas por último (dono, 2026-12-03). Dono, 4 Dez: uma foto por card (nada
// de várias peças dentro do mesmo card com setas) para a vitrine ficar maior; as fotos fora dos anexos dele saíram
// (kit-casaco-fem-4 e kit-masc-preto-2). `colors` = as cores que aparecem na foto.
const GRID=[
  {cat:"roupas",shot:"kit-casaco-fem-2",name:"Casaco Feminino Branco",line:"Casaco branco e calça preta",colors:["white"]},
  {cat:"roupas",shot:"kit-casaco-fem-3",name:"Casaco Feminino Preto",line:"Casaco preto e calça",colors:["black"]},
  {cat:"roupas",shot:"kit-casaco-fem-1",name:"Kit Casaco Feminino",line:"Casaco preto ou branco e calça",colors:["black","white"]},
  {cat:"roupas",shot:"kit-casaco-masc-1",name:"Casaco Masculino Branco",line:"Casaco branco, calça e tênis",colors:["white"]},
  {cat:"roupas",shot:"kit-casaco-masc-2",name:"Casaco Masculino Preto",line:"Casaco preto, calça e tênis",colors:["black"]},
  {cat:"roupas",shot:"kit-masc-preto-1",name:"Kit Masculino Preto",line:"Camisa, shorts, meias e tênis",colors:["black"]},
  {cat:"roupas",shot:"kit-masc-branco-1",name:"Kit Masculino Branco",line:"Camisa, calça, meias e tênis",colors:["white"]},
  {cat:"roupas",shot:"kit-fem-branco-1",name:"Kit Feminino Branco",line:"Camisa, saia, meias e tênis",colors:["white"]},
  {cat:"acessorios",shot:"garrafa-1",name:"Garrafa Térmica",line:"Preta ou branca",colors:["black","white"]},
  {cat:"acessorios",shot:"mochila-1",name:"Mochila",line:"Preta ou branca",colors:["black","white"]}
];
const CAT_LABEL={roupas:"Roupas",acessorios:"Acessórios",programas:"Programa"};
const img=slug=>assetUrl("images/loja/"+slug+".webp");
// Foto da grade: 512 px (mesma foto, só reduzida) ou a de 768, conforme o tamanho do card e a tela. Card: ~170 px no
// celular (2 colunas), até ~360 px com 3 colunas e até ~327 px com 4 colunas no PC (ver loja-vitrine.css).
const GRID_SIZES="(max-width: 760px) calc(50vw - 25px), (max-width: 1180px) calc(33vw - 25px), 330px";
const gridSrcset=slug=>`${assetUrl("images/loja/"+slug+"-512.webp")} 512w, ${img(slug)} 768w`;
const walletIcon='<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="6" width="19" height="14" rx="3"/><path d="M16 13h2.5M2.5 10h19M6 6V4.5A1.5 1.5 0 0 1 7.5 3h9"/></svg>';

// Dono, 4 Dez 2026 ("tá feio"): destaque do Hermes no formato do anexo — faixa com o soldado da home e 4
// promessas (sem o emblema no meio: dono, 4 Dez) com ícone; embaixo "Escolha seu plano" com os planos em linha e o pagamento à direita.
// Textos iguais aos da home (+FPS estável, Tudo reversível); "Zero risco" fica de fora (a verificação sfc não tem volta).
const ICON={
  gauge:'<path d="M12 14l4-4"/><path d="M3.3 17a9 9 0 1 1 17.4 0"/>',
  bolt:'<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  pad:'<path d="M6 12h4M8 10v4M15 13h.01M18 11h.01"/><rect x="2" y="6" width="20" height="12" rx="6"/>',
  undo:'<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
  lock:'<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  pix:'<path d="m12 3 4 4-4 4-4-4z"/><path d="m12 13 4 4-4 4-4-4z"/><path d="m3 12 4-4 4 4-4 4z"/><path d="m13 12 4-4 4 4-4 4z"/>'
};
const svg=(name,size=22)=>`<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICON[name]}</svg>`;
const HERMES_PERKS=[
  ["gauge","+FPS estável","Menos quedas: o Windows ajustado para jogo"],
  ["pad","Foco total no jogo","Nunca fecha o jogo, o navegador principal nem a call"],
  ["bolt","Menos travadas","Fecha o que pesa enquanto você joga"],
  ["undo","Ajustes reversíveis","O Desfazer volta os ajustes do Windows"]
];
// HERMES MAX (dono, 2026-12-06): vitalício, card em destaque. Texto forte e verdadeiro, sem comparar recursos.
const {DISCOUNT_PCT}=require("../../src/afiliados-hh");
const withCode=(p,code)=>code&&DISCOUNT_PCT[p.slug]?p.price_cents-Math.floor(p.price_cents*DISCOUNT_PCT[p.slug]/100):0;
function maxTile(p,code){
  const off=withCode(p,code);
  return `<label class="bh-st-plan is-max"><input type="radio" name="slug" value="${h(p.slug)}" data-price="${h(money(p.price_cents))}" data-plan="HERMES MAX">
    <i class="bh-hx-tick" aria-hidden="true">✓</i><span class="bh-st-max-name">HERMES MAX <em>Vitalício</em></span>
    <span class="bh-st-max-line">Tudo liberado. Pra sempre.</span><small>Paga uma vez e recebe todas as atualizações.</small>
    <b>${h(money(p.price_cents))}</b>${off?`<small class="bh-st-off">com código: ${h(money(off))}</small>`:""}</label>`;
}
function hermesPane(session,plans,{csrf,payOn,error,max=null,hhCode=""}){
  const base=plans.find(p=>p.slug==="hermes-30-dias");
  const chosen=plans.some(p=>p.slug==="hermes-30-dias")?"hermes-30-dias":plans[0].slug;
  const label=p=>String(p.name).replace(/^Hermes Optimizer\s*·\s*/,"");
  const tile=p=>{
    const months=MONTHS[p.slug]||1,perMonth=Math.round(p.price_cents/months);
    const save=base&&months>1?Math.round((1-perMonth/base.price_cents)*100):0;
    const sub=months<1?"Teste rápido":months===1?`${money(Math.round(p.price_cents/30))}/dia`:save>0?`Economize ${save}%`:`${money(perMonth)}/mês`;
    return `<label class="bh-st-plan${save>0?" is-save":""}"><input type="radio" name="slug" value="${h(p.slug)}" data-price="${h(money(p.price_cents))}" data-plan="${h(label(p))}"${p.slug===chosen?" checked":""}>
      ${p.slug==="hermes-30-dias"?'<em>Mais escolhido</em>':""}<i class="bh-hx-tick" aria-hidden="true">✓</i><span>${h(label(p))}</span><b>${h(money(p.price_cents))}</b><small>${h(sub)}</small>${withCode(p,hhCode)?`<small class="bh-st-off">com código: ${h(money(withCode(p,hhCode)))}</small>`:""}</label>`;
  };
  const first=plans.find(p=>p.slug===chosen);
  const next="/entrar?next="+encodeURIComponent("/loja#destaque");
  const wallet=`<button class="bh-st-wallet${payOn?" is-second":""}" type="submit" formaction="/loja/carteira">${walletIcon} Pagar com a carteira</button>`;
  const pix=`<button class="bh-st-buy${payOn?"":" is-second"}" type="submit"${payOn?"":" disabled"} data-st-buy>${payOn?`Comprar ${h(label(first))} · ${h(money(first.price_cents))}`:"Pix em breve"}</button>`;
  const actions=!session
    ?`<a class="bh-st-buy" href="${h(next)}">Entrar com Discord para comprar</a>`
    :(payOn?pix+wallet:wallet+pix);
  return `<div class="bh-st-pane is-hermes" data-st-pane="hermes">
    <div class="bh-hx-banner">
      <img class="bh-hx-bg" src="${assetUrl("images/home-hermes.webp")}" alt="" width="1600" height="731" decoding="async">
      <div class="bh-hx-head">
        <span class="bh-st-kick">● Lançamento</span>
        <h1 class="bh-st-title">Hermes <span>Optimizer</span></h1>
        <p class="bh-st-sub">+FPS estável, menos travadas e ajustes reversíveis.</p>
      </div>
      <ul class="bh-hx-perks">${HERMES_PERKS.map(([icon,t,d])=>`<li><span class="bh-hx-ico">${svg(icon)}</span><span><b>${h(t)}</b><small>${h(d)}</small></span></li>`).join("")}</ul>
    </div>
    ${error?`<p class="bh-st-error" role="alert">${h(error)}</p>`:""}
    <form class="bh-st-form bh-hx-buy" method="post" action="/loja/comprar">
      ${csrf?`<input type="hidden" name="csrf" value="${h(csrf)}">`:""}<input type="hidden" name="pagamento" value="pix">
      <div class="bh-hx-choose">
        <h2 class="bh-hx-pick">Escolha seu plano</h2>
        <div class="bh-st-plans" role="radiogroup" aria-label="Plano do Hermes Optimizer">${plans.map(tile).join("")}${max?maxTile(max,hhCode):""}</div>
        <p class="bh-hx-also">Em todos os planos: <b>Diagnóstico</b> do PC, <b>Modo de Jogo</b> e <b>Relatório real</b> do que foi feito.</p>
      </div>
      <div class="bh-hx-pay">
        ${session?`<div class="bh-st-code"><label for="bh-hh-code">Código de afiliado <small>(desconto na carteira)</small></label><input class="bh-st-code-in" id="bh-hh-code" name="codigo" value="${h(hhCode)}" maxlength="21" autocomplete="off" placeholder="@código"></div>`:""}
        <div class="bh-st-actions">${actions}</div>
        <p class="bh-hx-safe">${svg("lock",15)} Ativação automática · 1 PC por licença</p>
        <a class="bh-st-terms" href="/hermes/termos">Termos de uso e reembolso</a>
      </div>
    </form>
  </div>`;
}
// Dono, 4 Dez 2026 ("deixa ele mais bonito e põe a logo nova"): destaque do Hidra no mesmo formato do Hermes —
// faixa com a logo nova (escudo dos 3 dragões) e 4 promessas com ícone; embaixo os passos (os mesmos de /hidra).
// 2026-12-03 (dono): download do Hidra bloqueado na loja para todo mundo (sem link, botão travado).
const HIDRA_ICON={
  eye:'<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  scan:'<path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2"/><rect x="7" y="7" width="10" height="10" rx="1"/>',
  shield:'<path d="M12 3 4 6v6c0 5 3.4 8.2 8 9 4.6-.8 8-4 8-9V6z"/><path d="m9 12 2 2 4-4"/>',
  ticket:'<path d="M3 8a2 2 0 0 0 2-2h14a2 2 0 0 0 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 0-2 2H5a2 2 0 0 0-2-2v-2a2 2 0 0 0 0-4z"/><path d="M12 6v12" stroke-dasharray="2 2"/>'
};
const HIDRA_PERKS=[
  ["eye","Tela ao vivo","A organização acompanha a partida"],
  ["scan","PC verificado","Arquivos e programas suspeitos"],
  ["shield","Jogo limpo","Quem trapaceia vai para a revisão"],
  ["ticket","Grátis nos campeonatos","Exigido nas copas da Black Hole"]
];
const HIDRA_STEPS=[
  ["Inscreva-se","Entre num campeonato da Black Hole."],
  ["Copie o código","Na sala do campeonato aparece o botão Copiar código no seu card."],
  ["Cole no Hidra","Ele fica perto do relógio do Windows e trabalha sozinho."]
];
const hidraSvg=name=>`<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${HIDRA_ICON[name]}</svg>`;
function hidraPane(){
  return `<div class="bh-st-pane is-hermes is-hidra" data-st-pane="hidra" hidden>
    <div class="bh-hx-banner is-hidra">
      <div class="bh-hx-head">
        <span class="bh-st-kick">● Nos campeonatos</span>
        <h2 class="bh-st-title">Hidra <span>Anti-Cheat</span></h2>
        <p class="bh-st-sub">Jogue contra quem joga limpo.</p>
      </div>
      <ul class="bh-hx-perks">${HIDRA_PERKS.map(([icon,t,d])=>`<li><span class="bh-hx-ico">${hidraSvg(icon)}</span><span><b>${h(t)}</b><small>${h(d)}</small></span></li>`).join("")}</ul>
      <img class="bh-hd-logo" src="${assetUrl("images/hidra-anticheater.webp")}" alt="Hidra Anti Cheater" width="620" height="620" loading="lazy" decoding="async">
    </div>
    <div class="bh-hx-buy">
      <div class="bh-hx-choose">
        <h2 class="bh-hx-pick">Como funciona</h2>
        <ol class="bh-hd-steps">${HIDRA_STEPS.map(([t,d],i)=>`<li><em>${i+1}</em><span><b>${h(t)}</b><small>${h(d)}</small></span></li>`).join("")}</ol>
      </div>
      <div class="bh-hx-pay">
        <span class="bh-st-buy is-off bh-hd-lock" tabindex="0" aria-disabled="true" title="Apenas em campeonatos">🔒 <em class="is-def">Download bloqueado</em><em class="is-hover">Apenas em campeonatos</em></span>
        <details class="bh-hd-hire" data-hd-hire><summary>Contrate-nos</summary>
          <div class="bh-hd-pop" role="dialog" aria-label="Contratar o Hidra">
            <p class="bh-hd-pop-head"><b>Hidra no seu campeonato</b><small>Fale com a gente por onde preferir</small></p>
            <div class="bh-ad-actions">${contactButtons("Contratar o Hidra","Olá! Quero contratar o Hidra para o meu campeonato.")}</div>
          </div>
        </details>
      </div>
    </div>
  </div>`;
}
const soonTag='<span class="bh-st-soon">Em breve</span>';
// Dono, 4 Dez 2026: o destaque da Coleção virou espaço de anúncio ("Seu anúncio aqui") e o da Mochila saiu (os produtos
// seguem na grade). Uma tela de vidro com moldura de monitor; contato por e-mail ou WhatsApp do dono (pedido dele).
const AD_MAIL="mchenrique.olivans@gmail.com";
const AD_ZAP="5573981907374";
const AD_ICON={
  mail:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  zap:'<path d="M3.5 20.5 5 16a8.5 8.5 0 1 1 3.2 3.1z"/><path d="M9 8.8c0 3.4 2.8 6.2 6.2 6.2l1.1-1.5-2.1-1.1-1 .9a4 4 0 0 1-2.4-2.4l.9-1-1.1-2.1z"/>',
  copy:'<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/>',
  megaphone:'<path d="M3 10.5v3a1 1 0 0 0 1 1h3l7 4.5v-14L7 9.5H4a1 1 0 0 0-1 1z"/><path d="M18 9a4.5 4.5 0 0 1 0 6"/><path d="M7 14.5 8.5 20h2.5"/>'
};
const adSvg=(name,size=22)=>`<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${AD_ICON[name]}</svg>`;
// Os dois botões de contato (e-mail e WhatsApp do dono), com assunto e mensagem prontos. Só o nome no botão: o
// endereço e o número não aparecem escritos (dono, 4 Dez). O e-mail abre o Gmail no navegador (nem todo mundo tem
// programa de e-mail; o mailto: não fazia nada nesses PCs) e o botão ao lado copia o endereço para quem usa outro.
function contactButtons(subject,text){
  const mail=`https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(AD_MAIL)}&su=${encodeURIComponent(subject)}`;
  const zap=`https://wa.me/${AD_ZAP}?text=${encodeURIComponent(text)}`;
  return `<span class="bh-ad-mail"><a class="bh-ad-btn is-mail" href="${h(mail)}" target="_blank" rel="noopener">${adSvg("mail")}<b>E-mail</b></a><button type="button" class="bh-ad-copy" data-ad-copy="${h(AD_MAIL)}" title="Copiar e-mail" aria-label="Copiar e-mail">${adSvg("copy",20)}<em>Copiado!</em></button></span>
          <a class="bh-ad-btn is-zap" href="${h(zap)}" target="_blank" rel="noopener">${adSvg("zap")}<b>WhatsApp</b></a>`;
}
function adPane(){
  return `<div class="bh-st-pane is-ad" data-st-pane="anuncie" hidden>
    <div class="bh-ad-screen">
      <div class="bh-ad-glass">
        <i class="bh-ad-corner is-tl" aria-hidden="true"></i><i class="bh-ad-corner is-tr" aria-hidden="true"></i><i class="bh-ad-corner is-bl" aria-hidden="true"></i><i class="bh-ad-corner is-br" aria-hidden="true"></i>
        <span class="bh-ad-live" aria-hidden="true"><b></b>Espaço disponível</span>
        <span class="bh-ad-ico" aria-hidden="true">${adSvg("megaphone",34)}</span>
        <h2 class="bh-ad-title">Seu anúncio <span>aqui</span></h2>
        <p class="bh-ad-sub">Coloque a sua marca na vitrine da Black Hole, na frente de quem joga os campeonatos.</p>
        <p class="bh-ad-cta">Entre em contato via</p>
        <div class="bh-ad-actions">
          ${contactButtons("Anúncio na Black Hole","Olá! Quero anunciar no site da Black Hole.")}
        </div>
      </div>
    </div>
  </div>`;
}
function switcher(show){
  const items=[...(show.hermes?[["hermes",`<img src="${assetUrl("images/hermes-logo.webp")}" alt="" width="44" height="44">`,"Hermes Optimizer","Otimizador"]]:[]),
    ["hidra",`<img src="${assetUrl("images/hidra-emblema.webp")}" alt="" width="44" height="44">`,"Hidra AC","Anti-cheat"],
    ["anuncie",`<span class="bh-st-switch-ico">${adSvg("megaphone",24)}</span>`,"Seu anúncio aqui","Espaço disponível"]];
  return `<div class="bh-st-switch" role="tablist" aria-label="Destaques da loja">${items.map(([id,pic,name,sub],i)=>`<button type="button" role="tab" data-st-show="${id}" aria-selected="${i===0}">${pic}<span><b>${h(name)}</b><small>${h(sub)}</small></span></button>`).join("")}</div>`;
}

function gridCard(p){
  const dots=`<span class="bh-st-dots" aria-hidden="true">${p.colors.map(c=>`<i class="is-${c}"></i>`).join("")}</span>`;
  return `<li class="bh-st-card" data-shop-cat="${p.cat}"><div class="bh-st-card-img"><img src="${img(p.shot)}" srcset="${gridSrcset(p.shot)}" sizes="${GRID_SIZES}" alt="${h(p.name)}" width="768" height="1024" loading="lazy" decoding="async">${soonTag}</div>
    <div class="bh-st-card-info"><span class="bh-st-label">${CAT_LABEL[p.cat]}</span><h3>${h(p.name)}</h3><p>${h(p.line)}</p>
      <div class="bh-st-card-foot">${dots}<span class="bh-st-notify">🔔 Em breve</span></div></div></li>`;
}
function programCard(slug,name,line,price,href,logo,w,hh){
  return `<li class="bh-st-card is-program" data-shop-cat="programas"><a class="bh-st-card-img" href="${href}" data-st-goto="${slug}"><img src="${assetUrl(logo)}" alt="" width="${w}" height="${hh}" loading="lazy"></a>
    <div class="bh-st-card-info"><span class="bh-st-label">Programa</span><h3>${h(name)}</h3><p>${h(line)}</p><b class="bh-st-price">${h(price)}</b></div></li>`;
}

/** Vitrine inteira. `products` vem de licensing.products({activeOnly:true}). */
function showcase(session,products,{hermesVisible=false,error="",hhCode=""}={}){
  const max=products.find(p=>p.slug==="hermes-max")||null;
  const plans=HERMES_PLANS.map(slug=>products.find(p=>p.slug===slug)).filter(Boolean);
  const show={hermes:hermesVisible&&plans.length>0};
  const csrf=session?session.csrf:"";
  const payOn=Boolean(config.paymentsEnabled);
  const panes=(show.hermes?hermesPane(session,plans,{csrf,payOn,error,max,hhCode}):"")+hidraPane().replace(show.hermes?"":" hidden","")+adPane();
  const progs=[...(show.hermes?[programCard("hermes","Hermes Optimizer","Otimizador de PC",`a partir de ${money(plans[0].price_cents)}`,"#destaque","images/hermes-logo.webp",440,440)]:[]),
    programCard("hidra","Hidra AC","Anti-cheat dos campeonatos","Grátis nos campeonatos","#destaque","images/hidra-anticheater.webp",620,620)];
  const total=GRID.length+progs.length,count=cat=>cat==="programas"?progs.length:GRID.filter(p=>p.cat===cat).length;
  const tabs=[["tudo","Todos",total],["roupas","Roupas",count("roupas")],["acessorios","Acessórios",count("acessorios")],["programas","Programas",count("programas")]];
  return `<section class="bh-st" id="destaque" data-st>
    <div class="bh-st-sky" aria-hidden="true"></div>
    <div class="bh-st-wrap">
      <div class="bh-st-hero">${panes}</div>
      ${switcher(show)}
    </div>
  </section>
  <section class="bh-st-list" id="loja"><div class="bh-st-wrap">
    <header class="bh-st-list-head"><div><h2>Todos os produtos</h2><p>${total} produtos · roupas, acessórios e programas</p></div>
      <div class="bh-st-tabs" role="group" aria-label="Filtrar produtos">${tabs.map(([v,l,n],i)=>`<button type="button" data-shop-filter="${v}" aria-pressed="${i===0}">${l} <span>${n}</span></button>`).join("")}</div></header>
    <ul class="bh-st-grid" data-shop-grid>${GRID.map(gridCard).join("")}${progs.join("")}</ul>
  </div></section>`;
}
module.exports={showcase,HERMES_PLANS};
