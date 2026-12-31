"use strict";
/* Telas da Partida Valendo (dono, 20 Dez 2026). Regras e dinheiro em src/partida-valendo.js. */
const c=require("./index");
const {html:h,money}=require("../../src/security");
const {findGame}=require("../../src/games");
const pv=require("../../src/partida-valendo");
const {assetUrl}=require("../../src/static-assets");

const csrf=s=>`<input type="hidden" name="csrf" value="${h(s.csrf)}">`;
const reais=cents=>money(cents).replace(",00","");
const LADO=["","Time A","Time B"];
const STATUS={aberta:"Esperando jogadores",pagando:"Esperando pagamento",liberada:"Valendo",resultado:"Esperando resultado",
  disputa:"Com a staff",finalizada:"Encerrada",cancelada:"Cancelada"};
const ERROS={saldo:"Saldo insuficiente. Pague com Pix ou deposite na carteira.",pix:"Não foi possível abrir o Pix agora. Tente de novo."};

function avatar(p){
  const ini=String(p.name||"?").trim().slice(0,2).toUpperCase();
  return p.avatar?`<img class="bh-pv-av" src="${h(p.avatar)}" alt="" loading="lazy" referrerpolicy="no-referrer">`:`<span class="bh-pv-av" aria-hidden="true">${h(ini)}</span>`;
}
const pctTxt=n=>String(n).replace(".",",")+"%";
/** Frase da taxa das partidas novas. */
const fraseTaxa=(quem="quem ganhar")=>{const t=pv.taxaPct();return t?`Taxa de ${pctTxt(t)} no prêmio: ${quem} leva o resto.`:`Sem taxa: ${quem} leva tudo.`;};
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
 * sem cabeçalho e rodapé do site. Cartões grandes lado a lado (como o Valorant) e embaixo SQUAD · JOGAR · VALOR (cada
 * caixa abre inteira ao clicar). O modo (X1 / Duo / Trio / Squad / Sala personalizada) troca só pela caixa SQUAD: as
 * abas do topo saíram e os cartões cresceram (dono, 27 Dez 2026). O "+" abre a lista de
 * amigos para chamar ou adicionar; o código da equipe fica escondido no canto direito. Avisos flutuam por cima. */
const MODOS=[["1","X1"],["2","Duo"],["3","Trio"],["4","Squad"],["sala","Sala personalizada"]];
function artOf(id){let n=0;for(const ch of String(id))n=(n*31+ch.charCodeAt(0))>>>0;return `/images/valendo-p${n%5+1}.webp`;}
function nivelOf(id){try{return require("../../src/missions").nivelAtual(String(id));}catch{return null;}}
function card(p,{me=false,cap=false,status=""}={}){
  const nv=nivelOf(p.id);
  return `<div class="bh-lob-card${me?" is-me":""}" data-pv-k="${h(p.id)}"><img src="${h(artOf(p.id))}" alt="" loading="lazy" decoding="async">
    ${status?`<span class="bh-lob-ready${status==="falta"||status==="espera"?" is-wait":""}">${status==="falta"?"FALTA PAGAR":status==="espera"?"NÃO PRONTO":status==="pago"?"PAGO ✓":"PRONTO"}</span>`:""}${cap?'<span class="bh-lob-crown" aria-label="Capitão">♛</span>':""}
    <div class="bh-lob-nick">${p.avatar?`<img class="bh-lob-av" src="${h(p.avatar)}" alt="" referrerpolicy="no-referrer">`:""}<b>${h(p.name||"Jogador")}</b><small>${nv?`Nível ${nv}`:""}${cap?(nv?" · ":"")+"Capitão":""}</small></div></div>`;
}
/** Cartão com um botão embaixo: Sair do squad (você), Expulsar e Cancelar convite (dono, 30 Dez 2026: só o capitão). */
const comBotao=(session,gameId,cartao,{k,action,campos={},txt,rotulo="",certeza=""})=>`<div class="bh-lob-eu" data-pv-k="${h(k)}">${cartao}<form method="post" action="${action}">${csrf(session)}<input type="hidden" name="jogo" value="${h(gameId)}">${Object.entries(campos).map(([n,v])=>`<input type="hidden" name="${n}" value="${h(v)}">`).join("")}<button class="bh-lob-sair" type="submit"${rotulo?` aria-label="${h(rotulo)}"`:""}${certeza?` data-pv-certeza="${h(certeza)}"`:""}>${txt}</button></form></div>`;
/** Vaga: o "+" abre a lista de amigos. Chamado e ainda sem resposta: mostra quem foi chamado. */
function plusSlot({abre=true,chamado=null}={}){
  const tag=chamado&&abre?["button",' type="button" data-pv-open="pv-amigos" aria-haspopup="dialog" title="Chamar mais gente"']:["div",""];
  if(chamado)return `<${tag[0]} class="bh-lob-card is-empty is-call"${tag[1]}>${chamado.avatar?`<img class="bh-lob-call-av" src="${h(chamado.avatar)}" alt="" referrerpolicy="no-referrer">`:'<span class="bh-lob-plus" aria-hidden="true">…</span>'}
    <span class="bh-lob-inv">Chamando</span><b class="bh-lob-call-n">${h(chamado.name)}</b><span class="bh-lob-dots" aria-hidden="true"><i></i><i></i><i></i></span></${tag[0]}>`;
  const inner=`<span class="bh-lob-plus" aria-hidden="true">+</span><span class="bh-lob-inv">${abre?"Convidar":"Vaga"}</span>`;
  return abre?`<button class="bh-lob-card is-empty" type="button" data-pv-open="pv-amigos" aria-haspopup="dialog">${inner}</button>`:`<div class="bh-lob-card is-empty">${inner}</div>`;
}
/** Bonequinhos do modo (dono, 29 Dez 2026): um por jogador; "cheios" = quantos já estão no squad (o resto fica apagado). */
function bonecos(n,cheios=n){
  return `<svg class="bh-lob-bon" preserveAspectRatio="xMinYMid meet" viewBox="0 0 ${n*13-1} 20" width="${n*13-1}" height="20" aria-hidden="true" focusable="false">${Array.from({length:n},(_,i)=>
    `<path${i<cheios?"":' class="is-vaga"'} d="M${i*13+6} 1.5a4 4 0 1 1 0 8 4 4 0 0 1 0-8Zm0 9.6c3.6 0 6 2.2 6 5.4 0 1-.6 1.7-1.6 1.7H${i*13+1.6}c-1 0-1.6-.7-1.6-1.7 0-3.2 2.4-5.4 6-5.4Z"/>`).join("")}</svg>`;
}
const CADEADO='<svg class="bh-lob-bon" preserveAspectRatio="xMinYMid meet" viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" focusable="false"><path d="M5 8V6a5 5 0 0 1 10 0v2h.5c.8 0 1.5.7 1.5 1.5v7c0 .8-.7 1.5-1.5 1.5h-11A1.5 1.5 0 0 1 3 16.5v-7C3 8.7 3.7 8 4.5 8H5Zm2.2 0h5.6V6a2.8 2.8 0 0 0-5.6 0v2Z"/></svg>';
/** Animações (só no lobby, ui/valendo-cena.js), música de fundo e sons (ui/valendo-som.js), lembrados neste navegador. */
const sonsBtns=mov=>`<span class="bh-lob-sons">${mov?`<button type="button" class="bh-lob-som is-mov" data-pv-mov aria-pressed="true" aria-label="Animações ligadas" title="Animações ligadas"><svg viewBox="0 0 24 24" aria-hidden="true"><path class="on" d="M3 9.5h10.5a3 3 0 1 0-2.8-4M3 14h15a3 3 0 1 1-2.8 4M3 18.5h7"/><path class="off" d="M3 9.5h10.5a3 3 0 1 0-2.8-4M3 14h15a3 3 0 1 1-2.8 4M3 18.5h7M4 3l17 18"/></svg><span>Ligar animações</span></button>`:""}<button type="button" class="bh-lob-som" data-pv-mus aria-pressed="true" aria-label="Música ligada" title="Música ligada"><svg viewBox="0 0 24 24" aria-hidden="true"><path class="on" d="M9 17.5V5.5l10-2v12"/><circle cx="6.5" cy="17.5" r="2.5"/><circle cx="16.5" cy="15.5" r="2.5"/><path class="off" d="M9 17.5V5.5l10-2v12M3.5 3.5l17 17"/></svg></button>
  <button type="button" class="bh-lob-som" data-pv-som aria-pressed="true" aria-label="Sons ligados" title="Sons ligados"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4.5V4.5L8 9H4Z"/><path class="on" d="M15.5 8.3a5 5 0 0 1 0 7.4M18 5.7a8.7 8.7 0 0 1 0 12.6"/><path class="off" d="m16 9.5 5 5m0-5-5 5"/></svg></button></span>`;
