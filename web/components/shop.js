"use strict";
/*
 * Loja do Otimizador + resgate de código (Plano Mestre, Fase 10).
 * /loja (produtos) e /resgatar (código, com a animação do vídeo R1).
 * O destaque é o Hermes Optimizer, o otimizador da própria BLACK HOLE (2026-12-03; antes
 * eram o P3ninha e a NoPing, que saíram da loja). A compra interna por Mercado Pago (/loja/comprar) continua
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
    <h3>${h(p.name)}</h3><p>${h(p.description||"Entrega direto na sua conta.")}${price}</p><span class="bh-shop-soon">Em breve</span></article>`;
}

// Destaque da loja: Hermes Optimizer, o otimizador da própria BLACK HOLE (dono, 2026-12-03:
// "coloque meu otimizador, use sua logo"). NoPing e P3ninha saíram da loja no mesmo pedido.
// Sem números de ganho inventados: só o que o app faz de verdade.
const HERMES_FEATURES=[
  ["Preparar e Otimizar","Ajustes do Windows em sequência guiada, um botão por vez."],
  ["Modo de Jogo","Fecha o que pesa e nunca mexe no jogo, no navegador nem na call."],
  ["Desempenho honesto","Mede o PC antes e depois, sem número inventado."],
  ["Diagnóstico do PC","Relatório em PDF com o que dá para melhorar na sua máquina."],
  ["Tudo reversível","O Desfazer volta cada ajuste para como estava."],
  ["Licença no Discord","Entra com a conta do Discord e ativa no seu PC."]
];
const HERMES_TICKER=["Hermes Optimizer","Feito pela BLACK HOLE","Mais FPS","Modo de Jogo","Diagnóstico do PC","Tudo reversível","Licença no Discord"];

// Palco: um raio roxo elétrico flutua atrás (dono, 2026-12-03: no lugar da logo completa) e a janela de vidro do app mostra os três passos
// acendendo em sequência (Preparar → Otimizar → Modo de Jogo).
function hermesStage(){
  const icon=assetUrl("images/hermes-icone.webp");
  const step=(n,t,d)=>`<li class="bh-hm-step s${n}"><i>${n}</i><span><b>${t}</b><small>${d}</small></span><em></em></li>`;
  return `<div class="bh-shop-stage bh-shop-stage--hm" aria-hidden="true">
    <div class="bh-shop-halo"></div>
    <div class="bh-hm-orbit"><i></i><i></i><i></i></div>
    <svg class="bh-hm-bolt" viewBox="0 0 120 170" width="120" height="170">
      <defs><linearGradient id="bhHmBoltFill" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f5f0ff"/><stop offset=".4" stop-color="#c4b5fd"/><stop offset="1" stop-color="#6d28d9"/></linearGradient></defs>
      <path class="bh-hm-bolt-glow" d="M78 4 L22 92 H58 L40 166 L100 70 H64 L86 4 Z"/>
      <path class="bh-hm-bolt-body" d="M78 4 L22 92 H58 L40 166 L100 70 H64 L86 4 Z" fill="url(#bhHmBoltFill)"/>
      <path class="bh-hm-bolt-edge" d="M78 4 L22 92 H58 L40 166 L100 70 H64 L86 4 Z"/>
      <path class="bh-hm-bolt-arc a1" d="M30 40 l-14 8 l10 4 l-16 10"/><path class="bh-hm-bolt-arc a2" d="M96 110 l14 -6 l-8 -6 l16 -8"/><path class="bh-hm-bolt-arc a3" d="M20 120 l-10 10 l10 2 l-12 12"/>
    </svg>
    <div class="bh-shop-window bh-shop-window--hm">
      <div class="bh-shop-window-bar"><img src="${icon}" alt="" width="96" height="96"><b>Hermes Optimizer</b><span><i></i><i></i><i></i></span></div>
      <div class="bh-hm-body">
        <ol class="bh-hm-steps">${step(1,"Preparar","Limpa e organiza o Windows")}${step(2,"Otimizar","Ajustes de desempenho")}${step(3,"Modo de Jogo","Foco total no seu jogo")}</ol>
        <div class="bh-hm-perf"><span>Desempenho</span><b><i></i></b><small>antes e depois, medido</small></div>
      </div>
      <div class="bh-shop-window-foot"><span class="bh-shop-run">Otimizar</span><span class="bh-shop-state"><i></i>PC pronto para jogar</span></div>
    </div>
  </div>`;
}

const PARTNERS=[
  {id:"hermes",name:"Hermes Optimizer",titleA:"Hermes",titleB:"Optimizer",
    lead:"O otimizador da BLACK HOLE: prepara o Windows, otimiza o PC e liga o Modo de Jogo em três passos, com tudo reversível.",
    ticker:HERMES_TICKER,features:HERMES_FEATURES,stage:hermesStage}
];
// Botão do destaque: com a venda ligada leva aos planos; desligada, diz que vem aí.
const hermesCta=()=>HERMES_VISIBLE
  ?{html:`<a class="bh-shop-btn bh-shop-btn--main" href="#hermes">Ver planos <i aria-hidden="true">↓</i></a>`,note:"Escolha o plano logo abaixo. A licença fica na sua conta do Discord."}
  :{html:`<span class="bh-shop-btn bh-shop-btn--main bh-shop-btn--soon" role="status">Lançamento em breve</span><a class="bh-shop-btn" href="#loja">Ver a loja</a>`,note:"A venda abre aqui na loja. O aviso sai no nosso Discord quando liberar."};

const tickerTrack=p=>{const t=p.ticker.map(x=>`<span>${h(x)}</span>`).join("");return t+t+t+t;};

/** Carrossel de parceiros em destaque (passa sozinho; ui/loja-promo.js). */
function promo(){
  const slide=(p,i)=>`<article class="bh-shop-slide${i===0?" is-on":""}" data-shop-slide role="group" aria-roledescription="anúncio" aria-label="${h(p.name)} — parceiro ${i+1} de ${PARTNERS.length}"${i===0?"":" hidden"}>
    <div class="bh-shop-ticker" aria-hidden="true"><div class="bh-shop-ticker-track">${tickerTrack(p)}</div></div>
    <section class="bh-shop-hero"${i===0?' id="otimizador"':""}>
      <div class="bh-shop-wrap bh-shop-hero-grid">
        <div class="bh-shop-copy">
          <span class="bh-shop-chip">Feito pela BLACK HOLE</span>
          <h1 class="bh-shop-title">${h(p.titleA)} <span>${h(p.titleB)}</span></h1>
          <p class="bh-shop-lead">${h(p.lead)}</p>
          <div class="bh-shop-actions">${hermesCta().html}</div>
          <p class="bh-shop-note">${h(hermesCta().note)}</p>
        </div>
        ${p.stage()}
      </div>
      <div class="bh-shop-wrap"><ul class="bh-shop-feats">${p.features.map(([t,d])=>`<li><strong>${h(t)}</strong><span>${h(d)}</span></li>`).join("")}</ul></div>
    </section>
  </article>`;
  const dots=PARTNERS.map((p,i)=>`<button type="button" class="bh-shop-dot${i===0?" is-on":""}" data-shop-dot="${i}" aria-current="${i===0?"true":"false"}"><span>${h(p.name)}</span></button>`).join("");
  if(PARTNERS.length===1)return `<div class="bh-shop-promo bh-shop-promo--one">${slide(PARTNERS[0],0)}</div>`;
  return `<div class="bh-shop-promo" data-shop-promo aria-roledescription="carrossel" aria-label="Parceiros em destaque">
    <div class="bh-shop-slides" data-shop-slides>${PARTNERS.map(slide).join("")}</div>
    <div class="bh-shop-promo-nav">
      <button type="button" class="bh-shop-promo-arrow" data-shop-prev aria-label="Parceiro anterior">‹</button>
      <div class="bh-shop-dots-row">${dots}</div>
      <button type="button" class="bh-shop-promo-arrow" data-shop-next aria-label="Próximo parceiro">›</button>
    </div>
  </div>`;
}

