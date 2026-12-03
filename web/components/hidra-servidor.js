"use strict";
/*
 * Nome do servidor do Discord clicável no painel do Hidra (dono, 2026-12-03: "clicar no nome do discord e aparecer o
 * link aonde eu entro pra ver se é discord de xiter mesmo"). O Discord não entrega link de convite no login, então o
 * quadro oferece: tentar o convite público (quando o servidor deixa), buscar pelo nome no Disboard e no Google, e o ID
 * para conferir que é o mesmo servidor. Sem JavaScript: é um <details> que abre e fecha.
 */
const {html:h}=require("../../src/security");

function guildName(g,{sub=""}={}){
  const id=String(g.guild_id||"");
  const name=String(g.name||"");
  const ext='target="_blank" rel="noopener noreferrer"';
  const link=(href,label,variant="ghost")=>`<a class="bh-btn" data-size="sm" data-variant="${variant}" href="${h(href)}" ${ext}>${h(label)}</a>`;
  return `<details class="bh-hd-dc-more"><summary><b>${h(name)}</b>${sub}</summary>
    <div class="bh-hd-dc-links">
      ${/^\d{16,22}$/.test(id)?link("/admin/hidra/servidor/"+id+"/convite","Tentar entrar","primary"):""}
      ${link("https://disboard.org/search?keyword="+encodeURIComponent(name),"Buscar no Disboard")}
      ${link("https://www.google.com/search?q="+encodeURIComponent('"'+name+'" discord'),"Buscar no Google")}
      <small class="bh-hd-sub">ID <code>${h(id)}</code> · confira se o link leva para este mesmo servidor</small>
    </div></details>`;
}

module.exports={guildName};
