"use strict";
/* Telas da Partida Valendo (dono, 20 Dez 2026). Regras e dinheiro em src/partida-valendo.js. */
const c=require("./index");
const {html:h,money}=require("../../src/security");
const {findGame}=require("../../src/games");
const pv=require("../../src/partida-valendo");

const csrf=s=>`<input type="hidden" name="csrf" value="${h(s.csrf)}">`;
const reais=cents=>money(cents).replace(",00","");
const LADO=["","Time A","Time B"];
const STATUS={aberta:"Esperando jogadores",pagando:"Esperando pagamento",liberada:"Valendo",resultado:"Esperando resultado",
  disputa:"Com a staff",finalizada:"Encerrada",cancelada:"Cancelada"};
const ERROS={saldo:"Saldo insuficiente na carteira. Pague com Pix ou deposite.",pix:"Não foi possível abrir o Pix agora. Tente de novo."};

function avatar(p){
  const ini=String(p.name||"?").trim().slice(0,2).toUpperCase();
  return p.avatar?`<img class="bh-pv-av" src="${h(p.avatar)}" alt="" loading="lazy" referrerpolicy="no-referrer">`:`<span class="bh-pv-av" aria-hidden="true">${h(ini)}</span>`;
}
const flash=(ok,erro)=>erro?`<p class="bh-pv-flash is-err" role="alert">${h(ERROS[erro]||erro)}</p>`:ok?`<p class="bh-pv-flash" role="status">${h(ok)}</p>`:"";
const pill=st=>`<span class="bh-pv-st is-${h(st)}">${h(STATUS[st]||st)}</span>`;

/** Pagar a parte: carteira primeiro; sem saldo, Pix (o depósito paga sozinho quando cair). */
function payButtons(session,{id,lado,valor,acao,saldo,label}){
  const enough=saldo>=valor;
  return `<div class="bh-pv-pay">
    <form method="post" action="${acao}">${csrf(session)}<input type="hidden" name="id" value="${Number(id)}">${lado?`<input type="hidden" name="lado" value="${Number(lado)}">`:""}
      <button class="bh-pv-btn is-main" type="submit"${enough?"":" disabled"}>${h(label||"Pagar")} ${h(reais(valor))} com a carteira</button></form>
    <form method="post" action="/valendo/pix">${csrf(session)}<input type="hidden" name="id" value="${Number(id)}">${lado?`<input type="hidden" name="lado" value="${Number(lado)}">`:""}
      <button class="bh-pv-btn is-pix" type="submit">Pagar com Pix</button></form>
    ${enough?"":`<small>Sua carteira tem ${h(reais(saldo))}. Com Pix, você entra assim que o pagamento cair.</small>`}
  </div>`;
}

/* ---------------- lobby (página do jogo) ----------------
 * Lobby da Partida Valendo (dono, 20 Dez 2026, modelo 2 do quadro + estados do 6, 7 e 8), em tela cheia:
 * sem cabeçalho e rodapé do site. Abas X1 / Duo / Trio / Squad / Sala personalizada no topo, cartões lado a lado
 * (como o Valorant) e embaixo SQUAD · JOGAR · VALOR (cada caixa abre inteira ao clicar). O "+" abre a lista de
 * amigos para chamar ou adicionar; o código da equipe fica escondido no canto direito. Avisos flutuam por cima. */