// Vitrine de produtos físicos (coleção BLACK HOLE). Cada cartão usa o mockup INTEIRO
// do dono, como ele fez (web/images/loja/): nada de recortar peça nem de recriar por IA
// (ele testou e não gostou). Sem preço e sem compra por enquanto: tudo "Em breve".
const MERCH=[
  [["kit-masc-preto-1","kit-masc-preto-2"],"Kit Masculino Preto","masculino","Camisa, shorts, meias e tênis","retrato"],
  ["kit-masc-branco-1","Kit Masculino Branco","masculino","Camisa, calça, meias e tênis","retrato"],
  [["kit-casaco-masc-1","kit-casaco-masc-2"],"Kit Casaco Masculino","masculino","Casaco branco ou preto, calça e tênis","retrato"],
  [["kit-casaco-fem-1","kit-casaco-fem-2","kit-casaco-fem-4","kit-casaco-fem-3"],"Kit Casaco Feminino","feminino","Casaco branco ou preto e calça","retrato"],
  ["kit-fem-branco-1","Kit Feminino Branco","feminino","Camisa, saia, meias e tênis","retrato"],
  ["garrafa-1","Garrafa Térmica","acessorios","Preta ou branca","retrato"],
  ["mochila-1","Mochila","acessorios","Preta ou branca","retrato"]
];
const MERCH_CATS=[["tudo","Tudo"],["aplicativos","Aplicativos"],["masculino","Masculino"],["vestuario","Vestuário"],["feminino","Feminino"],["acessorios","Acessórios"],["kits","Kits"]];
// O primeiro campo é a foto do produto. Para mais de um ângulo, use uma lista:
// [["kit-branco","kit-branco-costas"],"Kit Branco","feminino","…"]. Com duas ou mais
// fotos o cartão ganha as setas de esquerda/direita e os pontinhos (ui/loja.js).
// Quinto campo opcional: "retrato" para foto em pé (foto de modelo, 3:4).
// Cartão de aplicativo (dono, 2026-12-03): um painel de vidro só, com o texto à esquerda e a
// janela animada do app à direita — sem quadro vazio em volta nem texto solto embaixo.
function appWindow({icon,iw,ih,name,steps,meter,meterNote,run,state}){
  const step=([t,d],i)=>`<li class="bh-hm-step s${i+1}"><i>${i+1}</i><span><b>${t}</b><small>${d}</small></span><em></em></li>`;
  return `<div class="bh-shop-window bh-shop-window--hm bh-shop-window--card">
      <div class="bh-shop-window-bar"><img src="${assetUrl(icon)}" alt="" width="${iw}" height="${ih}"><b>${name}</b><span><i></i><i></i><i></i></span></div>
      <div class="bh-hm-body">
        <ol class="bh-hm-steps">${steps.map(step).join("")}</ol>
        <div class="bh-hm-perf"><span>${meter}</span><b><i></i></b><small>${meterNote}</small></div>
      </div>
      <div class="bh-shop-window-foot"><span class="bh-shop-run">${run}</span><span class="bh-shop-state"><i></i>${state}</span></div>
    </div>`;
}
function appTile({variant,logo,kicker,name,desc,chips,tag,win}){
  return `<li class="bh-shop-prod bh-shop-prod--app bh-shop-app--${variant}" data-shop-cat="aplicativos"><article class="bh-shop-app">
    <span class="bh-shop-app-glow" aria-hidden="true"></span>
    <div class="bh-shop-app-copy">
      <div class="bh-shop-app-id"><img src="${assetUrl(logo.src)}" alt="" width="${logo.w}" height="${logo.h}" loading="lazy" decoding="async"><span class="bh-shop-app-kicker">${h(kicker)}</span></div>
      <h3>${h(name)}</h3>
      <p>${h(desc)}</p>
      <ul class="bh-shop-app-chips">${chips.map(c=>`<li>${h(c)}</li>`).join("")}</ul>
      ${tag}
    </div>
    <div class="bh-shop-app-art" aria-hidden="true">${appWindow(win)}</div>
  </article></li>`;
}
function hermesWindow(){
  return appWindow({icon:"images/hermes-icone.webp",iw:96,ih:96,name:"Hermes Optimizer",
    steps:[["Preparar","Limpa e organiza o Windows"],["Otimizar","Ajustes de desempenho"],["Modo de Jogo","Foco total no seu jogo"]],
    meter:"Desempenho",meterNote:"antes e depois, medido",run:"Otimizar",state:"PC pronto para jogar"});
}
function appCard(){
  const tag=HERMES_VISIBLE?`<a class="bh-shop-soon bh-shop-soon--go" href="#hermes">Ver planos</a>`:`<span class="bh-shop-soon">Em breve</span>`;
  return appTile({variant:"hermes",logo:{src:"images/hermes-icone.webp",w:96,h:96},kicker:"Otimizador de PC",name:"Hermes Optimizer",
    desc:"Deixa o Windows pronto para o jogo em três passos, com tudo reversível no Desfazer.",
    chips:["Modo de Jogo","Desempenho medido","Diagnóstico em PDF"],tag,
    win:{icon:"images/hermes-icone.webp",iw:96,ih:96,name:"Hermes Optimizer",
      steps:[["Preparar","Limpa e organiza o Windows"],["Otimizar","Ajustes de desempenho"],["Modo de Jogo","Foco total no seu jogo"]],
      meter:"Desempenho",meterNote:"antes e depois, medido",run:"Otimizar",state:"PC pronto para jogar"}});
}
// Hidra AC ao lado do Hermes: download continua só pelo cargo (Discord), por isso sem botão aqui.
function hidraCard(){
  return appTile({variant:"hidra",logo:{src:"images/hidra-logo-roxa.webp",w:390,h:360},kicker:"Anti-cheat",name:"Hidra AC",
    desc:"O anti-cheat dos nossos campeonatos: a organização vê a tela ao vivo e o PC é verificado durante a partida.",
    chips:["Tela ao vivo","Verificação do PC","Fila de revisão"],tag:`<span class="bh-shop-soon">Nos campeonatos</span>`,
    win:{icon:"images/hidra-logo-roxa.webp",iw:390,ih:360,name:"Hidra AC",
      steps:[["Conectar o PC","Código da partida no app"],["Tela ao vivo","A organização acompanha"],["Verificação","Arquivos e programas suspeitos"]],
      meter:"Varredura",meterNote:"em tempo real durante o jogo",run:"Proteger",state:"Partida protegida"}});
}

