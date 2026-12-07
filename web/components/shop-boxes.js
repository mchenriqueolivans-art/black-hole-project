"use strict";
/*
 * Loja · Pacotes e caixas (dono, 2026-12-07, layout 3 "Cartas altas"). Cinco caixas: Comum R$ 1, Incomum R$ 5,
 * Rara R$ 10, Épica R$ 15 e Lendária R$ 20. POR ENQUANTO É SÓ VISUAL: o botão abre uma demonstração da abertura e
 * não cobra nada (o dono escolheu assim até decidir como confirmar 18+ — caixa paga com prêmio aleatório é vedada a
 * menores pela Lei 15.211/2025). Sem Pix dentro: prêmio em dinheiro numa caixa paga vira aposta.
 * Prêmio de Hermes iria para "Meus itens" e só começaria a contar quando a pessoa ativasse.
 */
const {html:h,money}=require("../../src/security");

const BOXES=[
  {id:"comum",name:"Comum",price:100,c:"#9ca3af",hi:"#e5e7eb",dk:"#4b5563",tr:"#cbd5e1",
    prizes:[["Banner comum",60],["Moldura simples",25],["30 fragmentos",12],["Hermes 7 dias",3]]},
  {id:"incomum",name:"Incomum",price:500,c:"#22c55e",hi:"#86efac",dk:"#14532d",tr:"#d1d5db",
    prizes:[["Moldura colorida",50],["Banner raro",28],["80 fragmentos",15],["Hermes 7 dias",7]]},
  {id:"rara",name:"Rara",price:1000,c:"#3b82f6",hi:"#93c5fd",dk:"#1e3a8a",tr:"#e2e8f0",
    prizes:[["Moldura animada",45],["Efeito no nome",30],["Hermes 7 dias",18],["Hermes 15 dias",7]]},
  {id:"epica",name:"Épica",price:1500,c:"#a855f7",hi:"#e9d5ff",dk:"#4c1d95",tr:"#fcd34d",
    prizes:[["Efeito no nome épico",40],["Moldura épica",30],["Hermes 15 dias",22],["Hermes 30 dias",8]]},
  {id:"lendaria",name:"Lendária",price:2000,c:"#f59e0b",hi:"#fde68a",dk:"#78350f",tr:"#fde047",
    prizes:[["Moldura lendária",38],["Hermes 30 dias",40],["Hermes 3 meses",20],["HERMES MAX",2]]}
];
const price=c=>money(c).replace(",00","");

function star(x,y,r){return `<path d="M${x} ${y-r}Q${x} ${y} ${x+r} ${y}Q${x} ${y} ${x} ${y+r}Q${x} ${y} ${x-r} ${y}Q${x} ${y} ${x} ${y-r}z" fill="#fff"/>`;}
/** Baú em SVG (sem style inline, por causa da CSP). rays = raios girando atrás (Épica e Lendária). */
function chest(b,uid,{rays=false,cls="bh-bx-chest"}={}){
  const u=`${b.id}-${uid}`;
  const ray=rays?`<g class="bh-bx-rays">${[0,30,60,90,120,150,180,210,240,270,300,330].map(a=>{const r1=(a-5)*Math.PI/180,r2=(a+5)*Math.PI/180;return `<path d="M100 100L${(100+120*Math.cos(r1)).toFixed(1)} ${(100+120*Math.sin(r1)).toFixed(1)}L${(100+120*Math.cos(r2)).toFixed(1)} ${(100+120*Math.sin(r2)).toFixed(1)}Z" fill="url(#ry-${u})"/>`;}).join("")}</g>`:"";
  return `<svg class="${cls}" viewBox="0 0 200 200" aria-hidden="true" focusable="false"><defs>
<linearGradient id="bd-${u}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${b.c}"/><stop offset="1" stop-color="${b.dk}"/></linearGradient>
<linearGradient id="ld-${u}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${b.hi}"/><stop offset=".5" stop-color="${b.c}"/><stop offset="1" stop-color="${b.dk}"/></linearGradient>
<linearGradient id="tr-${u}" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${b.tr}"/><stop offset=".5" stop-color="#fff"/><stop offset="1" stop-color="${b.tr}" stop-opacity=".7"/></linearGradient>
<radialGradient id="ry-${u}"><stop offset="0" stop-color="${b.hi}"/><stop offset="1" stop-color="${b.hi}" stop-opacity="0"/></radialGradient>
<radialGradient id="gm-${u}" cx=".35" cy=".3"><stop offset="0" stop-color="#fff"/><stop offset=".35" stop-color="${b.hi}"/><stop offset="1" stop-color="${b.c}"/></radialGradient>
<filter id="bl-${u}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="8"/></filter></defs>
${ray}<ellipse cx="100" cy="170" rx="74" ry="12" fill="${b.c}" opacity=".55" filter="url(#bl-${u})"/>
<rect x="30" y="92" width="140" height="70" rx="10" fill="url(#bd-${u})"/>
<rect x="36" y="150" width="128" height="2" fill="#000" opacity=".2"/>
<rect x="54" y="92" width="14" height="70" fill="url(#tr-${u})"/><rect x="132" y="92" width="14" height="70" fill="url(#tr-${u})"/>
<g class="bh-bx-lid"><path d="M30 92V72Q30 40 100 40Q170 40 170 72V92Z" fill="url(#ld-${u})"/><path d="M40 70Q42 50 100 48Q150 49 160 64" fill="none" stroke="#fff" stroke-opacity=".35" stroke-width="3" stroke-linecap="round"/><rect x="54" y="40" width="14" height="52" fill="url(#tr-${u})"/><rect x="132" y="40" width="14" height="52" fill="url(#tr-${u})"/></g>
<rect x="24" y="86" width="152" height="11" rx="4" fill="url(#tr-${u})"/>
<rect x="84" y="82" width="32" height="36" rx="8" fill="url(#tr-${u})"/><path d="M100 90 110 100 100 112 90 100Z" fill="url(#gm-${u})" stroke="#fff" stroke-opacity=".6"/>
${b.id!=="comum"?star(34,40,5)+star(172,58,4)+star(160,150,3.5)+star(22,118,3):""}</svg>`;
}

