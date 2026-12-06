"use strict";
/*
 * Meu perfil › Missões (dono, 2026-12-06, layout 8 "Passe em destaque"). Abre pelo menu do perfil.
 * No topo, o passe da temporada como uma vitrine dos 7 prêmios, com a barra da temporada.
 * Embaixo, abas Diárias / Semanais / Únicas (uma por vez; sem JavaScript aparecem as três).
 * Resgatar não recarrega a página: ui/missoes.js manda o pedido por trás e anima
 * (+XP subindo, faíscas, barra enchendo, prêmio abrindo). Sem JavaScript o formulário funciona igual.
 * Dados em src/missions.js.
 */
const c=require("./index");
const {html:h}=require("../../src/security");
const community=require("../../src/community");
const missions=require("../../src/missions");

const csrf=s=>`<input type="hidden" name="csrf" value="${h(s.csrf)}">`;
const n=v=>Number(v||0).toLocaleString("pt-BR");
const GRUPOS=[["diaria","Diárias","renovam todo dia"],["semanal","Semanais","renovam toda segunda"],["unica","Únicas","uma vez só"]];
const CHECK='<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M5 12l5 5L20 7"/></svg>';

// Ícone de cada missão (texto, sem imagem: a CSP não deixa nada de fora).
const ICONE={entrar:"⌂",jogar_hoje:"▶",abates_hoje:"✛",top3_hoje:"♛",hidra_hoje:"⛨",cinco_semana:"▶",vencer_semana:"♛",abates_semana:"✛",
  guilda_semana:"⚑",diarias_semana:"✓",handle:"@",guilda:"⚑",perfil:"☺",setup:"⌨",aparencia:"✦",primeiro_camp:"★"};

function missaoHtml(session,m){
  const pct=Math.round(Math.min(m.feito,m.total)/m.total*100);
  const estado=m.resgatada?"feita":m.pronta?"pronta":"andando";
  const acao=m.resgatada?`<span class="bh-mv-ok">${CHECK}Feita</span>`
    :m.pronta?`<form method="post" action="/minha-conta/missoes" data-mv-form>${csrf(session)}<input type="hidden" name="missao" value="${h(m.id)}"><button class="bh-mv-btn" type="submit">Resgatar</button></form>`
    :"";
  return `<li class="bh-mv-item is-${estado}" data-mv-item="${h(m.id)}" data-xp="${m.xp}" title="${h(m.desc)}">
    <span class="bh-mv-ico" aria-hidden="true">${ICONE[m.id]||"★"}</span>
    <b class="bh-mv-nm">${h(m.nome)}</b>
    <span class="bh-mv-bar" aria-hidden="true"><i data-p="${pct}"></i></span>
    <span class="bh-mv-prog">${n(Math.min(m.feito,m.total))}/${n(m.total)}</span>
    <span class="bh-mv-xp">+${n(m.xp)} XP</span>
    <div class="bh-mv-acao">${acao}</div></li>`;
}

// "o cupom", "a moldura", "o Hermes": nome do próximo prêmio dentro da frase do topo.
const premioNome=t=>(t==="Moldura"?"a ":"o ")+(t==="Hermes"?t:String(t).toLowerCase());

