"use strict";
/*
 * Meu perfil › Missões (dono, 2026-12-06, layout "Missões v2"). Abre pelo menu do perfil.
 * Tudo numa tela: topo baixo com nível e barra de XP, as missões em 3 colunas (5 diárias,
 * 5 semanais e as únicas) e o passe da temporada como uma trilha de 7 degraus.
 * Resgatar não recarrega a página: ui/missoes.js manda o pedido por trás e anima
 * (+XP subindo, faíscas, barra enchendo, nível pulando). Sem JavaScript o formulário funciona igual.
 * Dados em src/missions.js.
 */
const c=require("./index");
const {html:h}=require("../../src/security");
const community=require("../../src/community");
const hubData=require("../../src/player-hub");
const missions=require("../../src/missions");

const csrf=s=>`<input type="hidden" name="csrf" value="${h(s.csrf)}">`;
const n=v=>Number(v||0).toLocaleString("pt-BR");
const GRUPOS=[["diaria","Diárias","renovam todo dia"],["semanal","Semanais","renovam toda segunda"],["unica","Únicas","uma vez só"]];
const CHECK='<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M5 12l5 5L20 7"/></svg>';

function missaoHtml(session,m){
  const pct=Math.round(Math.min(m.feito,m.total)/m.total*100);
  const estado=m.resgatada?"feita":m.pronta?"pronta":"andando";
  const acao=m.resgatada?`<span class="bh-mv-ok">${CHECK}Feita</span>`
    :m.pronta?`<form method="post" action="/minha-conta/missoes" data-mv-form>${csrf(session)}<input type="hidden" name="missao" value="${h(m.id)}"><button class="bh-mv-btn" type="submit">Resgatar</button></form>`
    :`<span class="bh-mv-prog">${n(Math.min(m.feito,m.total))}/${n(m.total)}</span>`;
  return `<li class="bh-mv-item is-${estado}" data-mv-item="${h(m.id)}" data-xp="${m.xp}" title="${h(m.desc)}">
    <div class="bh-mv-txt"><div class="bh-mv-top"><b>${h(m.nome)}</b><span class="bh-mv-xp">+${n(m.xp)}</span></div>
      <span class="bh-mv-bar" aria-hidden="true"><i data-p="${pct}"></i></span></div>
    <div class="bh-mv-acao">${acao}</div></li>`;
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
    return `<section class="bh-mv-col" aria-labelledby="mv-${tipo}"><p class="bh-mv-colh"><b id="mv-${tipo}">${titulo}</b><span>${quando}</span></p><ul class="bh-mv-lista">${lista.map(m=>missaoHtml(session,m)).join("")}</ul></section>`;
  }).join("");
  const niveis=missions.NIVEIS.map(d=>({n:d.n,xp:d.xp,premio:d.premio,tipo:d.tipo}));
  const passe=p.passe.map(d=>{
    const estado=d.ganho?"ganho":prox&&d.n===prox.n?"proximo":"bloq";
    return `<li class="bh-mv-nv is-${estado}" data-mv-nv="${d.n}"><span class="bh-mv-bola">${d.n}</span><b>${h(d.tipo)}</b><small>${h(d.premio)}</small><span class="bh-mv-info">${d.ganho?"Ganho":`faltam ${n(d.falta)} XP`}</span></li>`;
  }).join("");
  const aviso=error?`<p class="bh-set-flash is-error" role="alert">${h(error)}</p>`:flash?`<p class="bh-set-flash" role="status">${h(flash)}</p>`:"";

  const body=`<div class="bh-set bh-mv" data-mv data-xp="${p.xp}" data-xp-camp="${p.xpCampeonato}" data-niveis="${h(JSON.stringify(niveis))}">
  <div class="bh-wrap bh-mv-wrap">
    <a class="bh-set-back bh-mv-back" href="/minha-conta">← Voltar ao meu perfil</a>
    ${aviso}
    <section class="bh-mv-hero" data-mv-hero>
      <span class="bh-look-fundo" data-bh-vista data-fundo="${h(look.fundo)}" aria-hidden="true"><i></i><i></i><i></i></span>
      <span class="bh-hx-ava bh-look-ava bh-mv-ava" data-moldura="${h(look.moldura)}"><img src="${h(avatar)}" alt="" width="72" height="72" referrerpolicy="no-referrer"></span>
      <div class="bh-mv-who">
        <h1 class="bh-mv-nome"><span class="bh-look-nome" data-efeito="${h(look.efeito)}">${h(account.display_name)}</span><span class="bh-mv-nv-pill" data-mv-nivel>Nível ${p.nivel}</span><small>Temporada 1</small></h1>
        <span class="bh-mv-xpbar" aria-hidden="true"><i data-p="${p.pct}" data-mv-barra></i></span>
        <p class="bh-mv-xptxt" data-mv-texto><b>${n(p.xp)} XP</b>${prox?` · faltam <b>${n(p.falta)} XP</b> para o nível ${prox.n} (${h(prox.premio)}) ≈ ${Math.ceil(p.falta/p.xpCampeonato)} campeonatos`:" · você chegou ao topo do passe"}</p>
      </div>
      <div class="bh-mv-todas">
        <span data-mv-prontas>${p.prontas?`${p.prontas} ${p.prontas===1?"pronta":"prontas"} para resgatar`:"Tudo resgatado"}</span>
        <form method="post" action="/minha-conta/missoes" data-mv-form data-mv-todas>${csrf(session)}<input type="hidden" name="missao" value="todas"><button class="bh-mv-todasbtn" type="submit"${p.prontas?"":" disabled"}>Resgatar todas</button></form>
      </div>
    </section>

    <div class="bh-mv-cols">${grupos}</div>

    <section class="bh-mv-passe" aria-labelledby="mv-passe-t">
      <div class="bh-mv-passeh"><b id="mv-passe-t">Passe da temporada</b><span>Cada campeonato jogado = +${n(p.xpCampeonato)} XP fixos · fundo, moldura e nome liberam em <a href="/minha-conta/aparencia">Aparência</a></span></div>
      <div class="bh-mv-trilha"><span class="bh-mv-linha" aria-hidden="true"><i data-mv-trilha></i></span><ol>${passe}</ol></div>
    </section>
  </div>
</div>`;
  return c.page({title:"Missões",body,styles:["account.css","identity.css","player-hub.css"],scripts:["ui/missoes.js"]});
}
module.exports={missionsPage};
