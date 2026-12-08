"use strict";
/*
 * Loja · Pacotes e caixas (dono, 2026-12-07).
 * Vitrine: layout 3 "Cartas altas" (Comum R$ 1 · Incomum R$ 5 · Rara R$ 10 · Épica R$ 15 · Lendária R$ 20).
 * Abrir: tela cheia no estilo "caixa no palco" (layout 1) → roleta (layout 2) → resultado (layout 3).
 * POR ENQUANTO É SÓ VISUAL: o sorteio roda no navegador, nada é cobrado nem guardado (o dono escolheu assim até
 * decidir como confirmar 18+ — caixa paga com prêmio aleatório é vedada a menores pela Lei 15.211/2025).
 * Sem Pix dentro: prêmio em dinheiro numa caixa paga vira aposta.
 */
const {html:h,money}=require("../../src/security");
const {assetUrl}=require("../../src/static-assets");

const RAR={c:{name:"Comum",color:"#60a5fa"},r:{name:"Rara",color:"#a855f7"},e:{name:"Épica",color:"#ec4899"},
  l:{name:"Lendária",color:"#ef4444"},x:{name:"Especial",color:"#facc15"}};
/** Itens que podem sair (dono, 2026-12-08: fundos, molduras e nomes que SÓ saem aqui + vale-inscrição + Hermes).
 *  k: lf fundo, lm moldura, ln nome (id = o mesmo de Aparência, src/player-hub.js), vl vale-inscrição, hm Hermes. */
const POOL=[
  {t:"Nome",n:"Neon pulsante",r:"c",k:"ln",id:"neon"},{t:"Moldura",n:"Glitch",r:"c",k:"lm",id:"glitch"},{t:"Fundo",n:"Aurora cósmica",r:"c",k:"lf",id:"aurora"},{t:"Vale-inscrição",n:"R$ 2",r:"c",k:"vl",tag:"R$ 2"},
  {t:"Nome",n:"Arco-íris",r:"r",k:"ln",id:"arcoiris"},{t:"Moldura",n:"Anel orbital",r:"r",k:"lm",id:"anel"},{t:"Fundo",n:"Hiperespaço",r:"r",k:"lf",id:"hiperespaco"},{t:"Vale-inscrição",n:"R$ 5",r:"r",k:"vl",tag:"R$ 5"},{t:"Hermes",n:"7 dias",r:"r",k:"hm",tag:"7 DIAS"},
  {t:"Nome",n:"Galáxia",r:"e",k:"ln",id:"galaxia"},{t:"Moldura",n:"Diamante",r:"e",k:"lm",id:"diamante"},{t:"Fundo",n:"Supernova",r:"e",k:"lf",id:"supernova"},{t:"Vale-inscrição",n:"R$ 10",r:"e",k:"vl",tag:"R$ 10"},{t:"Hermes",n:"15 dias",r:"e",k:"hm",tag:"15 DIAS"},
  {t:"Moldura",n:"Supernova",r:"l",k:"lm",id:"supernova"},{t:"Fundo",n:"Singularidade",r:"l",k:"lf",id:"singularidade"},{t:"Nome",n:"Ouro",r:"l",k:"ln",id:"ouro"},{t:"Hermes",n:"30 dias",r:"l",k:"hm",tag:"30 DIAS"},{t:"Hermes",n:"3 meses",r:"l",k:"hm",tag:"3 MESES"},
  {t:"Moldura",n:"Coroa lendária",r:"x",k:"lm",id:"coroa"},{t:"Fundo",n:"Chuva de ouro",r:"x",k:"lf",id:"ouro"},{t:"HERMES",n:"MAX",r:"x",k:"hm",tag:"MAX"}
];
/** Chance de cada raridade por caixa (%). Dentro da raridade, os itens dividem igual. */
const BOXES=[
  {id:"comum",name:"Comum",price:100,c:"#6b7280",hi:"#e5e7eb",dk:"#374151",odds:{c:75,r:22,e:3}},
  {id:"incomum",name:"Incomum",price:500,c:"#16a34a",hi:"#86efac",dk:"#14532d",odds:{c:50,r:38,e:10,l:2}},
  {id:"rara",name:"Raro",price:1000,c:"#2563eb",hi:"#93c5fd",dk:"#1e3a8a",odds:{c:25,r:45,e:24,l:6}},
  {id:"epica",name:"Épico",price:1500,c:"#9333ea",hi:"#e9d5ff",dk:"#4c1d95",odds:{r:40,e:42,l:16,x:2}},
  {id:"lendaria",name:"Lendário",price:2000,c:"#d97706",hi:"#fde68a",dk:"#78350f",odds:{e:52,l:46,x:2}}
];
const price=c=>money(c).replace(",00","");
const topItem=b=>{const rs=Object.keys(b.odds);const best=["x","l","e","r","c"].find(r=>rs.includes(r));const its=POOL.filter(i=>i.r===best);return its[its.length-1];};

