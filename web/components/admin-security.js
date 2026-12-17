"use strict";
/* Painel da organização: HIDRA Security (Hidra Controle) — quem tem acesso e dias grátis, igual ao Optimizer. */
const c=require("./index");
const {html:h,fmtDayTime}=require("../../src/security");
const P=require("../../src/hidra-painel");

const OK_TEXT={dias:"Dias liberados. A pessoa já pode abrir a aba CONTROLE no launcher.","tirar-dias":"Dias grátis removidos. O que a conta comprou continua."};
const VIDA_FROM=Date.parse("2900-01-01T00:00:00Z");
const when=ms=>Number(ms)>=VIDA_FROM?"pra sempre":ms?fmtDayTime(new Date(Number(ms)).toISOString())||"—":"—";

function page(session,{q="",ok="",erro=""}={}){
  const adm=require("./admin");
  const rows=P.contasAdmin({q});
  const now=Date.now();
  const form=(id,acao,label,variant="ghost",extra="")=>`<form method="post" action="/admin/security/acao" class="bh-hm-inline">${adm.csrf(session)}<input type="hidden" name="conta" value="${h(id)}"><input type="hidden" name="acao" value="${h(acao)}"><input type="hidden" name="q" value="${h(q)}">${extra}${c.button({label,variant,type:"submit",size:"sm"})}</form>`;
  const status=r=>r.vitalicio?'<span class="bh-hm-pill" data-st="on">Vitalício</span>':r.ativo?'<span class="bh-hm-pill" data-st="on">Ativo</span>':'<span class="bh-hm-pill" data-st="off">Vencido</span>';
  const body=rows.map(r=>`<tr>
    <td><div class="bh-hm-row-who">${r.avatar?`<img src="${h(r.avatar)}" alt="" width="28" height="28">`:""}<div><b>${h(r.nome)}</b><small>${h(r.id)}</small></div></div></td>
    <td>${status(r)}${r.ate?`<small class="bh-hm-sub">até ${h(when(r.ate))}</small>`:""}${r.cortesia>now&&!r.vitalicio?'<small class="bh-hm-sub">com dias grátis</small>':""}</td>
    <td><div class="bh-hm-actions">
      ${r.vitalicio?"":form(r.id,"dias","+7 dias","ghost",'<input type="hidden" name="dias" value="7">')+form(r.id,"dias","+30 dias","ghost",'<input type="hidden" name="dias" value="30">')}
      ${r.cortesia>0?form(r.id,"tirar-dias","Tirar dias dados"):""}
    </div></td></tr>`).join("");
  const give=`<form method="post" action="/admin/security/acao" class="bh-hm-give">${adm.csrf(session)}<input type="hidden" name="acao" value="dias">
    <label>ID do Discord<input class="bh-input" name="conta" inputmode="numeric" pattern="\\d{16,22}" required placeholder="1005627760485597236"></label>
    <label>Dias<input class="bh-input" name="dias" type="number" min="1" max="3650" value="7" required></label>${c.button({label:"Liberar",type:"submit",size:"sm"})}</form>`;
  const search=`<form method="get" action="/admin/security" class="bh-hm-give"><label>Buscar<input class="bh-input" name="q" value="${h(q)}" placeholder="nome ou ID"></label>${c.button({label:"Buscar",type:"submit",size:"sm",variant:"ghost"})}</form>`;
  // Campeonatos dos organizadores (dono, 17 Dez 2026): a BLACK HOLE acompanha tudo; cada um abre filtrado no Hidra AC.
  const salas=P.salasStaff(now);
  const salaRows=salas.map(s=>`<tr>
    <td><b>${h(s.nome)}</b><small class="bh-hm-sub">${s.encerrada_em?"encerrado "+h(when(s.encerrada_em)):"aberto desde "+h(when(s.criada_em))}</small></td>
    <td><div class="bh-hm-row-who"><div><b>${h(s.dono)}</b><small>${h(s.owner_id)}</small></div></div></td>
    <td>${s.jogadores} jogador(es) · ${s.codigos} código(s)${s.banidos?` · <b>${s.banidos} banido(s)</b>`:""}</td>
    <td>${s.alertas?`<span class="bh-hm-pill" data-st="off">${s.alertas} alerta(s)</span>`:'<span class="bh-hm-pill" data-st="on">Sem alertas</span>'}</td>
    <td><div class="bh-hm-actions">${c.button({label:"Ao vivo",href:"/admin/hidra?torneio="+(-Number(s.id)),variant:"ghost",size:"sm"})}${c.button({label:"Alertas",href:"/admin/hidra?aba=alertas&torneio="+(-Number(s.id)),variant:"ghost",size:"sm"})}</div></td></tr>`).join("");
  const content=`${adm.panel("Campeonatos dos organizadores",adm.table("Campeonatos do Hidra Controle",'<th scope="col">Campeonato</th><th scope="col">Organizador</th><th scope="col">Movimento</th><th scope="col">Alertas</th><th scope="col">Abrir</th>',salaRows,"Nenhum organizador com campeonato aberto agora.",5),
      {hint:"Abertos agora e encerrados nos últimos 3 dias. Os jogadores, telas e alertas também chegam no Hidra AC: escolha o campeonato no filtro do topo."})}
    ${adm.panel("Liberar dias grátis",give,{hint:"Para parceiros, testes ou suporte. Soma aos dias que a conta já tem. A pessoa abre a aba CONTROLE no launcher com o mesmo Discord."})}
    ${adm.panel("Quem tem acesso",adm.table("Acesso ao HIDRA Security",'<th scope="col">Conta</th><th scope="col">Acesso</th><th scope="col">Ações</th>',body,"Ninguém comprou nem recebeu dias ainda.",3),
      {hint:"Vem das compras pagas (semanal ou vitalício) e dos dias dados aqui. Cargo da organização não aparece: já tem acesso sempre.",actions:search})}`;
  const flash=erro?`<p class="bh-adm-flash is-error" role="alert">${h(erro)}</p>`:OK_TEXT[ok]?`<p class="bh-adm-flash" role="status">${h(OK_TEXT[ok])}</p>`:"";
  return adm.shell(session,"security",{title:"HIDRA Security",lead:"Quem pode usar o painel do anti-cheat (Hidra Controle) e dias grátis.",content,flash,styles:["hermes.css"]});
}

module.exports={page};