function merchCard([shots,name,cat,line,shape]){
  const list=Array.isArray(shots)?shots:[shots],many=list.length>1;
  const photos=list.map((slug,i)=>`<img src="${assetUrl("images/loja/"+slug+".webp")}" alt="${h(name)}${many?` — foto ${i+1} de ${list.length}`:""}" width="${shape==="retrato"?768:1000}" height="${shape==="retrato"?1024:1000}" loading="lazy" decoding="async" data-shop-shot${i?" hidden":""}>`).join("");
  const nav=many?`<button type="button" class="bh-shop-arrow is-prev" data-shop-step="-1" aria-label="Foto anterior de ${h(name)}">‹</button>
      <button type="button" class="bh-shop-arrow is-next" data-shop-step="1" aria-label="Próxima foto de ${h(name)}">›</button>
      <span class="bh-shop-dots" aria-hidden="true">${list.map((_,i)=>`<i${i?"":' class="is-on"'}></i>`).join("")}</span>`:"";
  return `<li class="bh-shop-prod" data-shop-cat="${cat}"><div class="bh-shop-prod-img"${many?" data-shop-gallery":""}${shape==="retrato"?' data-shop-shape="retrato"':""}>${photos}${nav}</div>
    <div class="bh-shop-prod-info"><h3>${h(name)}</h3><p>${h(line)}</p><span class="bh-shop-soon">Em breve</span></div></li>`;
}