const MODOS=[["1","X1"],["2","Duo"],["3","Trio"],["4","Squad"],["sala","Sala personalizada"]];
function artOf(id){let n=0;for(const ch of String(id))n=(n*31+ch.charCodeAt(0))>>>0;return `/images/valendo-p${n%5+1}.webp`;}
function nivelOf(id){try{return require("../../src/missions").nivelAtual(String(id));}catch{return null;}}
function card(p,{me=false,cap=false,status=""}={}){
  const nv=nivelOf(p.id);
  return `<div class="bh-lob-card${me?" is-me":""}"><img src="${h(artOf(p.id))}" alt="" loading="lazy" decoding="async">
    ${status?`<span class="bh-lob-ready${status==="falta"?" is-wait":""}">${status==="falta"?"FALTA PAGAR":status==="pago"?"PAGO ✓":"PRONTO"}</span>`:""}${cap?'<span class="bh-lob-crown" aria-label="Capitão">♛</span>':""}
    <div class="bh-lob-nick">${p.avatar?`<img class="bh-lob-av" src="${h(p.avatar)}" alt="" referrerpolicy="no-referrer">`:""}<b>${h(p.name||"Jogador")}</b><small>${nv?`Nível ${nv}`:""}${cap?(nv?" · ":"")+"Capitão":""}</small></div></div>`;
}
/** Vaga: o "+" abre a lista de amigos. Chamado e ainda sem resposta: mostra quem foi chamado. */
function plusSlot({abre=true,chamado=null}={}){
  if(chamado)return `<div class="bh-lob-card is-empty is-call">${chamado.avatar?`<img class="bh-lob-call-av" src="${h(chamado.avatar)}" alt="" referrerpolicy="no-referrer">`:'<span class="bh-lob-plus" aria-hidden="true">…</span>'}
    <span class="bh-lob-inv">Chamando</span><b class="bh-lob-call-n">${h(chamado.name)}</b><span class="bh-lob-dots" aria-hidden="true"><i></i><i></i><i></i></span></div>`;
  const inner=`<span class="bh-lob-plus" aria-hidden="true">+</span><span class="bh-lob-inv">${abre?"Convidar":"Vaga"}</span>`;
  return abre?`<button class="bh-lob-card is-empty" type="button" data-pv-open="pv-amigos" aria-haspopup="dialog">${inner}</button>`:`<div class="bh-lob-card is-empty">${inner}</div>`;
}
/** Coloca você no meio, como no Valorant. */
function centro(meHtml,outros,n){const pos=n<=2?0:1,arr=[...outros];arr.splice(pos,0,meHtml);return arr.slice(0,Math.max(n,1)).join("");}
/** Aviso flutuante (não empurra a tela): some sozinho. */
const toast=(ok,erro)=>erro?`<div class="bh-lob-toast is-err" role="alert" data-pv-toast><b>!</b><span>${h(ERROS[erro]||erro)}</span><button type="button" aria-label="Fechar aviso" data-pv-toast-x>×</button></div>`
  :ok?`<div class="bh-lob-toast" role="status" data-pv-toast><b>✓</b><span>${h(ok)}</span><button type="button" aria-label="Fechar aviso" data-pv-toast-x>×</button></div>`:"";
/** Caixa que abre inteira ao clicar (Squad, Valor). */
function caixa({label,value,chip="Trocar",itens,cls=""}){
  return `<details class="bh-lob-box is-dd${cls}" data-gf-dd><summary><small>${h(label)}</small><b>${h(value)}</b><span class="bh-lob-tr">${h(chip)}</span></summary>
    <div class="bh-lob-menu" role="menu">${itens}</div></details>`;
}
const itemLink=(href,txt,{on=false,sub=""}={})=>`<a role="menuitem" href="${h(href)}"${on?' aria-current="true"':""}>${h(txt)}${sub?` <small>${h(sub)}</small>`:""}</a>`;
const itemPost=(session,action,campos,txt,{on=false,off=false,sub="",cls=""}={})=>`<form method="post" action="${action}">${csrf(session)}${Object.entries(campos).map(([k,v])=>`<input type="hidden" name="${k}" value="${h(v)}">`).join("")}
  <button role="menuitem" type="submit"${cls?` class="${cls}"`:""}${on?' aria-current="true"':""}${off||on?" disabled":""}>${h(txt)}${sub?` <small>${h(sub)}</small>`:""}</button></form>`;
const itemInfo=txt=>`<p class="bh-lob-menu-info">${h(txt)}</p>`;

