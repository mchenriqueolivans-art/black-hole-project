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
const label=p=>p.slug==="hermes-max"?"HIDRA MAX":p.slug==="hidra-controle-vitalicio"?"Vital\u00edcio":p.slug==="hidra-controle-7-dias"?"Semanal":String(p.name).replace(/^(?:Hermes|HIDRA) Optimizer\s*·\s*/,"");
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
const INCLUDED_OPT=["Diagnóstico completo do PC","Modo de Jogo","Relatório real do que foi feito","Desfazer: os ajustes do Windows voltam","Ativação automática · 1 PC por licença"];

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
// Hidra Controle (dono, 16 Dez 2026): mesmo checkout, com os textos do painel do campeonato.
const CONTROLE_INCLUDED=["Ao vivo: telas, alertas e sem sinal do seu campeonato","Códigos: veja quem pegou e libere um por um","Banir do campeonato, com motivo","Aba Hidra Controle no launcher, sem login toda hora"];
const isControle=slug=>String(slug||"").startsWith("hidra-controle-");
function checkoutPage(session,{product,plans=[],quote,balance=0,error="",done=false,region="br"}){
  const isMax=product.slug==="hermes-max";
  const ctl=isControle(product.slug);
  const INCLUDED=ctl?CONTROLE_INCLUDED:INCLUDED_OPT;
  const brandName=ctl?"HIDRA Security":"HIDRA Optimizer";
  const vida=product.slug==="hidra-controle-vitalicio";
  const q=quote||{base:product.price_cents,price:product.price_cents,discount:0,discountPct:0,code:"",error:""};
  const short=Math.max(0,q.price-balance);
  const payOn=Boolean(config.paymentsEnabled);
  const csrf=`<input type="hidden" name="csrf" value="${h(session.csrf)}">`;
  // Layout 7 (dono, 2026-12-07; ainda usado na tela de compra confirmada): a arte do Hermes no topo do card, com o logo e o plano por cima.
  const hero=`<div class="bh-co-prod bh-co-art${isMax?" is-max":""}">
      <img class="bh-co-art-bg" src="${assetUrl("images/home-hermes.webp")}" alt="" width="1600" height="731">
      <div class="bh-co-art-in"><img src="${assetUrl(ctl?"images/hidra-ac-dragao.webp":"images/hidra-logo-pb.webp")}" alt="" width="60" height="60">
        <div><span class="bh-co-kick">HIDRA Optimizer</span><h2>${h(label(product))}${isMax?' <em>Vitalício</em>':""}</h2>
        <p>${isMax?"Tudo liberado. Pra sempre.":"Acesso completo durante o período do plano."}</p></div></div>
    </div>
    <ul class="bh-co-feats">${INCLUDED.map(t=>`<li>${svg("check",14)}${h(t)}</li>`).join("")}</ul>`;
  const howTo=`<div class="bh-co-howto"><span class="bh-co-howto-t">Como ativar</span><ol>
      <li><em>1</em><b>Pague</b><small>Carteira, Pix ou cartão</small></li>
      <li><em>2</em><b>Baixe o HIDRA</b><small>link no fim da compra</small></li>
      <li><em>3</em><b>Entre com o Discord</b><small>a licença ativa sozinha</small></li></ol></div>`;
  if(done){
    const body=`<main class="bh-co" data-co><div class="bh-co-sky" aria-hidden="true"></div><div class="bh-co-wrap is-done">
      ${steps(2)}
      <section class="bh-co-card bh-co-ok" role="status">
        <span class="bh-co-ok-ico">${svg("check",34)}</span>
        <h1>Compra confirmada</h1>
        ${ctl?`<p>O HIDRA Security j\u00e1 est\u00e1 liberado na sua conta ${vida?"para sempre (vital\u00edcio)":"por 7 dias (semanal)"}. Abra a aba Hidra Controle no launcher BLACK HOLE.</p>
        <div class="bh-co-ok-actions"><a class="bh-co-pay" href="/hidra/controle">${svg("check")} Abrir o Hidra Controle</a><a class="bh-co-ghost" href="/loja">Voltar à loja</a></div>`
        :`<p>O ${h(isMax?"HIDRA MAX":"plano "+label(product))} já está na sua conta. Abra o HIDRA Optimizer e entre com o seu Discord: a ativação é automática.</p>
        <div class="bh-co-ok-actions"><a class="bh-co-pay" href="/otimizador/baixar">${svg("down")} Baixar o HIDRA</a><a class="bh-co-ghost" href="/loja">Voltar à loja</a></div>`}
      </section>
    </div></main>`;
    return c.page({title:"Compra confirmada",body,styles:["checkout.css"]});
  }
  const base30=plans.find(p=>p.slug==="hermes-30-dias");
  const sub=p=>{if(p.slug==="hidra-controle-vitalicio")return "Vital\u00edcio";if(isControle(p.slug))return "Semanal";if(p.slug==="hermes-max")return "Vitalício";const m=MONTHS[p.slug]||1;if(m<1)return "Teste rápido";if(m===1)return "Mais escolhido";const save=base30?Math.round((1-p.price_cents/m/base30.price_cents)*100):0;return save>0?`Economize ${save}%`:"";};
  const tagCls=p=>p.slug==="hermes-max"?"is-max":p.slug==="hermes-30-dias"?"is-top":/Econ/.test(sub(p))?"is-save":"";
  // Preço de cada plano com o desconto à mostra (dono, 2026-12-08: "199 riscado 170"). Só descontos reais:
  // planos longos contra o mesmo tempo no plano de 30 dias, e o código de afiliado aplicado (mesma conta do servidor).
  const CODE_PCT=require("../../src/afiliados-hh").DISCOUNT_PCT;
  const priceTag=p=>{
    const price=Number(p.price_cents),m=MONTHS[p.slug]||0;
    // HIDRA MAX em promoção: o valor cheio (que volta sozinho no fim) aparece riscado (dono, 16 Dez 2026).
    const ref=require("../../src/promo-natal").riscado(p)||(base30&&m>=3?Math.round(m*base30.price_cents):0);
    const final=q.code?price-Math.floor(price*(CODE_PCT[p.slug]||0)/100):price;
    const was=Math.max(ref,q.code?price:0);
    return `<span class="bh-ct-price">${was>final?`<s>${h(money(was))}</s>`:""}<strong>${h(money(final))}</strong></span>`;
  };
  // Layout 9 "Três colunas" (dono, 2026-12-07): Plano | Pagamento + código | Resumo com o botão de pagar.
  const planList=`<nav class="bh-ct-plans" aria-label="Escolha o plano">${plans.map(p=>`<a href="${h(planUrl(p.slug,q.code))}"${p.slug===product.slug?' aria-current="true"':""} class="${p.slug==="hermes-max"?"is-max":""}"><i class="bh-ct-dot" aria-hidden="true"></i><b>${h(p.slug==="hermes-max"?"HIDRA MAX":label(p))}</b>${sub(p)?`<small class="${tagCls(p)}">${h(sub(p))}</small>`:""}${priceTag(p)}</a>`).join("")}</nav>`;
  // Brasil x Internacional (dono, 2026-12-19: "cart\u00f5es demais"): uma chave no topo do pagamento. Quem \u00e9 de fora
  // (pa\u00eds da Cloudflare ou idioma do navegador) j\u00e1 cai no Internacional, em ingl\u00eas, com o cart\u00e3o do Stripe.
  const stripeOn=require("../../src/stripe").ready();
  const intl=stripeOn&&region==="int";
  // Pix é o padrão quando o Mercado Pago está ligado (dono, 2026-12-12); sem ele, a carteira.
  const pixFirst=Boolean(payOn)&&!intl;
  const wallet=`<label class="bh-co-method${pixFirst||intl?"":" is-on"}"><input type="radio" name="metodo" value="carteira"${pixFirst||intl?"":" checked"} form="bh-co-pay">
      <i class="bh-ct-dot" aria-hidden="true"></i><span class="bh-co-method-ico">${svg("wallet",20)}</span><span><b>Saldo da carteira</b><small>Disponível: <strong>${h(money(balance))}</strong>${short>0?" \u00b7 saldo insuficiente":""}</small></span></label>`;
  const pix=`<label class="bh-co-method${payOn?(intl?"":" is-on"):" is-off"}"><input type="radio" name="metodo" value="pix"${payOn?(intl?"":" checked"):" disabled"} form="bh-co-pay">
      <i class="bh-ct-dot" aria-hidden="true"></i><span class="bh-co-method-ico">${svg("pix",20)}</span><span><b>Pix</b><small>${payOn?'<span class="bh-ct-prov">Mercado Pago</span>':"Em breve"}</small></span>${payOn?"":'<em class="bh-ct-soon">Em breve</em>'}</label>`;
  const card=`<label class="bh-co-method${payOn?"":" is-off"}"><input type="radio" name="metodo" value="cartao"${payOn?"":" disabled"} form="bh-co-pay">
      <i class="bh-ct-dot" aria-hidden="true"></i><span class="bh-co-method-ico"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="5" width="19" height="14" rx="2.5"/><path d="M2.5 10h19M6.5 15h4"/></svg></span><span><b>Cartão de crédito</b><small>${payOn?'<span class="bh-ct-prov">Mercado Pago</span> até 12x':"Em breve"}</small></span>${payOn?"":'<em class="bh-ct-soon">Em breve</em>'}</label>`;
  // Cartão pelo Asaas (dono, 2026-12-12): só compra do HIDRA; paga na página do Asaas, que pede o CPF de quem compra.
  // Fora da tela desde 2026-12-19 (dono: "cart\u00f5es demais"); o c\u00f3digo fica. Para voltar: ASAAS_CHECKOUT=true na Square.
  const asaasOn=process.env.ASAAS_CHECKOUT==="true"&&require("../../src/asaas").ready();
  const cardAsaas=asaasOn?`<label class="bh-co-method"><input type="radio" name="metodo" value="cartao-asaas" form="bh-co-pay">
      <i class="bh-ct-dot" aria-hidden="true"></i><span class="bh-co-method-ico"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="5" width="19" height="14" rx="2.5"/><path d="M2.5 10h19M6.5 15h4"/></svg></span><span><b>Cartão de crédito ou débito</b><small><span class="bh-ct-prov">Asaas</span> crédito ou débito · página segura</small></span></label>
      <div class="bh-ct-cpf" data-co-cpf hidden><label for="bh-co-cpf">CPF de quem paga</label><input id="bh-co-cpf" name="cpf" form="bh-co-pay" inputmode="numeric" autocomplete="off" maxlength="14" placeholder="000.000.000-00"><small>O Asaas exige o CPF para cobrar no cartão.</small></div>`:"";
  // Cart\u00e3o internacional pelo Stripe (dono, 2026-12-19): quem compra de fora paga na pr\u00f3pria moeda, sem CPF.
  const globe='<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9.5"/><path d="M2.5 12h19M12 2.5c2.6 2.6 3.9 5.8 3.9 9.5s-1.3 6.9-3.9 9.5c-2.6-2.6-3.9-5.8-3.9-9.5s1.3-6.9 3.9-9.5z"/></svg>';
  const cardStripe=stripeOn?`<label class="bh-co-method${intl?" is-on":""}"><input type="radio" name="metodo" value="cartao-stripe"${intl?" checked":""} form="bh-co-pay">
      <i class="bh-ct-dot" aria-hidden="true"></i><span class="bh-co-method-ico">${globe}</span><span><b>Credit or debit card</b><small><span class="bh-ct-prov">Stripe</span> Pay in your own currency</small></span></label>`:"";
  const regUrl=r=>h(planUrl(product.slug,q.code)+"&regiao="+r+"&passo=2");
  const regionNav=stripeOn?`<nav class="bh-ct-region" aria-label="Onde voc\u00ea mora \u00b7 Where do you live">
      <a href="${regUrl("br")}" data-co-go="br"${intl?"":' aria-current="true"'}><span class="bh-ct-flag is-br" aria-hidden="true"><svg viewBox="0 0 28 20" width="22" height="16"><rect width="28" height="20" rx="3" fill="#009c3b"/><path d="M14 3 25 10 14 17 3 10z" fill="#ffdf00"/><circle cx="14" cy="10" r="4.2" fill="#002776"/><path d="M9.9 9.2c2.6-.6 5.6-.2 8 1.3" stroke="#fff" stroke-width=".9" fill="none"/></svg></span><span><b>Brasil</b><small>Pix, cart\u00e3o ou carteira</small></span></a>
      <a href="${regUrl("int")}" data-co-go="int"${intl?' aria-current="true"':""}><span class="bh-ct-flag" aria-hidden="true">${globe}</span><span><b>International</b><small>Fora do Brasil \u00b7 outside Brazil</small></span></a>
    </nav>`:"";
  const intlBox=stripeOn?`<div class="bh-ct-methods" role="radiogroup" aria-label="Payment method" data-co-region="int" lang="en"${intl?"":" hidden"}>${cardStripe}</div>
      <p class="bh-ct-intl" data-co-region="int" lang="en"${intl?"":" hidden"}>Prices are in Brazilian reais (BRL). Stripe shows the total in your currency, with Apple Pay and Google Pay when available.</p>`:"";
  const lack=short>0?`<div class="bh-co-lack" role="note"${pixFirst||intl?" hidden":""}><span>Seu saldo não cobre a compra. Faltam <b>${h(money(short))}</b>.</span><button type="button" class="bh-co-dep" data-wallet-open>Depositar ${h(money(short))}</button></div>`:"";
  const community=require("../../src/community");
  const me=community.account(session.userId)||{};
  const who=String(me.display_name||me.username||"Sua conta");
  const avatar=community.avatarUrl(me);
  const head=(n,t,extra="")=>`<h2 class="bh-ct-h"><em>${n}</em>${t}${extra?`<small>${extra}</small>`:""}</h2>`;
  // Passo a passo (dono, 2026-12-19: "e se fosse passo a passo?"): 1 Plano, 2 Pagamento, 3 Resumo. O servidor manda tudo;
  // ui/checkout.js mostra um passo por vez. Sem JS a p\u00e1gina continua inteira em duas colunas.
  const stepBar=`<ol class="bh-dp-steps" hidden>${["Plano","Pagamento","Resumo"].map((t,i)=>`<li data-co-mark="${i+1}"><button type="button" data-co-to="${i+1}"><em>${i+1}</em>${t}</button></li>`).join("")}</ol>`;
  // Layout "duas colunas" (dono, 2026-12-19: "assim n\u00e3o fica mais clean?"): escolher plano + pagar \u00e0 esquerda,
  // resumo com o c\u00f3digo e o bot\u00e3o \u00e0 direita. As etiquetas de desconto e o pre\u00e7o riscado continuam.
  const planCard=p=>{const max=p.slug==="hermes-max";return `<a href="${h(planUrl(p.slug,q.code))}"${p.slug===product.slug?' aria-current="true"':""} class="bh-dp-plan${max?" is-max":""}"><i class="bh-ct-dot" aria-hidden="true"></i><span class="bh-dp-name"><b>${h(max?"HIDRA MAX":label(p))}</b>${sub(p)?`<small class="${tagCls(p)}">${h(max?"Licen\u00e7a vital\u00edcia":sub(p))}</small>`:""}</span>${priceTag(p)}</a>`;};
  const brandLogo=assetUrl(ctl?"images/hidra-ac-dragao.webp":"images/hidra-logo-pb.webp");
  const body=`<main class="bh-co bh-co--tri bh-co--duo${ctl?" is-sec":""}" data-co><div class="bh-co-sky" aria-hidden="true"></div><div class="bh-co-wrap">
    <header class="bh-dp-top">
      <a class="bh-dp-brand" href="${ctl?"/security":"/loja#destaque"}" title="Voltar \u00e0 loja"><img src="${brandLogo}" alt="" width="40" height="40"><b>${h(brandName)}</b></a>
      <h1>Finalizar compra</h1>
      <span class="bh-ct-safe">${svg("lock",16)} Checkout seguro</span>
    </header>
    ${error?`<p class="bh-co-error" role="alert">${h(error)}</p>`:""}
    ${stepBar}
    <div class="bh-dp">
      <section class="bh-dp-main" data-co-step="1" aria-label="Plano">
        <div class="bh-dp-h"><h2>Escolha seu plano</h2><p>Selecione o per\u00edodo da sua licen\u00e7a</p></div>
        <nav class="bh-dp-plans" aria-label="Escolha o plano">${plans.map(planCard).join("")}</nav>
        <div class="bh-dp-nav" hidden><button type="button" class="bh-dp-next" data-co-to="2">Continuar</button></div>
        <hr class="bh-dp-sep">
      </section>
      <section class="bh-dp-main" data-co-step="2" aria-label="Pagamento">
        <div class="bh-dp-payhead"><div class="bh-dp-h"><h2>Forma de pagamento</h2><p>Escolha como deseja pagar</p></div>${regionNav}</div>
        <div class="bh-ct-methods bh-dp-methods" role="radiogroup" aria-label="Forma de pagamento" data-co-region="br"${intl?" hidden":""}>${pix}${card}${wallet}${cardAsaas}</div>
        ${intlBox}
        <div class="bh-dp-nav" hidden><button type="button" class="bh-dp-back" data-co-to="1">Voltar</button><button type="button" class="bh-dp-next" data-co-to="3">Continuar</button></div>
      </section>
      <aside class="bh-ct-sum bh-dp-sum" data-co-step="3" aria-label="Resumo do pedido">
        <h2>Resumo do pedido</h2>
        <p class="bh-dp-paywith" hidden><span>Pagamento</span><b data-co-paywith></b><button type="button" data-co-to="2">Alterar</button></p>
        <div class="bh-ct-item"><img src="${brandLogo}" alt="" width="64" height="64"><span><b>${h(brandName)}</b><small>${vida?"Vital\u00edcio \u00b7 para sempre":ctl?"Assinatura semanal \u00b7 7 dias":isMax?"HIDRA MAX \u00b7 vital\u00edcio":h(label(product))+" \u00b7 1 PC"}</small></span></div>
        <dl class="bh-ct-lines">
          <div><dt>Subtotal</dt><dd>${h(money(q.base))}</dd></div>
          ${q.discount?`<div class="is-off"><dt>Desconto do c\u00f3digo (${q.discountPct}%)</dt><dd>\u2212 ${h(money(q.discount))}</dd></div>`:""}
        </dl>
        <form class="bh-ct-code" method="get" action="/loja/checkout">
          <input type="hidden" name="plano" value="${h(product.slug)}"><input type="hidden" name="regiao" value="${intl?"int":"br"}" data-co-reg><input type="hidden" name="passo" value="3">
          <label class="bh-visually-hidden" for="bh-co-code">C\u00f3digo de afiliado ou cupom</label>
          <div class="bh-ct-code-row"><input id="bh-co-code" name="codigo" value="${h(q.code||q.typed||"")}" maxlength="21" autocomplete="off" placeholder="C\u00f3digo de afiliado ou cupom"><button type="submit"${q.code?' class="is-ok" aria-label="C\u00f3digo aplicado"':""}>${q.code?svg("check",18):"Aplicar"}</button></div>
          ${q.error?`<small class="bh-ct-err" role="alert">${h(q.error)}</small>`:q.code?`<small class="bh-ct-ok">${svg("check",14)} ${q.cupom?"Cupom aplicado":"C\u00f3digo @"+h(q.code)+" aplicado"} \u00b7 ${q.discountPct}% OFF</small>`:""}
        </form>
        <div class="bh-dp-total"><span>Total</span><strong>${h(money(q.price))}</strong></div>
        <form id="bh-co-pay" method="post" action="${pixFirst||intl?"/loja/comprar":"/loja/carteira"}">
          ${csrf}<input type="hidden" name="slug" value="${h(product.slug)}"><input type="hidden" name="codigo" value="${h(q.code||"")}"><input type="hidden" name="origem" value="checkout"><input type="hidden" name="pagamento" value="pix">
          <button class="bh-co-pay" type="submit" data-co-submit data-wallet-label="Pagar ${h(money(q.price))}"${short>0?" data-wallet-off":""}${short>0&&!pixFirst&&!intl?" disabled":""}><span data-co-label>${intl?"Continue to Stripe":pixFirst?"Continuar no Mercado Pago":"Pagar "+h(money(q.price))}</span></button>
        </form>
        <p class="bh-co-legal bh-dp-legal">${svg("lock",16)}<span>Pagamento seguro. Ao pagar, voc\u00ea aceita os <a href="/otimizador/termos">Termos de uso e reembolso</a>. ${ctl?"Acesso liberado na hora ap\u00f3s o pagamento.":"1 PC por licen\u00e7a."}</span></p>
      </aside>
    </div>
    <ul class="bh-co-trust bh-dp-trust" role="list"><li><a href="${ctl?"/security":"/loja#destaque"}">${svg("back",14)} Voltar \u00e0 loja</a></li><li>${svg("lock",14)} Pagamento seguro</li><li>${svg("bolt",14)} Licen\u00e7a na hora</li><li>\u21a9 7 dias para desistir</li><li>\ud83d\udcac Suporte no Discord</li></ul>
  </div></main>`;
  return c.page({title:"Finalizar compra",body,styles:["checkout.css"],scripts:["ui/checkout.js"]});
}
// Quem \u00e9 de fora (dono, 2026-12-19: "identificar se o navegador \u00e9 gringo"). A escolha na tela vence; depois o pa\u00eds
// que a Cloudflare manda (CF-IPCountry); sem ele (local, ou XX/T1 = desconhecido/Tor), o 1\u00ba idioma do navegador.
function buyerRegion(chosen,country,acceptLang){
  if(chosen==="br"||chosen==="int")return chosen;
  const cc=String(country||"").trim().toUpperCase();
  if(/^[A-Z]{2}$/.test(cc)&&cc!=="XX"&&cc!=="T1")return cc==="BR"?"br":"int";
  const lang=String(acceptLang||"").trim().toLowerCase();
  if(!lang)return "br";
  return /^pt\b/.test(lang)?"br":"int";
}
/**
 * Pix do prêmio do campeonato (dono, 18 Dez 2026): o organizador põe dinheiro do bolso no caixa do prêmio.
 * Abre no navegador (o launcher manda /loja para fora). Só Pix; o valor entra no caixa quando o Mercado Pago aprova.
 */