/** Coloca você no meio, como no Valorant. */
function centro(meHtml,outros,n){const pos=n<=2?0:1,arr=[...outros];arr.splice(pos,0,meHtml);return arr.slice(0,Math.max(n,1)).join("");}
/** Aviso flutuante (dono, 30 Dez 2026): desenho pelo assunto, título curto, o resto embaixo e a linha do tempo que falta.
 *  Não empurra a tela e some sozinho (ui/valendo.js). O texto vem em frases: a primeira vira o título. */
const AVISOS={   // [desenho, cor]
  erro:['<path d="M12 4.2 2.8 20h18.4L12 4.2Z"/><path d="M12 10v4.6M12 17.2v.1"/>',"is-err"],
  busca:['<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4.4"/><path class="gira" d="M12 12V3a9 9 0 0 1 7.8 4.5L12 12Z"/>',"is-y"],
  raio:['<path class="cheio" d="M13.6 2 4.5 13.6h6.2L9.4 22l9.6-12.4h-6.6L13.6 2Z"/>',"is-y"],
  gente:['<circle cx="9.5" cy="8" r="3.8"/><path d="M2.5 20c.4-4 3.2-6 7-6s6.6 2 7 6M19 7.5v6M16 10.5h6"/>',"is-y"],
  dinheiro:['<path d="M3.5 7.5h15a2 2 0 0 1 2 2v8.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-11a2 2 0 0 1 2-2H16"/><path d="M16.3 13.8v.1"/>',""],
  certo:['<path d="m4.5 12.8 4.8 4.7L19.5 6.8"/>',""]};
const ASSUNTO=[[/^procurando/i,"busca"],[/^(partida encontrada|valendo|todos pagaram)/i,"raio"],[/^(chamamos|pedido enviado|squad criado)|amigo/i,"gente"],[/carteira|\bpag[aou]|\bpix\b/i,"dinheiro"]];
function aviso(texto,erro=false){
  const m=/^(.{2,46}?[.!…])\s+(\S.*)$/.exec(texto),um=texto.length<=46;
  const titulo=m?m[1]:um?texto:erro?"Não deu certo":"Tudo certo",resto=m?m[2]:um?"":texto;
  const [desenho,cor]=AVISOS[erro?"erro":(ASSUNTO.find(([re])=>re.test(texto))||[0,"certo"])[1]];
  return `<div class="bh-lob-toast${cor?" "+cor:""}" role="${erro?"alert":"status"}" data-pv-toast><span class="bh-lob-toast-i" aria-hidden="true"><svg viewBox="0 0 24 24">${desenho}</svg></span><span class="bh-lob-toast-t"><b>${h(titulo.replace(/\.$/,""))}</b><small>${h(resto)}</small></span><button type="button" aria-label="Fechar aviso" data-pv-toast-x><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button><i aria-hidden="true"></i></div>`;
}
const toast=(ok,erro)=>erro?aviso(ERROS[erro]||erro,true):ok?aviso(ok):"";
/** Para o navegador: o endereço dos sons e o molde do aviso de erro de conexão. */
const apoio=()=>`<span hidden data-pv-sons ${["clique","achou","comeca","fundo"].map(n=>`data-${n}="${assetUrl(`sons/pv-${n}.mp3`)}"`).join(" ")}></span><template data-pv-aviso>${aviso("Não deu certo",true)}</template>`;
/** Caixa que abre inteira ao clicar (Squad, Valor). */
function caixa({label,value,chip="Trocar",itens,cls="",tut="",ico=""}){
  return `<details class="bh-lob-box is-dd${cls}" data-gf-dd${tut?` data-pv-tut="${tut}"`:""}><summary><small>${h(label)}</small><b>${ico}${h(value)}</b><span class="bh-lob-tr">${h(chip)}</span></summary>
    <div class="bh-lob-menu" role="menu">${itens}</div></details>`;
}
const itemLink=(href,txt,{on=false,sub="",cls="",ico=""}={})=>`<a role="menuitem"${cls?` class="${cls}"`:""} href="${h(href)}"${on?' aria-current="true"':""}>${ico}${h(txt)}${sub?` <small>${h(sub)}</small>`:""}</a>`;
const itemPost=(session,action,campos,txt,{on=false,off=false,sub="",cls="",ico=""}={})=>`<form method="post" action="${action}">${csrf(session)}${Object.entries(campos).map(([k,v])=>`<input type="hidden" name="${k}" value="${h(v)}">`).join("")}
  <button role="menuitem" type="submit"${cls?` class="${cls}"`:""}${on?' aria-current="true"':""}${off||on?" disabled":""}>${ico}${h(txt)}${sub?` <small>${h(sub)}</small>`:""}</button></form>`;
const itemInfo=txt=>`<p class="bh-lob-menu-info">${h(txt)}</p>`;

/* Lista de amigos para chamar (lobby e sala). Chamar não fecha a janela nem recarrega a página (dono, 27 Dez 2026):
 * o ui/valendo.js envia em segundo plano, a linha vira a contagem do convite e dá para chamar os outros em seguida. */
function linhaAmigo(f,{dentro="",convite=null,form,cancela=""}){
  const st=dentro?`<span class="bh-lob-fr-st">${h(dentro)}</span>`
    :convite&&convite.falta!=null?`<span class="bh-lob-fr-st is-call">Chamado <b data-pv-falta="${Math.ceil(convite.falta)}">${Math.ceil(convite.falta/1000)}s</b></span>${cancela}`:form;
  const sub=!dentro&&convite&&convite.resposta?`<small class="is-resp">${h(convite.resposta)}</small>`:`<small>${f.online?"Online":"Offline"}</small>`;
  return `<li class="bh-lob-fr" data-pv-k="${h(f.id)}" data-pv-name="${h(String(f.name||"").toLowerCase())}"><span class="bh-lob-fr-av${f.online?" is-on":""}">${avatar(f)}</span>
      <span class="bh-lob-fr-m"><b>${h(f.name)}</b>${sub}</span>${st}</li>`;
}
function amigosDialog(session,gameId,{n,v,sq}){
  let lista=[];try{lista=require("../../src/social").friends(session.userId).friends||[];}catch{}
  const noSquad=new Set(sq?sq.membros.map(m=>m.id):[]),chamados=pv.chamados({filaId:sq&&sq.id});
  const vagas=sq?Math.max(0,sq.porTime-sq.membros.length):Math.max(0,Number(n)-1);
  const item=f=>linhaAmigo(f,{dentro:noSquad.has(f.id)?"No squad":vagas<=0?"Sem vaga":"",convite:chamados.get(f.id),
    form:`<form method="post" action="/valendo/convidar">${csrf(session)}<input type="hidden" name="jogo" value="${h(gameId)}"><input type="hidden" name="para" value="${h(f.id)}">
        <input type="hidden" name="por_time" value="${h(n)}"><input type="hidden" name="valor" value="${v/100}"><button class="bh-lob-fr-call" type="submit">Chamar</button></form>`,
    cancela:`<form method="post" action="/valendo/convite/cancelar">${csrf(session)}<input type="hidden" name="jogo" value="${h(gameId)}"><input type="hidden" name="para" value="${h(f.id)}"><button class="bh-lob-fr-can" type="submit" aria-label="Cancelar o convite de ${h(f.name)}">Cancelar</button></form>`});
  return `<dialog class="bh-lob-dlg" id="pv-amigos" aria-labelledby="pv-amigos-t">
    <form method="dialog" class="bh-lob-dlg-x"><button aria-label="Fechar">×</button></form>
    <h2 id="pv-amigos-t">Chamar para o squad</h2>
    <p class="bh-lob-dlg-sub">${h(pv.NOME_FILA[n]||"Duo")} · ${h(reais(v))} por jogador · ${vagas>0?`${vagas} vaga${vagas>1?"s":""} livre${vagas>1?"s":""}. Chame quantos quiser: entra quem aceitar primeiro.`:"squad completo."}</p>
    ${lista.length>5?`<label class="bh-visually-hidden" for="pv-filtro">Procurar amigo</label><input class="bh-lob-dlg-in" id="pv-filtro" type="search" placeholder="Procurar amigo" data-pv-filter autocomplete="off">`:""}
    <ul class="bh-lob-frs">${lista.length?lista.map(item).join(""):`<li class="bh-lob-fr-empty">Você ainda não tem amigos aqui. Adicione pelo nick ou ID logo abaixo.</li>`}</ul>
    <form method="post" action="/valendo/amigo" class="bh-lob-add">${csrf(session)}<input type="hidden" name="jogo" value="${h(gameId)}"><input type="hidden" name="por_time" value="${h(n)}"><input type="hidden" name="valor" value="${v/100}">
      <label for="pv-add"><small>Adicionar amigo</small></label><div><input class="bh-lob-dlg-in" id="pv-add" name="alvo" required minlength="2" maxlength="40" placeholder="Nick ou ID do jogador" autocomplete="off" spellcheck="false"><button type="submit">Adicionar</button></div></form>
  </dialog>`;
}