function amigosDialog(session,gameId,{n,v,sq,pend}){
  let lista=[];try{lista=require("../../src/social").friends(session.userId).friends||[];}catch{}
  const noSquad=new Set(sq?sq.membros.map(m=>m.id):[]),chamados=new Set(pend);
  const vagas=sq?Math.max(0,sq.porTime-sq.membros.length-pend.length):Math.max(0,Number(n)-1);
  const item=f=>{
    const st=noSquad.has(f.id)?'<span class="bh-lob-fr-st">No squad</span>':chamados.has(f.id)?'<span class="bh-lob-fr-st is-call">Chamado</span>'
      :vagas<=0?'<span class="bh-lob-fr-st">Sem vaga</span>'
      :`<form method="post" action="/valendo/convidar">${csrf(session)}<input type="hidden" name="jogo" value="${h(gameId)}"><input type="hidden" name="para" value="${h(f.id)}">
        <input type="hidden" name="por_time" value="${h(n)}"><input type="hidden" name="valor" value="${v/100}"><button class="bh-lob-fr-call" type="submit">Chamar</button></form>`;
    return `<li class="bh-lob-fr" data-pv-name="${h(String(f.name||"").toLowerCase())}"><span class="bh-lob-fr-av${f.online?" is-on":""}">${avatar(f)}</span>
      <span class="bh-lob-fr-m"><b>${h(f.name)}</b><small>${f.online?"Online":"Offline"}</small></span>${st}</li>`;
  };
  return `<dialog class="bh-lob-dlg" id="pv-amigos" aria-labelledby="pv-amigos-t">
    <form method="dialog" class="bh-lob-dlg-x"><button aria-label="Fechar">×</button></form>
    <h2 id="pv-amigos-t">Chamar para o squad</h2>
    <p class="bh-lob-dlg-sub">${h(pv.NOME_FILA[n]||"Duo")} · ${h(reais(v))} por jogador · ${vagas>0?`${vagas} vaga${vagas>1?"s":""} livre${vagas>1?"s":""}`:"squad completo"}. Quem aceitar entra no seu squad.</p>
    ${lista.length>5?`<label class="bh-visually-hidden" for="pv-filtro">Procurar amigo</label><input class="bh-lob-dlg-in" id="pv-filtro" type="search" placeholder="Procurar amigo" data-pv-filter autocomplete="off">`:""}
    <ul class="bh-lob-frs">${lista.length?lista.map(item).join(""):`<li class="bh-lob-fr-empty">Você ainda não tem amigos aqui. Adicione pelo nick ou ID logo abaixo.</li>`}</ul>
    <form method="post" action="/valendo/amigo" class="bh-lob-add">${csrf(session)}<input type="hidden" name="jogo" value="${h(gameId)}"><input type="hidden" name="por_time" value="${h(n)}"><input type="hidden" name="valor" value="${v/100}">
      <label for="pv-add"><small>Adicionar amigo</small></label><div><input class="bh-lob-dlg-in" id="pv-add" name="alvo" required minlength="2" maxlength="40" placeholder="Nick ou ID do jogador" autocomplete="off" spellcheck="false"><button type="submit">Adicionar</button></div></form>
  </dialog>`;
}

function codigoEquipe(session,gameId,sq){
  const mask=sq?sq.codigo.replace(/^(SQ-).*/,"$1••••••"):"";
  return `<details class="bh-lob-team" data-gf-dd><summary><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm-8 0a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm0 2c-2.7 0-8 1.3-8 4v3h10v-3c0-1.1.4-2.1 1.2-3-.9-.6-2-1-3.2-1Zm8 0c-2.7 0-8 1.3-8 4v3h16v-3c0-2.7-5.3-4-8-4Z"/></svg>
      <span>Código da equipe</span>${sq?`<code>${h(mask)}</code>`:""}</summary>
    <div class="bh-lob-pop">
      ${sq?`<small>Código da sua equipe</small><div class="bh-lob-code-row"><code data-pv-code="${h(sq.codigo)}" data-pv-mask="${h(mask)}">${h(mask)}</code>
        <button type="button" data-pv-reveal aria-pressed="false">Mostrar</button><button type="button" data-pv-copy="${h(sq.codigo)}">Copiar</button></div>
        <p>Quem tiver o código entra no seu squad. Ele fica escondido para ninguém ver na live.</p>`:`<p>Você ainda não tem equipe. Chame alguém no + ou entre na equipe de um amigo.</p>`}
      <form method="post" action="/valendo/squad/entrar">${csrf(session)}<input type="hidden" name="jogo" value="${h(gameId)}"><label for="pv-sq"><small>Entrar com código</small></label>
        <div class="bh-lob-code-in"><input id="pv-sq" name="codigo" placeholder="SQ-XXXXXX" maxlength="9" required autocomplete="off" spellcheck="false"><button type="submit">Entrar</button></div></form>
    </div></details>`;
}