// Layout 8 (dono, 2026-12-06): o passe no topo como vitrine de prêmios; embaixo, uma aba por vez.
function missionsPage(session,{flash="",error=""}={}){
  const account=community.account(session.userId);
  const p=missions.painel(session.userId);
  const prox=p.proximo;
  const abas=GRUPOS.map(([tipo,titulo],i)=>{
    const prontas=p.missoes.filter(m=>m.tipo===tipo&&m.pronta&&!m.resgatada).length;
    return `<button type="button" class="bh-mv-aba" role="tab" id="mv-aba-${tipo}" aria-controls="mv-${tipo}" aria-selected="${i===0}" data-mv-aba="${tipo}">${titulo}<span class="bh-mv-conta" data-mv-conta="${tipo}"${prontas?"":" hidden"}>${prontas}</span></button>`;
  }).join("");
  const grupos=GRUPOS.map(([tipo,titulo,quando])=>{
    const lista=p.missoes.filter(m=>m.tipo===tipo);
    return `<section class="bh-mv-grupo" id="mv-${tipo}" role="tabpanel" aria-labelledby="mv-aba-${tipo}" data-mv-grupo="${tipo}"><p class="bh-mv-colh"><b>${titulo}</b><span>${quando}</span></p><ul class="bh-mv-lista">${lista.map(m=>missaoHtml(session,m)).join("")}</ul></section>`;
  }).join("");
  const niveis=missions.NIVEIS.map(d=>({n:d.n,xp:d.xp,premio:d.premio,tipo:d.tipo}));
  // Cada prêmio mostra o item de verdade (a moldura no seu avatar, o seu nome com o efeito,
  // o fundo animado, o cupom), em vez de um ícone genérico (dono, 2026-12-06).
  const avatar=community.avatarUrl(account);
  const nick=h(String(account.display_name||"Nick").split(/\s+/)[0].slice(0,10));
  const previa=d=>{
    const look=(missions.NIVEIS.find(x=>x.n===d.n)||{}).look||{};
    if(look.moldura)return `<span class="bh-mv-pv-ava bh-look-ava" data-moldura="${h(look.moldura)}"><img src="${h(avatar)}" alt="" width="44" height="44" loading="lazy" referrerpolicy="no-referrer"></span>${look.efeito?`<span class="bh-look-nome bh-mv-pv-nick" data-efeito="${h(look.efeito)}">${nick}</span>`:""}`;
    if(look.efeito)return `<span class="bh-look-nome bh-mv-pv-nome" data-efeito="${h(look.efeito)}">${nick}</span>`;
    if(look.fundo)return `<span class="bh-look-fundo" data-bh-vista data-fundo="${h(look.fundo)}"><i></i><i></i><i></i></span><span class="bh-mv-pv-cargo">Veterano</span>`;
    if(d.tipo==="Cupom")return `<span class="bh-mv-pv-cupom"><b>15%</b><small>OFF na loja</small></span>`;
    if(d.tipo==="Hermes")return `<span class="bh-mv-pv-hermes"><small>Hermes</small><b>7 dias</b></span>`;
    return `<span class="bh-mv-pv-cupom"><b>Vale</b><small>inscrição</small></span>`;
  };
  const CADEADO='<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true" focusable="false"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
  const passe=p.passe.map(d=>{
    const estado=d.ganho?"ganho":prox&&d.n===prox.n?"proximo":"bloq";
    return `<li class="bh-mv-nv is-${estado}" data-mv-nv="${d.n}">
      <span class="bh-mv-pv" aria-hidden="true">${previa(d)}<i class="bh-mv-selo is-ok">${CHECK}</i><i class="bh-mv-selo is-lock">${CADEADO}</i></span>
      <span class="bh-mv-nvn">Nível ${d.n} · <b>${h(d.tipo)}</b></span><small>${h(d.premio)}</small><span class="bh-mv-info">${d.ganho?"Ganho":`faltam ${n(d.falta)} XP`}</span></li>`;
  }).join("");
  const aviso=error?`<p class="bh-set-flash is-error" role="alert">${h(error)}</p>`:flash?`<p class="bh-set-flash" role="status">${h(flash)}</p>`:"";
  const frase=prox?`<b>Nível ${p.nivel}</b> · faltam <b>${n(p.falta)} XP</b> para ${h(premioNome(prox.tipo))}`:`<b>Nível ${p.nivel}</b> · você chegou ao topo do passe`;

  const body=`<div class="bh-set bh-mv" data-mv data-xp="${p.xp}" data-xp-camp="${p.xpCampeonato}" data-niveis="${h(JSON.stringify(niveis))}">
  <div class="bh-wrap bh-mv-wrap">
    <a class="bh-set-back bh-mv-back" href="/minha-conta">← Voltar ao meu perfil</a>
    ${aviso}
    <section class="bh-mv-passe" data-mv-hero aria-labelledby="mv-passe-t">
      <div class="bh-mv-passeh">
        <div class="bh-mv-passet"><span class="bh-mv-eyebrow" id="mv-passe-t">Passe da temporada 1 · ${h(account.display_name)}</span>
          <h1 class="bh-mv-frase" data-mv-texto>${frase}</h1>
          <small class="bh-mv-sub"><b data-mv-total>${n(p.xp)} XP</b> · cada campeonato jogado vale +${n(p.xpCampeonato)} XP · fundo, moldura e nome liberam em <a href="/minha-conta/aparencia">Aparência</a></small></div>
        <div class="bh-mv-todas">
          <form method="post" action="/minha-conta/missoes" data-mv-form data-mv-todas>${csrf(session)}<input type="hidden" name="missao" value="todas"><button class="bh-mv-todasbtn" type="submit"${p.prontas?"":" disabled"}>Resgatar todas<span data-mv-prontas>${p.prontas?` · ${p.prontas}`:""}</span></button></form>
        </div>
      </div>
      <span class="bh-mv-linha" aria-hidden="true"><i data-mv-trilha></i></span>
      <ol class="bh-mv-premios">${passe}</ol>
    </section>

    <div class="bh-mv-abas" role="tablist" aria-label="Missões" data-mv-abas hidden>${abas}</div>
    <div class="bh-mv-grupos">${grupos}</div>
  </div>
</div>`;
  return c.page({title:"Missões",body,styles:["account.css","identity.css","player-hub.css"],scripts:["ui/missoes.js"]});
}
module.exports={missionsPage};
