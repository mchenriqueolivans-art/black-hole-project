"use strict";
/*
 * Loja do Otimizador + resgate de código (Plano Mestre, Fase 10).
 * /loja (produtos) e /resgatar (código, com a animação do vídeo R1).
 * Compra de verdade depende do Mercado Pago (Fase 11); por ora a loja mostra
 * os produtos e avisa que a compra está em homologação.
 */
const c=require("./index");
const licensing=require("../../src/licensing");
const {html:h,money,fmtDate}=require("../../src/security");
const {config}=require("../../src/config");

function redeemPage(session){
  const orders=licensing.myOrders(session.userId).filter(o=>o.code_status);
  const minhas=orders.length?`<div class="bh-stack">${orders.map(o=>`<div class="bh-card">
    <div class="bh-row"><h4>${h(o.product_name)}</h4>${c.status(o.code_status==="active"?"open":"closed")}</div>
    <p class="bh-card-meta"><span>Pedido #${o.id}</span><span>${h({active:"Código ativo (resgate pendente)",used:"Resgatado",revoked:"Revogado"}[o.code_status]||o.code_status)}</span></p></div>`).join("")}</div>`:"";

  const body=`<section class="bh-bh-hero bh-redeem-hero"><div class="bh-bh" data-blackhole aria-hidden="true"></div>
    <div class="bh-wrap bh-bh-hero-inner" data-reveal="fade">
      <span class="bh-eyebrow">Otimizador · resgate</span>
      <h1>Resgatar código</h1>
      <p class="bh-lead">Digite o código que você recebeu após a compra. A validação é feita com segurança no servidor.</p>
      ${c.glassCard(`<form class="bh-stack" id="bh-redeem" data-csrf="${h(session.csrf)}" method="post" action="/resgatar">
        <input type="hidden" name="csrf" value="${h(session.csrf)}">
        ${c.codeInput({name:"code",label:"Código do Otimizador",hint:"Formato VOID-XXXX-XXXX-XXXX",groups:[4,4,4]})}
        ${c.button({label:"Resgatar",variant:"gold",type:"submit",data:{"redeem-submit":"true"}})}</form>`)}
    </div></section>
  ${orders.length?`<section class="bh-section"><div class="bh-wrap">
    <div class="bh-stack" data-reveal><span class="bh-label">Seus códigos</span><h2>Meus resgates</h2></div>
    <div>${minhas}</div></div></section>`:""}`;
  return c.page({title:"Resgatar código",body,modules:["motion/blackhole.js"],scripts:["ui/code-input.js","ui/redeem.js"]});
}

function shopPage(session){
  const products=licensing.products({activeOnly:true});
  const cards=products.length?`<div class="bh-grid" data-reveal-group>${products.map(p=>c.glassCard(
    `<div class="bh-stack"><span class="bh-label">Otimizador</span><h3>${h(p.name)}</h3>
     ${p.description?`<p class="bh-muted">${h(p.description)}</p>`:""}
     <p class="bh-lead">${h(money(p.price_cents))}</p>
     ${config.paymentsEnabled
        ?`<form method="post" action="/loja/comprar"><input type="hidden" name="csrf" value="${h(session.csrf)}"><input type="hidden" name="slug" value="${h(p.slug)}">${c.button({label:"Comprar",variant:"gold",type:"submit"})}</form>`
        :c.button({label:"Compra em breve",disabled:true})}</div>`,{tone:"solid"})).join("")}</div>`
    : c.emptyState({title:"Loja em preparação",text:"Em breve o Otimizador estará à venda aqui."});

  const body=`<section class="bh-section bh-profile-hero"><div class="bh-wrap">
    <div class="bh-stack" data-reveal><span class="bh-label">Loja</span><h1>Otimizador BLACK HOLE</h1>
      <p class="bh-lead">Compre o Otimizador e receba um código único. O código é gerado só após o pagamento confirmado.</p>
      ${config.paymentsEnabled?"":'<p class="bh-muted">Pagamentos em homologação: a compra abre quando o Mercado Pago for ativado.</p>'}
    </div></div></section>
  <section class="bh-section"><div class="bh-wrap">
    <div class="bh-stack" data-reveal><span class="bh-label">Produtos</span><h2>À venda</h2></div>
    <div>${cards}</div>
    <div class="bh-stack"><a class="bh-btn" data-variant="ghost" href="/resgatar">Já tenho um código — resgatar</a></div>
  </div></section>`;
  return c.page({title:"Loja",body});
}
function redeemDone(session,productName){
  const body=`<section class="bh-section bh-profile-hero"><div class="bh-wrap">
    <div class="bh-stack" data-reveal><span class="bh-label">Resgate concluído</span>
      <h1>Código válido!</h1>
      <p class="bh-lead">${h(productName)} liberado para a sua conta. Aproveite!</p>
      <div class="bh-row">${c.button({label:"Minha conta",variant:"gold",href:"/minha-conta"})}${c.button({label:"Resgatar outro",variant:"ghost",href:"/resgatar"})}</div>
    </div></div></section>`;
  return c.page({title:"Código resgatado",body});
}
module.exports={redeemPage,shopPage,redeemDone};