function boxCard(b,i){
  const last=b.prizes.length-1;
  return `<li class="bh-bx bh-bx--${b.id}">
    <div class="bh-bx-top"><span class="bh-bx-tag">${h(b.name)}</span><b>${h(price(b.price))}</b></div>
    <div class="bh-bx-art">${chest(b,"c"+i,{rays:i>=3})}</div>
    <h4>Caixa ${h(b.name)}</h4>
    <ul class="bh-bx-odds" aria-label="Chances da Caixa ${h(b.name)}">${b.prizes.map(([n,p],j)=>`<li${j===last?' class="is-top"':""}><span>${h(n)}</span><b>${p}%</b></li>`).join("")}</ul>
    <button type="button" class="bh-bx-btn" data-bx-open="${b.id}">Abrir · ${h(price(b.price))}</button>
  </li>`;
}

function boxesSection(){
  const data=JSON.stringify(BOXES.map(b=>({id:b.id,name:b.name,prizes:b.prizes})));
  return `<h3 class="bh-shop-sub" id="caixas">Pacotes e caixas</h3>
  <div class="bh-bxs" data-bx-root>
    <p class="bh-bxs-note"><span>Prévia</span> Abrir agora mostra só uma demonstração, sem cobrança. Chances sempre visíveis · sem dinheiro dentro · item repetido vira fragmento ✦.</p>
    <ul class="bh-bxs-grid" role="list">${BOXES.map(boxCard).join("")}</ul>
    <script type="application/json" data-bx-data>${data.replace(/</g,"\\u003c")}</script>
  </div>
  <dialog class="bh-bx-modal" data-bx-modal aria-labelledby="bh-bx-modal-t">
    <div class="bh-bx-stage" data-bx-stage>
      <button type="button" class="bh-bx-x" data-bx-close aria-label="Fechar">✕</button>
      <span class="bh-bx-demo">Demonstração · nenhuma cobrança</span>
      ${BOXES.map((b,i)=>`<div class="bh-bx-big bh-bx--${b.id}" data-bx-big="${b.id}" hidden>${chest(b,"m"+i,{rays:true,cls:"bh-bx-chest bh-bx-chest--big"})}</div>`).join("")}
      <div class="bh-bx-win" data-bx-win hidden><span data-bx-rar></span><b id="bh-bx-modal-t" data-bx-prize></b><small>iria para Meus itens</small></div>
      <div class="bh-bx-actions"><button type="button" class="bh-bx-btn" data-bx-again>Abrir outra</button><button type="button" class="bh-bx-ghost" data-bx-close>Fechar</button></div>
    </div>
  </dialog>`;
}
module.exports={boxesSection,BOXES};
