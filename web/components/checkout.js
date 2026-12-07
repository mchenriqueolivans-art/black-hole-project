"use strict";
/*
 * Checkout do Hermes (dono, 2026-12-06: "um botão que leva pra tela de checkout... bonita"). A loja só escolhe o
 * plano e manda para /loja/checkout?plano=…; aqui ficam o resumo, o código de afiliado, a forma de pagamento e o
 * total. O pagamento continua o mesmo de antes: POST /loja/carteira (saldo) ou /loja/comprar (Mercado Pago, quando
 * ligado). O desconto mostrado vem de afiliados-hh.quote e é recalculado no servidor na hora de pagar.
 */
const c=require("./index");
const {html:h,money}=require("../../src/security");
const {config}=require("../../src/config");
const {assetUrl}=require("../../src/static-assets");

const MONTHS={"hermes-15-dias":.5,"hermes-30-dias":1,"hermes-3-meses":3,"hermes-1-ano":12};
const ORDER=["hermes-15-dias","hermes-30-dias","hermes-3-meses","hermes-1-ano","hermes-max"];
const label=p=>p.slug==="hermes-max"?"HERMES MAX":String(p.name).replace(/^Hermes Optimizer\s*·\s*/,"");
const ICON={
  check:'<path d="m5 12 5 5L20 7"/>',
  lock:'<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  wallet:'<rect x="2.5" y="6" width="19" height="14" rx="3"/><path d="M16 13h2.5M2.5 10h19M6 6V4.5A1.5 1.5 0 0 1 7.5 3h9"/>',
  pix:'<path d="m12 3 4 4-4 4-4-4z"/><path d="m12 13 4 4-4 4-4-4z"/><path d="m3 12 4-4 4 4-4 4z"/><path d="m13 12 4-4 4 4-4 4z"/>',
  tag:'<path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
  back:'<path d="M15 18l-6-6 6-6"/>',
  bolt:'<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  down:'<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>'
};
const svg=(n,s=20)=>`<svg viewBox="0 0 24 24" width="${s}" height="${s}" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICON[n]}</svg>`;
const INCLUDED=["Diagnóstico completo do PC","Modo de Jogo","Relatório real do que foi feito","Desfazer: os ajustes do Windows voltam","Ativação automática · 1 PC por licença"];

function steps(at){
  return `<ol class="bh-co-steps" aria-label="Etapas">${["Plano","Pagamento","Ativação"].map((t,i)=>`<li class="${i<at?"is-done":i===at?"is-on":""}"${i===at?' aria-current="step"':""}><em>${i<at?svg("check",14):i+1}</em>${t}</li>`).join("")}</ol>`;
}
const planUrl=(slug,code)=>"/loja/checkout?plano="+encodeURIComponent(slug)+(code?"&codigo="+encodeURIComponent(code):"");

/**
 * @param session  sessão (com csrf)
 * @param product  produto escolhido
 * @param plans    produtos do Hermes à venda (para trocar de plano)
 * @param quote    afiliados-hh.quote(...) do código digitado
 * @param balance  saldo disponível em centavos
 */
