"use strict";
// Painel › Mediadores (dono, 30 Dez 2026): quem pode mediar o Diário. Só o dono abre; o painel do mediador não mostra nada disto.
const {html:h}=require("../../src/security");
function adminMediadores(session,{ok="",erro=""}={}){
  const {shell,panel,csrf}=require("./admin"),lista=require("../../src/diario").mediadores();
  const msg=erro?`<p class="bh-adm-empty" role="alert">${h(erro)}</p>`:ok?`<p class="bh-adm-empty" role="status">${ok==="por"?"Mediador adicionado.":"Mediador removido."}</p>`:"";
  const por=`<form method="post" action="/admin/mediadores/por">${csrf(session)}<div class="bh-field"><label for="md-quem">@usuário do Discord</label><input class="bh-input" id="md-quem" name="quem" required maxlength="40" autocomplete="off" spellcheck="false"><p class="bh-hint">A pessoa precisa já ter entrado no site.</p></div>
    <button class="bh-btn" data-variant="gold" type="submit">Adicionar mediador</button></form>`;
  const quem=lista.length?`<ul class="bh-adm-reports">${lista.map(m=>`<li class="bh-adm-report"><div class="bh-adm-report-head"><span><b>${h(m.name)}</b> <small>· @${h(m.username||"")}</small></span></div>
      <div class="bh-adm-actions"><form method="post" action="/admin/mediadores/tirar">${csrf(session)}<input type="hidden" name="quem" value="${h(m.id)}"><button class="bh-btn" data-variant="ghost" type="submit" data-bh-confirm="${h(m.name)} não abre mais o painel do mediador." data-bh-confirm-title="Tirar esse mediador?" data-bh-confirm-ok="Tirar">Tirar</button></form></div></li>`).join("")}</ul>`
    :'<p class="bh-adm-empty">Ninguém ainda. As contas da organização já podem mediar.</p>';
  return shell(session,"mediadores",{title:"Mediadores",pageTitle:"Mediadores · Painel",crumbs:[["Administração","/admin"],["Mediadores"]],
    lead:"Quem pode marcar os dias do Diário, abrir a sala e lançar o resultado.",content:msg+panel("Adicionar",por)+panel("Quem media hoje",quem)});
}
module.exports={adminMediadores};
