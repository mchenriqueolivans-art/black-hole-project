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

  const body=`<section class="bh-bh-hero bh-redeem-hero"><div class="bh-bh" data-blackhole data-bh-mode="redeem" aria-hidden="true"></div>
    <div class="bh-wrap bh-bh-hero-inner" data-reveal="fade">
      <div class="bh-glass bh-otp" data-tone="glass">
        <div class="bh-otp-head"><span class="bh-otp-icon" aria-hidden="true"></span><span class="bh-eyebrow">Otimizador · Singularity</span></div>
        <h1 class="bh-otp-title">Verificar código</h1>
        <p class="bh-otp-sub">Digite o código que você recebeu após a compra.</p>
        <form class="bh-stack" id="bh-redeem" data-csrf="${h(session.csrf)}" method="post" action="/resgatar">
          <input type="hidden" name="csrf" value="${h(session.csrf)}">
          ${c.codeInput({name:"code",label:"Código do Otimizador",hint:"Formato VOID-XXXX-XXXX-XXXX",groups:[4,4,4]})}
          ${c.button({label:"Resgatar",variant:"gold",type:"submit",data:{"redeem-submit":"true"}})}</form>
      </div>
    </div></section>
  ${orders.length?`<section class="bh-section"><div class="bh-wrap">
    <div class="bh-stack" data-reveal><span class="bh-label">Seus códigos</span><h2>Meus resgates</h2></div>
    <div>${minhas}</div></div></section>`:""}`;
  return c.page({title:"Verificar código",body,modules:["motion/blackhole.js"],scripts:["ui/code-input.js","ui/redeem.js"]});
}

// Cartão de vitrine "Em breve" (itens de jogos e moedas gamer: ainda sem
// entrega definida, então mostram sem botão de compra).
function soonCard(ico,title,text){
  return `<article class="bh-shop-card"><div class="bh-shop-ico ${ico}" aria-hidden="true"></div>
    <h3>${h(title)}</h3><p>${h(text)}</p><span class="bh-shop-soon">Em breve</span></article>`;
}
// Produto cadastrado numa categoria "Em breve": mostra nome/descrição reais,
// mas sem comprar (entrega por site/Gmail ainda será decidida).
function productSoonCard(ico,p){
  const price=p.price_cents>0?` · ${h(money(p.price_cents))}`:"";
  return `<article class="bh-shop-card"><div class="bh-shop-ico ${ico}" aria-hidden="true"></div>
    <h3>${h(p.name)}</h3><p>${h(p.description||"Entrega por código.")}${price}</p><span class="bh-shop-soon">Em breve</span></article>`;
}

