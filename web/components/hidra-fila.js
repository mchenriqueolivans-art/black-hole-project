"use strict";
/*
 * Aba "Fila de revisão" do Hidra AC (Frente 2, dono, 2026-12-02): a staff trabalha por exceção. O servidor dá a cada
 * conta um veredito (Limpo / Suspeito / Detectado, ver src/hidra-veredito.js) e aqui só aparecem os suspeitos, cada
 * um com o motivo e três saídas: abrir o perfil, liberar (falso alarme) ou banir. Os limites que decidem o que é
 * "suspeito" mudam aqui mesmo, sem deploy.
 */
const c=require("./index");
const V=require("../../src/hidra-veredito");
const {html:h,fmtDayTime}=require("../../src/security");

const kit=()=>require("./admin");
const when=ms=>ms?fmtDayTime(new Date(Number(ms)).toISOString()):"—";
const SEV_TAG={high:"GRAVE",medium:"MÉDIO",low:"LEVE"};

/** Etiqueta do veredito (Limpo verde, Suspeito laranja, Detectado vermelho). */
function verdictBadge(v){
  const k=V.VERDICTS.includes(v?.verdict)?v.verdict:"limpo";
  return `<span class="bh-hd-verdict" data-v="${k}">${h(V.VERDICT_LABEL[k])}</span>`;
}
function reasonsList(v){
  // Tipo do alerta + o nome do que foi achado ("Programa suspeito aberto · Cheat Engine").
  const label=r=>{const kind=require("./hidra").CODE_LABEL[r.code]||r.code;return r.label&&r.label!==kind?kind+" · "+r.label:kind;};
  return `<ul class="bh-hd-reasons">${v.reasons.slice(0,4).map(r=>`<li data-sev="${h(r.severity)}"><b>${r.count}×</b> ${h(label(r))} <small>${SEV_TAG[r.severity]||""}</small></li>`).join("")}${v.reasons.length>4?`<li class="bh-hd-sub">+ ${v.reasons.length-4} outro(s) motivo(s)</li>`:""}</ul>`;
}
function actions(session,v,back){
  const csrf=kit().csrf(session),voltar=`<input type="hidden" name="voltar" value="${h(back)}">`,who=`<input type="hidden" name="discord_id" value="${h(v.discord_id)}">`;
  const top=v.reasons[0];
  const reason=("Fila de revisão: "+(top?require("./hidra").CODE_LABEL[top.code]||top.label||top.code:"alertas do Hidra")).slice(0,200);
  return `<div class="bh-hd-actions">
      ${c.button({label:"Abrir perfil",href:"/admin/hidra/jogador/"+v.discord_id,variant:"ghost",size:"sm"})}
      <form method="post" action="/admin/hidra/fila/liberar" class="bh-hd-inline">${csrf}${voltar}${who}${c.button({label:"Liberar (falso alarme)",type:"submit",size:"sm"})}</form>
      <details class="bh-hd-wipe bh-hd-banpop" data-bh-center="Banir conta e PC"><summary class="bh-btn" data-variant="danger" data-size="sm">Banir…</summary>
        <form method="post" action="/admin/hidra/banir" class="bh-hd-wipe-form">${csrf}${voltar}${who}
          <label>Motivo do banimento<input class="bh-input" name="motivo" required minlength="3" maxlength="200" value="${h(reason)}"></label>
          ${c.button({label:"Banir conta e PC",variant:"danger",type:"submit",size:"sm"})}</form></details>
    </div>`;
}
function limitsPanel(session,back){
  const {panel}=kit();
  const L=V.limits(),B=V.BOUNDS;
  const field=(k,label)=>`<label>${label}<input class="bh-input" type="number" name="${k}" min="${B[k][0]}" max="${B[k][1]}" value="${L[k]}" required></label>`;
  const form=`<form method="post" action="/admin/hidra/veredito/limites" class="bh-hd-sigform">${kit().csrf(session)}<input type="hidden" name="voltar" value="${h(back)}">
      ${field("graves","Alertas graves para ficar suspeito")}${field("medios","OU alertas médios")}${field("leves","OU avisos leves (somados)")}${field("dias","Contando os últimos (dias)")}
      ${c.button({label:"Salvar limites",type:"submit"})}</form>`;
  return panel("Quando alguém vira suspeito",form,
    {hint:`Hoje: ${L.graves} grave(s) ou ${L.medios} médio(s) ou ${L.leves} leve(s) abertos nos últimos ${L.dias} dia(s). Os leves são sinais fracos: um sozinho não diz nada, muitos juntos dizem. Padrão: ${V.DEFAULTS.graves} grave, ${V.DEFAULTS.medios} médios, ${V.DEFAULTS.leves} leves, ${V.DEFAULTS.dias} dias. Se aparecer muito falso alarme, aumente; se passar cheater, diminua.`});
}

function queueTab(session,back){
  const {panel,table}=kit();
  const count=V.summary();
  const stat=(n,label,tone,k)=>`<div class="bh-adm-stat bh-hd-vstat" data-v="${k}"${tone?` data-tone="${tone}"`:""}><b>${Number(n)}</b><span>${h(label)}</span></div>`;
  const stats=`<div class="bh-adm-stats bh-hd-vstats">${stat(count.suspeito,"Suspeitos (na fila)",count.suspeito?"warn":"","suspeito")}${stat(count.detectado,"Detectados (banidos)","","detectado")}${stat(count.limpo,"Limpos","","limpo")}</div>`;
  const list=V.reviewQueue();
  const rows=list.map(v=>`<tr><td><a href="/admin/hidra/jogador/${h(v.discord_id)}"><b>${h(v.name)}</b></a><small class="bh-hd-sub">${v.graves} grave(s) · ${v.medios} médio(s)${v.leves?" · "+v.leves+" leve(s)":""}</small></td>
      <td>${reasonsList(v)}</td><td>${h(when(v.last_alert))}</td><td>${actions(session,v,back)}</td></tr>`).join("");
  return stats
    +panel("Fila de revisão",table("Jogadores suspeitos",'<th>Jogador</th><th>Por quê</th><th>Último alerta</th><th></th>',rows,
      "Ninguém suspeito agora. O Hidra continua vigiando: quem passar dos limites entra aqui sozinho.",4),
      {hint:"Só entra aqui quem passou dos limites abaixo. Liberar = falso alarme: os alertas abertos dessa pessoa são descartados (ficam no histórico) e ela volta a Limpo. Banir pega a conta e o PC e pode ser desfeito na aba Banidos. Arquivo \"Hacker confirmado\" já bane sozinho e aparece como Detectado.",flush:true})
    +limitsPanel(session,back);
}

module.exports={queueTab,verdictBadge};
