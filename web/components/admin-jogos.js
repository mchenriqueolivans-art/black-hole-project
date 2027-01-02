"use strict";
/* Painel da organização: funções de cada jogo (dono, 2 Jan 2027). Liga e desliga na hora, sem reiniciar o site. */
const c=require("./index");
const {html:h}=require("../../src/security");
const {GAMES}=require("../../src/games");
const R=require("../../src/jogo-recursos");

function page(session,{ok="",erro=""}={}){
  const adm=require("./admin");
  const head='<th scope="col">Jogo</th>'+R.RECURSOS.map(r=>`<th scope="col" title="${h(r.desc)}">${h(r.nome)}</th>`).join("");
  const rows=GAMES.map(g=>{
    const cells=R.RECURSOS.map(r=>{
      const on=R.tem(g.id,r.id);
      return `<td><form method="post" action="/admin/jogos/acao" class="bh-hm-inline">${adm.csrf(session)}
        <input type="hidden" name="jogo" value="${h(g.id)}"><input type="hidden" name="recurso" value="${h(r.id)}"><input type="hidden" name="ligado" value="${on?"0":"1"}">
        <button class="bh-hm-pill" data-st="${on?"on":"off"}" type="submit" aria-label="${h(r.nome)} em ${h(g.name)}: ${on?"ligado, clique para desligar":"desligado, clique para ligar"}">${on?"Ligado":"Desligado"}</button></form></td>`;
    }).join("");
    return `<tr><td><b>${h(g.name)}</b><small class="bh-hm-sub">${h(g.id)}</small></td>${cells}</tr>`;
  }).join("");
  const ajuda=`<ul class="bh-hm-sub">${R.RECURSOS.map(r=>`<li><b>${h(r.nome)}:</b> ${h(r.desc)}</li>`).join("")}</ul>`;
  const content=`${adm.panel("Funções por jogo",adm.table("Funções de cada jogo",head,rows,"Nenhum jogo.",R.RECURSOS.length+1),
      {hint:"Clique para ligar ou desligar. Vale na hora no site e no launcher (o launcher confere ao abrir e a cada 10 minutos). Nada reinicia."})}
    ${adm.panel("O que cada uma faz",ajuda)}`;
  const flash=erro?`<p class="bh-adm-flash is-error" role="alert">${h(erro)}</p>`:ok?`<p class="bh-adm-flash" role="status">${h(ok)}</p>`:"";
  return adm.shell(session,"jogos",{title:"Jogos",lead:"O mesmo padrão em todos os jogos: cada função liga ou desliga por jogo.",content,flash,styles:["hermes.css"]});
}
module.exports={page};