/** Arte do item (sem style inline: a cor vem da classe bh-it--N). */
function itemArt(it){
  if(it.k==="lf")return `<span class="bh-look-fundo" data-fundo="${h(it.id)}"><i></i><i></i><i></i></span>`;
  if(it.k==="lm")return `<span class="bh-it-av bh-look-ava" data-moldura="${h(it.id)}"><img src="${assetUrl("images/icone-blackhole-64.png")}" alt="" width="48" height="48"></span>`;
  if(it.k==="ln")return `<span class="bh-it-nome bh-look-nome" data-efeito="${h(it.id)}">VOID</span>`;
  if(it.k==="vl")return `<span class="bh-it-vale"><small>VALE-INSCRIÇÃO</small><b>${h(it.tag)}</b></span>`;
  return `<span class="bh-it-hm"><img src="${assetUrl("images/hermes-logo.webp")}" alt="" width="64" height="64"><em>${h(it.tag)}</em></span>`;
}
function tile(it,i,extra=""){
  return `<div class="bh-it bh-it--${i} bh-it-r-${it.r}${extra}" data-it="${i}"><div class="bh-it-art">${itemArt(it)}${["lf","lm","ln"].includes(it.k)?'<span class="bh-it-ex">Exclusivo</span>':""}</div><b>${h(it.t)}</b><small>${h(it.n)}</small></div>`;
}

/** Maleta da BLACK HOLE em SVG (lid = tampa, que abre na roleta). */
function crate(b,uid){
  const u=`${b.id}-${uid}`;
  return `<svg class="bh-cr" viewBox="0 0 400 248" aria-hidden="true" focusable="false"><defs>
<linearGradient id="cf-${u}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${b.hi}"/><stop offset=".18" stop-color="${b.c}"/><stop offset="1" stop-color="${b.dk}"/></linearGradient>
<linearGradient id="ct-${u}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff"/><stop offset=".35" stop-color="${b.hi}"/><stop offset="1" stop-color="${b.c}"/></linearGradient>
<linearGradient id="cs-${u}" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${b.dk}"/><stop offset="1" stop-color="#140d22"/></linearGradient>
<radialGradient id="ce-${u}"><stop offset="0" stop-color="#fff"/><stop offset=".25" stop-color="${b.hi}"/><stop offset=".55" stop-color="#7c3aed"/><stop offset="1" stop-color="#05030a"/></radialGradient>
<filter id="cb-${u}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="12"/></filter></defs>
<ellipse cx="190" cy="236" rx="190" ry="16" fill="${b.c}" opacity=".45" filter="url(#cb-${u})"/>
<ellipse class="bh-cr-light" cx="177" cy="96" rx="150" ry="70" fill="${b.hi}" filter="url(#cb-${u})"/>
<path d="M330 92 368 72 368 190 330 216Z" fill="url(#cs-${u})"/>
<rect x="24" y="96" width="306" height="120" rx="10" fill="url(#cf-${u})"/>
<rect x="66" y="96" width="10" height="120" fill="#000" opacity=".18"/><rect x="278" y="96" width="10" height="120" fill="#000" opacity=".18"/>
<rect x="24" y="176" width="306" height="6" fill="#000" opacity=".2"/>
<path d="M24 190h26v26H34a10 10 0 0 1-10-10z" fill="#1e1730"/><path d="M304 190h26v16a10 10 0 0 1-10 10h-16z" fill="#1e1730"/>
<circle cx="36" cy="140" r="2.5" fill="#fff" opacity=".45"/><circle cx="36" cy="165" r="2.5" fill="#fff" opacity=".45"/><circle cx="318" cy="140" r="2.5" fill="#fff" opacity=".45"/><circle cx="318" cy="165" r="2.5" fill="#fff" opacity=".45"/>
<g class="bh-cr-lid"><path d="M24 96 62 72H368L330 96Z" fill="url(#ct-${u})"/><rect x="18" y="84" width="318" height="18" rx="6" fill="url(#ct-${u})"/><path d="M336 84 372 64V80L336 102Z" fill="${b.c}"/>
<rect x="70" y="78" width="26" height="12" rx="3" fill="#2b2140"/><rect x="150" y="78" width="26" height="12" rx="3" fill="#2b2140"/><rect x="230" y="78" width="26" height="12" rx="3" fill="#2b2140"/><rect x="300" y="78" width="26" height="12" rx="3" fill="#2b2140"/>
<rect x="40" y="88" width="270" height="3" rx="1.5" fill="#fff" opacity=".45"/></g>
<rect x="44" y="100" width="22" height="30" rx="4" fill="#2b2140"/><rect x="50" y="108" width="10" height="14" rx="2" fill="${b.hi}" opacity=".6"/>
<rect x="288" y="100" width="22" height="30" rx="4" fill="#2b2140"/><rect x="294" y="108" width="10" height="14" rx="2" fill="${b.hi}" opacity=".6"/>
<g transform="translate(177 150)"><path d="M0 -42 42 0 0 42 -42 0Z" fill="#0b0716" stroke="${b.hi}" stroke-width="4"/><circle r="20" fill="url(#ce-${u})"/><ellipse rx="31" ry="8" fill="none" stroke="${b.hi}" stroke-width="3" transform="rotate(-20)"/><circle r="7" fill="#05030a"/></g>
<text x="177" y="208" text-anchor="middle" font-family="Archivo, Arial, sans-serif" font-weight="900" font-size="11" letter-spacing="3" fill="#0b0716" opacity=".75">BLACK HOLE</text>
<rect x="336" y="120" width="10" height="44" rx="5" fill="none" stroke="#0b0716" stroke-opacity=".6" stroke-width="5"/></svg>`;
}