/** Perfil no lobby (dono, 21 Dez 2026): foto, nick e nível; clicar copia o ID (o mesmo que o amigo usa no "Adicionar amigo"). */
function perfilChip(eu){
  const nv=nivelOf(eu.id);
  return `<button type="button" class="bh-lob-me" data-pv-copy="${h(eu.id)}" data-pv-copy-ok="ID copiado!" title="Copiar meu ID: ${h(eu.id)}" aria-label="Copiar meu ID">
    ${eu.avatar?`<img src="${h(eu.avatar)}" alt="" referrerpolicy="no-referrer">`:`<span class="bh-lob-me-av" aria-hidden="true">${h(String(eu.name||"?").slice(0,1).toUpperCase())}</span>`}
    <span class="bh-lob-me-t"><b>${h(eu.name||"Você")}</b><small data-pv-copy-label>${nv?`Nível ${nv} · `:""}copiar ID</small></span></button>`;
}
/** Carteira com olhinho para esconder o saldo (lembrado neste navegador) e o Sacar (dono, 27 Dez 2026), que abre a
 *  janela da carteira do site por cima do lobby. */
function carteiraChip(saldo){
  return `<span class="bh-lob-wallet"><button type="button" class="bh-lob-wallet-t" data-wallet-open data-wallet-tab="dep" aria-haspopup="dialog" title="Abrir carteira">Carteira <b data-pv-saldo="${h(money(saldo))}">${h(money(saldo))}</b></button>
    <button type="button" class="bh-lob-eye" data-pv-saldo-eye aria-pressed="false" aria-label="Esconder saldo"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5C6.5 5 2.7 9.2 1.5 12c1.2 2.8 5 7 10.5 7s9.3-4.2 10.5-7C21.3 9.2 17.5 5 12 5Zm0 11.5a4.5 4.5 0 1 1 0-9 4.5 4.5 0 0 1 0 9Zm0-2.2a2.3 2.3 0 1 0 0-4.6 2.3 2.3 0 0 0 0 4.6Z"/></svg></button>
    <button type="button" class="bh-lob-sacar" data-wallet-open data-wallet-tab="saq" aria-haspopup="dialog">Sacar</button></span>`;
}
function codigoEquipe(session,gameId,sq){
  const mask=sq?sq.codigo.replace(/^(SQ-).*/,"$1••••••"):"";
  return `<details class="bh-lob-team" data-gf-dd data-pv-tut="codigo"><summary><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm-8 0a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm0 2c-2.7 0-8 1.3-8 4v3h10v-3c0-1.1.4-2.1 1.2-3-.9-.6-2-1-3.2-1Zm8 0c-2.7 0-8 1.3-8 4v3h16v-3c0-2.7-5.3-4-8-4Z"/></svg>
      <span>Código da equipe</span>${sq?`<code>${h(mask)}</code>`:""}</summary>
    <div class="bh-lob-pop">
      ${sq?`<small>Código da sua equipe</small><div class="bh-lob-code-row"><code data-pv-code="${h(sq.codigo)}" data-pv-mask="${h(mask)}">${h(mask)}</code>
        <button type="button" data-pv-reveal aria-pressed="false">Mostrar</button><button type="button" data-pv-copy="${h(sq.codigo)}">Copiar</button></div>
        <p>Quem tiver o código entra no seu squad. Ele fica escondido para ninguém ver na live.</p>`:`<p>Você ainda não tem equipe. Chame alguém no + ou entre na equipe de um amigo.</p>`}
      <form method="post" action="/valendo/squad/entrar">${csrf(session)}<input type="hidden" name="jogo" value="${h(gameId)}"><label for="pv-sq"><small>Entrar com código</small></label>
        <div class="bh-lob-code-in"><input id="pv-sq" name="codigo" placeholder="SQ-XXXXXX" maxlength="9" required autocomplete="off" spellcheck="false"><button type="submit">Entrar</button></div></form>
    </div></details>`;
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
    body:body+toast(ok,erro)+apoio()+extra,styles:["valendo.css"],scripts:["ui/valendo-som.js","ui/valendo-cena.js","ui/valendo-vivo.js","ui/valendo.js"],bare:true});
  // Salas personalizadas (abre também com a partida da fila achada: o Criar sala pergunta se quer sair dela).
  if(String(modo)==="sala")return page(salasTela(session,gameId,{saldo,filtro,v,sq,ativa:achou?pv.ver(ativa,me):null}).replace('id="pv-criar"',abrir==="criar"&&!achou?'id="pv-criar" data-pv-start-open':'id="pv-criar"'));
  const link=(m,val)=>`/jogo/${h(gameId)}/valendo?modo=${m}&valor=${val/100}`;
  const capMonta=sq&&sq.capitao&&sq.status==="montando";
  const pend=sq?pv.pendentesDoSquad(sq.id):[];
  // Perfil (nick e copiar ID) no canto esquerdo, com o Voltar embaixo dele (dono, 21 Dez 2026).
  const top=`<header class="bh-lob-top"><div class="bh-lob-left">${perfilChip(eu)}<a class="bh-lob-back" href="/jogo/${h(gameId)}">‹ Voltar <b>// Partida Valendo</b></a></div>
    <div class="bh-lob-right">${sonsBtns(true)}${achou?"":codigoEquipe(session,gameId,sq)}${carteiraChip(saldo)}</div></header>`;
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
  }else{
    const N=Number(n),nome=pv.NOME_FILA[N];
    const podeChamar=!sq||capMonta;
    const membros=sq?sq.membros:[{...eu,capitao:true}];
    // O selo só diz o que a pessoa apertou. Capitão montando o squad fica sem selo: o Jogar é o pronto dele.
    const selo=m=>m&&m.pronto?"pronto":m&&!m.capitao?"espera":"";
    const meuCard=card(membros.find(m=>m.id===me)||eu,{me:true,cap:sq?sq.capitao:true,status:selo(membros.find(m=>m.id===me))});
    const outros=membros.filter(m=>m.id!==me).map(m=>{
      const c=card(m,{cap:m.capitao,status:selo(m)});
      return capMonta?comBotao(session,gameId,c,{k:m.id,action:"/valendo/squad/expulsar",campos:{alvo:m.id},txt:"Expulsar",rotulo:`Expulsar ${m.name} do squad`,certeza:"Expulsar mesmo?"}):c;
    });
    for(const id of pend)if(outros.length<N-1){
      const quem=require("../../src/social").person(id,gameId),c=plusSlot({abre:podeChamar,chamado:quem});
      outros.push(capMonta?comBotao(session,gameId,c,{k:"c"+id,action:"/valendo/convite/cancelar",campos:{para:id},txt:`Cancelar<span> convite</span>`,rotulo:`Cancelar o convite de ${quem.name}`}):c);
    }
    while(outros.length<N-1)outros.push(plusSlot({abre:podeChamar}));
    // Sair do squad embaixo do seu cartão (dono, 29 Dez 2026). O capitão procurando partida cancela a busca antes.
    const sair=sq&&N>1&&!(sq.capitao&&sq.status==="procurando");
    const meu=sair?comBotao(session,gameId,meuCard,{k:me,action:"/valendo/squad/sair",txt:"Sair<span> do squad</span>"}):meuCard;
    stage=`<div class="bh-lob-cards n-${N}${sair?" is-squad":""}">${centro(meu,outros,N)}</div>`;
    if(N>1&&podeChamar)dialogs+=amigosDialog(session,gameId,{n:N,v,sq});
    if(sq)auto=true;
    const hid=k=>`<input type="hidden" name="jogo" value="${h(gameId)}">`;
    // SQUAD: a caixa toda abre o menu de modos
    let sqItens;
    if(!sq)sqItens=MODOS.slice(0,4).map(([id,name])=>itemLink(link(id,v),name,{on:id===n,ico:bonecos(Number(id)),sub:id==="1"?"sozinho":`${id} jogadores`})).join("")+itemLink(`/jogo/${gameId}/valendo?modo=sala`,"Sala personalizada",{sub:"com senha",cls:"is-sala",ico:CADEADO});
    else if(capMonta)sqItens=MODOS.slice(0,4).map(([id,name])=>itemPost(session,"/valendo/mudar",{jogo:gameId,por_time:id},name,{ico:bonecos(Number(id)),on:Number(id)===N,off:Number(id)<sq.membros.length,sub:Number(id)<sq.membros.length?"não cabe o squad":id==="1"?"sozinho":`${id} jogadores`})).join("")
      +itemLink(`/jogo/${gameId}/valendo?modo=sala`,"Sala personalizada",{sub:"com senha",cls:"is-sala",ico:CADEADO});
    else if(sq.status==="procurando")sqItens=itemInfo(sq.capitao?"Cancele a busca para mudar o modo.":"Só o capitão muda o modo.");
    else sqItens=itemInfo("Só o capitão muda o modo.");
    const sqBox=caixa({label:"Squad",value:sq&&N>1?`${nome} · ${sq.membros.length}/${N}`:nome,ico:bonecos(N,sq?sq.membros.length:1),itens:sqItens,tut:"modo"});
    // VALOR: a caixa toda abre os valores
    let vItens;
    if(!sq)vItens=vals.map(x=>itemLink(link(N,x),reais(x),{on:x===v,sub:"por jogador"})).join("");
    else if(capMonta)vItens=vals.map(x=>itemPost(session,"/valendo/mudar",{jogo:gameId,valor:x/100},reais(x),{on:x===v,sub:"por jogador"})).join("");
    else vItens=itemInfo(sq.status==="procurando"&&sq.capitao?"Cancele a busca para mudar o valor.":"Só o capitão muda o valor.");
    const valBox=caixa({label:"Valor",value:reais(v),itens:vItens,cls:" is-right",tut:"valor"});
    // JOGAR (modelo 2) / procurando (modelo 7)
    const faltam=sq?sq.faltam:N-1;
    let play;
    if(sq&&sq.status==="procurando"){
      // Sozinho nesta fila, mas tem gente em outra: diz qual (modo e valor), no lugar de "você é o primeiro".
      const outra=sq.naFila<=1&&sq.outras[0];
      const fila=sq.barrados&&sq.naFila<=1?"só tem conta do mesmo aparelho que a sua":sq.naFila>1?`${sq.naFila} squads na fila`:outra?`tem gente no <b>${h(outra.nome)} de ${h(reais(outra.valor))}</b>${sq.outras.length>1?` e em mais ${sq.outras.length-1}`:""}`:"você é o primeiro na fila";
      play=`<div class="bh-lob-play is-search" role="status"><span data-pv-since="${Number(sq.procurandoDesde)||Date.now()}">00:00</span><small>Procurando adversário · ${fila}<br>Pode fechar o site: avisamos no seu Discord</small></div>
        ${sq.capitao?`<form method="post" action="/valendo/parar">${csrf(session)}${hid()}<button class="bh-lob-box is-btn is-cancel" type="submit"><b>Cancelar</b></button></form>`:""}`;
    }else if(sq&&!sq.capitao){
      const pronto=sq.membros.find(m=>m.id===me)?.pronto;
      play=`<form method="post" action="/valendo/pronto">${csrf(session)}${hid()}<input type="hidden" name="id" value="${sq.id}"><input type="hidden" name="sim" value="${pronto?0:1}"><input type="hidden" name="valor_cents" value="${sq.valor}"><input type="hidden" name="por_time" value="${sq.porTime}"><button class="bh-lob-play${pronto?" is-wait":""}" type="submit"><span>${pronto?"Pronto ✓":"Pronto"}</span><small>${pronto?"Esperando o capitão · aperte para desfazer":saldo<v?`Falta saldo: você paga ${h(reais(v))} com Pix ao achar partida`:`${h(reais(v))} sai da sua carteira ao achar partida`}</small></button></form>`;
    }else if(faltam>0&&pend.length>=faltam){
      const txt=`<span>Jogar</span><small>Esperando ${pend.length>1?"os amigos aceitarem":"o amigo aceitar"} o convite${podeChamar?" · chamar mais":""}</small>`;
      play=podeChamar?`<button class="bh-lob-play is-wait" type="button" data-pv-open="pv-amigos" aria-haspopup="dialog">${txt}</button>`:`<div class="bh-lob-play is-wait">${txt}</div>`;
    }else if(faltam>0){
      const resta=faltam-pend.length;
      play=podeChamar?`<button class="bh-lob-play" type="button" data-pv-open="pv-amigos" aria-haspopup="dialog"><span>Jogar</span><small>Chame mais ${resta} amigo${resta>1?"s":""} para jogar</small></button>`
        :`<div class="bh-lob-play is-wait"><span>Jogar</span><small>Falta${faltam>1?"m":""} ${faltam} no squad</small></div>`;
    }else if(sq&&sq.membros.some(m=>!m.capitao&&!m.pronto)){
      const falta=sq.membros.filter(m=>!m.capitao&&!m.pronto);
      play=`<div class="bh-lob-play is-wait"><span>Jogar</span><small>${falta.length>1?`Faltam ${falta.length} jogadores apertarem`:`Falta ${h(falta[0].name)} apertar`} Pronto</small></div>`;
    }else if(sq){
      play=sq.capitao?`<form method="post" action="/valendo/procurar">${csrf(session)}${hid()}<input type="hidden" name="id" value="${sq.id}"><button class="bh-lob-play" type="submit"><span>Jogar</span><small>${h(reais(v))} por jogador · procurar partida</small></button></form>`
        :`<div class="bh-lob-play is-wait"><span>Jogar</span><small>Esperando o capitão apertar</small></div>`;
    }else{
      play=`<form method="post" action="/valendo/squad">${csrf(session)}${hid()}<input type="hidden" name="por_time" value="1"><input type="hidden" name="valor" value="${v/100}"><button class="bh-lob-play" type="submit"><span>Jogar</span><small>${h(reais(v))} · procurar partida</small></button></form>`;
    }
    bar=sqBox+play+valBox;
  }
  // Aviso curto, numa linha só (dono, 29 Dez 2026): o valor já está na caixa ao lado.
  const hint=!achou?`<p class="bh-lob-hint">O valor sai da carteira ao achar partida · sem saldo, ${pv.PRAZO_PAGAR_MIN} min para pagar · ${pv.taxaPct()?`taxa de ${pctTxt(pv.taxaPct())} no prêmio`:"sem taxa"}</p>`:"";
  const estado=achou?"pagando:"+ativa.id:sq?`${sq.status==="procurando"?"procurando":"squad"}:${sq.id}`:"lobby";
  const tirado=estado==="lobby"?pv.foiTirado(me):null;
  const body=`<section class="bh-lob" data-pv-estado="${h(estado)}"${tirado?` data-pv-tirado="${h(tirado)}"`:""}${auto?" data-pv-auto":""}${achou?"":" data-pv-tutorial"}><div class="bh-lob-bg" aria-hidden="true"><i></i></div>
    ${top}<div class="bh-lob-stage">${stage}</div><div class="bh-lob-bar">${bar}</div>${hint}</section>`;
  return page(body,abrir==="amigos"?dialogs.replace("<dialog","<dialog data-pv-start-open"):dialogs);
}