function shopPage(session){
  const products=licensing.products({activeOnly:true});
  const cat=p=>p.category||"otimizador";
  const otimizadores=products.filter(p=>cat(p)==="otimizador");
  const itens=products.filter(p=>cat(p)==="item");
  const moedas=products.filter(p=>cat(p)==="moeda");
  const primary=otimizadores[0]||null;

  // Ação de compra do destaque: forma real de pedido quando o pagamento está
  // ligado; senão "Compra em breve" (Mercado Pago segue desligado).
  const buyAction=primary
    ? (config.paymentsEnabled
        ? `<form method="post" action="/loja/comprar"><input type="hidden" name="csrf" value="${h(session.csrf)}"><input type="hidden" name="slug" value="${h(primary.slug)}"><button class="bh-shop-btn bh-shop-btn--main" type="submit">Comprar o Otimizador</button></form>`
        : `<button class="bh-shop-btn bh-shop-btn--main" type="button" disabled>Compra em breve</button>`)
    : "";
  const priceLine=primary&&primary.price_cents>0?`<p class="bh-shop-price">${h(money(primary.price_cents))}</p>`:"";
  const featureNote=primary
    ? (config.paymentsEnabled?"":`<p class="bh-shop-note">Pagamentos em homologação: a compra abre quando o Mercado Pago for ativado.</p>`)
    : `<p class="bh-shop-note">O Otimizador está em preparação — em breve disponível aqui.</p>`;

  // Itens e moedas: produtos cadastrados aparecem como vitrine; sem produto,
  // mostra a vitrine-modelo (visual, sem preço inventado).
  const itensCards=itens.length
    ? itens.map(p=>productSoonCard("ico-box",p)).join("")
    : soonCard("ico-skin","Skins e cosméticos","Visuais para os jogos dos nossos campeonatos.")
      +soonCard("ico-pass","Passes de batalha","Passe da temporada entregue por código.")
      +soonCard("ico-box","Pacotes e caixas","Combos de itens com preço fechado.");
  const moedasCards=moedas.length
    ? moedas.map(p=>productSoonCard("ico-coin",p)).join("")
    : soonCard("ico-coin","Moedas de jogo","Recarga de moedas dos jogos que você joga.")
      +soonCard("ico-gift","Gift cards","Créditos para as principais plataformas.")
      +soonCard("ico-star","Créditos BLACK HOLE","Saldo da casa para usar na loja e nos campeonatos.");

  const body=`<div class="bh-shop">
    <section class="bh-shop-hero">
      <div class="bh-shop-scene" aria-hidden="true">
        <video class="bh-shop-video" autoplay loop muted playsinline poster="/images/buraco-negro-roxo-poster.webp">
          <source src="/media/buraco-negro-roxo.webm" type="video/webm">
          <source src="/media/buraco-negro-roxo.mp4" type="video/mp4">
        </video>
        <div class="bh-shop-scrim"></div>
      </div>
      <div class="bh-shop-hero-inner">
        <div class="bh-shop-plate" data-reveal="fade">
          <span class="bh-shop-chip">BLACK HOLE Esports</span>
          <h1 class="bh-shop-word" data-text="LOJA">LOJA</h1>
          <p class="bh-shop-lead">Otimizador, itens de jogos e moedas gamer num só lugar. Entrega por código, direto na sua conta.</p>
          <nav class="bh-shop-tabs" aria-label="Categorias">
            <a class="bh-shop-tab is-active" href="#otimizador">Otimizador</a>
            <a class="bh-shop-tab" href="#itens">Itens de jogos</a>
            <a class="bh-shop-tab" href="#moedas">Moedas gamer</a>
            <a class="bh-shop-tab" href="#resgatar">Resgatar código</a>
          </nav>
        </div>
      </div>
    </section>

    <section class="bh-shop-section" id="otimizador">
      <div class="bh-shop-wrap">
        <article class="bh-shop-feature" data-reveal>
          <div class="bh-shop-feature-body">
            <span class="bh-shop-badge">Destaque principal</span>
            <h2 class="bh-shop-feature-title">Otimizador <span>BLACK HOLE</span></h2>
            <p class="bh-shop-text">Nosso aplicativo de otimização: mais FPS, menos travada e o PC pronto para o campeonato. Você compra, recebe um código único e ativa na sua conta.</p>
            <ul class="bh-shop-points">
              <li>Código gerado só após o pagamento confirmado</li>
              <li>Vinculado à sua conta do Discord</li>
              <li>Resgate em segundos em “Resgatar código”</li>
            </ul>
            ${priceLine}
            <div class="bh-shop-actions">
              ${buyAction}
              <a class="bh-shop-btn" href="/resgatar">Já tenho um código</a>
            </div>
            ${featureNote}
          </div>
          <div class="bh-shop-feature-art" aria-hidden="true">
            <div class="bh-shop-orb"></div>
            <div class="bh-shop-window">
              <div class="bh-shop-window-bar"><i></i><i></i><i></i></div>
              <div class="bh-shop-meter"><span>FPS</span><b class="m1"></b></div>
              <div class="bh-shop-meter"><span>Latência</span><b class="m2"></b></div>
              <div class="bh-shop-meter"><span>Memória</span><b class="m3"></b></div>
              <div class="bh-shop-window-foot">Singularity · otimizado</div>
            </div>
          </div>
        </article>
      </div>
    </section>

    <section class="bh-shop-section" id="itens">
      <div class="bh-shop-wrap">
        <header class="bh-shop-head" data-reveal><span class="bh-shop-chip">Categoria</span><h2>Itens de jogos</h2></header>
        <div class="bh-shop-grid" data-reveal-group>${itensCards}</div>
      </div>
    </section>

    <section class="bh-shop-section" id="moedas">
      <div class="bh-shop-wrap">
        <header class="bh-shop-head" data-reveal><span class="bh-shop-chip">Categoria</span><h2>Moedas gamer</h2></header>
        <div class="bh-shop-grid" data-reveal-group>${moedasCards}</div>
        <div class="bh-shop-redeem" id="resgatar" data-reveal>
          <div><h3>Já tem um código?</h3><p>Resgate agora e libere o produto na sua conta.</p></div>
          <a class="bh-shop-btn bh-shop-btn--main" href="/resgatar">Resgatar código</a>
        </div>
      </div>
    </section>
  </div>`;
  return c.page({title:"Loja",body,styles:["shop.css"]});
}
function redeemDone(session,productName){
  const body=`<section class="bh-section bh-profile-hero"><div class="bh-wrap">
    <div class="bh-redeem-success is-in" data-reveal>
      <svg class="bh-check" viewBox="0 0 52 52" aria-hidden="true"><circle class="bh-check-ring" cx="26" cy="26" r="24"></circle><path class="bh-check-mark" d="M14.5 27l7.5 7.5 16-16"></path></svg>
      <h1 class="bh-redeem-title">Código resgatado!</h1>
      <p class="bh-redeem-sub">${h(productName)} liberado para a sua conta.</p>
      <div class="bh-row bh-redeem-actions">
        ${c.button({label:"Abrir Otimizador",variant:"gold",disabled:true})}
        ${c.button({label:"Minha conta",variant:"ghost",href:"/minha-conta"})}</div>
      <p class="bh-muted">O app do Otimizador chega em breve — seu código já está vinculado à sua conta.</p>
    </div></div></section>`;
  return c.page({title:"Código resgatado",body});
}
module.exports={redeemPage,shopPage,redeemDone};
