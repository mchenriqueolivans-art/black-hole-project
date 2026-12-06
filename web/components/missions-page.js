"use strict";
/*
 * Meu perfil › Missões (dono, 2026-12-06). Abre pelo menu do perfil, no canto de cima (opção B). Topo com nível e barra de XP; missões diárias,
 * semanais e únicas com botão Resgatar; quadro "Como ganhar XP"; passe da temporada de 5 em 5
 * níveis com o prêmio e quanto falta (em XP e em campeonatos). Dados em src/missions.js.
 */
const c=require("./index");
const {html:h}=require("../../src/security");
const community=require("../../src/community");
const hubData=require("../../src/player-hub");
const missions=require("../../src/missions");

const csrf=s=>`<input type="hidden" name="csrf" value="${h(s.csrf)}">`;
const n=v=>Number(v||0).toLocaleString("pt-BR");
const GRUPOS=[["diaria","Diárias","renovam todo dia"],["semanal","Semanais","renovam toda segunda"],["unica","Únicas","uma vez só"]];

function missaoHtml(session,m){
  const pct=Math.round(Math.min(m.feito,m.total)/m.total*100);
  const acao=m.resgatada?'<span class="bh-ms-ok">Resgatada</span>'
    :m.pronta?`<form method="post" action="/minha-conta/missoes">${csrf(session)}<input type="hidden" name="missao" value="${h(m.id)}"><button class="bh-ms-btn" type="submit">Resgatar</button></form>`
    :`<span class="bh-ms-prog">${m.feito}/${m.total}</span>`;
  return `<li class="bh-ms-item${m.pronta?" is-pronta":""}${m.resgatada?" is-feita":""}">
    <div class="bh-ms-txt"><div class="bh-ms-top"><b>${h(m.nome)}</b><span class="bh-ms-xp">+${n(m.xp)} XP</span></div>
      <span class="bh-ms-desc">${h(m.desc)}</span>
      <span class="bh-ms-bar" aria-hidden="true"><i data-p="${pct}"></i></span></div>
    <div class="bh-ms-acao">${acao}</div></li>`;
}

function missionsPage(session,{flash="",error=""}={}){
  const account=community.account(session.userId);
  const hub=hubData.hub(session.userId);
  const p=missions.painel(session.userId);
  const look=hub.look;
  const avatar=community.avatarUrl(account);
  const prox=p.proximo;
  const grupos=GRUPOS.map(([tipo,titulo,quando])=>{
    const lista=p.missoes.filter(m=>m.tipo===tipo);
    return `<section class="bh-ms-grupo" aria-labelledby="ms-${tipo}"><h3 id="ms-${tipo}">${titulo} <small>${quando}</small></h3><ul class="bh-ms-lista">${lista.map(m=>missaoHtml(session,m)).join("")}</ul></section>`;
  }).join("");
  const passe=p.passe.map(d=>{
    const estado=d.ganho?"ganho":prox&&d.n===prox.n?"proximo":"bloq";
    const rotulo=estado==="ganho"?"Ganho":estado==="proximo"?"Próximo":"Bloqueado";
    const rodape=d.ganho?`<span class="bh-ps-xp">${n(d.xp)} XP</span>`:`<span class="bh-ps-falta">faltam ${n(d.falta)} XP</span><small>≈ ${d.campeonatos} ${d.campeonatos===1?"campeonato":"campeonatos"}</small>`;
    return `<li class="bh-ps-nv is-${estado}"><span class="bh-ps-k">${rotulo}</span><b class="bh-ps-n">Nv ${d.n}</b><span class="bh-ps-tipo" data-tipo="${h(d.tipo.toLowerCase())}">${h(d.tipo)}</span><span class="bh-ps-premio">${h(d.premio)}</span>${rodape}</li>`;
  }).join("");
  const aviso=error?`<p class="bh-set-flash is-error" role="alert">${h(error)}</p>`:flash?`<p class="bh-set-flash" role="status">${h(flash)}</p>`:"";

  const body=`<div class="bh-set bh-ms">
  <div class="bh-wrap bh-ms-wrap">
    <a class="bh-set-back bh-ms-back" href="/minha-conta">← Voltar ao meu perfil</a>
    ${aviso}
    <section class="bh-ms-hero">
      <span class="bh-look-fundo" data-bh-vista data-fundo="${h(look.fundo)}" aria-hidden="true"><i></i><i></i><i></i></span>
      <span class="bh-hx-ava bh-look-ava bh-ms-ava" data-moldura="${h(look.moldura)}"><img src="${h(avatar)}" alt="" width="102" height="102" referrerpolicy="no-referrer"></span>
      <div class="bh-ms-who">
        <p class="bh-ap-k">MEU PERFIL · TEMPORADA 1</p>
        <h1 class="bh-ms-nome"><span class="bh-look-nome" data-efeito="${h(look.efeito)}">${h(account.display_name)}</span> <span class="bh-ms-nv">Nível ${p.nivel}</span></h1>
        <span class="bh-ms-xpbar" aria-hidden="true"><i data-p="${p.pct}"></i></span>
        <p class="bh-ms-xptxt"><b>${n(p.xp)} XP</b>${prox?` · faltam <b>${n(p.falta)} XP</b> para o nível ${prox.n} (${h(prox.premio)}) ≈ ${Math.ceil(p.falta/p.xpCampeonato)} campeonatos`:" · você chegou ao topo do passe"}</p>
      </div>
      <div class="bh-ms-stats"><span><b>${n(p.campeonatos)}</b><small>campeonatos</small></span><span><b>${n(p.xpMissoes)}</b><small>XP de missões</small></span></div>
    </section>

    <div class="bh-ms-cols">
      <div class="bh-ms-main"><h2>Missões</h2>${grupos}</div>
      <aside class="bh-ms-side">
        <h2>Como ganhar XP</h2>
        <dl class="bh-ms-como">
          <div class="is-destaque"><dt>Jogar um campeonato</dt><dd>+${n(p.xpCampeonato)} XP</dd></div>
          <div><dt>Missão diária</dt><dd>+20 a +80</dd></div>
          <div><dt>Missão semanal</dt><dd>+250</dd></div>
          <div><dt>Missões únicas</dt><dd>+50 a +150</dd></div>
        </dl>
        <p class="bh-ms-nota">O XP de campeonato é fixo: todo campeonato jogado vale o mesmo, ganhando ou perdendo.</p>
        <a class="bh-hx-setbtn bh-hx-setbtn--look" href="/minha-conta/aparencia">Usar o que ganhei em Aparência</a>
      </aside>
    </div>

    <section class="bh-ps" aria-labelledby="ps-t">
      <div class="bh-ps-h"><h2 id="ps-t">Passe da temporada</h2><p>De 5 em 5 níveis. Fundo, moldura e nome liberam em Aparência.</p></div>
      <ol class="bh-ps-lista">${passe}</ol>
    </section>
  </div>
</div>`;
  return c.page({title:"Missões",body,styles:["account.css","identity.css","player-hub.css"],scripts:["ui/aparencia.js"]});
}
module.exports={missionsPage};