function salasTela(session,gameId,{saldo,filtro,v,emSquad=false}){
  const todas=pv.abertas(gameId,60);
  const fx=["1","2","3","4"].includes(filtro)?Number(filtro):0;
  const lista=fx?todas.filter(p=>p.porTime===fx):todas;
  const conta=k=>todas.filter(p=>p.porTime===k).length;
  const base=`/jogo/${h(gameId)}/valendo?modo=sala`;
  const side=[["0","Todas",todas.length],...[1,2,3,4].map(k=>[String(k),pv.NOME_FORMATO[k],conta(k)])].map(([k,name,cnt])=>
    `<a class="bh-salas-f${String(fx)===k?" is-on":""}" href="${base}${k==="0"?"":"&f="+k}"${String(fx)===k?' aria-current="page"':""}><span>${h(name)}</span><b>${cnt}</b></a>`).join("");
  const row=p=>{const [A,B]=p.lados;const cap=(A.jogadores.find(j=>j.capitao)||A.jogadores[0]||{}).name||"Jogador";
    return `<li class="bh-salas-row"><span class="bh-salas-fmt">${h(p.formato)}</span>
      <span class="bh-salas-m"><b>${h(reais(p.valor))} <small>por jogador</small></b><small>Sala de ${h(cap)} · prêmio ${h(reais(p.premioPorJogador))} para cada um do time que ganhar</small></span>
      <span class="bh-salas-t"><i>Time A <b>${p.porTime-A.vagas}/${p.porTime}</b></i><i>Time B <b>${p.porTime-B.vagas}/${p.porTime}</b></i></span>
      <a class="bh-salas-go" href="/valendo/${p.id}">Entrar</a></li>`;};
  const fmt=[1,2,3,4].map(k=>`<label class="bh-salas-chip"><input type="radio" name="por_time" value="${k}"${k===(fx||1)?" checked":""}><span>${pv.NOME_FORMATO[k]}</span></label>`).join("");
  const body=`<section class="bh-salas" data-pv-auto><div class="bh-salas-bg" aria-hidden="true"></div>
    <header class="bh-salas-top"><h1>Salas personalizadas</h1><span>A lista atualiza sozinha</span>
      <a class="bh-salas-x" href="/jogo/${h(gameId)}/valendo" aria-label="Fechar e voltar ao lobby">×</a></header>
    <div class="bh-salas-grid">
      <nav class="bh-salas-side" aria-label="Formato">${side}</nav>
      <div class="bh-salas-main"><div class="bh-salas-head"><h2>Salas abertas</h2><span>${lista.length} sala${lista.length===1?"":"s"}</span>
          <a class="bh-salas-btn" href="${base}${fx?"&f="+fx:""}">Atualizar</a></div>
        <ul class="bh-salas-list">${lista.length?lista.map(row).join(""):`<li class="bh-salas-empty">Sem salas abertas. Crie agora!</li>`}</ul></div>
      <aside class="bh-salas-aside">
        <div class="bh-salas-card"><small>Sua carteira</small><div class="bh-salas-saldo"><b>${h(money(saldo))}</b></div>
          <p>Criar: você paga a sua parte na hora. Entrar: paga ao escolher o time. Sem taxa: quem ganhar leva tudo.</p>
          <button type="button" class="bh-salas-link" data-wallet-open>Adicionar saldo ›</button></div>
        <form class="bh-salas-card" method="post" action="/valendo/codigo">${csrf(session)}<input type="hidden" name="jogo" value="${h(gameId)}">
          <label for="pv-sala-cod"><small>Entrar por código</small></label>
          <div class="bh-salas-cod"><input id="pv-sala-cod" name="codigo" placeholder="PV-XXXXXX" maxlength="9" required autocomplete="off" spellcheck="false"><button type="submit">Entrar</button></div></form>
        <button type="button" class="bh-salas-criar" data-pv-open="pv-criar" aria-haspopup="dialog"><b>Criar sala</b><small>${saldo<pv.MIN_CENTS?"Você está sem saldo":"Você escolhe valor, formato e senha"}</small></button>
      </aside>
    </div></section>
    <dialog class="bh-lob-dlg is-criar" id="pv-criar" aria-labelledby="pv-criar-t">
      <form method="dialog" class="bh-lob-dlg-x"><button aria-label="Fechar">×</button></form>
      <h2 id="pv-criar-t">Criar sala</h2>
      <p class="bh-lob-dlg-sub">A senha só aparece para os jogadores quando todos pagarem. Você paga a sua parte ao criar.</p>
      ${emSquad?`<p class="bh-lob-dlg-note">Você está num squad da fila. Para criar uma sala, desfaça o squad na caixa Squad do lobby.</p>`:""}
      <form method="post" action="/valendo/criar" class="bh-salas-form">${csrf(session)}<input type="hidden" name="jogo" value="${h(gameId)}">
        <fieldset><legend>Quantos contra quantos</legend><div class="bh-salas-chips">${fmt}</div></fieldset>
        <label><small>Valor por jogador (R$)</small><input name="valor" inputmode="decimal" required placeholder="${v/100}" value="${v/100}" maxlength="7" autocomplete="off"></label>
        <div class="bh-salas-2"><label><small>Senha da sala</small><input name="senha" required minlength="3" maxlength="24" autocomplete="off" placeholder="ex.: rush123"></label>
          <label><small>ID da sala no jogo <i>(opcional)</i></small><input name="sala" maxlength="32" autocomplete="off" placeholder="ex.: 845120"></label></div>
        <button class="bh-salas-criar is-in" type="submit"><b>Criar e pagar</b><small>Sai da carteira na hora</small></button></form>
    </dialog>`;
  return body;
}