// Planos do Hermes Optimizer (migração 35). O app abre /loja?produto=hermes-…&pagamento=pix|cartao.
// Meses de cada plano para o "por mês" e a economia contra o plano de 30 dias (mesma conta do app).
const HERMES_MONTHS={"hermes-15-dias":.5,"hermes-30-dias":1,"hermes-3-meses":3,"hermes-6-meses":6,"hermes-1-ano":12};
const HERMES_SLUGS=Object.keys(HERMES_MONTHS);
const isHermes=slug=>Object.prototype.hasOwnProperty.call(HERMES_MONTHS,slug);
// 2026-12-03 (dono): Hermes oculto no site por enquanto. Os produtos continuam cadastrados;
// para mostrar de novo, troque para true (a compra também só abre com isto ligado).
const HERMES_VISIBLE=false;

function hermesSection(session,products,{produto="",pagamento="",visible=HERMES_VISIBLE}={}){
  if(!visible)return "";
  const plans=HERMES_SLUGS.map(slug=>products.find(p=>p.slug===slug)).filter(Boolean);
  if(!plans.length)return "";
  const chosen=isHermes(produto)&&plans.some(p=>p.slug===produto)?produto:(plans.find(p=>p.slug==="hermes-1-ano")||plans[0]).slug;
  const method=pagamento==="cartao"?"cartao":"pix";
  const base=plans.find(p=>p.slug==="hermes-30-dias");
  const label=p=>String(p.name).replace(/^Hermes Optimizer\s*·\s*/,"");
  const tile=p=>{
    const months=HERMES_MONTHS[p.slug];
    const perMonth=Math.round(p.price_cents/months);
    const save=base&&months>1?Math.round((1-perMonth/base.price_cents)*100):0;
    return `<label class="bh-hp-plan${p.slug==="hermes-1-ano"?" is-best":""}">
      <input type="radio" name="slug" value="${h(p.slug)}"${p.slug===chosen?" checked":""}>
      ${p.slug==="hermes-1-ano"?'<span class="bh-hp-best">Melhor valor</span>':""}
      <span class="bh-hp-name">${h(label(p))}</span>
      <strong class="bh-hp-price">${h(money(p.price_cents))}</strong>
      <span class="bh-hp-month">${months<1?"acesso por 15 dias":`${h(money(perMonth))}/mês`}</span>
      ${save>0?`<span class="bh-hp-save">Economize ${save}%</span>`:""}
    </label>`;
  };
  const payOn=config.paymentsEnabled;
  const next="/entrar?next="+encodeURIComponent(`/loja?produto=${chosen}&pagamento=${method}#hermes`);
  const action=!session
    ? `<a class="bh-shop-btn bh-shop-btn--main bh-hp-go" href="${h(next)}">Entrar com Discord para assinar</a>`
    : payOn
      ? `<button class="bh-shop-btn bh-shop-btn--main bh-hp-go" type="submit">Ir para o pagamento</button>`
      : `<button class="bh-shop-btn bh-shop-btn--main bh-hp-go" type="button" disabled>Pagamento em breve</button>`;
  const note=!session?"A assinatura fica na sua conta do Discord. Depois de entrar, você volta para cá com o plano escolhido."
    : payOn?`Você vai para o Mercado Pago. Lá, escolha ${method==="pix"?"Pix (aprova na hora)":"cartão de crédito"} na tela de pagamento.`
      :"O pagamento pelo site abre quando o Mercado Pago for ativado. Nenhuma cobrança é feita agora.";
  return `<section class="bh-shop-section bh-hp" id="hermes">
    <div class="bh-shop-wrap">
      <header class="bh-shop-head"><h2>Hermes Optimizer</h2><span class="bh-hp-tag">Assinatura</span></header>
      <form class="bh-hp-form" method="post" action="/loja/comprar">
        ${session?`<input type="hidden" name="csrf" value="${h(session.csrf)}">`:""}
        <div class="bh-hp-plans" role="radiogroup" aria-label="Plano do Hermes Optimizer">${plans.map(tile).join("")}</div>
        <div class="bh-hp-foot">
          <div class="bh-hp-methods" role="radiogroup" aria-label="Forma de pagamento">
            <label class="bh-hp-method"><input type="radio" name="pagamento" value="pix"${method==="pix"?" checked":""}><b>Pix</b><span>Aprova na hora</span></label>
            <label class="bh-hp-method"><input type="radio" name="pagamento" value="cartao"${method==="cartao"?" checked":""}><b>Cartão</b><span>Crédito</span></label>
          </div>
          ${action}
        </div>
        <p class="bh-shop-note bh-hp-note">${h(note)}</p>
      </form>
    </div>
  </section>`;
}

