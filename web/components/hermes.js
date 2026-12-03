"use strict";
/*
 * Telas do login e das licenças do Hermes Optimizer (dono, 2026-12-03). Ver src/hermes-licenca.js.
 *  - connectPage: /hermes/entrar — "Conectar o Hermes a esta conta" (o app abriu esta página no navegador).
 *  - handoffPage: depois do clique, leva o código ao app em 127.0.0.1 (meta refresh + link).
 *  - adminPage:   /admin/hermes — licenças, PCs e ações da staff.
 */
const c=require("./index");
const {assetUrl}=require("../../src/static-assets");
const {html:h,fmtDayTime}=require("../../src/security");

const when=ms=>ms?fmtDayTime(new Date(Number(ms)).toISOString())||"—":"—";
const LOGO=()=>`<img class="bh-hm-logo" src="${assetUrl("images/hermes-logo.webp")}" alt="Hermes Optimizer" width="220" height="220">`;
const DISCORD='<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M20.3 4.4A19.6 19.6 0 0 0 15.4 3l-.6 1.3a18.2 18.2 0 0 0-5.5 0L8.7 3a19.6 19.6 0 0 0-4.9 1.5C.7 9 0 13.6.3 18.1a19.8 19.8 0 0 0 6 3l1.3-2.1c-.7-.3-1.4-.6-2-1l.5-.4a14 14 0 0 0 12 0l.5.4c-.6.4-1.3.7-2 1l1.3 2.1a19.7 19.7 0 0 0 6-3c.5-5.2-.8-9.7-3.6-13.7ZM8.5 15.3c-1.2 0-2.2-1.1-2.2-2.4s1-2.4 2.2-2.4 2.2 1.1 2.2 2.4-1 2.4-2.2 2.4Zm7 0c-1.2 0-2.2-1.1-2.2-2.4s1-2.4 2.2-2.4 2.2 1.1 2.2 2.4-1 2.4-2.2 2.4Z"/></svg>';

function shell(inner,title="Entrar no Hermes Optimizer",head=""){
  const body=`<div class="bh-hm"><div class="bh-hm-glow" aria-hidden="true"></div><main class="bh-hm-wrap">${inner}</main></div>`;
  return c.page({title,description:"Login do Hermes Optimizer com a conta do Discord.",body,motion:false,styles:["hermes.css"]}).replace("</head>",head+"</head>");
}

/** Página aberta pelo app: mostra a conta logada e o botão Conectar. Sem licença ativa, avisa antes. */
function connectPage({session=null,target=null,who=null,license=null,error=""}={}){
  if(error||!session||!target)
    return shell(`<section class="bh-hm-card">${LOGO()}<h1>Hermes Optimizer</h1><p class="bh-hm-flash is-error" role="alert">${h(error||"Pedido inválido.")}</p></section>`);
  const active=Boolean(license?.active);
  const until=license?.staff?"Licença de equipe":license?.endsAt?`Plano ativo até ${h(when(license.endsAt))}`:"";
  return shell(`<section class="bh-hm-card">${LOGO()}
    <span class="bh-hm-eyebrow">Hermes Optimizer</span>
    <h1>Conectar este PC à sua conta</h1>
    <div class="bh-hm-who">${who?.avatar?`<img src="${h(who.avatar)}" alt="" width="48" height="48">`:""}<div><b>${h(who?.nome||session.username||"Conta do Discord")}</b><small>${who?.usuario?"@"+h(who.usuario):""}</small></div></div>
    ${active?`<p class="bh-hm-ok">${until}</p>`:`<p class="bh-hm-flash" role="status">${h(license?.message||"Esta conta não tem plano do Hermes.")} Você pode conectar assim mesmo: o app mostra os planos.</p>`}
    <form method="post" action="/hermes/entrar" class="bh-hm-form">
      <input type="hidden" name="csrf" value="${h(session.csrf)}"><input type="hidden" name="porta" value="${h(target.porta)}"><input type="hidden" name="estado" value="${h(target.estado)}">
      <button type="submit" class="bh-hm-btn">${DISCORD}<span>Conectar ao Hermes</span></button>
    </form>
    <p class="bh-hm-note">A licença fica ligada a <b>um PC</b>. Depois de conectar, o login fica salvo no Hermes.</p>
  </section>`);
}

/** Leva o código ao app (http://127.0.0.1:porta). form-action 'self' impede redirecionar o POST; meta refresh pode. */
function handoffPage(url){
  const head=`<meta http-equiv="refresh" content="0;url=${h(url)}">`;
  return shell(`<section class="bh-hm-card">${LOGO()}<h1>Voltando para o Hermes…</h1>
    <p class="bh-hm-lead">Se o app não abrir sozinho, clique abaixo.</p>
    <a class="bh-hm-btn" href="${h(url)}"><span>Voltar para o Hermes</span></a></section>`,"Conectando o Hermes",head);
}

