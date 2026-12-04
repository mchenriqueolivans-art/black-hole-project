"use strict";
/*
 * Aba "Fila de revisão" do Hidra AC (Frente 2, dono, 2026-12-02): a staff trabalha por exceção. O servidor dá a cada
 * conta um veredito (Limpo / Suspeito / Detectado, ver src/hidra-veredito.js) e aqui só aparecem os suspeitos, cada
 * um com o motivo e as saídas: liberar (falso alarme) ou banir. Os limites que decidem o que é "suspeito" mudam aqui
 * mesmo, sem deploy. Visual (dono, 2026-12-04): igual aos Alertas — título no meio, contadores, um cartão fechado por
 * suspeito com AVALIAR que abre os motivos, regra em uma frase com "Ajustar" e "Fila vazia" quando não há ninguém.
 */
const c=require("./index");
const V=require("../../src/hidra-veredito");
const {html:h,fmtDayTime}=require("../../src/security");

const kit=()=>require("./admin");
const when=ms=>ms?fmtDayTime(new Date(Number(ms)).toISOString()):"—";
/** "há 5 min" / "há 3 h"; mais de um dia vira a data curta ("4 Dez · 21:40"). */
function agoText(ms,now=Date.now()){
  const s=Math.max(0,Math.round((now-Number(ms))/1000));
  if(s<60)return "há "+s+" s";if(s<3600)return "há "+Math.round(s/60)+" min";if(s<86400)return "há "+Math.round(s/3600)+" h";
  return when(ms);
}

