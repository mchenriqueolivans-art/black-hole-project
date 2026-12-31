"use strict";
// Cart\u00f5es "por que ser afiliado" (dono, 16 Dez 2026). S\u00f3 o que \u00e9 verdade no programa: comiss\u00e3o fixa, 7 dias, Pix, sem meta.
const {html:h}=require("../../src/security");
const ICON={
  pct:'<path d="M19 5 5 19"/><circle cx="6.5" cy="6.5" r="2.5"/><circle cx="17.5" cy="17.5" r="2.5"/>',
  wallet:'<path d="M3 7a2 2 0 0 1 2-2h13v4"/><path d="M3 7v11a2 2 0 0 0 2 2h15V9H5a2 2 0 0 1-2-2z"/><circle cx="16" cy="14.5" r="1.2"/>',
  target:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5"/>',
  link:'<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  check:'<circle cx="12" cy="12" r="9"/><path d="m8 12.5 2.7 2.7L16 9.8"/>'
};
const ic=k=>`<span class="bh-perk-ic" aria-hidden="true"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICON[k]}</svg></span>`;
/** @param {{rate:string,tone?:"roxo"|"verde"}} o rate j\u00e1 formatado (ex.: "at\u00e9 20%"). */
function perksHtml({rate,tone="roxo"}){
  const r=require("../../src/referrals");
  const min=(r.MIN_WITHDRAWAL_CENTS/100).toLocaleString("pt-BR",{style:"currency",currency:"BRL"}).replace(/,00$/,"");
  const fee=String(r.withdrawalFeePct()).replace(".",",");
  const top=[
    ["pct",`Comiss\u00e3o de ${rate}`,"Em cada venda feita com o seu c\u00f3digo ou link. Quem compra ainda ganha 5% de desconto."],
    ["wallet","Saque sem burocracia",`Comiss\u00e3o liberada 7 dias depois da venda. Saque no Pix a partir de ${min} (${fee==="0"?"sem taxa":"taxa de "+fee+"%"}), pago em at\u00e9 ${r.PAYOUT_DAYS}.`],
    ["target","Sem meta de venda","A gente n\u00e3o cobra resultado. Voc\u00ea divulga quando e como quiser."]
  ];
  const low=[
    ["link","Um link para os dois","O mesmo c\u00f3digo vende o HIDRA Optimizer e o HIDRA Security."],
    ["check","A comiss\u00e3o \u00e9 sua","Saldo liberado n\u00e3o some, nem se voc\u00ea sair do programa. A gente n\u00e3o encosta no que voc\u00ea ganhou."]
  ];
  return `<section class="bh-perks is-${tone==="verde"?"verde":"roxo"}" aria-label="Por que ser afiliado">
  <div class="bh-perks-top">${top.map(([k,t,x])=>`<div class="bh-perk">${ic(k)}<b>${h(t)}</b><p>${h(x)}</p></div>`).join("")}</div>
  <div class="bh-perks-low">${low.map(([k,t,x])=>`<div class="bh-perk is-row"><b>${ic(k)}${h(t)}</b><p>${h(x)}</p></div>`).join("")}</div>
</section>`;
}
module.exports={perksHtml};
