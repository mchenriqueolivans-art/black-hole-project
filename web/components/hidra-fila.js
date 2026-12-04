"use strict";
/*
 * Veredito do Hidra AC na tela (Limpo / Suspeito / Detectado, ver src/hidra-veredito.js) e a regra "Quando alguém vira
 * suspeito". A aba "Fila de revisão" saiu (dono, 2026-12-04: "os 2 têm a mesma função"): os suspeitos aparecem nos
 * Alertas com o selo Suspeito, e a regra dos limites fica no fim da aba Alertas.
 */
const c=require("./index");
const V=require("../../src/hidra-veredito");
const {html:h}=require("../../src/security");

const kit=()=>require("./admin");

/** Etiqueta do veredito (Limpo verde, Suspeito laranja, Detectado vermelho). */
function verdictBadge(v){
  const k=V.VERDICTS.includes(v?.verdict)?v.verdict:"limpo";
  return `<span class="bh-hd-verdict" data-v="${k}">${h(V.VERDICT_LABEL[k])}</span>`;
}
function limitsPanel(session,back){
  const L=V.limits(),B=V.BOUNDS;
  const field=(k,label)=>`<label>${label}<input class="bh-input" type="number" name="${k}" min="${B[k][0]}" max="${B[k][1]}" value="${L[k]}" required></label>`;
  const plural=(n,one,many)=>n+" "+(n===1?one:many);
  // Regra em uma frase; os campos ficam atrás de "Ajustar" (dono, 2026-12-04: tela mais limpa).
  return `<details class="bh-hd-rule">
      <summary><span class="bh-hd-rule-icon" aria-hidden="true">${ICON_RULE}</span>
        <span class="bh-hd-rule-text"><b>Quando alguém vira suspeito</b><span>${plural(L.graves,"alerta grave","alertas graves")}, ${plural(L.medios,"médio","médios")} ou ${plural(L.leves,"aviso leve","avisos leves")} nos últimos ${plural(L.dias,"dia","dias")}</span></span>
        <span class="bh-hd-rule-go">Ajustar</span></summary>
      <form method="post" action="/admin/hidra/veredito/limites" class="bh-hd-rule-form">${kit().csrf(session)}<input type="hidden" name="voltar" value="${h(back)}">
        ${field("graves","Alertas graves")}${field("medios","OU alertas médios")}${field("leves","OU avisos leves")}${field("dias","Contando os últimos (dias)")}
        ${c.button({label:"Salvar limites",type:"submit"})}</form>
      <p class="bh-hd-rule-help">Leves são sinais fracos: um sozinho não diz nada, muitos juntos dizem. Padrão: ${V.DEFAULTS.graves} grave, ${V.DEFAULTS.medios} médios, ${V.DEFAULTS.leves} leves, ${V.DEFAULTS.dias} dias. Muito falso alarme: aumente. Passou cheater: diminua.</p>
    </details>`;
}

const ICON_RULE='<svg viewBox="0 0 24 24"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/></svg>';

module.exports={verdictBadge,limitsPanel};
