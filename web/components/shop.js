"use strict";
/*
 * Loja do Otimizador + resgate de código (Plano Mestre, Fase 10).
 * /loja (produtos) e /resgatar (código, com a animação do vídeo R1).
 * O destaque é o P3ninha Otimizador, vendido no site do P3ninha (link externo com o
 * desconto da BLACK HOLE). A compra interna por Mercado Pago (/loja/comprar) continua
 * existindo no servidor, mas não aparece mais na vitrine.
 */
const c=require("./index");
const licensing=require("../../src/licensing");
const {html:h,money,fmtDate}=require("../../src/security");
const {config}=require("../../src/config");
const {assetUrl}=require("../../src/static-assets");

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

// Destaque da loja: P3ninha Otimizador. A compra é feita no site do P3ninha (link
// com o desconto da BLACK HOLE, decisão do dono em 19/11/2026); aqui é só vitrine.
const P3_CHECKOUT="https://p3ninha.com/checkout?escolher=1&ref=DESCONTO";
// Recursos citados pelo dono. Sem números de ganho: nada de promessa que não podemos medir.
const P3_FEATURES=[
  ["Otimizador","O principal: prepara o PC para o jogo com poucos cliques."],
  ["Mais FPS","Ajustes de sistema para o jogo rodar mais solto."],
  ["Microfone","Otimiza o áudio do mic para a call e para a live."],
  ["Drivers","Ajuda a manter os drivers do PC em ordem."],
  ["App de call","Chamada de voz com a equipe, dentro do próprio app."],
  ["Área de streamers","Um espaço pensado para quem cria conteúdo."]
];
const P3_TICKER=["P3ninha Otimizador","Desconto pela BLACK HOLE","Mais FPS","Microfone","Drivers","App de call","Área de streamers"];

// Vitrine de produtos físicos (coleção BLACK HOLE). Cada cartão usa o mockup INTEIRO
// do dono, como ele fez (web/images/loja/): nada de recortar peça nem de recriar por IA
// (ele testou e não gostou). Sem preço e sem compra por enquanto: tudo "Em breve".
const MERCH=[
  ["camisa-preta","Camisa Oficial Preta","vestuario","Jersey 2026 · frente e costas com o seu nick"],
  ["camisa-branca","Camisa Oficial Branca","vestuario","Jersey 2026 · frente e costas com o seu nick"],
  ["jaquetas","Jaqueta Oficial","vestuario","Preta e branca"],
  ["fem-jaqueta","Jaqueta Feminina","feminino","Linha feminina"],
  ["fem-camisa-preta","Camisa Feminina Preta","feminino","Linha feminina"],
  ["fem-camisa-branca","Camisa Feminina Branca","feminino","Linha feminina"],
  ["fem-legging","Legging","feminino","Linha feminina"],
  ["fem-shorts","Shorts","feminino","Linha feminina"],
  ["fem-saia","Saia","feminino","Linha feminina"],
  ["fem-tenis","Tênis","feminino","Linha feminina"],
  ["fem-meias","Meias","feminino","Linha feminina"],
  ["garrafas","Garrafa Térmica","acessorios","Hydration Line 2026 · preta e branca"],
  ["mochilas","Mochila","acessorios","Preta e branca"],
  ["joias","Anel e Colar","acessorios","Joalheria BLACK HOLE"],
  ["kit-caixa","Kit na Caixa","kits","Camisa oficial na caixa de colecionador"]
];
const MERCH_CATS=[["tudo","Tudo"],["vestuario","Vestuário"],["feminino","Feminino"],["acessorios","Acessórios"],["kits","Kits"]];
// O primeiro campo é a foto do produto. Para mais de um ângulo, use uma lista:
// [["kit-branco","kit-branco-costas"],"Kit Branco","feminino","…"]. Com duas ou mais
// fotos o cartão ganha as setas de esquerda/direita e os pontinhos (ui/loja.js).
// Quinto campo opcional: "retrato" para foto em pé (modelo de corpo inteiro, 2:3).
function merchCard([shots,name,cat,line,shape]){
  const list=Array.isArray(shots)?shots:[shots],many=list.length>1;
  const photos=list.map((slug,i)=>`<img src="${assetUrl("images/loja/"+slug+".webp")}" alt="${h(name)}${many?` — foto ${i+1} de ${list.length}`:""}" width="${shape==="retrato"?1024:1000}" height="${shape==="retrato"?1536:1000}" loading="lazy" data-shop-shot${i?" hidden":""}>`).join("");
  const nav=many?`<button type="button" class="bh-shop-arrow is-prev" data-shop-step="-1" aria-label="Foto anterior de ${h(name)}">‹</button>
      <button type="button" class="bh-shop-arrow is-next" data-shop-step="1" aria-label="Próxima foto de ${h(name)}">›</button>
      <span class="bh-shop-dots" aria-hidden="true">${list.map((_,i)=>`<i${i?"":' class="is-on"'}></i>`).join("")}</span>`:"";
  return `<li class="bh-shop-prod" data-shop-cat="${cat}"><div class="bh-shop-prod-img"${many?" data-shop-gallery":""}${shape==="retrato"?' data-shop-shape="retrato"':""}>${photos}${nav}</div>
    <div class="bh-shop-prod-info"><h3>${h(name)}</h3><p>${h(line)}</p><span class="bh-shop-soon">Em breve</span></div></li>`;
}

