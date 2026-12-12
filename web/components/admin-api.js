"use strict";
/*
 * Painel › Campeonatos › API dos jogos (dono, 2026-12-12 — reforma do painel, Fase 2).
 * Gerar a chave de cada jogo (mostrada UMA vez), revogar, ver os últimos envios e o manual
 * curto para quem desenvolve o jogo. O resultado enviado publica sozinho (decisão do dono).
 */
const c=require("./index");
const {GAMES}=require("../../src/games");
const {html:h}=require("../../src/security");

function adminApiKeys(session,{token=null,error=""}={}){
  const A=require("./admin");
  const api=require("../../src/resultados-api");
  const keys=api.listKeys(),subs=api.recentSubmissions(15);
  const gameName=id=>(GAMES.find(g=>g.id===id)||{}).name||id;
  const base=require("../../src/config").config.publicBaseUrl||"";
  const fresh=token?`<div class="bh-adm-note bh-adm-note--info bh-api-token"><p><b>Chave de ${h(token.label)} (${h(gameName(token.game))})</b>. Copie agora: ela não aparece de novo.</p>
      <code data-copy>${h(token.token)}</code><p class="bh-hint">Mande só para quem desenvolve o servidor do jogo. Se vazar, revogue aqui e gere outra.</p></div>`:"";
  const err=error?`<p class="bh-adm-note">${h(error)}</p>`:"";
  const create=A.panel("Gerar chave para um jogo",`<form class="bh-admin-form bh-api-new" method="post" action="/admin/api/chave">${A.csrf(session)}
      <div class="bh-field"><label>Jogo</label><select class="bh-input" name="game" required><option value="">Escolha o jogo</option>${GAMES.map(g=>`<option value="${h(g.id)}">${h(g.name)}</option>`).join("")}</select></div>
      <div class="bh-field"><label>Nome da chave</label><input class="bh-input" name="label" maxlength="60" placeholder="Ex.: Servidor oficial"></div>
      <div class="bh-adm-form-actions">${c.button({label:"Gerar chave",type:"submit"})}</div></form>`,
    {hint:"A chave só publica resultado em campeonatos do mesmo jogo, já iniciados e não finalizados."});
  const rows=keys.length?`<table class="bh-table"><thead><tr><th>Jogo</th><th>Chave</th><th>Envios</th><th>Último uso</th><th></th></tr></thead><tbody>${keys.map(k=>`<tr${k.revoked_at?' class="is-off"':""}>
      <td><b>${h(gameName(k.game_id))}</b><div class="bh-hint">${h(k.label)}</div></td>
      <td><code>${h(k.prefix)}…</code>${k.revoked_at?'<div class="bh-hint">Revogada</div>':""}</td>
      <td>${Number(k.published)} publicados · ${Number(k.rejected)} recusados</td>
      <td>${k.last_used_at?h(k.last_used_at.slice(0,16).replace("T"," "))+" UTC":"Nunca"}</td>
      <td>${k.revoked_at?"":`<form method="post" action="/admin/api/revogar" data-bh-confirm="O jogo para de conseguir mandar resultados com esta chave. Não dá para desfazer." data-bh-confirm-title="Revogar a chave?" data-bh-confirm-ok="Revogar">${A.csrf(session)}<input type="hidden" name="id" value="${Number(k.id)}">${c.button({label:"Revogar",variant:"ghost",size:"sm",type:"submit"})}</form>`}</td></tr>`).join("")}</tbody></table>`
    :'<p class="bh-adm-empty">Nenhuma chave ainda.</p>';
  const list=A.panel("Chaves",rows,{flush:Boolean(keys.length)});
  const log=A.panel("Últimos envios",subs.length?`<table class="bh-table"><thead><tr><th>Quando (UTC)</th><th>Jogo</th><th>Campeonato</th><th>Resultado</th></tr></thead><tbody>${subs.map(s=>{let m="";try{m=JSON.parse(s.response).mensagem||"";}catch{}
      return `<tr><td>${h(String(s.created_at).slice(0,16).replace("T"," "))}</td><td>${h(gameName(s.game_id))}<div class="bh-hint">${h(s.envio)}</div></td>
      <td>${s.tournament_id?`<a class="bh-adm-link" href="/admin/torneio/${Number(s.tournament_id)}">#${Number(s.tournament_id)}</a>${s.round_no?" · Queda "+Number(s.round_no):""}`:"—"}</td>
      <td>${s.status==="published"?'<span class="bh-api-ok">Publicado</span>':'<span class="bh-api-no">Recusado ('+Number(s.http_status)+')</span><div class="bh-hint">'+h(m)+"</div>"}</td></tr>`;}).join("")}</tbody></table>`:'<p class="bh-adm-empty">Nenhum envio ainda.</p>',{flush:Boolean(subs.length)});
  const doc=A.panel("Como o jogo manda o resultado",`<div class="bh-api-doc">
    <p>Toda chamada leva <code>Authorization: Bearer &lt;chave&gt;</code>. O resultado <b>publica sozinho</b> no site.</p>
    <p><b>1. Pegar os ids dos times e jogadores</b></p>
    <pre>GET ${h(base)}/api/v1/campeonatos/&lt;id&gt;/times</pre>
    <p>Devolve <code>queda_da_vez</code> e, para cada time, <code>inscricao</code> e os <code>jogador</code> de cada um.</p>
    <p><b>2. Mandar o resultado da queda</b></p>
    <pre>POST ${h(base)}/api/v1/resultados
Content-Type: application/json

{ "envio": "ff-46-q1-0001",
  "campeonato": 46, "queda": 1,
  "times": [
    { "inscricao": 12, "colocacao": 1,
      "jogadores": [ {"jogador": 31, "kills": 5}, {"jogador": 32, "kills": 2} ] },
    { "inscricao": 13, "colocacao": 2, "kills": 4 }
  ] }</pre>
    <ul class="bh-api-rules">
      <li><code>envio</code>: id único deste envio. Mandar o mesmo de novo devolve o mesmo recibo (seguro repetir se a internet cair). Mesmo id com outro conteúdo é recusado.</li>
      <li>Todos os times confirmados precisam vir, cada colocação uma vez só. Com <code>jogadores</code>, as kills do time são a soma deles.</li>
      <li>Só aceita a queda da vez, de campeonato já iniciado e não finalizado. Queda publicada só muda se a organização reabrir no painel; depois disso, mande com um <code>envio</code> novo.</li>
      <li>Erro devolve <code>{"ok":false,"erro":"...","mensagem":"..."}</code> e nada é gravado. Limite: 30 envios por minuto por chave.</li>
    </ul></div>`);
  return A.shell(session,"api",{title:"API dos jogos",lead:"Cada jogo manda o resultado das quedas com a própria chave. O resultado publica sozinho.",
    crumbs:[["Campeonatos","/admin/campeonatos"],["API dos jogos"]],content:err+fresh+create+list+log+doc});
}
module.exports={adminApiKeys};
