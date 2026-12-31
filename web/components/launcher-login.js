"use strict";
/* Telas do login do launcher pelo navegador (dono, 30 Dez 2026). Ver src/launcher-login.js. */
const c=require("./index");
const {html:h}=require("../../src/security");

function tela(inner,head=""){
  return c.page({title:"Entrar no launcher BLACK HOLE",description:"Login do launcher BLACK HOLE com a conta do Discord.",motion:false,styles:["launcher-login.css"],
    body:`<main class="bh-ll"><section class="bh-ll-card">${inner}</section></main>`}).replace("</head>",head+"</head>");
}
const erro=texto=>tela(`<h1>Não deu para entrar</h1><p role="alert">${h(texto)}</p>`);
function confirmar({session,alvo}){
  const campo=(n,v)=>`<input type="hidden" name="${n}" value="${h(v)}">`;
  return tela(`${session.avatar?`<img class="bh-ll-foto" src="${h(session.avatar)}" alt="" width="84" height="84">`:""}
    <h1>Entrar no launcher como <b>${h(session.username||"sua conta")}</b>?</h1>
    <p>O launcher BLACK HOLE deste computador vai usar esta conta.</p>
    <form method="post" action="/launcher/entrar">${campo("csrf",session.csrf)}${campo("porta",alvo.porta)}${campo("estado",alvo.estado)}${campo("desafio",alvo.desafio)}
      <button type="submit" class="bh-ll-btn">Entrar no launcher</button></form>
    <p class="bh-ll-nota">Não foi você que abriu o launcher agora? Feche esta página.<br>Quer usar outra conta? <a href="/sair">Saia desta</a> e volte ao launcher para tentar de novo.</p>`);
}
const voltar=url=>tela(`<h1>Voltando para o launcher…</h1><p>Se ele não abrir sozinho, clique abaixo.</p><a class="bh-ll-btn" href="${h(url)}">Voltar para o launcher</a>`,
  `<meta http-equiv="refresh" content="0;url=${h(url)}">`);
/** Botão de fila do Discord: abre o launcher ou, sem ele, segue para a fila no site (web/ui/abrir-launcher.js). */
const abrirFila=({app,site})=>c.page({title:"Entrar na fila",description:"Abre a fila no launcher BLACK HOLE ou no site.",motion:false,styles:["launcher-login.css"],scripts:["ui/abrir-launcher.js"],
  body:`<main class="bh-ll"><section class="bh-ll-card" data-abrir="${h(app)}" data-site="${h(site)}"><h1>Abrindo a fila…</h1><p>Se você tem o launcher, ela abre nele.</p>
    <a class="bh-ll-btn" data-de-novo href="${h(app)}">Abrir no launcher</a><p class="bh-ll-nota"><a href="${h(site)}">Continuar no site</a> · <a href="/launcher">Baixar o launcher</a></p></section></main>`});
module.exports={erro,confirmar,voltar,abrirFila};