/** Airdrop (dono, 2026-12-07, "Airdrop · Gravado no metal"): paraquedas em gomos + caixa blindada com o logo
 *  da BLACK HOLE gravado e a borda acesa na cor da raridade. Sem style inline (CSP). */
/** Arte do airdrop em teste (dono, 2026-12-08, "vamos usar o 1 só para fazer um teste"): cofre de volante com
 *  paraquedas gerado no ChatGPT. Para voltar à versão anterior (SVG gravado no metal), troque ARTE para "svg". */
const ARTE="imagem";
function airdropArt(b,uid){
  if(ARTE!=="imagem")return airdrop(b,uid);
  const pic=`<picture><source type="image/avif" srcset="${assetUrl("images/airdrop-cofre.avif")}"><img src="${assetUrl("images/airdrop-cofre.webp")}" alt="" width="400" height="400" decoding="async"></picture>`;
  // no modal o paraquedas e o cofre viram duas camadas (mesma imagem recortada) para a animação de abrir separar os dois
  if(uid==="m")return `<span class="bh-ad bh-ad--img bh-ad--split" aria-hidden="true"><span class="bh-ad-sway"><span class="bh-ad-top">${pic}</span><span class="bh-ad-bot">${pic}</span></span><i class="bh-ad-fxa"></i><i class="bh-ad-fxb"></i></span>`;
  return `<span class="bh-ad bh-ad--img" aria-hidden="true"><span class="bh-ad-sway">${pic}</span></span>`;
}
function airdrop(b,uid){
  const u=`${b.id}-${uid}`,lg=assetUrl("images/icone-blackhole-192.png");
  let seed=b.price+uid.length*7;const rnd=()=>{seed=(seed*9301+49297)%233280;return seed/233280;};
  const stars=Array.from({length:18},()=>`<circle cx="${(4+rnd()*192).toFixed(1)}" cy="${(4+rnd()*192).toFixed(1)}" r="${(.4+rnd()).toFixed(2)}" fill="#fff" opacity="${(.3+rnd()*.7).toFixed(2)}"/>`).join("");
  const sp=(x,y,r,o=1)=>`<path d="M${x} ${y-r}Q${x} ${y} ${x+r} ${y}Q${x} ${y} ${x} ${y+r}Q${x} ${y} ${x-r} ${y}Q${x} ${y} ${x} ${y-r}z" fill="#fff" opacity="${o}"/>`;
  const panels=[0,1,2,3,4,5].map(i=>`<path d="M${100+(i-3)*22} 64Q${(100+(i-2.5)*22).toFixed(0)} ${i===2||i===3?20:30} ${100+(i-2)*22} 64Z" fill="${i%2?b.hi:b.c}" opacity="${i%2?.95:.85}"/>`).join("");
  return `<svg class="bh-ad" viewBox="0 0 200 200" aria-hidden="true" focusable="false"><defs>
<linearGradient id="av-${u}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${b.hi}"/><stop offset=".35" stop-color="${b.c}"/><stop offset="1" stop-color="${b.dk}"/></linearGradient>
<linearGradient id="am-${u}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff"/><stop offset=".4" stop-color="${b.hi}"/><stop offset="1" stop-color="${b.c}"/></linearGradient>
<linearGradient id="ac-${u}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${b.hi}"/><stop offset="1" stop-color="${b.dk}"/></linearGradient>
<linearGradient id="ab-${u}" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="${b.hi}" stop-opacity=".9"/><stop offset="1" stop-color="${b.hi}" stop-opacity="0"/></linearGradient>
<radialGradient id="an-${u}"><stop offset="0" stop-color="${b.c}" stop-opacity=".55"/><stop offset=".6" stop-color="${b.dk}" stop-opacity=".25"/><stop offset="1" stop-color="${b.dk}" stop-opacity="0"/></radialGradient>
<filter id="as-${u}" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="2.5"/></filter>
<filter id="ak-${u}"><feFlood flood-color="#000"/><feComposite in2="SourceAlpha" operator="in"/></filter>
<filter id="ae-${u}"><feFlood flood-color="${b.hi}"/><feComposite in2="SourceAlpha" operator="in" result="c"/><feMorphology in="SourceAlpha" operator="erode" radius="1.2" result="e"/><feComposite in="c" in2="e" operator="out" result="o"/><feGaussianBlur in="o" stdDeviation="1" result="g"/><feMerge><feMergeNode in="g"/><feMergeNode in="o"/></feMerge></filter></defs>
<circle cx="100" cy="110" r="90" fill="url(#an-${u})"/>${stars}
<path d="M86 152 70 200H130L114 152Z" fill="url(#ab-${u})" opacity=".22" filter="url(#as-${u})"/>
<g class="bh-ad-sway">
<path d="M34 64Q100 -4 166 64Z" fill="url(#ac-${u})"/>${panels}<path d="M34 64Q100 -4 166 64" fill="none" stroke="#fff" stroke-opacity=".6" stroke-width="1.5"/>
<path d="M34 64Q60 58 78 64Q100 56 122 64Q140 58 166 64" fill="none" stroke="${b.dk}" stroke-width="2"/>
<path d="M34 64 76 120M78 64 86 120M122 64 114 120M166 64 124 120" stroke="#fff" stroke-opacity=".65"/>
<rect x="68" y="116" width="64" height="58" rx="6" fill="#150e22"/><rect x="68" y="116" width="64" height="58" rx="6" fill="url(#av-${u})" opacity=".55"/>
<rect x="68" y="116" width="64" height="58" rx="6" fill="none" stroke="url(#am-${u})" stroke-width="3.5"/>
<rect x="64" y="112" width="72" height="7" rx="2" fill="url(#am-${u})"/><rect x="64" y="171" width="72" height="7" rx="2" fill="url(#am-${u})"/>
<rect x="68" y="116" width="6" height="58" fill="url(#am-${u})" opacity=".8"/><rect x="126" y="116" width="6" height="58" fill="url(#am-${u})" opacity=".8"/>
<image href="${lg}" x="76" y="122" width="48" height="48" filter="url(#ak-${u})"/><image href="${lg}" x="77" y="122" width="46" height="46" filter="url(#ae-${u})"/>
<circle cx="126" cy="110" r="3.5" fill="#fff"/><circle class="bh-ad-beacon" cx="126" cy="110" r="8" fill="${b.hi}" opacity=".6" filter="url(#as-${u})"/></g>
${sp(30,100,4)}${sp(176,130,3.5)}${sp(170,20,3,.7)}</svg>`;
}

