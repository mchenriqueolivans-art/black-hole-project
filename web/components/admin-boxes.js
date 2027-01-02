"use strict";
// Painel › Boxes (dono, 2 Jan 2027): "criamos no sistema admin o que cada jogador comprou". Só o dono abre. Mostra quanto cada
// conta gastou em Box, cada compra, e guarda o registro de entrega desse dinheiro, que não fica com o site. Também entrega a
// Lendária e a Singularidade do fim da temporada. Dados em src/boxes.js.
const {html:h}=require("../../src/security");
const boxes=require("../../src/boxes");
const {money}=require("../../src/referrals");

const quando=sql=>{
  const t=Date.parse(String(sql||"").replace(" ","T")+"Z");if(!Number.isFinite(t))return "";
  const [d,m]=new Date(t).toLocaleDateString("pt-BR",{day:"numeric",month:"short",timeZone:"America/Sao_Paulo"}).replace(/\./g,"").split(" de ");
  return m?`${d} ${m[0].toUpperCase()}${m.slice(1)}`:d;
};
const OK={entrega:"Entrega registrada.",desfeita:"Entrega desfeita. O valor voltou para o que falta entregar.",temporada:"Box entregue. Já aparece na página da pessoa."};
const NOME=Object.fromEntries(boxes.RARIDADES.map(r=>[r.id,r.nome]));