/* ---------------- página da partida ---------------- */
/* ---------------- Criar sala (dono, 20 Dez 2026: no jeito do Criar sala do jogo) ----------------
 * Nome, senha opcional (com olho), Battle Royale ou Clash, Solo/Duo/Squad, quantidade de jogadores (BR) ou rodadas para
 * vencer (Clash), opções da partida, valor por jogador e um resumo. A janela só fecha no X. */
const OLHO='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5C6.5 5 2.7 9.2 1.5 12c1.2 2.8 5 7 10.5 7s9.3-4.2 10.5-7C21.3 9.2 17.5 5 12 5Zm0 11.5a4.5 4.5 0 1 1 0-9 4.5 4.5 0 0 1 0 9Zm0-2.2a2.3 2.3 0 1 0 0-4.6 2.3 2.3 0 0 0 0 4.6Z"/></svg>';
/** Como o prêmio cai no time quando o capitão paga: "capitão R$ 28 · os outros R$ 12 cada". */
function textoPartes(partes,premioModo){
  if(premioModo==="capitao")return `tudo (${reais(partes[0])}) vai para o capitão`;
  if(premioModo==="patrocinio")return `capitão ${reais(partes[0])} · os outros ${reais(partes[1]||0)} cada`;
  return `${reais(partes[partes.length-1])} para cada um`;
}
function resumoSala({modo,porTime,qtd,rodadas,valor}){
  const eq=pv.EQUIPES[porTime]||"";
  if(modo==="br")return `Battle Royale ${eq} · ${qtd} jogadores · ${porTime===1?"cada um por si":`${qtd/porTime} times de ${porTime}`} · ${reais(valor)} por jogador · prêmio até ${reais(pv.premioDe(valor*qtd,pv.taxaPct()))}`;
  return `Clash ${eq} · 2 times de ${porTime} · vence quem ganhar ${rodadas} rodada${rodadas>1?"s":""} · ${reais(valor)} por jogador · prêmio ${reais(pv.premioDe(valor*porTime*2,pv.taxaPct()))}`;
}
const seg=(name,itens,{tipo="radio"}={})=>itens.map(([val,txt,on,extra=""])=>`<label class="bh-cs-opt${extra}"><input type="${tipo}" name="${name}" value="${h(val)}"${on?" checked":""}${extra.includes("is-off")?" disabled":""}><span>${h(txt)}</span></label>`).join("");
/** Formulário de criar/editar. No computador fica em duas colunas para caber inteiro na tela, sem rolar. */
function formSala(session,{gameId,saldo,v=500,p=null,confirma=""}){
  const edit=Boolean(p);
  const modo=p?p.modoJogo:"br",porTime=p?p.porTime:1,qtd=p&&p.modoJogo==="br"?p.times*p.porTime:16,rod=p&&p.rodadas||1,ops=new Set(p?p.opcoes:[]);
  const valor=p?p.valor:v;
  const opcoes=Object.entries(pv.OPCOES).map(([k,txt])=>[k,txt,ops.has(k),k==="dinheiro"?" is-clash":""]);
  const minQtd=p?Math.max(...p.lados.filter(l=>l.jogadores.length).map(l=>l.lado),0)*p.porTime:0;
  return `<form method="post" action="${edit?"/valendo/editar":"/valendo/criar"}" class="bh-cs is-grid${edit?" is-edit":""}" data-pv-resumo data-pv-taxa="${pv.taxaPct()}"${confirma?` data-pv-confirma="${confirma}"`:""}>${csrf(session)}<input type="hidden" name="jogo" value="${h(gameId)}">${edit?`<input type="hidden" name="id" value="${p.id}">`:`<input type="hidden" name="sair_fila" value="" data-pv-sair-fila>`}
    <label class="bh-cs-f a-nome"><small>Nome da sala</small><input name="nome" required minlength="3" maxlength="20" placeholder="3 a 20 letras" autocomplete="off" value="${edit?h(p.nome):""}"></label>
    <label class="bh-cs-f a-senha"><small>Senha (opcional)</small><span class="bh-cs-pass"><input type="password" name="senha" maxlength="24" placeholder="Vazio = criada quando começar" autocomplete="new-password" value="${edit&&p.senha?h(p.senha):""}">
      <button type="button" data-pv-eye aria-label="Mostrar senha" aria-pressed="false">${OLHO}</button></span></label>
    ${edit?`<p class="bh-cs-fixo a-fixo">${h(p.modoNome)} · ${h(reais(p.valor))} por jogador${p.paga==="capitao"?` · capitão paga tudo${p.premioModo==="patrocinio"?` · patrocínio +${p.patrocinio}%`:p.premioModo==="capitao"?" · prêmio do capitão":""}`:""} <small>(modo, equipe, valor e quem paga não mudam depois de criada)</small></p>`
      :`<fieldset class="a-modo"><legend>Modo de jogo</legend><div class="bh-cs-seg n2">${seg("modo_jogo",[["br","Battle Royale",modo==="br"],["clash","Clash",modo==="clash"]])}</div></fieldset>
    <fieldset class="a-equipe"><legend>Modo de equipe</legend><div class="bh-cs-seg n3">${seg("por_time",[["1","Solo",porTime===1],["2","Duo",porTime===2],["4","Squad",porTime===4]])}</div></fieldset>
    <fieldset class="a-paga is-time"><legend>Quem paga</legend><div class="bh-cs-seg n2">${seg("paga",[["cada","Cada um paga a sua",true],["capitao","Capitão paga tudo",false]])}</div></fieldset>
    <fieldset class="a-premio is-time is-cap"><legend>Se o time ganhar <label class="bh-cs-pct">Extra do capitão <select name="patrocinio">${pv.PATROCINIO_PCT.map(x=>`<option value="${x}"${x===20?" selected":""}>${x}%</option>`).join("")}</select></label></legend>
      <div class="bh-cs-seg n3">${seg("premio_modo",[["igual","Igual",true],["patrocinio","Patrocínio",false],["capitao","Tudo do capitão",false]])}</div></fieldset>
    <p class="bh-cs-nota a-premio is-time is-cada">Se o time ganhar, o prêmio é dividido igual entre todos. Para patrocinar o time, escolha "Capitão paga tudo".</p>`}
    ${!edit||modo==="br"?`<fieldset class="is-br a-qtd"><legend>Quantidade de jogadores</legend><div class="bh-cs-seg n6">${seg("jogadores",pv.QTD_BR.map(q=>[String(q),String(q),q===qtd,q<minQtd?" is-off":""]))}</div></fieldset>`:""}
    ${!edit||modo==="clash"?`<fieldset class="is-clash a-qtd"><legend>Rodadas para vencer</legend><div class="bh-cs-seg n7">${seg("rodadas",Array.from({length:13},(_,i)=>[String(i+1),String(i+1),i+1===rod]))}</div></fieldset>`:""}
    <fieldset class="a-ops"><legend>Opções da partida</legend><div class="bh-cs-seg is-ops">${seg("opcoes",edit?opcoes.filter(o=>pv.OPCOES_DO[modo].includes(o[0])).map(o=>[o[0],o[1],o[2]]):opcoes,{tipo:"checkbox"})}</div></fieldset>
    ${edit?`<label class="bh-cs-f a-valor"><small>ID da sala no jogo <i>(opcional)</i></small><input name="sala" maxlength="32" autocomplete="off" placeholder="ex.: 845120" value="${p.salaJogo?h(p.salaJogo):""}"></label>`
      :`<label class="bh-cs-f a-valor"><small>Valor por jogador (R$)</small><input name="valor" inputmode="decimal" required maxlength="7" autocomplete="off" value="${valor/100}" data-pv-valor></label>`}
    ${edit?"":`<p class="bh-cs-resumo a-resumo" data-pv-resumo-out>${h(resumoSala({modo,porTime,qtd,rodadas:rod,valor}))}</p>`}
    <button class="bh-salas-criar is-in a-btn" type="submit"><b>${edit?"Salvar sala":"Criar sala"}</b>${edit?"":`<small>Criar é grátis · <span data-pv-custo-txt>a sua vaga custa</span> <span data-pv-custo>${h(reais(valor))}</span></small>`}</button>
  </form>`;
}
function dlgSala(id,titulo,corpo,{saldo=null,lock=true,cls=""}={}){
  return `<dialog class="bh-lob-dlg is-sala${cls}" id="${id}"${lock?" data-pv-lock":""} aria-labelledby="${id}-t">
    <div class="bh-cs-head"><h2 id="${id}-t">${h(titulo)}</h2>${saldo!=null?`<span class="bh-cs-wallet">Carteira <b data-pv-saldo="${h(money(saldo))}">${h(money(saldo))}</b></span>`:""}
      <form method="dialog"><button class="bh-cs-x" aria-label="Fechar">×</button></form></div>${corpo}</dialog>`;
}