function shopPage(session,{affiliateSent=false}={}){
  const products=licensing.products({activeOnly:true});
  const cat=p=>p.category||"otimizador";
  const itens=products.filter(p=>cat(p)==="item");
  const moedas=products.filter(p=>cat(p)==="moeda");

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
  const ticker=P3_TICKER.map(t=>`<span>${h(t)}</span>`).join("");
  const logo=assetUrl("images/p3ninha-logo.webp");

  const field=(name,label,attrs,hint="")=>`<label class="bh-shop-field"><span>${h(label)}</span><input class="bh-shop-input" name="${name}" required ${attrs}>${hint?`<small>${h(hint)}</small>`:""}</label>`;
  const affiliate=`<dialog class="bh-modal bh-shop-dialog" id="shop-afiliado" data-lenis-prevent aria-labelledby="shop-afiliado-title">
    <div class="bh-shop-dialog-in">
      <button type="button" class="bh-shop-x" data-bh-close aria-label="Fechar">×</button>
      <img class="bh-shop-dialog-logo" src="${logo}" alt="Logo do P3ninha" width="640" height="640">
      <h2 id="shop-afiliado-title">Seja afiliado do P3ninha</h2>
      <p class="bh-shop-dialog-lead">Divulga o app e quer ganhar com isso? Deixe os seus contatos: a equipe recebe o pedido e fala com você.</p>
      <form class="bh-shop-form" method="post" action="/loja/afiliado" data-affiliate-form>
        <input type="hidden" name="csrf" value="${h(session.csrf)}">
        ${field("name","Nome",'minlength="2" maxlength="60" autocomplete="name"')}
        ${field("social","Rede social principal",'minlength="3" maxlength="100" placeholder="@seuperfil ou link"')}
        ${field("whatsapp","WhatsApp para contato",'type="tel" inputmode="tel" maxlength="20" placeholder="(11) 91234-5678" autocomplete="tel"',"Com DDD.")}
        ${field("email","Gmail / e-mail",'type="email" maxlength="120" placeholder="voce@gmail.com" autocomplete="email"')}
        <label class="bh-shop-check"><input type="checkbox" name="consent" value="1" required><span>Concordo em enviar estes dados para a equipe da BLACK HOLE e do P3ninha entrar em contato.</span></label>
        <p class="bh-shop-form-msg" data-affiliate-msg role="alert" hidden></p>
        <button class="bh-shop-btn bh-shop-btn--main" type="submit">Enviar pedido</button>
      </form>
      <div class="bh-shop-sent" data-affiliate-done hidden role="status">
        <svg class="bh-shop-sent-seal" viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="50"></circle><path d="M38 62 L54 78 L84 44"></path></svg>
        <strong>Pedido enviado</strong>
        <p>A equipe recebeu os seus dados e vai entrar em contato.</p>
        <button class="bh-shop-btn" type="button" data-bh-close>Fechar</button>
      </div>
    </div>
  </dialog>`;

  const body=`<div class="bh-shop">
    ${affiliateSent?'<p class="bh-shop-flash" role="status">Pedido de afiliado enviado. A equipe vai entrar em contato.</p>':""}
    <div class="bh-shop-ticker" aria-hidden="true"><div class="bh-shop-ticker-track">${ticker}${ticker}${ticker}${ticker}</div></div>

    <section class="bh-shop-hero" id="otimizador">
      <div class="bh-shop-wrap bh-shop-hero-grid">
        <div class="bh-shop-copy">
          <span class="bh-shop-chip">Destaque principal</span>
          <h1 class="bh-shop-title">P3ninha <span>Otimizador</span></h1>
          <p class="bh-shop-lead">O app que deixa o seu PC pronto para o campeonato: otimizador, mais FPS, microfone, drivers, call e área de streamers num lugar só.</p>
          <div class="bh-shop-actions">
            <a class="bh-shop-btn bh-shop-btn--main" href="${P3_CHECKOUT}" target="_blank" rel="noopener">Garantir com desconto <i aria-hidden="true">↗</i></a>
            <button class="bh-shop-btn" type="button" data-bh-open="shop-afiliado">Quero ser afiliado</button>
          </div>
          <p class="bh-shop-note">A compra é finalizada no site do P3ninha, que abre em outra aba já com o desconto da BLACK HOLE.</p>
        </div>

        <div class="bh-shop-stage" aria-hidden="true">
          <div class="bh-shop-halo"></div>
          <img class="bh-shop-logo" src="${logo}" alt="" width="640" height="640">
          <div class="bh-shop-window">
            <div class="bh-shop-window-bar"><img src="${logo}" alt="" width="64" height="64"><b>P3ninha</b><span><i></i><i></i><i></i></span></div>
            <div class="bh-shop-window-body">
              <div class="bh-shop-gauge"><i></i><b>FPS</b></div>
              <div class="bh-shop-meters">
                <div class="bh-shop-meter"><span>Sistema</span><b class="m1"></b></div>
                <div class="bh-shop-meter"><span>Microfone</span><b class="m2"></b></div>
                <div class="bh-shop-meter"><span>Drivers</span><b class="m3"></b></div>
                <div class="bh-shop-meter"><span>Rede</span><b class="m4"></b></div>
              </div>
            </div>
            <div class="bh-shop-window-foot"><span class="bh-shop-run">Otimizar</span><span class="bh-shop-state"><i></i>PC pronto para jogar</span></div>
          </div>
        </div>
      </div>
    </section>

    <section class="bh-shop-section">
      <div class="bh-shop-wrap">
        <ul class="bh-shop-feats">${P3_FEATURES.map(([t,d])=>`<li><strong>${h(t)}</strong><span>${h(d)}</span></li>`).join("")}</ul>
        <p class="bh-shop-more">E muito mais dentro do app.</p>
      </div>
    </section>

    <section class="bh-shop-section" id="loja">
      <div class="bh-shop-wrap">
        <header class="bh-shop-head"><h2>Loja</h2>
          <div class="bh-shop-tabs" role="group" aria-label="Filtrar produtos">${MERCH_CATS.map(([value,label],i)=>`<button type="button" data-shop-filter="${value}" aria-pressed="${i===0?"true":"false"}">${h(label)}</button>`).join("")}</div></header>
        <ul class="bh-shop-prods" data-shop-grid>${MERCH.map(merchCard).join("")}</ul>
        <p class="bh-shop-prods-note">Coleção em preparação: preços e venda serão anunciados aqui.</p>

        <header class="bh-shop-head bh-shop-head--sub"><h2>Digital</h2>
          <nav class="bh-shop-tabs" aria-label="Categorias digitais"><a href="#itens">Itens de jogos</a><a href="#moedas">Moedas gamer</a><a href="#resgatar">Resgatar código</a></nav></header>
        <h3 class="bh-shop-sub" id="itens">Itens de jogos</h3>
        <div class="bh-shop-grid">${itensCards}</div>
        <h3 class="bh-shop-sub" id="moedas">Moedas gamer</h3>
        <div class="bh-shop-grid">${moedasCards}</div>
        <div class="bh-shop-redeem" id="resgatar">
          <div><h3>Já tem um código?</h3><p>Resgate agora e libere o produto na sua conta.</p></div>
          <a class="bh-shop-btn bh-shop-btn--main" href="/resgatar">Resgatar código</a>
        </div>
      </div>
    </section>
    ${affiliate}
  </div>`;
  return c.page({title:"Loja",body,styles:["shop.css"],scripts:["ui/afiliado.js","ui/cursor-fogo.js","ui/loja.js"]});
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
module.exports={redeemPage,shopPage,redeemDone,merchCard};