/** Painel de cima: a caixa escolhida, o que pode vir e as chances de cada item. */
function heroPanel(b,first){
  const rs=["c","r","e","l","x"].filter(r=>b.odds[r]);
  // os principais primeiro (mais raros); só os 6 primeiros aparecem, o resto abre em "Ver todos os itens"
  const RK={x:0,l:1,e:2,r:3,c:4};
  const its=POOL.map((it,i)=>({it,i})).filter(o=>b.odds[o.it.r]).sort((a,z)=>RK[a.it.r]-RK[z.it.r]||z.i-a.i);
  const SHOW=6;
  const per=r=>{const n=POOL.filter(i=>i.r===r).length;const v=b.odds[r]/n;return (v>=1?v.toFixed(v%1?1:0):v.toFixed(2)).replace(".",",");};
  return `<section class="bh-adh bh-bx--${b.id}" data-ad-hero="${b.id}"${first?"":" hidden"} aria-label="Airdrop ${h(b.name)}">
    <div class="bh-adh-art">${airdropArt(b,"h")}</div>
    <div class="bh-adh-info">
      <span class="bh-bx-tag">${h(b.name)}</span>
      <h4>Airdrop ${h(b.name)}</h4>
      <div class="bh-adh-odds">${rs.map(r=>`<span class="bh-cs-lg bh-it-r-${r}">${h(RAR[r].name)} <b>${b.odds[r]}%</b></span>`).join("")}</div>
      <div class="bh-adh-items" id="bh-adh-items-${b.id}">${its.map((o,k)=>`<div class="bh-adh-it${k>=SHOW?" is-extra":""}">${tile(o.it,o.i)}<em>${per(o.it.r)}%</em></div>`).join("")}</div>
      ${its.length>SHOW?`<button type="button" class="bh-adh-all" data-ad-all aria-expanded="false" aria-controls="bh-adh-items-${b.id}">Ver todos os itens (${its.length})</button>`:`<span class="bh-adh-all is-none">Todos os ${its.length} itens estão aqui</span>`}
      <button type="button" class="bh-bx-btn bh-adh-go" data-bx-open="${b.id}">Abrir · ${h(price(b.price))}</button>
    </div>
  </section>`;
}
function tierCard(b,first){
  return `<li><button type="button" class="bh-adt bh-bx--${b.id}" data-ad-pick="${b.id}" aria-pressed="${first?"true":"false"}">${airdropArt(b,"t")}<b>${h(b.name)}</b></button></li>`;
}