function hubPage(session,gameId,{saldo=0,ok="",erro="",modo="",valor="",filtro="",abrir=""}={}){
  const game=findGame(gameId);
  const me=session.userId;
  const ativa=pv.ativaDe(me);
  const sq=pv.verFila(pv.filaDe(me),me);
  const eu={id:me,name:session.name||session.username||"Você",avatar:session.avatar||""};
  try{Object.assign(eu,require("../../src/social").person(me,gameId)||{});eu.id=me;}catch{}
  const vals=pv.VALORES_FILA;
  const achou=ativa&&ativa.status==="pagando";
  let n=achou?String(ativa.por_time):String(modo)==="sala"?"sala":sq?String(sq.porTime):(MODOS.some(m=>m[0]===String(modo))?String(modo):"2");
  const v=sq?sq.valor:(vals.includes(Math.round(Number(valor)*100))?Math.round(Number(valor)*100):500);
  const page=(body,extra="")=>c.page({title:"Partida Valendo · "+(game?game.name:""),description:"Lobby da Partida Valendo do "+(game?game.name:""),
    body:body+toast(ok,erro)+extra,styles:["valendo.css"],scripts:["ui/valendo.js"],bare:true});
  if(n==="sala"&&!achou)return page(salasTela(session,gameId,{saldo,filtro,v,emSquad:Boolean(sq)}).replace("<dialog",abrir==="criar"?"<dialog data-pv-start-open":"<dialog"));
  const link=(m,val)=>`/jogo/${h(gameId)}/valendo?modo=${m}&valor=${val/100}`;
  const capMonta=sq&&sq.capitao&&sq.status==="montando";
  const pend=sq?pv.pendentesDoSquad(sq.id):[];
  // Abas: sem squad trocam a tela; com squad, o capitão troca o modo sem desfazer o time (só para um modo onde todos cabem).
  const tabs=`<nav class="bh-lob-tabs" aria-label="Modo">${MODOS.map(([id,name])=>{
      const on=n===id;
      if(id==="sala")return achou||(sq&&sq.status==="procurando")?`<span class="bh-lob-tab is-off" aria-disabled="true">${h(name)}</span>`:`<a class="bh-lob-tab" href="/jogo/${h(gameId)}/valendo?modo=sala">${h(name)}</a>`;
      if(on)return `<span class="bh-lob-tab is-on" aria-current="page">${h(name)}</span>`;
      if(achou||(sq&&!capMonta)||(sq&&Number(id)<sq.membros.length))return `<span class="bh-lob-tab is-off" aria-disabled="true">${h(name)}</span>`;
      if(sq)return `<form method="post" action="/valendo/mudar">${csrf(session)}<input type="hidden" name="jogo" value="${h(gameId)}"><input type="hidden" name="por_time" value="${id}"><button class="bh-lob-tab" type="submit">${h(name)}</button></form>`;
      return `<a class="bh-lob-tab" href="${link(id,v)}">${h(name)}</a>`;}).join("")}</nav>`;
  const top=`<header class="bh-lob-top"><a class="bh-lob-back" href="/jogo/${h(gameId)}">‹ Voltar <b>// Partida Valendo</b></a>
    <div class="bh-lob-right">${achou?"":codigoEquipe(session,gameId,sq)}<span class="bh-lob-wallet">Carteira <b>${h(money(saldo))}</b></span></div></header>`;
  let stage="",bar="",auto=false,dialogs="";
  if(achou){
    // Achou partida (modelo 8): os dois times com VS e cada um paga a parte.
    const vw=pv.ver(ativa,me);auto=true;
    const lado=L=>`<div class="bh-lob-side">${L.jogadores.map(j=>card(j,{me:j.id===me,cap:j.capitao,status:j.pago?"pago":"falta"})).join("")}</div>`;
    stage=`<p class="bh-lob-found">Partida encontrada! · ${h(vw.formato)} · ${h(reais(vw.valor))} por jogador · prêmio ${h(reais(vw.pote))}</p>
      <div class="bh-lob-cards is-vs n-${vw.porTime}">${lado(vw.lados[0])}<span class="bh-lob-vs" aria-hidden="true">VS</span>${lado(vw.lados[1])}</div>`;
    bar=vw.eu&&!vw.eu.pago
      ?`<form method="post" action="/valendo/pagar">${csrf(session)}<input type="hidden" name="id" value="${vw.id}"><button class="bh-lob-play" type="submit"${saldo<vw.valor?" disabled":""}><span>Pagar ${h(reais(vw.valor))}</span><small>Tempo para pagar <b data-pv-clock="${Number(vw.prazo)}">${pv.PRAZO_PAGAR_MIN}:00</b></small></button></form>
        <form method="post" action="/valendo/pix">${csrf(session)}<input type="hidden" name="id" value="${vw.id}"><button class="bh-lob-box is-btn" type="submit"><small>Ou pague com</small><b>Pix</b></button></form>`
      :`<div class="bh-lob-play is-wait is-paid"><span>Pago ✓</span><small>Esperando os outros · <b data-pv-clock="${Number(vw.prazo)}">${pv.PRAZO_PAGAR_MIN}:00</b></small></div>`;
    bar+=`<form method="post" action="/valendo/sair" class="bh-lob-quit">${csrf(session)}<input type="hidden" name="id" value="${vw.id}"><button type="submit">Desistir (cancela para todos)</button></form>`;
  }else{
    const N=Number(n),nome=pv.NOME_FILA[N];
    const podeChamar=!sq||capMonta;
    const membros=sq?sq.membros:[{...eu,capitao:true}];
    const meuCard=card(membros.find(m=>m.id===me)||eu,{me:true,cap:sq?sq.capitao:true,status:"pronto"});
    const outros=membros.filter(m=>m.id!==me).map(m=>card(m,{cap:m.capitao,status:"pronto"}));
    for(const id of pend)if(outros.length<N-1)outros.push(plusSlot({chamado:require("../../src/social").person(id,gameId)}));
    while(outros.length<N-1)outros.push(plusSlot({abre:podeChamar}));
    stage=`<div class="bh-lob-cards n-${N}">${centro(meuCard,outros,N)}</div>`;
    if(N>1&&podeChamar)dialogs+=amigosDialog(session,gameId,{n:N,v,sq,pend});
    if(sq)auto=true;
    const hid=k=>`<input type="hidden" name="jogo" value="${h(gameId)}">`;
    // SQUAD: a caixa toda abre o menu de modos
    let sqItens;
    if(!sq)sqItens=MODOS.slice(0,4).map(([id,name])=>itemLink(link(id,v),name,{on:id===n,sub:id==="1"?"sozinho":`${id} jogadores`})).join("")+itemLink(`/jogo/${gameId}/valendo?modo=sala`,"Sala personalizada",{sub:"com senha"});
    else if(capMonta)sqItens=MODOS.slice(0,4).map(([id,name])=>itemPost(session,"/valendo/mudar",{jogo:gameId,por_time:id},name,{on:Number(id)===N,off:Number(id)<sq.membros.length,sub:Number(id)<sq.membros.length?"não cabe o squad":id==="1"?"sozinho":`${id} jogadores`})).join("")
      +itemLink(`/jogo/${gameId}/valendo?modo=sala`,"Sala personalizada",{sub:"com senha"})+itemPost(session,"/valendo/squad/sair",{jogo:gameId},"Desfazer squad",{cls:"is-danger"});
    else if(sq.status==="procurando")sqItens=itemInfo(sq.capitao?"Cancele a busca para mudar o modo.":"Só o capitão muda o modo.")+(sq.capitao?"":itemPost(session,"/valendo/squad/sair",{jogo:gameId},"Sair do squad",{cls:"is-danger"}));
    else sqItens=itemInfo("Só o capitão muda o modo.")+itemPost(session,"/valendo/squad/sair",{jogo:gameId},"Sair do squad",{cls:"is-danger"});
    const sqBox=caixa({label:"Squad",value:sq?`${nome} · ${sq.membros.length}/${N}`:nome,itens:sqItens});
    // VALOR: a caixa toda abre os valores
    let vItens;
    if(!sq)vItens=vals.map(x=>itemLink(link(N,x),reais(x),{on:x===v,sub:"por jogador"})).join("");
    else if(capMonta)vItens=vals.map(x=>itemPost(session,"/valendo/mudar",{jogo:gameId,valor:x/100},reais(x),{on:x===v,sub:"por jogador"})).join("");
    else vItens=itemInfo(sq.status==="procurando"&&sq.capitao?"Cancele a busca para mudar o valor.":"Só o capitão muda o valor.");
    const valBox=caixa({label:"Valor",value:reais(v),itens:vItens,cls:" is-right"});
    // JOGAR (modelo 2) / procurando (modelo 7)
    const faltam=sq?sq.faltam:N-1;
    let play;
    if(sq&&sq.status==="procurando"){
      play=`<div class="bh-lob-play is-search" role="status"><span data-pv-since="${Number(sq.procurandoDesde)||Date.now()}">00:00</span><small>Procurando adversário · ${sq.naFila>1?`${sq.naFila} squads na fila`:"você é o primeiro na fila"}</small></div>
        ${sq.capitao?`<form method="post" action="/valendo/parar">${csrf(session)}${hid()}<button class="bh-lob-box is-btn is-cancel" type="submit"><b>Cancelar</b></button></form>`:""}`;
    }else if(faltam>0&&pend.length>=faltam){
      play=`<div class="bh-lob-play is-wait"><span>Jogar</span><small>Esperando ${pend.length>1?"os amigos aceitarem":"o amigo aceitar"} o convite</small></div>`;
    }else if(faltam>0){
      const resta=faltam-pend.length;
      play=podeChamar?`<button class="bh-lob-play" type="button" data-pv-open="pv-amigos" aria-haspopup="dialog"><span>Jogar</span><small>Chame mais ${resta} amigo${resta>1?"s":""} para jogar</small></button>`
        :`<div class="bh-lob-play is-wait"><span>Jogar</span><small>Falta${faltam>1?"m":""} ${faltam} no squad</small></div>`;
    }else if(sq){
      play=sq.capitao?`<form method="post" action="/valendo/procurar">${csrf(session)}${hid()}<input type="hidden" name="id" value="${sq.id}"><button class="bh-lob-play" type="submit"><span>Jogar</span><small>${h(reais(v))} por jogador · procurar partida</small></button></form>`
        :`<div class="bh-lob-play is-wait"><span>Jogar</span><small>Esperando o capitão apertar</small></div>`;
    }else{
      play=`<form method="post" action="/valendo/squad">${csrf(session)}${hid()}<input type="hidden" name="por_time" value="1"><input type="hidden" name="valor" value="${v/100}"><button class="bh-lob-play" type="submit"><span>Jogar</span><small>${h(reais(v))} · procurar partida</small></button></form>`;
    }
    bar=sqBox+play+valBox;
  }
  const hint=!achou?`<p class="bh-lob-hint">Quando achar a partida, cada jogador paga ${h(reais(v))} (carteira ou Pix) em até ${pv.PRAZO_PAGAR_MIN} minutos. Todos pagaram: a senha da sala aparece. Sem taxa: o time que ganhar leva tudo.</p>`:"";
  const body=`<section class="bh-lob"${auto?" data-pv-auto":""}><div class="bh-lob-bg" aria-hidden="true"></div>
    ${top}${tabs}<div class="bh-lob-stage">${stage}</div><div class="bh-lob-bar">${bar}</div>${hint}</section>`;
  return page(body,abrir==="amigos"?dialogs.replace("<dialog","<dialog data-pv-start-open"):dialogs);
}