function adminBoxes(session,{ok="",erro="",jogador=""}={}){
  const {shell,panel,csrf}=require("./admin");
  const c=boxes.caixa(),gente=boxes.porJogador(),uma=/^\d{16,22}$/.test(jogador)?jogador:"",lista=boxes.compras({discordId:uma,limite:uma?300:60}),feitas=boxes.entregas();
  const quem=r=>`<a href="/admin/boxes?jogador=${h(r.discord_id)}#compras"><b>${h(r.display_name||r.username||r.discord_id)}</b></a>${r.username?` <small>@${h(r.username)}</small>`:""}`;
  const tabela=(rotulo,cab,linhas,vazio)=>linhas.length?`<div class="bh-adm-rolar" tabindex="0" role="region" aria-label="${h(rotulo)}"><table class="bh-adm-tb"><thead><tr>${cab.map(x=>`<th scope="col">${h(x)}</th>`).join("")}</tr></thead><tbody>${linhas.join("")}</tbody></table></div>`:`<p class="bh-adm-empty">${h(vazio)}</p>`;
  const num=(rotulo,valor,nota)=>`<div class="bh-adm-stat"><em>${h(rotulo)}</em><b class="bh-num">${h(valor)}</b><span>${h(nota)}</span></div>`;
  const msg=erro?`<dialog class="bh-adm-erro" open aria-labelledby="bx-erro"><h2 id="bx-erro">Não deu certo</h2><p>${h(erro)}</p><form method="dialog"><button class="bh-btn" type="submit" autofocus>Fechar</button></form></dialog>`:OK[ok]?`<p class="bh-adm-empty" role="status">${h(OK[ok])}</p>`:"";
  const numeros=`<div class="bh-adm-stats">${num("Vendido em Box",money(c.vendido),"Tudo que foi pago com o saldo")}${num("Para entregar agora",money(c.falta),c.esperando?`Mais ${money(c.esperando)} em até ${boxes.LIBERA_DIAS} dias`:"Nada esperando prazo")}${num("Já entregue",money(c.entregue),(k=>k===1?"1 entrega registrada":`${k} entregas registradas`)(feitas.filter(e=>!e.desfeita_em).length))}</div>`;
  const registrar=c.falta>0?`<form class="bh-adm-form" method="post" action="/admin/boxes/entregar">${csrf(session)}
      <div class="bh-field"><label for="bx-v">Valor entregue (R$)</label><input class="bh-input" id="bx-v" name="valor" required inputmode="decimal" maxlength="12" placeholder="${h((c.falta/100).toFixed(2).replace(".",","))}"></div>
      <div class="bh-field"><label for="bx-p">Para quem foi</label><input class="bh-input" id="bx-p" name="para" required maxlength="80"></div>
      <div class="bh-field"><label for="bx-c">Link do comprovante</label><input class="bh-input" id="bx-c" name="comprovante" type="url" maxlength="300" placeholder="https://"></div>
      <button class="bh-btn" type="submit">Registrar entrega</button></form>`:`<p class="bh-adm-empty">Nada livre agora. Cada compra fica livre ${boxes.LIBERA_DIAS} dias depois, quando o depósito não pode mais ser contestado.</p>`;
  const temporada=`<form class="bh-adm-form" method="post" action="/admin/boxes/temporada">${csrf(session)}
      <div class="bh-field"><label for="bx-j">ID do Discord</label><input class="bh-input" id="bx-j" name="para" required inputmode="numeric" maxlength="22" autocomplete="off"></div>
      <div class="bh-field"><label for="bx-r">Box</label><select class="bh-input" id="bx-r" name="raridade">${boxes.RARIDADES.filter(r=>r.manual).map(r=>`<option value="${r.id}">${h(r.nome)}</option>`).join("")}</select></div>
      <button class="bh-btn" type="submit">Entregar Box</button></form>`;
  const jogadores=gente.map(r=>`<tr><td>${quem(r)}</td><td><b>${h(money(r.total))}</b></td><td>${Number(r.n)}</td><td>${Number(r.comum)}</td><td>${Number(r.rara)}</td><td>${Number(r.epica)}</td><td>${Number(r.lendaria)}</td><td>${quando(r.ultima)}</td></tr>`);
  const compras=lista.map(r=>`<tr><td>${quando(r.criado_em)}</td><td>${quem(r)}</td><td>${h(NOME[r.raridade]||r.raridade)}</td><td><b>${h(money(r.valor_cents))}</b></td><td>${r.premio?h(`${r.premio.t}: ${r.premio.n}`):""}</td><td>${r.reverted_at?"Desfeita, depósito estornado":"Paga"}</td></tr>`);
  const ent=feitas.map(e=>`<tr><td>${quando(e.criado_em||e.created_at)}</td><td><b>${h(money(e.valor_cents))}</b></td><td>${h(e.para)}</td><td>${e.comprovante?`<a href="${h(e.comprovante)}" target="_blank" rel="noopener noreferrer">Ver comprovante</a>`:"Sem comprovante"}</td><td>${h(e.admin_nome||"")}</td>
      <td>${e.desfeita_em?"Desfeita":`<form method="post" action="/admin/boxes/desfazer">${csrf(session)}<input type="hidden" name="id" value="${Number(e.id)}"><button class="bh-btn" data-variant="ghost" data-size="sm" type="submit" data-bh-confirm="O valor volta para o que falta entregar." data-bh-confirm-title="Desfazer essa entrega?" data-bh-confirm-ok="Desfazer">Desfazer</button></form>`}</td></tr>`);
  const nomeUma=uma&&(lista[0]?.display_name||lista[0]?.username||uma);
  return shell(session,"boxes",{title:"Boxes",pageTitle:"Boxes no Painel",crumbs:[["Administração","/admin"],["Boxes"]],
    lead:"O que cada jogador gastou em Box com o saldo da carteira. Esse dinheiro não entra no lucro do site.",
    content:msg+numeros
      +panel("Quem comprou",tabela("Gasto por jogador",["Jogador","Gastou","Boxes","Básica","Rara","Épica","Lendária","Última"],jogadores,"Ninguém abriu Box com o saldo ainda."),{flush:jogadores.length>0})
      +`<div id="compras">${panel(uma?`Compras de ${nomeUma}`:"Últimas compras",(uma?'<p class="bh-adm-empty"><a href="/admin/boxes#compras">Ver as compras de todos</a></p>':"")+tabela("Compras",["Data","Jogador","Box","Valor","Prêmio","Situação"],compras,"Nenhuma compra."),{flush:compras.length>0})}</div>`
      +panel("Registrar entrega do dinheiro",registrar)
      +panel("Entregas feitas",tabela("Entregas",["Data","Valor","Para","Comprovante","Quem registrou",""],ent,"Nenhuma entrega registrada."),{flush:ent.length>0})
      +panel("Entregar Box da temporada",temporada,{hint:"Lendária para quem ficou no topo, uma por conta. Singularidade para o campeão, só uma."})});
}
module.exports={adminBoxes};