function checkoutPage(session,{product,plans=[],quote,balance=0,error="",done=false}){
  const isMax=product.slug==="hermes-max";
  const q=quote||{base:product.price_cents,price:product.price_cents,discount:0,discountPct:0,code:"",error:""};
  const short=Math.max(0,q.price-balance);
  const payOn=Boolean(config.paymentsEnabled);
  const csrf=`<input type="hidden" name="csrf" value="${h(session.csrf)}">`;
  // Layout 7 (dono, 2026-12-07): a arte do Hermes no topo do card, com o logo e o plano por cima.
  const hero=`<div class="bh-co-prod bh-co-art${isMax?" is-max":""}">
      <img class="bh-co-art-bg" src="${assetUrl("images/home-hermes.webp")}" alt="" width="1600" height="731">
      <div class="bh-co-art-in"><img src="${assetUrl("images/hermes-logo.webp")}" alt="" width="60" height="60">
        <div><span class="bh-co-kick">Hermes Optimizer AI</span><h2>${h(label(product))}${isMax?' <em>Vitalício</em>':""}</h2>
        <p>${isMax?"Tudo liberado. Pra sempre.":"Acesso completo durante o período do plano."}</p></div></div>
    </div>
    <ul class="bh-co-feats">${INCLUDED.map(t=>`<li>${svg("check",14)}${h(t)}</li>`).join("")}</ul>`;
  const howTo=`<div class="bh-co-howto"><span class="bh-co-howto-t">Como ativar</span><ol>
      <li><em>1</em><b>Pague</b><small>Carteira, Pix ou cartão</small></li>
      <li><em>2</em><b>Baixe o Hermes</b><small>link no fim da compra</small></li>
      <li><em>3</em><b>Entre com o Discord</b><small>a licença ativa sozinha</small></li></ol></div>`;
  if(done){
    const body=`<main class="bh-co" data-co><div class="bh-co-sky" aria-hidden="true"></div><div class="bh-co-wrap is-done">
      ${steps(2)}
      <section class="bh-co-card bh-co-ok" role="status">
        <span class="bh-co-ok-ico">${svg("check",34)}</span>
        <h1>Compra confirmada</h1>
        <p>O ${h(isMax?"HERMES MAX":"plano "+label(product))} já está na sua conta. Abra o Hermes Optimizer e entre com o seu Discord: a ativação é automática.</p>
        <div class="bh-co-ok-actions"><a class="bh-co-pay" href="/hermes/baixar">${svg("down")} Baixar o Hermes</a><a class="bh-co-ghost" href="/loja">Voltar à loja</a></div>
      </section>
    </div></main>`;
    return c.page({title:"Compra confirmada",body,styles:["checkout.css"]});
  }
  const base30=plans.find(p=>p.slug==="hermes-30-dias");
  const sub=p=>{if(p.slug==="hermes-max")return "Pra sempre";const m=MONTHS[p.slug]||1;if(m<1)return "Teste rápido";if(m===1)return "Mais escolhido";const save=base30?Math.round((1-p.price_cents/m/base30.price_cents)*100):0;return save>0?`Economize ${save}%`:"";};
  const switcher=plans.length>1?`<nav class="bh-co-plans" aria-label="Trocar de plano">${plans.map(p=>`<a href="${h(planUrl(p.slug,q.code))}"${p.slug===product.slug?' aria-current="true"':""} class="${p.slug==="hermes-max"?"is-max":""}"><span>${h(label(p))}</span><b>${h(money(p.price_cents))}</b>${sub(p)?`<small>${h(sub(p))}</small>`:""}</a>`).join("")}</nav>`:"";
  const wallet=`<label class="bh-co-method is-on"><input type="radio" name="metodo" value="carteira" checked form="bh-co-pay">
      <span class="bh-co-method-ico">${svg("wallet",22)}</span><span><b>Carteira BLACK HOLE</b><small>Saldo: <strong>${h(money(balance))}</strong></small></span><i class="bh-co-radio" aria-hidden="true"></i></label>`;
  const pix=`<label class="bh-co-method${payOn?"":" is-off"}"><input type="radio" name="metodo" value="pix"${payOn?"":" disabled"} form="bh-co-pay">
      <span class="bh-co-method-ico">${svg("pix",22)}</span><span><b>Pix</b><small>${payOn?"Mercado Pago":"Em breve"}</small></span><i class="bh-co-radio" aria-hidden="true"></i></label>`;
  const card=`<label class="bh-co-method${payOn?"":" is-off"}"><input type="radio" name="metodo" value="cartao"${payOn?"":" disabled"} form="bh-co-pay">
      <span class="bh-co-method-ico"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="5" width="19" height="14" rx="2.5"/><path d="M2.5 10h19M6.5 15h4"/></svg></span><span><b>Cartão de crédito</b><small>${payOn?"Mercado Pago · até 12x":"Em breve"}</small></span><i class="bh-co-radio" aria-hidden="true"></i></label>`;
  const lack=short>0?`<div class="bh-co-lack" role="note"><span>Faltam <b>${h(money(short))}</b> na carteira.</span><button type="button" class="bh-co-dep" data-wallet-open>${svg("wallet",16)} Depositar</button></div>`:"";
  // Layout 3 "Cartão central" (dono, 2026-12-07): tudo num cartão só no meio da tela, como checkout de app.
  const community=require("../../src/community");
  const me=community.account(session.userId)||{};
  const who=String(me.display_name||me.username||"Sua conta");
  const avatar=community.avatarUrl(me);
  const body=`<main class="bh-co bh-co--card" data-co><div class="bh-co-sky" aria-hidden="true"></div><div class="bh-co-wrap">
    <header class="bh-co-top">
      <a class="bh-co-back" href="/loja#destaque">${svg("back",18)} Voltar à loja</a>
      ${steps(1)}
    </header>
    ${error?`<p class="bh-co-error" role="alert">${h(error)}</p>`:""}
    <section class="bh-co-card bh-co-one" aria-labelledby="bh-co-h">
      <h1 class="bh-visually-hidden" id="bh-co-h">Finalizar compra</h1>
      <div class="bh-co-col">
      ${hero}
      ${switcher}
      ${howTo}
      <div class="bh-co-who"><img src="${h(avatar)}" alt="" width="32" height="32" referrerpolicy="no-referrer"><span><small>A licença vai para</small><b>${h(who)} · Discord</b></span></div>
      </div>
      <div class="bh-co-col">
      <form class="bh-co-code" method="get" action="/loja/checkout">
        <input type="hidden" name="plano" value="${h(product.slug)}">
        <label for="bh-co-code">${svg("tag",16)} Código de afiliado</label>
        <div class="bh-co-code-row"><input id="bh-co-code" name="codigo" value="${h(q.code||q.typed||"")}" maxlength="21" autocomplete="off" placeholder="@código"><button type="submit">Aplicar</button></div>
        ${q.error?`<small class="bh-co-code-err" role="alert">${h(q.error)}</small>`:q.code?`<small class="bh-co-code-ok">${svg("check",14)} Código @${h(q.code)} aplicado · ${q.discountPct}% de desconto</small>`:""}
      </form>
      <dl class="bh-co-lines">
        <div><dt>Hermes · ${h(label(product))}</dt><dd>${h(money(q.base))}</dd></div>
        ${q.discount?`<div class="is-off"><dt>Desconto do código (${q.discountPct}%)</dt><dd>− ${h(money(q.discount))}</dd></div>`:""}
        <div class="is-total"><dt>Total</dt><dd>${h(money(q.price))}</dd></div>
      </dl>
      <div class="bh-co-methods bh-co-methods--3" role="radiogroup" aria-label="Forma de pagamento">${wallet}${pix}${card}</div>
      ${lack}
      <form id="bh-co-pay" method="post" action="/loja/carteira">
        ${csrf}<input type="hidden" name="slug" value="${h(product.slug)}"><input type="hidden" name="codigo" value="${h(q.code||"")}"><input type="hidden" name="origem" value="checkout"><input type="hidden" name="pagamento" value="pix">
        <button class="bh-co-pay" type="submit" data-co-submit${short>0?" disabled":""}>${svg("lock",18)} <span data-co-label>Pagar ${h(money(q.price))}</span></button>
      </form>
      <p class="bh-co-legal">Ao pagar você aceita os <a href="/hermes/termos">Termos de uso e reembolso</a>. 1 PC por licença.</p>
      </div>
    </section>
    <ul class="bh-co-trust" role="list"><li>${svg("lock",14)} Pagamento seguro</li><li>${svg("bolt",14)} Licença na hora</li><li>↩ 7 dias para desistir</li><li>💬 Suporte no Discord</li></ul>
  </div></main>`;
  return c.page({title:"Finalizar compra",body,styles:["checkout.css"],scripts:["ui/checkout.js"]});
}
module.exports={checkoutPage,ORDER};