// ---- painel ----------------------------------------------------------------------------------------------
const OK_TEXT={revogar:"Licença revogada. O app trava na próxima vez que conferir (ao abrir ou em até 6 h).",reativar:"Licença reativada.",dias:"Dias adicionados.","tirar-dias":"Dias dados pela organização removidos.","soltar-pc":"PC solto: a conta pode entrar de novo em qualquer PC."};
function adminPage(session,{q="",ok="",publicKey=""}={}){
  const adm=require("./admin");
  const lic=require("../../src/hermes-licenca");
  const rows=lic.adminList({q});
  const form=(id,action,label,variant="ghost",extra="")=>`<form method="post" action="/admin/hermes/acao" class="bh-hm-inline">${adm.csrf(session)}<input type="hidden" name="conta" value="${h(id)}"><input type="hidden" name="acao" value="${h(action)}"><input type="hidden" name="q" value="${h(q)}">${extra}${c.button({label,variant,type:"submit",size:"sm"})}</form>`;
  const status=r=>r.license.active?`<span class="bh-hm-pill" data-st="on">${r.license.staff?"Equipe":"Ativa"}</span>`
    :`<span class="bh-hm-pill" data-st="${r.license.reason==="revogada"?"rev":"off"}">${r.license.reason==="revogada"?"Revogada":r.license.reason==="vencida"?"Vencida":"Sem plano"}</span>`;
  const body=rows.map(r=>`<tr>
    <td><div class="bh-hm-row-who">${r.who.avatar?`<img src="${h(r.who.avatar)}" alt="" width="28" height="28">`:""}<div><b>${h(r.who.nome)}</b><small>${h(r.id)}</small></div></div></td>
    <td>${status(r)}${r.license.endsAt?`<small class="bh-hm-sub">até ${h(when(r.license.endsAt))}</small>`:""}${r.license.plan?`<small class="bh-hm-sub">${h(r.license.plan)}</small>`:""}${r.refunds?`<small class="bh-hm-sub is-warn">${r.refunds} compra(s) reembolsada(s)/cancelada(s)</small>`:""}</td>
    <td>${r.device?`<b>${h(r.device.label||"PC")}</b><small class="bh-hm-sub">visto ${h(when(r.device.last_seen_at))}${r.device.app_version?" · v"+h(r.device.app_version):""}</small>`:'<small class="bh-hm-sub">Nenhum PC</small>'}</td>
    <td><div class="bh-hm-actions">
      ${r.license.reason==="revogada"?form(r.id,"reativar","Reativar","primary"):form(r.id,"revogar","Revogar","ghost",'<input type="hidden" name="motivo" value="Licença revogada pela organização.">')}
      ${form(r.id,"dias","+30 dias","ghost",'<input type="hidden" name="dias" value="30">')}
      ${Number(r.account?.granted_until||0)>0?form(r.id,"tirar-dias","Tirar dias dados"):""}
      ${r.device?form(r.id,"soltar-pc","Soltar PC"):""}
    </div></td></tr>`).join("");
  const give=`<form method="post" action="/admin/hermes/acao" class="bh-hm-give">${adm.csrf(session)}<input type="hidden" name="acao" value="dias">
    <label>ID do Discord<input class="bh-input" name="conta" inputmode="numeric" pattern="\\d{16,22}" required placeholder="1005627760485597236"></label>
    <label>Dias<input class="bh-input" name="dias" type="number" min="1" max="3650" value="30" required></label>${c.button({label:"Liberar",type:"submit",size:"sm"})}</form>`;
  const search=`<form method="get" action="/admin/hermes" class="bh-hm-give"><label>Buscar<input class="bh-input" name="q" value="${h(q)}" placeholder="nome ou ID"></label>${c.button({label:"Buscar",type:"submit",size:"sm",variant:"ghost"})}</form>`;
  const keyNote=publicKey?"":`<p class="bh-adm-flash is-error" role="alert">HERMES_LICENSE_KEY não está configurada: o app não consegue ativar ninguém.</p>`;
  const content=`${keyNote}
    ${adm.panel("Licenças",adm.table("Licenças do Hermes",'<th scope="col">Conta</th><th scope="col">Licença</th><th scope="col">PC ligado</th><th scope="col">Ações</th>',body,"Ninguém comprou ou entrou no Hermes ainda.",4),
      {hint:"A licença vem das compras pagas na loja. Reembolso ou cancelamento derruba sozinho. Uma conta = um PC; o jogador troca sozinho 1 vez a cada 30 dias.",actions:search})}
    ${adm.panel("Liberar sem compra",give,{hint:"Para testes, parceiros ou suporte. Soma aos dias que a conta já tem."})}`;
  return adm.shell(session,"hermes",{title:"Hermes Optimizer",lead:"Quem pode usar o app e em qual PC.",content,
    flash:OK_TEXT[ok]?`<p class="bh-adm-flash" role="status">${h(OK_TEXT[ok])}</p>`:"",styles:["hermes.css"]});
}

module.exports={connectPage,handoffPage,adminPage};