function salasTela(session,gameId,{saldo,filtro,v,sq=null,ativa=null}){
  const todas=pv.abertas(gameId,60);
  const fx=["br","clash"].includes(filtro)?filtro:"";
  const lista=fx?todas.filter(p=>p.modoJogo===fx):todas;
  const base=`/jogo/${h(gameId)}/valendo?modo=sala`;
  const side=[["","Todas",todas.length],["br","Battle Royale",todas.filter(p=>p.modoJogo==="br").length],["clash","Clash",todas.filter(p=>p.modoJogo==="clash").length]].map(([k,name,cnt])=>
    `<a class="bh-salas-f${fx===k?" is-on":""}" href="${base}${k?"&f="+k:""}"${fx===k?' aria-current="page"':""}><span>${h(name)}</span><b>${cnt}</b></a>`).join("");
  const row=p=>{const dono=(p.lados.flatMap(l=>l.jogadores).find(j=>j.dono)||{}).name||"Jogador";
    return `<li class="bh-salas-row"><span class="bh-salas-fmt">${p.modoJogo==="br"?"BR":"CLASH"}</span>
      <span class="bh-salas-m"><b>${h(p.nome)}</b><small>${h(p.modoNome)} · de ${h(dono)}${p.paga==="capitao"?" · capitão paga o time":""}${p.temSenha?" · 🔒 com senha":""}${p.opcoesNomes.length?" · "+h(p.opcoesNomes.join(", ")):""}</small></span>
      <span class="bh-salas-t"><i>Jogadores <b>${p.jogadoresN}/${p.vagasTotal}</b></i><i><b>${h(reais(p.custoAbrirTime))}</b> ${p.paga==="capitao"?"o time inteiro":"por jogador"}</i></span>
      <a class="bh-salas-go" href="/valendo/${p.id}">Entrar</a></li>`;};
  return `<section class="bh-salas" data-pv-auto>
    <header class="bh-salas-top"><h1>Salas personalizadas</h1><span>A lista atualiza sozinha</span>
      ${sonsBtns()}<a class="bh-salas-x" href="/jogo/${h(gameId)}/valendo" aria-label="Fechar e voltar ao lobby">×</a></header>
    <div class="bh-salas-grid">
      <nav class="bh-salas-side" aria-label="Modo de jogo">${side}</nav>
      <div class="bh-salas-main"><div class="bh-salas-head"><h2>Salas abertas</h2><span>${lista.length} sala${lista.length===1?"":"s"}</span>
          <a class="bh-salas-btn" href="${base}${fx?"&f="+fx:""}">Atualizar</a></div>
        <ul class="bh-salas-list">${lista.length?lista.map(row).join(""):`<li class="bh-salas-empty">Sem salas abertas. Crie agora!</li>`}</ul></div>
      <aside class="bh-salas-aside">
        <div class="bh-salas-card"><small>Sua carteira</small><div class="bh-salas-saldo"><b data-pv-saldo="${h(money(saldo))}">${h(money(saldo))}</b><button type="button" class="bh-lob-eye" data-pv-saldo-eye aria-pressed="false" aria-label="Esconder saldo"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5C6.5 5 2.7 9.2 1.5 12c1.2 2.8 5 7 10.5 7s9.3-4.2 10.5-7C21.3 9.2 17.5 5 12 5Zm0 11.5a4.5 4.5 0 1 1 0-9 4.5 4.5 0 0 1 0 9Zm0-2.2a2.3 2.3 0 1 0 0-4.6 2.3 2.3 0 0 0 0 4.6Z"/></svg></button></div>
          <p>Criar: você paga na hora. Entrar: paga ao escolher a vaga (de graça se o capitão pagou o time). ${h(fraseTaxa())}</p>
          <div class="bh-salas-links"><button type="button" class="bh-salas-link" data-wallet-open data-wallet-tab="dep">Adicionar saldo ›</button><button type="button" class="bh-salas-link" data-wallet-open data-wallet-tab="saq">Sacar ›</button></div></div>
        <form class="bh-salas-card" method="post" action="/valendo/codigo">${csrf(session)}<input type="hidden" name="jogo" value="${h(gameId)}">
          <label for="pv-sala-cod"><small>Entrar por código</small></label>
          <div class="bh-salas-cod"><input id="pv-sala-cod" name="codigo" placeholder="PV-XXXXXX" maxlength="9" required autocomplete="off" spellcheck="false"><button type="submit">Entrar</button></div></form>
        <button type="button" class="bh-salas-criar" data-pv-open="${ativa?"pv-ativa":"pv-criar"}" aria-haspopup="dialog"><b>Criar sala</b><small>${saldo<pv.MIN_CENTS?"Você está sem saldo":"Battle Royale ou Clash"}</small></button>
      </aside>
    </div></section>
    ${dlgSala("pv-criar","Criar sala",formSala(session,{gameId,saldo,v,confirma:sq&&sq.status==="procurando"?"pv-fila":""}),{saldo})}
    ${sq&&sq.status==="procurando"?dlgSala("pv-fila","Você está na fila",`<p class="bh-lob-dlg-sub">Seu squad (${h(sq.nome)} · ${h(reais(sq.valor))}) está procurando partida agora.
        Para criar a sala, você sai da fila${sq.capitao&&sq.membros.length>1?" e o squad é desfeito":""}.</p>
      <div class="bh-cs-pay"><button class="bh-salas-criar is-in" type="button" data-pv-confirma-ok="pv-fila"><b>Sair da fila e criar sala</b></button>
        <form method="dialog"><button class="bh-sala-act">Continuar na fila</button></form></div>`,{lock:false,cls:" is-mini"}):""}
    ${ativa?dlgSala("pv-ativa","Você já está numa partida",`<p class="bh-lob-dlg-sub">${ativa.eu&&ativa.eu.pago?`Você já pagou ${h(reais(ativa.valor))} na partida que a fila achou.`:"A fila achou uma partida para você e ela está esperando o pagamento."}
        Termine essa partida antes de criar uma sala.</p>
      <div class="bh-cs-pay"><a class="bh-sala-act is-link" href="/jogo/${h(gameId)}/valendo">Voltar para a partida</a></div>`,{lock:false,cls:" is-mini"}):""}`;
}

