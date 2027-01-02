"use strict";
/*
 * Meu perfil › Missões. No topo, o passe da temporada (dono, 2 Jan 2027, modelo "Dez por vez"): uma coluna por nível, com o
 * prêmio grátis em cima e o do Passe Elite embaixo; 10 níveis por vez, com setas (no celular, 4 e arrastando com o dedo).
 * Passar o mouse ou tocar num prêmio abre o balão com o nome inteiro e quanto falta. Fundo preto com letras gigantes.
 * Embaixo, abas Diárias / Semanais / Únicas (uma por vez; sem JavaScript aparecem as três).
 * Resgatar não recarrega a página: ui/missoes.js manda o pedido por trás e anima
 * (+XP subindo, faíscas, barra enchendo, prêmio abrindo). Sem JavaScript o formulário funciona igual.
 * Dados em src/missions.js. Visual em web/missoes.css.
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

const SETA=d=>`<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${d}"/></svg>`;
// Nome curto para caber embaixo do ícone; o nome inteiro fica no balão e para leitor de tela.
const curto=t=>t.replace(/^Vale-inscrição \+ moldura.*/,"Vale + moldura").replace(/(?<!^Vale) \+ .*/,"").replace(" de desconto na loja"," na loja").replace("vales-inscrição","vales").replace("Vale-inscrição de","Vale").replace("Vale-inscrição","Vale").replace(" de HIDRA Optimizer"," de HIDRA").replace("Nome em gradiente","Nome").replace(/^Fundo (?=\S+ \S)/,"").replace(/^Moldura (?=.{11,})/,"").replace("-","-\u2060");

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
  const niveis=missions.NIVEIS.map(d=>({n:d.n,xp:d.xp}));
  // Cada ícone mostra o item de verdade (a moldura no seu avatar, o seu nome com o efeito, o fundo animado);
  // cupom, vale e HIDRA viram número.
  const avatar=community.avatarUrl(account);
  const nome=Array.from(String(account.display_name||"Nick").split(/\s+/)[0]||"Nick").slice(0,8),nick=h(nome.join(""));
  const {assetUrl}=require("../../src/static-assets");
  const ficha=(tipo,valor,nota)=>`<span class="bh-mv-tk is-${tipo}"><b>${h(valor)}</b><small>${nota}</small></span>`;
  const previa=d=>{
    const look=d.look||{};
    if(look.moldura)return `<span class="bh-mv-pv-ava bh-look-ava" data-moldura="${h(look.moldura)}"><img src="${h(avatar)}" alt="" width="44" height="44" loading="lazy" referrerpolicy="no-referrer"></span>`;
    if(look.efeito)return `<span class="bh-look-nome bh-mv-pv-nome" data-c="${Math.max(4,nome.length)}" data-efeito="${h(look.efeito)}">${nick}</span>`;
    if(look.fundo)return `<span class="bh-look-fundo" data-bh-vista data-fundo="${h(look.fundo)}"><i></i><i></i><i></i></span>`;
    if(d.box)return `<img class="bh-mv-pv-box" src="${assetUrl(`images/caixa-${d.box}-p.webp`)}" alt="" width="84" height="60" loading="lazy">`;
    if(d.cupom)return ficha("cupom",d.cupom,"off");
    if(d.hermes)return ficha("hidra",`${parseInt(d.hermes,10)}d`,"hidra");
    return ficha("vale",d.vale||"1","vale");
  };
  const E=p.elite,eliteDe=new Map(E.trilha.map(d=>[d.n,d]));
  const estadoDe=d=>d.ganho?"ganho":prox&&d.n===prox.n?"proximo":"bloq";
  const premio=(d,elite)=>{
    const semElite=elite&&!E.tem;
    return `<button type="button" class="bh-mv-p${elite?" bh-mv-p--elite":""} is-${semElite?"bloq":estadoDe(d)}" data-mv-nv="${d.n}"${elite?" data-mv-elite":""}>
        <span class="bh-mv-ic" aria-hidden="true"><span class="bh-mv-z">${previa(d)}</span></span><i class="bh-mv-selo" aria-hidden="true">${CHECK}</i>
        <span class="bh-mv-tx" aria-hidden="true">${h(curto(d.premio))}</span>
        <span class="bh-visually-hidden"><span data-mv-nome>${h(d.premio)}</span>. Nível ${d.n}${elite?" do Elite":""}: <span class="bh-mv-info">${semElite?"Só com o Elite":d.ganho?"Ganho":`Faltam ${n(d.falta)} XP`}</span></span></button>`;
  };
  const colunas=p.passe.map(d=>`<li class="bh-mv-nv">
      ${premio(d,false)}
      <b class="bh-mv-nvn is-${estadoDe(d)}" data-mv-nv="${d.n}"><span class="bh-visually-hidden">Nível </span>${d.n}</b>
      ${eliteDe.has(d.n)?premio(eliteDe.get(d.n),true):""}</li>`).join("");
  const referrals=require("../../src/referrals");
  const vende=!E.tem||E.renova,saldo=vende?referrals.balance(session.userId).available:0;
  const ate=E.tem?new Date(E.ate).toLocaleDateString("pt-BR",{day:"numeric",month:"short",timeZone:"America/Sao_Paulo"}).replace(/\./g,"").replace(/ de (.)/,(_,l)=>" "+l.toUpperCase()):"";
  const comprar=(E.tem?`<span class="bh-mv-elite-on">Elite até ${h(ate)}</span>`:"")
    +(!vende?"":`<details class="bh-mv-elite-buy"><summary>${E.tem?"Renovar":`<span>Assinar&nbsp;</span>Elite, ${h(referrals.money(E.preco))}`}</summary>
      <div class="bh-mv-elite-pop"><b>${E.tem?"Mais 30 dias de Passe Elite":"Passe Elite por 30 dias"}</b>
        <ul><li>10 Sem Taxa para a Partida Valendo</li><li>Selo de verificado no perfil</li><li>2 Box básicas por dia</li><li>1 Box a cada partida na fila</li><li>Abrir Box com o saldo</li><li>${E.trilha.length} prêmios da trilha Elite</li></ul>
        <p>Não renova sozinho. O que você ganhar continua seu.</p>
        <p class="bh-mv-elite-saldo">Saldo da carteira: <b>${h(referrals.money(saldo))}</b></p>
        ${saldo>=E.preco?`<form method="post" action="/minha-conta/missoes">${csrf(session)}<input type="hidden" name="missao" value="elite"><button class="bh-mv-elite-ok" type="submit">Pagar ${h(referrals.money(E.preco))} com a carteira</button></form>`
          :`<button type="button" class="bh-mv-elite-ok" data-wallet-open data-wallet-tab="dep" aria-haspopup="dialog">Depositar na carteira</button><small>Faltam ${h(referrals.money(E.preco-saldo))} no saldo.</small>`}
      </div></details>`);
  const aviso=error?`<p class="bh-set-flash is-error" role="alert">${h(error)}</p>`:flash?`<p class="bh-set-flash" role="status">${h(flash)}</p>`:"";
  const frase=prox?`Faltam <b>${n(p.falta)} XP</b>`:"Nível máximo";

  const body=`<div class="bh-set bh-mv" data-mv data-elite="${E.tem?1:0}" data-xp="${p.xp}" data-niveis="${h(JSON.stringify(niveis))}">
  <div class="bh-mv-letras" aria-hidden="true"><b>Passe</b><b>N. 1</b></div>
  <div class="bh-wrap bh-mv-wrap">
    <a class="bh-set-back bh-mv-back" href="/minha-conta">Voltar ao meu perfil</a>
    ${aviso}
    <section class="bh-mv-passe" data-mv-hero aria-labelledby="mv-passe-t">
      <div class="bh-mv-cab">
        <h1 id="mv-passe-t">Passe da temporada 1</h1>
        <div class="bh-mv-xpl"><b data-mv-nivel>Nível ${p.nivel}</b><span class="bh-mv-linha" aria-hidden="true"><i data-mv-barra></i></span><span data-mv-texto>${frase}</span></div>
        <div class="bh-mv-todas">
          ${comprar}
          <form method="post" action="/minha-conta/missoes" data-mv-form data-mv-todas>${csrf(session)}<input type="hidden" name="missao" value="todas"><button class="bh-mv-todasbtn" type="submit"${p.prontas?"":" disabled"}>Resgatar todas<span data-mv-prontas>${p.prontas?` · ${p.prontas}`:""}</span></button></form>
        </div>
      </div>
      <div class="bh-mv-esteira">
        <button type="button" class="bh-mv-seta is-volta" data-mv-seta="-1" aria-label="Níveis anteriores" hidden>${SETA("M15 5l-7 7 7 7")}</button>
        <ol class="bh-mv-niveis" data-mv-faixa aria-label="Prêmios de cada nível: grátis em cima, Passe Elite embaixo">${colunas}</ol>
        <button type="button" class="bh-mv-seta is-vai" data-mv-seta="1" aria-label="Próximos níveis" hidden>${SETA("M9 5l7 7-7 7")}</button>
        <div class="bh-mv-balao" data-mv-balao hidden></div>
      </div>
      <div class="bh-mv-paginas" data-mv-paginas role="group" aria-label="Ir para os níveis" hidden></div>
    </section>

    <div class="bh-mv-abas" role="tablist" aria-label="Missões" data-mv-abas hidden>${abas}</div>
    <div class="bh-mv-grupos">${grupos}</div>
    <p class="bh-mv-nota">Cada campeonato jogado vale +${n(p.xpCampeonato)} XP. Fundo, moldura e nome você usa em <a href="/minha-conta/aparencia">Aparência</a>. As Box que você ganhar aqui abrem em <a href="/minha-conta/boxes">Boxes</a>.</p>
  </div>
</div>`;
  return c.page({title:"Missões",body,styles:["account.css","identity.css","player-hub.css","missoes.css"],scripts:["ui/missoes.js"]});
}
module.exports={missionsPage};