/** Etiqueta do veredito (Limpo verde, Suspeito laranja, Detectado vermelho). */
function verdictBadge(v){
  const k=V.VERDICTS.includes(v?.verdict)?v.verdict:"limpo";
  return `<span class="bh-hd-verdict" data-v="${k}">${h(V.VERDICT_LABEL[k])}</span>`;
}
function actions(session,v,back){
  const csrf=kit().csrf(session),voltar=`<input type="hidden" name="voltar" value="${h(back)}">`,who=`<input type="hidden" name="discord_id" value="${h(v.discord_id)}">`;
  const top=v.reasons[0];
  const reason=("Fila de revisão: "+(top?require("./hidra").CODE_LABEL[top.code]||top.label||top.code:"alertas do Hidra")).slice(0,200);
  return `<div class="bh-hd-actions bh-hd-fila-act">
      <form method="post" action="/admin/hidra/fila/liberar" class="bh-hd-inline">${csrf}${voltar}${who}${c.button({label:"Liberar (falso alarme)",type:"submit",size:"sm"})}</form>
      <details class="bh-hd-wipe bh-hd-banpop" data-bh-center="Banir conta e PC"><summary class="bh-btn" data-variant="danger" data-size="sm">Banir…</summary>
        <form method="post" action="/admin/hidra/banir" class="bh-hd-wipe-form">${csrf}${voltar}${who}
          <label>Motivo do banimento<input class="bh-input" name="motivo" required minlength="3" maxlength="200" value="${h(reason)}"></label>
          ${c.button({label:"Banir conta e PC",variant:"danger",type:"submit",size:"sm"})}</form></details>
    </div>`;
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
const ICON_SHIELD_OK='<svg viewBox="0 0 48 48" aria-hidden="true" focusable="false"><path d="M24 5 39 10.5v11.2c0 9.6-6.3 17.4-15 20.8-8.7-3.4-15-11.2-15-20.8V10.5z"/><path class="ok" d="m16.8 24.2 5 5 9.4-10"/></svg>';
const CHEVRON='<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m6 9 6 6 6-6"/></svg>';
const SEV_LABEL={high:"Grave",medium:"Médio",low:"Leve"};

/** Motivos do suspeito, um por linha (mesmo visual dos Alertas). */
function reasonRows(v,days){
  const CODE_LABEL=require("./hidra").CODE_LABEL;
  return v.reasons.map(r=>{
    const kind=CODE_LABEL[r.code]||r.code,extra=r.label&&r.label!==kind?r.label:"";
    const meta=r.code==="MANUAL_SUSPECT"?(v.manual?.at?"marcado "+when(v.manual.at):"marcado pela staff"):`${r.count}× nos últimos ${days} ${days===1?"dia":"dias"}`;
    return `<li class="bh-hd-al" data-sev="${h(r.severity)}"><div class="bh-hd-al-main">
        <div class="bh-hd-al-title"><span class="bh-hd-sev" data-sev="${h(r.severity)}">${h(SEV_LABEL[r.severity]||r.severity)}</span><b>${h(kind)}</b>${extra?`<span class="bh-hd-al-extra">${h(extra)}</span>`:""}</div>
        <p class="bh-hd-al-meta">${h(meta)}</p></div></li>`;
  }).join("");
}

/** Um cartão por suspeito: fechado = foto, nome, resumo e AVALIAR; aberto = motivos e as saídas (Liberar / Banir). */
function suspectCard(session,v,back,days,now){
  const worst=v.graves||v.manual?"high":v.medios?"medium":"low";
  const parts=[v.graves&&(v.graves===1?"1 grave":v.graves+" graves"),v.medios&&(v.medios===1?"1 médio":v.medios+" médios"),v.leves&&(v.leves===1?"1 leve":v.leves+" leves")].filter(Boolean);
  const pill=v.manual&&!parts.length?"marcado pela staff":parts.join(" · ");
  const initial=(Array.from(String(v.name||"?").trim())[0]||"?").toUpperCase();
  const ago=v.last_alert?agoText(v.last_alert,now):"";
  return `<details class="bh-hd-alg" data-sev="${worst}" id="fila-${h(v.discord_id)}">
      <summary class="bh-hd-alg-head"><span class="bh-hd-alg-av" aria-hidden="true">${h(initial)}</span>
        <span class="bh-hd-alg-who"><span class="bh-hd-alg-line"><b>${h(v.name)}</b><span class="bh-hd-alg-count">${h(pill)}</span></span><small>${ago?"último alerta "+h(ago):"sem alerta recente"}</small></span>
        <span class="bh-hd-alg-go"><span class="is-closed">Avaliar</span><span class="is-open">Fechar</span>${CHEVRON}</span></summary>
      <ul class="bh-hd-als">${reasonRows(v,days)}</ul>
      <div class="bh-hd-fila-foot"><a href="/admin/hidra/jogador/${h(v.discord_id)}">Ver perfil do jogador<span aria-hidden="true"> →</span></a>${actions(session,v,back)}</div></details>`;
}

function queueTab(session,back,{now=Date.now()}={}){
  const count=V.summary();
  const stat=(n,label,tone,href)=>{
    const inner=`<b>${Number(n)}</b><span>${h(label)}</span>`;
    return href?`<a class="bh-hd-alstat" data-tone="${tone}" href="${h(href)}">${inner}</a>`:`<div class="bh-hd-alstat" data-tone="${tone}">${inner}</div>`;
  };
  const stats=`<div class="bh-hd-alstats">${stat(count.suspeito,"Suspeitos (na fila)","medium")}${stat(count.detectado,"Detectados (banidos)","high","/admin/hidra?aba=banidos")}${stat(count.limpo,"Limpos","ok")}</div>`;
  const list=V.reviewQueue({now});
  const days=V.limits().dias;
  const body=list.length?`<div class="bh-hd-algs">${list.map(v=>suspectCard(session,v,back,days,now)).join("")}</div>`
    :`<div class="bh-hd-alempty">${ICON_SHIELD_OK}<h2>Fila vazia</h2><p>Ninguém suspeito agora. O Hidra continua vigiando: quem passar dos limites entra aqui sozinho.</p></div>`;
  return `<h1 class="bh-hd-wallhead"><span>Fila de revisão</span></h1>${stats}${limitsPanel(session,back)}${body}`;
}

module.exports={queueTab,verdictBadge};