/* ---------------- página da partida ---------------- */
function partidaPage(session,v,{saldo=0,ok="",erro=""}={}){
  const game=findGame(v.game);
  const eu=v.eu;
  const ladoBox=L=>{
    const vazio=Array.from({length:L.vagas},()=>`<li class="is-empty"><span class="bh-pv-av">+</span><span>Vaga</span></li>`).join("");
    const entrar=!eu&&v.status==="aberta"&&L.vagas>0?payButtons(session,{id:v.id,lado:L.lado,valor:v.valor,acao:"/valendo/entrar",saldo,label:"Entrar no "+LADO[L.lado]+" ·"}):"";
    const win=v.status==="finalizada"&&v.vencedor===L.lado;
    return `<section class="bh-pv-side${eu&&eu.lado===L.lado?" is-mine":""}${win?" is-win":""}"><header><b>${LADO[L.lado]}</b>${win?'<em>Venceu</em>':""}${L.resultado?`<small>Capitão disse: ${LADO[L.resultado.vencedor]} ganhou</small>`:""}</header>
      <ul class="bh-pv-members">${L.jogadores.map(j=>`<li>${avatar(j)}<span>${h(j.name)}</span>${j.capitao?'<em>capitão</em>':""}<i class="${j.pago?"is-ok":"is-wait"}">${j.pago?"pago":"falta pagar"}</i></li>`).join("")}${vazio}</ul>${entrar}</section>`;
  };
  let banner="";
  if(v.status==="aberta"){const n=v.lados[0].jogadores.length+v.lados[1].jogadores.length;
    banner=`<div class="bh-pv-banner"><b>Esperando jogadores · ${n} de ${v.porTime*2}</b><span>Quando todas as vagas estiverem pagas, a senha da sala aparece aqui. Mande o link desta página para quem vai jogar.</span></div>`;}
  if(v.status==="pagando")banner=`<div class="bh-pv-banner is-hot"><b>Partida encontrada! Todos precisam pagar</b><span>Tempo para pagar: <b data-pv-clock="${Number(v.prazo)}">${pv.PRAZO_PAGAR_MIN}:00</b>. Se alguém não pagar, a partida é cancelada e quem pagou recebe de volta.</span></div>`;
  if(["liberada","resultado","disputa"].includes(v.status))
    banner=eu||v.senha?(v.senha?`<div class="bh-pv-pass"><span class="bh-pv-k">Senha da sala</span><b>${h(v.senha)}</b>${v.salaJogo?`<span>Sala: <b>${h(v.salaJogo)}</b></span>`:""}<small>Não passe a senha para quem não está na partida.</small></div>`
      :`<div class="bh-pv-banner"><b>Todos pagaram! A sala está sendo criada</b><span>A senha aparece aqui em instantes. Esta página atualiza sozinha.</span></div>`):"";
  if(v.status==="disputa")banner+=`<div class="bh-pv-banner is-warn"><b>Os capitães discordaram</b><span>A staff vai olhar os prints e decidir. Ninguém recebe até lá.</span></div>`;
  if(v.status==="finalizada")banner=`<div class="bh-pv-banner is-ok"><b>${LADO[v.vencedor]} venceu</b><span>${h(reais(v.premioPorJogador))} para cada jogador do time vencedor, já na carteira.</span></div>`;
  if(v.status==="cancelada")banner=`<div class="bh-pv-banner is-warn"><b>Partida cancelada</b><span>${h(v.motivo||"Quem pagou recebeu de volta na carteira.")}</span></div>`;
  const pagarBox=eu&&v.status==="pagando"&&!eu.pago?`<div class="bh-pv-mypay"><b>A sua parte: ${h(reais(v.valor))}</b>${payButtons(session,{id:v.id,valor:v.valor,acao:"/valendo/pagar",saldo})}</div>`:"";
  const resultadoBox=eu&&eu.capitao&&["liberada","resultado"].includes(v.status)?`<form method="post" action="/valendo/resultado" class="bh-pv-result">${csrf(session)}<input type="hidden" name="id" value="${v.id}">
      <b>Quem ganhou?</b>${eu.reportei?`<small>Você disse: ${LADO[eu.reportei.vencedor]}. Dá para corrigir até o outro capitão responder.</small>`:"<small>Só os capitães respondem. Se os dois disserem o mesmo, o prêmio cai na hora.</small>"}
      <label class="bh-pv-field"><span>Link do print do resultado <small>(opcional, ajuda a staff)</small></span><input name="prova" type="url" maxlength="300" placeholder="https://"></label>
      <div class="bh-pv-2"><button class="bh-pv-btn is-main" type="submit" name="vencedor" value="1">Time A ganhou</button><button class="bh-pv-btn is-main" type="submit" name="vencedor" value="2">Time B ganhou</button></div></form>`:"";
  const sairBox=eu&&(v.status==="aberta"||(v.status==="pagando"))?`<form method="post" action="/valendo/sair" class="bh-pv-leave">${csrf(session)}<input type="hidden" name="id" value="${v.id}">
      <button class="bh-pv-link" type="submit">${v.status==="aberta"&&eu.criador?"Cancelar sala e devolver para todos":v.status==="pagando"?"Desistir (cancela para todos)":"Sair e receber de volta"}</button></form>`:"";
  const auto=["aberta","pagando","resultado"].includes(v.status)||(v.status==="liberada"&&v.semSenha);
  const body=`<section class="bh-pv"${auto?" data-pv-auto":""}><div class="bh-wrap bh-pv-narrow">
    <a class="bh-pv-back" href="/jogo/${h(v.game)}/valendo">← Partida Valendo</a>
    <header class="bh-pv-head is-match"><p class="bh-pv-k">${h(game?game.name:"")} · ${v.origem==="fila"?"Fila":"Sala"} ${h(v.codigo)}</p>
      <h1>${h(v.formato)} · ${h(reais(v.valor))} por jogador</h1>${pill(v.status)}
      <p>Prêmio: <b>${h(reais(v.pote))}</b> para o time vencedor (${h(reais(v.premioPorJogador))} por jogador). Sem taxa.</p></header>
    ${flash(ok,erro)}${banner}${pagarBox}
    <div class="bh-pv-vs">${ladoBox(v.lados[0])}<span class="bh-pv-x" aria-hidden="true">VS</span>${ladoBox(v.lados[1])}</div>
    ${resultadoBox}${sairBox}
  </div></section>`;
  return c.page({title:`Partida Valendo ${v.formato}`,body,styles:["valendo.css"],scripts:["ui/valendo.js"]});
}

module.exports={hubPage,partidaPage};