/* ---------------- a sala (dono, 20 Dez 2026: no jeito da sala personalizada do jogo) ----------------
 * À esquerda ID, senha e convite, números da sala e os botões; no meio os times (2 no Clash, vários no Battle Royale);
 * à direita os espectadores e o JOGAR. Serve também para as partidas da fila (2 times). */
const NOMES_CLASH=["","Time Azul","Time Vermelho"];
const num=l=>String(l).padStart(2,"0");
function partidaPage(session,v,{saldo=0,ok="",erro="",abrir=""}={}){
  const eu=v.eu,me=session.userId,aberta=v.status==="aberta",sala=v.origem==="sala";
  const dois=!sala||v.modoJogo==="clash";
  const nomeTime=l=>dois?(NOMES_CLASH[l]||"Time "+num(l)):"";
  const entrarLivre=!eu&&aberta;
  // Capitão paga tudo (dono, 27 Dez 2026): quem abre o time paga por todos; os amigos dele entram de graça.
  const pat=v.paga==="capitao",capDe=l=>(v.lados[l-1].jogadores.find(j=>j.capitao)||{}).name||"capitão";
  const esp=v.espectadores||[];
  const tag=(t,cls="")=>`<em class="bh-sala-tag${cls?" "+cls.trim():""}">${h(t)}</em>`;
  const linha=j=>{
    const tags=(j.dono?tag("Dono","is-y"):"")+(j.id===me?tag("Você","is-w"):"")+(pat&&j.capitao?tag("Pagou o time","is-ok"):v.porTime>1&&j.capitao&&!dois?tag("Cap."):"")
      +(v.status==="pagando"?tag(j.pago?"Pago ✓":"Falta pagar",j.pago?" is-ok":" is-bad"):"");
    const corpo=`${avatar(j)}<b>${h(j.name)}</b><span class="bh-sala-tags">${tags}</span>`;
    if(v.dono&&aberta&&j.id!==me)return `<details class="bh-sala-pl is-menu" data-gf-dd><summary>${corpo}</summary><div class="bh-sala-plm">
      <form method="post" action="/valendo/lider">${csrf(session)}<input type="hidden" name="id" value="${v.id}"><input type="hidden" name="alvo" value="${h(j.id)}"><button type="submit">Passar liderança</button></form>
      <form method="post" action="/valendo/remover">${csrf(session)}<input type="hidden" name="id" value="${v.id}"><input type="hidden" name="alvo" value="${h(j.id)}"><button type="submit" class="is-danger">${!pat?`Remover (devolve ${h(reais(v.valor))})`:j.capitao?`Remover o time dele (devolve ${h(reais(v.custoAbrirTime))})`:"Remover (não pagou nada)"}</button></form></div></details>`;
    return `<div class="bh-sala-pl${j.id===me?" is-me":""}">${corpo}</div>`;
  };
  const vaga=l=>{
    const L=v.lados[l-1];
    if(pat&&eu)return `<div class="bh-sala-free is-static"${eu.lado===l?` title="Vaga já paga por ${h(eu.capitao?"você":capDe(l))}"`:""}><span>${eu.lado===l?"Vaga paga ✓":"Vaga livre"}</span></div>`;
    // Time que o capitão já pagou: amigo dele entra de graça, os outros veem por que não podem.
    if(pat&&entrarLivre&&!L.custo)return L.livreParaMim
      ?`<form method="post" action="/valendo/entrar">${csrf(session)}<input type="hidden" name="id" value="${v.id}"><input type="hidden" name="lado" value="${l}"><button class="bh-sala-free is-gratis" type="submit"><span>Entrar de graça</span><small>${h(capDe(l))} já pagou</small></button></form>`
      :`<div class="bh-sala-free is-static" title="${h(capDe(l))} pagou esse time: só entra amigo dele"><span>Só amigos</span></div>`;
    if(eu&&aberta&&eu.lado!==l)return `<form method="post" action="/valendo/trocar">${csrf(session)}<input type="hidden" name="id" value="${v.id}"><input type="hidden" name="lado" value="${l}"><button class="bh-sala-free" type="submit"><span>Vaga livre</span><small>Trocar para cá</small></button></form>`;
    if(entrarLivre)return `<button class="bh-sala-free" type="button" data-pv-entrar="${l}" data-pv-entrar-nome="${h(nomeTime(l)||"Time "+num(l))}"><span>${pat?"Abrir time":"Vaga livre"}</span><small>${pat?h(reais(L.custo)):`Entrar · ${h(reais(v.valor))}`}</small></button>`;
    return `<div class="bh-sala-free is-static"><span>Vaga livre</span></div>`;
  };
  const time=L=>{
    const win=v.status==="finalizada"&&v.vencedor===L.lado;
    const disse=["resultado","disputa"].includes(v.status)&&L.resultado;
    return `<section class="bh-sala-time c${(L.lado-1)%8+1}${win?" is-win":""}${eu&&eu.lado===L.lado?" is-mine":""}">
      <header><span class="bh-sala-num">${num(L.lado)}</span>${dois?`<b>${h(nomeTime(L.lado))}</b>`:""}${win?tag("Venceu","is-y"):disse?tag("Informou","is-w"):""}<i>${L.jogadores.length}/${v.porTime}</i></header>
      ${L.jogadores.map(linha).join("")}${Array.from({length:L.vagas},()=>vaga(L.lado)).join("")}</section>`;
  };
  const kv=(k,val)=>`<div class="bh-sala-kv"><span>${h(k)}</span>${val}</div>`;
  const senhaV=v.senha?`<b data-pv-code="${h(v.senha)}" data-pv-mask="••••••">••••••</b><button type="button" data-pv-reveal aria-pressed="false">Ver</button><button type="button" data-pv-copy="${h(v.senha)}">Copiar</button>`
    :`<b class="is-dim">${v.semSenha?"Esperando a API":aberta||v.status==="pagando"?"Aparece no JOGAR":"—"}</b>`;
  const convite=`Partida Valendo · ${v.nome} · ${v.modoNome} · ${pat?`o capitão paga o time (${reais(v.custoAbrirTime)})`:`${reais(v.valor)} por jogador`}\nCódigo: ${v.codigo}\nEntre:`;
  const left=`<aside class="bh-sala-left">
    <div class="bh-sala-card">${kv("ID",`<b>${h(v.codigo)}</b><button type="button" data-pv-copy="${h(v.codigo)}">Copiar</button>`)}${kv("Senha",senhaV)}
      ${v.salaJogo?kv("Sala no jogo",`<b>${h(v.salaJogo)}</b><button type="button" data-pv-copy="${h(v.salaJogo)}">Copiar</button>`):""}
      ${sala?`<button type="button" class="bh-sala-invite" data-pv-copy="${h(convite)}" data-pv-copy-link="/valendo/${v.id}">Copiar convite (ID + link)</button>`:""}</div>
    <div class="bh-sala-stats"><div><small>Jogadores</small><b>${v.jogadoresN}/${v.vagasTotal}</b></div>
      <div><small>${v.modoJogo==="clash"?"Rodadas p/ vencer":"Times"}</small><b>${v.modoJogo==="clash"?v.rodadas:`${v.times} × ${v.porTime}`}</b></div></div>
    <p class="bh-sala-note is-money"><b>${h(reais(v.valor))}</b> por jogador · ${v.status==="finalizada"?"prêmio pago":"prêmio agora"} <b>${h(reais(v.pote))}</b> · ${v.taxaPct?`já com a taxa de ${pctTxt(v.taxaPct)}`:"sem taxa"}</p>
    ${pat?`<p class="bh-sala-note is-money"><b>Capitão paga tudo</b> · ${h(reais(v.custoAbrirTime))} por time. ${v.premioModo==="capitao"?"Se o time ganhar, o prêmio vai todo para o capitão.":v.premioModo==="patrocinio"?`Se o time ganhar, o capitão leva ${v.patrocinio}% a mais e o resto é dividido igual.`:"Se o time ganhar, o prêmio é dividido igual."}</p>`:""}
    <p class="bh-sala-note">${v.opcoesNomes.length?h(v.opcoesNomes.join(" · ")):"Sem opções extras"}</p>
    ${aberta&&eu&&!pat?`<p class="bh-sala-note is-hint">clique numa vaga livre para trocar de lugar</p>`:""}
    ${aberta&&v.dono?`<p class="bh-sala-note is-hint">Você é o dono: clique num jogador para passar a liderança ou remover, e aperte JOGAR para iniciar.</p>`:""}
    ${entrarLivre?`<p class="bh-sala-note">${pat?`Clique num time vazio para abrir o seu: você paga ${h(reais(v.custoAbrirTime))} pelo time e chama os amigos. No time de um amigo você entra de graça.`:`Clique numa vaga livre para entrar. Você paga ${h(reais(v.valor))} ao entrar e recebe de volta se sair antes do JOGAR.`}</p>`:""}
    ${v.status==="cancelada"?`<p class="bh-sala-note is-bad">${h(v.motivo||"Cancelada. Quem pagou recebeu de volta.")}</p>`:""}
    ${v.negada&&eu&&["finalizada","cancelada"].includes(v.status)?'<p class="bh-sala-note is-bad">A staff já decidiu. O saque volta quando ela concluir o caso.</p>':""}
    <div class="bh-sala-actions">
      ${aberta&&eu&&(!pat||eu.capitao)?`<button type="button" class="bh-sala-act" data-pv-open="pv-amigos" aria-haspopup="dialog">Convidar amigos</button>`:""}
      ${aberta&&v.dono?`<button type="button" class="bh-sala-act" data-pv-open="pv-editar" aria-haspopup="dialog">Editar sala</button>`:""}
      ${eu&&aberta?`<form method="post" action="/valendo/sair">${csrf(session)}<input type="hidden" name="id" value="${v.id}"><button class="bh-sala-act is-danger" type="submit">${pat&&eu.capitao&&v.lados[eu.lado-1].jogadores.length>1?"Sair com o time":"Sair da sala"}</button></form>`:""}
      ${v.souEspectador?`<form method="post" action="/valendo/assistir/sair">${csrf(session)}<input type="hidden" name="id" value="${v.id}"><button class="bh-sala-act is-danger" type="submit">Deixar de assistir</button></form>`:""}
    </div></aside>`;
  // Botão grande da direita: JOGAR do dono, pagar (fila), informar resultado, ou o estado da partida.
  const big=(txt,sub,{btn="",dis=false,cls=""}={})=>btn?`<button class="bh-sala-play${cls}" ${btn}${dis?" disabled":""}><b>${h(txt)}</b><small>${sub}</small></button>`:`<div class="bh-sala-play is-wait${cls}"><b>${h(txt)}</b><small>${sub}</small></div>`;
  const informaram=v.lados.filter(l=>l.jogadores.length&&l.resultado).length,comGente=v.lados.filter(l=>l.jogadores.length).length;
  let acao;
  if(aberta&&v.dono)acao=`<form method="post" action="/valendo/iniciar">${csrf(session)}<input type="hidden" name="id" value="${v.id}">${big("Jogar",v.podeIniciar?"Todos prontos · a senha aparece para todos":"Faltam jogadores",{btn:'type="submit"',dis:!v.podeIniciar})}</form>`;
  else if(aberta&&eu)acao=big("Jogar","Esperando o dono apertar");
  else if(aberta){const gratis=pat&&v.lados.find(l=>l.vagas>0&&!l.custo&&l.livreParaMim),livre=v.lados.find(l=>l.vagas>0&&l.custo>0);
    if(gratis)acao=`<form method="post" action="/valendo/entrar">${csrf(session)}<input type="hidden" name="id" value="${v.id}"><input type="hidden" name="lado" value="${gratis.lado}">${big("Entrar",`De graça · ${h(capDe(gratis.lado))} já pagou`,{btn:'type="submit"'})}</form>`;
    else acao=livre?big(pat?"Abrir time":"Entrar",pat?`${h(reais(v.custoAbrirTime))} pelo time inteiro`:`${h(reais(v.valor))} · escolha uma vaga`,{btn:`type="button" data-pv-entrar="${livre.lado}" data-pv-entrar-nome="${h(nomeTime(livre.lado)||"Time "+num(livre.lado))}"`}):big("Sala cheia","Assista ou espere uma vaga");}
  else if(v.status==="pagando")acao=eu&&!eu.pago?`<form method="post" action="/valendo/pagar">${csrf(session)}<input type="hidden" name="id" value="${v.id}">${big("Pagar "+reais(v.valor),`Tempo para pagar <b data-pv-clock="${Number(v.prazo)}">${pv.PRAZO_PAGAR_MIN}:00</b>`,{btn:'type="submit"',dis:saldo<v.valor})}</form>
      <form method="post" action="/valendo/pix">${csrf(session)}<input type="hidden" name="id" value="${v.id}"><button class="bh-sala-act" type="submit">Pagar com Pix</button></form>`
      :big("Pago ✓",`Esperando os outros · <b data-pv-clock="${Number(v.prazo)}">${pv.PRAZO_PAGAR_MIN}:00</b>`,{cls:" is-ok"});
  else if(["liberada","resultado"].includes(v.status))acao=eu&&eu.capitao
      ?big("Informar resultado",eu.reportei?`Você disse: Time ${num(eu.reportei.vencedor)} · ${informaram} de ${comGente} times informaram`:`${informaram} de ${comGente} times informaram`,{btn:'type="button" data-pv-open="pv-resultado" aria-haspopup="dialog"'})
      :big("Valendo",eu?"Boa partida! O capitão do seu time informa o resultado":`${informaram} de ${comGente} times informaram`,{cls:" is-live"});
  else if(v.negada&&v.status==="disputa")acao=eu?`${big("Partida pausada","Um capitão negou. Prêmio e saque dos jogadores esperam a staff",{cls:" is-bad"})}
      <a class="bh-sala-act is-link" href="${h(require("../../src/situacoes").ticketUrl())}" target="_blank" rel="noopener noreferrer">Abrir ticket no Discord</a>`
      :big("Partida pausada","Um capitão negou. A staff vai resolver.",{cls:" is-bad"});
  else if(v.status==="disputa")acao=big("Com a staff","Os capitães discordaram. A staff decide.",{cls:" is-bad"});
  else if(v.status==="finalizada")acao=big(`Time ${num(v.vencedor)} venceu`,pat?`${h(textoPartes(v.partes,v.premioModo))}, já na carteira`:`${h(reais(v.premioPorJogador))} para cada jogador do time, já na carteira`,{cls:" is-ok"});
  else acao=big("Cancelada","Quem pagou recebeu de volta",{cls:" is-bad"});
  const right=`<aside class="bh-sala-right"><div class="bh-sala-esp"><h2>Espectadores <span>${esp.length}/${v.maxEspectadores}</span></h2>
      <ul>${esp.map(e=>`<li>${avatar(e)}<b>${h(e.name)}</b>${e.id===me?tag("Você","is-w"):""}</li>`).join("")}
        ${sala&&aberta&&!eu&&!v.souEspectador&&esp.length<v.maxEspectadores?`<li><form method="post" action="/valendo/assistir">${csrf(session)}<input type="hidden" name="id" value="${v.id}"><button class="bh-sala-watch" type="submit">Assistir</button></form></li>`:""}</ul>
      <p>${v.maxEspectadores} vagas. Espectador entra na partida só para assistir e vê a senha quando o dono apertar JOGAR.</p></div>${acao}</aside>`;
  const auto=["aberta","pagando","liberada","resultado","disputa"].includes(v.status);
  const body=`<section class="bh-sala"${eu||v.souEspectador?` data-pv-estado="${h(v.status)}:${v.id}"`:""}${auto?" data-pv-auto":""}>
    <header class="bh-sala-top"><small>${sala?"Sala personalizada":"Partida Valendo"}</small><h1>${h(v.nome)}</h1><span class="bh-sala-mode">${h(v.modoNome)}</span>
      ${aberta?"":`<span class="bh-sala-st is-${h(v.status)}">${h(v.negada&&v.status==="disputa"?"Pausada":STATUS[v.status]||v.status)}</span>`}
      ${sonsBtns()}<a class="bh-salas-x" href="/jogo/${h(v.game)}/valendo${sala?"?modo=sala":""}" aria-label="Fechar">×</a></header>
    <div class="bh-sala-grid">${left}<main class="bh-sala-times${dois?" is-2":""}">${v.lados.map(time).join("")}</main>${right}</div></section>`;
  // Janelas: entrar (pagar a vaga), convidar amigos, editar sala, informar resultado.
  let dialogs="";
  if(entrarLivre)dialogs+=dlgSala("pv-entrar","Entrar na sala",`<p class="bh-lob-dlg-sub">Vaga no <b data-pv-lado-nome>time</b>. ${pat?`Você vira o capitão e paga <b>${h(reais(v.custoAbrirTime))}</b> agora pelo time inteiro (${v.porTime} × ${h(reais(v.valor))}). Os seus amigos entram de graça. Se o time ganhar ${h(reais(v.poteCheio))}: ${h(textoPartes(pv.dividirPremio({paga:v.paga,premio_modo:v.premioModo,patrocinio_pct:v.patrocinio},v.poteCheio,v.porTime),v.premioModo))}. Se você sair antes do JOGAR, o time sai junto e você recebe de volta.`:`Você paga <b>${h(reais(v.valor))}</b> agora. Se sair antes do JOGAR, recebe de volta.`}</p>
      <div class="bh-cs-pay"><form method="post" action="/valendo/entrar">${csrf(session)}<input type="hidden" name="id" value="${v.id}"><input type="hidden" name="lado" value="1" data-pv-lado-in>
        <button class="bh-salas-criar is-in" type="submit"${saldo<v.custoAbrirTime?" disabled":""}><b>Pagar com a carteira</b><small>Saldo ${h(money(saldo))}</small></button></form>
        <form method="post" action="/valendo/pix">${csrf(session)}<input type="hidden" name="id" value="${v.id}"><input type="hidden" name="lado" value="1" data-pv-lado-in><button class="bh-sala-act" type="submit">Pagar com Pix</button></form></div>`,{saldo,lock:false});
  if(aberta&&eu){
    let lista=[];try{lista=require("../../src/social").friends(me).friends||[];}catch{}
    const dentro=new Set(v.lados.flatMap(l=>l.jogadores.map(j=>j.id)));
    const chamados=pv.chamados({partidaId:v.id});
    const item=f=>linhaAmigo(f,{dentro:dentro.has(f.id)?"Na sala":"",convite:chamados.get(f.id),
      form:`<form method="post" action="/valendo/sala/convidar">${csrf(session)}<input type="hidden" name="id" value="${v.id}"><input type="hidden" name="para" value="${h(f.id)}"><button class="bh-lob-fr-call" type="submit">Chamar</button></form>`});
    dialogs+=dlgSala("pv-amigos","Convidar amigos",`<p class="bh-lob-dlg-sub">Chame quantos quiser. O convite aparece para o amigo por 15 segundos. ${pat?"Ele entra no seu time de graça: você já pagou a vaga.":`Ele escolhe a vaga e paga ${h(reais(v.valor))} ao entrar.`}</p>
      ${lista.length>5?`<input class="bh-lob-dlg-in" type="search" placeholder="Procurar amigo" data-pv-filter autocomplete="off" aria-label="Procurar amigo">`:""}
      <ul class="bh-lob-frs">${lista.length?lista.map(item).join(""):`<li class="bh-lob-fr-empty">Você ainda não tem amigos aqui. Adicione no chat ou no lobby, ou mande o convite copiado.</li>`}</ul>`,{lock:false});
  }
  if(aberta&&v.dono)dialogs+=dlgSala("pv-editar","Editar sala",formSala(session,{gameId:v.game,saldo,p:v})
    +`<form method="post" action="/valendo/cancelar" class="bh-cs-cancel">${csrf(session)}<input type="hidden" name="id" value="${v.id}"><input type="hidden" name="jogo" value="${h(v.game)}"><button type="submit">Cancelar sala e devolver para todos</button></form>`);
  if(eu&&eu.capitao&&["liberada","resultado"].includes(v.status))dialogs+=dlgSala("pv-resultado","Quem ganhou?",`<p class="bh-lob-dlg-sub">Cada capitão informa. Se todos disserem o mesmo time, o prêmio cai na hora. Se alguém discordar, a staff decide.</p>
      <form method="post" action="/valendo/resultado" class="bh-cs">${csrf(session)}<input type="hidden" name="id" value="${v.id}">
        <fieldset><legend>Time vencedor</legend><div class="bh-cs-seg is-teams">${seg("vencedor",v.lados.filter(l=>l.jogadores.length).map(l=>[String(l.lado),(nomeTime(l.lado)||"Time "+num(l.lado))+" · "+l.jogadores.map(j=>j.name).join(", "),eu.reportei&&eu.reportei.vencedor===l.lado]))}</div></fieldset>
        <label class="bh-cs-f"><small>Link do print <i>(opcional, ajuda a staff)</i></small><input name="prova" type="url" maxlength="300" placeholder="https://"></label>
        <button class="bh-salas-criar is-in" type="submit"><b>Enviar resultado</b></button></form>
      <details class="bh-negar"><summary class="bh-sala-act is-danger">Negar partida</summary>
        <form method="post" action="/valendo/negar" class="bh-cs">${csrf(session)}<input type="hidden" name="id" value="${v.id}">
          <p class="bh-lob-dlg-sub">A partida e o saque de todos os jogadores ficam pausados até a staff resolver. Depois você vai para o ticket no Discord.</p>
          <label class="bh-cs-f"><small>O que aconteceu? <i>(opcional)</i></small><input name="motivo" maxlength="300" autocomplete="off"></label>
          <button class="bh-sala-act is-danger" type="submit">Negar e abrir ticket</button></form></details>`,{lock:false});
  if(abrir)dialogs=dialogs.replace(`id="pv-${abrir}"`,`id="pv-${abrir}" data-pv-start-open`);
  return c.page({title:`${v.nome} · Partida Valendo`,body:body+toast(ok,erro)+apoio()+dialogs,styles:["valendo.css"],scripts:["ui/valendo-som.js","ui/valendo-cena.js","ui/valendo.js"],bare:true});
}

module.exports={hubPage,partidaPage};