function premioPixPage(session,{t,caixa,error="",ok=false}){
  const csrf=`<input type="hidden" name="csrf" value="${h(session.csrf)}">`;
  const cx=caixa;
  const sugestao=cx.falta?(cx.falta/100).toFixed(2).replace(".",","):"";
  const body=`<main class="bh-co" data-co><div class="bh-co-sky" aria-hidden="true"></div><div class="bh-co-wrap">
    <header class="bh-ct-top">
      <a class="bh-co-back" href="/hidra/controle?aba=pagamentos">Voltar ao painel</a>
      <span class="bh-ct-brand"><img src="${assetUrl("images/hidra-ac-dragao.webp")}" alt="" width="34" height="34"><span><small>Prêmio do campeonato</small><b>${h(t.title)}</b></span></span>
      <span class="bh-ct-safe">${svg("lock",14)} Pix seguro</span>
    </header>
    <h1 class="bh-visually-hidden">Colocar dinheiro no prêmio</h1>
    ${error?`<p class="bh-co-error" role="alert">${h(error)}</p>`:""}
    ${ok?`<p class="bh-co-error bh-co-okmsg" role="status">Pix registrado. Assim que for aprovado, o valor entra no caixa do prêmio.</p>`:""}
    <section class="bh-ct-box bh-ct-sum" aria-label="Caixa do prêmio">
      <h2 class="bh-ct-h bh-ct-h--plain">Caixa do prêmio</h2>
      <dl class="bh-ct-lines">
        <div><dt>Das inscrições</dt><dd>${h(money(cx.inscricoes))}</dd></div>
        <div><dt>Do seu bolso (Pix)</dt><dd>${h(money(cx.fundos))}</dd></div>
        <div><dt>Prêmios em dinheiro</dt><dd>${h(money(cx.totalPremios))}</dd></div>
        <div class="is-total"><dt>${cx.falta?"Falta":"No caixa"}</dt><dd>${h(money(cx.falta||cx.saldo))}</dd></div>
      </dl>
      <form method="post" action="/loja/premio/${Number(t.id)}">
        ${csrf}
        <label class="bh-ct-h bh-ct-h--plain" for="bh-pp-valor">Quanto colocar (R$)</label>
        <div class="bh-ct-code-row"><input id="bh-pp-valor" name="valor" inputmode="decimal" autocomplete="off" maxlength="10" placeholder="Ex.: 50,00" value="${h(sugestao)}" required></div>
        <button class="bh-co-pay" type="submit">${svg("pix",18)} Pagar com Pix</button>
      </form>
      <p class="bh-co-legal">De ${h(money(cx.pix.min))} a ${h(money(cx.pix.max))} por Pix. O valor vai direto para o caixa deste campeonato e paga os vencedores quando você liberar cada prêmio. Se o campeonato for apagado antes, ele volta para o seu saldo.</p>
    </section>
  </div></main>`;
  return c.page({title:"Prêmio do campeonato",body,styles:["checkout.css"]});
}

module.exports={isControle,checkoutPage,premioPixPage,ORDER,buyerRegion};