function shopPage(session,{affiliateSent=false,produto="",pagamento=""}={}){
  const products=licensing.products({activeOnly:true});
  // Quem chega pelo app (link com ?produto=hermes-…) vê os planos primeiro.
  const fromApp=HERMES_VISIBLE&&isHermes(produto);
  const hermes=hermesSection(session,products,{produto,pagamento});
  const cat=p=>p.category||"otimizador";
  const itens=products.filter(p=>cat(p)==="item");
  const moedas=products.filter(p=>cat(p)==="moeda");

  // Itens e moedas: produtos cadastrados aparecem como vitrine; sem produto,
  // mostra a vitrine-modelo (visual, sem preço inventado).
  const itensCards=itens.length
    ? itens.map(p=>productSoonCard("ico-box",p)).join("")
    : soonCard("ico-skin","Skins e cosméticos","Visuais para os jogos dos nossos campeonatos.")
      +soonCard("ico-pass","Passes de batalha","Passe da temporada direto na sua conta.")
      +soonCard("ico-box","Pacotes e caixas","Combos de itens com preço fechado.");
  const moedasCards=moedas.length
    ? moedas.map(p=>productSoonCard("ico-coin",p)).join("")
    : soonCard("ico-coin","Moedas de jogo","Recarga de moedas dos jogos que você joga.")
      +soonCard("ico-gift","Gift cards","Créditos para as principais plataformas.")
      +soonCard("ico-star","Créditos BLACK HOLE","Saldo da casa para usar na loja e nos campeonatos.");
  // Filtro: só as categorias que têm produto (e some se sobrar uma só).
  const merchCats=MERCH_CATS.filter(([value])=>value==="tudo"||value==="aplicativos"||MERCH.some(m=>m[2]===value));
  // O painel "Seja afiliado do P3ninha" saiu junto com o P3ninha (dono, 2026-12-03). A rota
  // /loja/afiliado continua no servidor para pedidos antigos.
  const body=`<div class="bh-shop">
    ${affiliateSent?'<p class="bh-shop-flash" role="status">Pedido de afiliado enviado. A equipe vai entrar em contato.</p>':""}
    ${fromApp?hermes:""}
    ${/* Destaque grande do Hermes saiu (dono, 2026-12-03): ele agora é o cartão de Aplicativos da loja. */""}
    ${fromApp?"":hermes}

    <section class="bh-shop-section" id="loja">
      <div class="bh-shop-wrap">
        <header class="bh-shop-head"><h2>Loja</h2>
          <div class="bh-shop-tabs" role="group" aria-label="Filtrar produtos"${merchCats.length>2?"":" hidden"}>${merchCats.map(([value,label],i)=>`<button type="button" data-shop-filter="${value}" aria-pressed="${i===0?"true":"false"}">${h(label)}</button>`).join("")}</div></header>
        <ul class="bh-shop-prods" data-shop-grid>${appCard()}${hidraCard()}${MERCH.map(merchCard).join("")}</ul>
        <p class="bh-shop-prods-note">Coleção em preparação: preços e venda serão anunciados aqui.</p>

        <header class="bh-shop-head bh-shop-head--sub"><h2>Digital</h2>
          <nav class="bh-shop-tabs" aria-label="Categorias digitais"><a href="#itens">Itens de jogos</a><a href="#moedas">Moedas gamer</a></nav></header>
        <h3 class="bh-shop-sub" id="itens">Itens de jogos</h3>
        <div class="bh-shop-grid">${itensCards}</div>
        <h3 class="bh-shop-sub" id="moedas">Moedas gamer</h3>
        <div class="bh-shop-grid">${moedasCards}</div>
      </div>
    </section>
  </div>`;
  return c.page({title:"Loja",body,styles:["shop.css"],scripts:["ui/cursor-fogo.js","ui/loja.js","ui/loja-promo.js"]});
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
module.exports={redeemPage,shopPage,redeemDone,merchCard,HERMES_SLUGS,HERMES_VISIBLE,hermesSection,isHermes};