function boxCard(b){
  const rs=["c","r","e","l","x"].filter(r=>b.odds[r]);
  const top=topItem(b);
  return `<li class="bh-bx bh-bx--${b.id}">
    <div class="bh-bx-top"><span class="bh-bx-tag">${h(b.name)}</span><b>${h(price(b.price))}</b></div>
    <div class="bh-bx-art">${crate(b,"c")}</div>
    <h4>Caixa ${h(b.name)}</h4>
    <ul class="bh-bx-odds" aria-label="Chances da Caixa ${h(b.name)}">${rs.map(r=>`<li class="bh-bx-o-${r}"><span>${h(RAR[r].name)}</span><b>${b.odds[r]}%</b></li>`).join("")}</ul>
    <p class="bh-bx-best">Até <b>${h(top.t==="HERMES"?"HERMES MAX":top.t+" "+top.n)}</b></p>
    <button type="button" class="bh-bx-btn" data-bx-open="${b.id}">Abrir · ${h(price(b.price))}</button>
  </li>`;
}

function boxesSection(){
  const data=JSON.stringify({rar:RAR,pool:POOL.map(i=>({t:i.t,n:i.n,r:i.r})),boxes:BOXES.map(b=>({id:b.id,name:b.name,price:price(b.price),odds:b.odds}))});
  return `<h3 class="bh-shop-sub" id="caixas">Pacotes e caixas</h3>
  <div class="bh-bxs" data-bx-root>
    <p class="bh-bxs-note"><span>Prévia</span> Fundos, molduras e nomes marcados <b>Exclusivo</b> só saem aqui. Escolha um airdrop embaixo para ver o que pode vir e as chances. Abrir é só demonstração, sem cobrança.</p>
    <div class="bh-adh-wrap">${BOXES.map((b,i)=>heroPanel(b,i===BOXES.length-1)).join("")}</div>
    <ul class="bh-adts" role="list" aria-label="Escolha o airdrop">${BOXES.map((b,i)=>tierCard(b,i===BOXES.length-1)).join("")}</ul>
    <script type="application/json" data-bx-data>${data.replace(/</g,"\\u003c")}</script>
  </div>
  <dialog class="bh-cs" data-bx-modal aria-labelledby="bh-cs-t">
    <div class="bh-cs-scene" data-bx-scene>
      <div class="bh-fx" data-bx-fx aria-hidden="true"></div><i class="bh-cs-floor" aria-hidden="true"></i><i class="bh-cs-stars" aria-hidden="true"></i><i class="bh-cs-rays" aria-hidden="true"></i>
      <header class="bh-cs-head"><h2 id="bh-cs-t" data-bx-title>Abrir airdrop</h2><p data-bx-sub></p><span class="bh-cs-demo">Prévia · nenhuma cobrança</span><button type="button" class="bh-cs-snd" data-bx-sound aria-pressed="true">Som ligado</button><label class="bh-cs-fsel">Fundo (teste) <select data-bx-fundo><option value="0">Atual</option><option value="2">Hiperespaço (v1)</option><option value="5">Chuva de meteoros (v1)</option><option value="9">Céu do drop (v1)</option><option value="11">A · Queda estelar</option><option value="12">B · Túnel de hiperespaço</option><option value="13">C · Hiperespaço vertical</option><option value="14">D · Meteoros passando</option><option value="15">E · Reentrada em chamas</option><option value="16">F · Pôr do sol em queda</option><option value="17">G · Noite de lua</option><option value="18">H · Atravessando nuvens</option><option value="19">I · Tempestade</option><option value="20">J · Anéis de queda</option></select></label><label class="bh-cs-fsel bh-cs-fsel--2">Abertura (teste) <select data-bx-abre><option value="1">1 · Paraquedas solta + impacto</option><option value="2">2 · Zoom no cofre</option><option value="3">3 · Tremor e luz</option><option value="4">4 · Disparo para cima</option><option value="5">5 · Portal de luz</option><option value="0">Buraco negro (antigo)</option></select></label></header>
      <div class="bh-cs-stage"><div class="bh-cs-hole" aria-hidden="true"><i class="bh-cs-hole-glow"></i><i class="bh-cs-hole-disk"></i><i class="bh-cs-hole-core"></i><i class="bh-cs-hole-ring"></i></div>${BOXES.map(b=>`<div class="bh-cs-crate bh-bx--${b.id}" data-bx-crate="${b.id}" hidden>${airdropArt(b,"m")}</div>`).join("")}<i class="bh-cs-pad" aria-hidden="true"></i></div>
      <div class="bh-cs-body">
        <div class="bh-cs-list" data-bx-list>
          <div class="bh-cs-bar"><span>✦ Item repetido vira fragmento · a barra colorida é a raridade</span><span class="bh-cs-legend" data-bx-legend></span></div>
          <div class="bh-cs-grid" data-bx-grid></div>
        </div>
        <div class="bh-cs-reel" data-bx-reel hidden><div class="bh-cs-track" data-bx-track></div><i class="bh-cs-mark" aria-hidden="true"></i></div>
        <div class="bh-cs-win" data-bx-win hidden><div class="bh-cs-win-tile" data-bx-wintile></div><span class="bh-cs-win-r" data-bx-winr></span><small>iria para Meus itens</small></div>
      </div>
      <footer class="bh-cs-foot">
        <button type="button" class="bh-cs-open" data-bx-go><span aria-hidden="true">🔓</span><span><b data-bx-golabel>Abrir airdrop</b><small>Prévia · sem cobrança</small></span></button>
        <i class="bh-cs-sep" aria-hidden="true"></i>
        <button type="button" class="bh-cs-close" data-bx-close>Fechar</button>
      </footer>
      <div class="bh-cs-fx" data-bx-fx aria-hidden="true"><i class="bh-cs-flash"></i><i class="bh-cs-wave"></i><i class="bh-cs-wave bh-cs-wave--2"></i><div class="bh-cs-parts" data-bx-parts></div></div>
      <template data-bx-tiles>${POOL.map((it,i)=>tile(it,i)).join("")}</template>
    </div>
  </dialog>`;
}
module.exports={boxesSection,BOXES,POOL};
