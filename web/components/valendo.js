"use strict";
/* Telas da Partida Valendo (dono, 20 Dez 2026). Regras e dinheiro em src/partida-valendo.js. */
const c=require("./index");
const {html:h,money}=require("../../src/security");
const {findGame}=require("../../src/games");
const pv=require("../../src/partida-valendo");
const {assetUrl}=require("../../src/static-assets");

const TELA_JS=["ui/valendo-som.js","ui/valendo-cena.js","ui/valendo-vivo.js","ui/valendo-combinar.js","ui/valendo-chat.js","ui/valendo.js"];   // os mesmos nas três telas: trocar de tela não recarrega
const csrf=s=>`<input type="hidden" name="csrf" value="${h(s.csrf)}">`;
const reais=cents=>money(cents).replace(",00","");
const LADO=["","Time A","Time B"];
const STATUS={aberta:"Esperando jogadores",pagando:"Esperando pagamento",liberada:"Valendo",resultado:"Esperando resultado",
  disputa:"Com a staff",finalizada:"Encerrada",cancelada:"Cancelada"};
const ERROS={saldo:"Saldo insuficiente. Pague com Pix ou deposite na carteira.",pix:"Não foi possível abrir o Pix agora. Tente de novo."};

// Tema do jogo (dono, 2 Jan 2027): cada Partida Valendo com a cor e a arte do próprio jogo, não a do El Rush.
// A cor vem de valendo.css por body[data-jogo] (o site não aceita style na página).
const comJogo=(html,gameId)=>/^[a-z0-9-]{1,32}$/.test(String(gameId||""))?html.replace('<body class="bh"',`<body class="bh" data-jogo="${gameId}"`):html;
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
// Cartão do jogador (dono, 2 Jan 2027): cada jogo parceiro com as imagens dele que o site já tem. El Rush usa os 5
// personagens dele (com vento); os outros, os personagens da sala do jogo (sala-<jogo>-N.webp). GTA VI não tem sala:
// usa pv-gta-vi-N.webp. O jogo da tela fica em JOGO enquanto a página é montada (tudo síncrono).
let JOGO="el-rush";
const SALA_N={"fate-trigger":4,"valorant":5,"superhero":4,"free-fire":4,"fortnite":4};
const VOTO_APOS_MS=15000;
function artOf(id){let n=0;for(const ch of String(id))n=(n*31+ch.charCodeAt(0))>>>0;
  if(SALA_N[JOGO])return `/images/sala-${JOGO}-${n%SALA_N[JOGO]+1}.webp`;
  if(JOGO==="gta-vi")return `/images/pv-gta-vi-${n%5+1}.webp`;
  return `/images/valendo-p${n%5+1}.webp`;}
function nivelOf(id){try{return require("../../src/missions").nivelAtual(String(id));}catch{return null;}}
/** Combinado do squad no cartão (dono, 31 Dez 2026): o que este jogador paga e o que recebe se o time ganhar. */
const tratoDe=m=>`<span class="bh-lob-trato"><i>Paga <b>${h(m.paga?reais(m.paga):"nada")}</b></i><i>Recebe <b>${h(m.recebe?reais(m.recebe):"nada")}</b></i></span>`;
function card(p,{me=false,cap=false,status="",trato=""}={}){
  const nv=nivelOf(p.id);
  return `<div class="bh-lob-card${me?" is-me":""}" data-pv-k="${h(p.id)}"><img src="${h(artOf(p.id))}" alt="" loading="lazy" decoding="async">
    ${status?`<span class="bh-lob-ready${status==="falta"||status==="espera"?" is-wait":""}">${status==="falta"?"FALTA PAGAR":status==="espera"?"NÃO PRONTO":status==="pago"?"PAGO ✓":"PRONTO"}</span>`:""}${cap?'<span class="bh-lob-crown" aria-label="Capitão">♛</span>':""}
    <div class="bh-lob-nick">${p.avatar?`<img class="bh-lob-av" src="${h(p.avatar)}" alt="" referrerpolicy="no-referrer">`:""}<b>${h(p.name||"Jogador")}</b><small>${nv?`Nível ${nv}`:""}${cap?(nv?" · ":"")+"Capitão":""}</small>${trato}</div></div>`;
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
/* Código da equipe: escondido por padrão. Quem ainda não tem squad também vê o seu (dono, 31 Dez 2026): ele é criado no
 * primeiro Mostrar ou Copiar, para não abrir um squad à toa para todo mundo que entra no lobby. */
function codigoEquipe(session,gameId,sq,{n="2",v=500}={}){
  const mask=sq?sq.codigo.replace(/^(SQ-).*/,"$1••••••"):"SQ-••••••";
  return `<details class="bh-lob-team" data-gf-dd data-pv-tut="codigo"><summary><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm-8 0a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm0 2c-2.7 0-8 1.3-8 4v3h10v-3c0-1.1.4-2.1 1.2-3-.9-.6-2-1-3.2-1Zm8 0c-2.7 0-8 1.3-8 4v3h16v-3c0-2.7-5.3-4-8-4Z"/></svg>
      <span>Código da equipe</span>${sq?`<code>${h(mask)}</code>`:""}</summary>
    <div class="bh-lob-pop">
      <small>Código da sua equipe</small>${sq?`<div class="bh-lob-code-row"><code data-pv-code="${h(sq.codigo)}" data-pv-mask="${h(mask)}">${h(mask)}</code>
        <button type="button" data-pv-reveal aria-pressed="false">Mostrar</button><button type="button" data-pv-copy="${h(sq.codigo)}">Copiar</button></div>`
      :`<form method="post" action="/valendo/squad/codigo" class="bh-lob-code-row" data-pv-pega>${csrf(session)}<input type="hidden" name="jogo" value="${h(gameId)}"><input type="hidden" name="por_time" value="${h(n)}"><input type="hidden" name="valor" value="${v/100}">
        <code>${mask}</code><button type="submit" name="fazer" value="mostrar">Mostrar</button><button type="submit" name="fazer" value="copiar">Copiar</button></form>`}
        <p>${sq||n!=="1"?"Quem tiver o código entra no seu squad. Ele fica escondido para ninguém ver na live.":"No X1 você joga sozinho. Pegar o código muda o modo para Duo."}</p>
      <form method="post" action="/valendo/squad/entrar">${csrf(session)}<input type="hidden" name="jogo" value="${h(gameId)}"><label for="pv-sq"><small>Entrar com código</small></label>
        <div class="bh-lob-code-in"><input id="pv-sq" name="codigo" placeholder="SQ-XXXXXX" maxlength="9" required autocomplete="off" spellcheck="false"><button type="submit">Entrar</button></div></form>
    </div></details>`;
}

/* Pagar para outro jogador (dono, 31 Dez 2026): duas abas, quanto cada um paga e quanto cada um recebe se o time ganhar.
 * Mexer em um jogador ajusta os outros sozinho (ui/valendo-combinar.js), então a conta sempre fecha. */
const CORES_COMB=["a","b","c","d"];
const COMB_CAB=`<form method="dialog" class="bh-lob-dlg-x"><button aria-label="Fechar">×</button></form>
    <h2 id="pv-combinar-t">Quem paga <em>por quem</em></h2>`;
/** As duas abas (quanto paga / quanto recebe), os atalhos e o resumo. Serve ao squad da fila e ao time da sala. */
function combinarJanela(cab,session,{membros,igual,combinado,total,premio,v,action,campos,nota}){
  const ms=[...membros].sort((a,b)=>(b.capitao?1:0)-(a.capitao?1:0)),n=ms.length;
  const pct=ms.map((m,i)=>m.recebePct!=null?m.recebePct:Math.floor(100/n)+(i<100%n?1:0));
  const linha=(tipo,m,i)=>{const eu=m.id===session.userId,nome=eu?"Você":m.name,val=tipo==="paga"?m.paga:pct[i],max=tipo==="paga"?total:100;
    return `<li class="bh-comb-l is-${CORES_COMB[i]}" data-comb-l="${h(m.id)}"><span class="bh-comb-q">${avatar(m)}<b>${h(nome)}</b></span>
      <button type="button" data-comb-passo="-1" aria-label="${tipo==="paga"?"Diminuir o que":"Diminuir quanto"} ${h(nome)} ${tipo==="paga"?"paga":"recebe"}">−</button>
      <output data-comb-v>${tipo==="paga"?h(reais(val)):val+"%"}</output>
      <button type="button" data-comb-passo="1" aria-label="${tipo==="paga"?"Aumentar o que":"Aumentar quanto"} ${h(nome)} ${tipo==="paga"?"paga":"recebe"}">+</button>
      <input type="range" min="0" max="${max}" step="${tipo==="paga"?50:1}" value="${val}" data-comb-i data-de="${val}" aria-label="${h(nome)}: ${tipo==="paga"?"quanto paga":"quanto recebe"}">
      <input type="hidden" name="${tipo}_${h(m.id)}" value="${val}" data-comb-h></li>`;};
  const aba=(tipo,on,rapidos)=>`<div class="bh-comb-aba" data-comb="${tipo}"${on?"":" hidden"} role="tabpanel" id="pv-comb-${tipo}" aria-labelledby="pv-comb-${tipo}-t">
      <div class="bh-comb-rap">${rapidos.map(([k,t])=>`<button type="button" data-comb-rap="${k}">${h(t)}</button>`).join("")}</div>
      <div class="bh-comb-barra" aria-hidden="true">${ms.map((m,i)=>`<i class="is-${CORES_COMB[i]}"></i>`).join("")}</div>
      <ul class="bh-comb-ls">${ms.map((m,i)=>linha(tipo,m,i)).join("")}</ul></div>`;
  return `<dialog class="bh-lob-dlg is-comb" id="pv-combinar" aria-labelledby="pv-combinar-t">${cab}
    <form method="post" action="${action}" data-pv-comb data-total="${total}" data-premio="${premio}" data-valor="${v}">${csrf(session)}${campos}<input type="hidden" name="recebe_modo" value="${igual?"igual":"livre"}" data-de="${igual?"igual":"livre"}" data-comb-modo>
      <div class="bh-comb-tot"><span>O time paga <b>${h(reais(total))}</b></span><span>Se ganhar <b>${h(reais(premio))}</b></span></div>
      <div class="bh-comb-tabs" role="tablist"><button type="button" role="tab" id="pv-comb-paga-t" aria-controls="pv-comb-paga" aria-selected="true" data-comb-tab="paga">Quanto cada um paga</button><button type="button" role="tab" id="pv-comb-recebe-t" aria-controls="pv-comb-recebe" aria-selected="false" data-comb-tab="recebe">Quanto cada um recebe</button></div>
      ${aba("paga",true,[["cada","Cada um a sua"],["eu","Eu pago tudo"]])}
      ${aba("recebe",false,[["igual","Igual"],["pagou","Igual ao que pagou"],["eu","Tudo para mim"]])}
      <ul class="bh-comb-fim">${ms.map((m,i)=>`<li class="is-${CORES_COMB[i]}" data-comb-f="${h(m.id)}"><b>${h(m.id===session.userId?"Você":m.name)}</b><span>paga <i data-f-paga>${h(reais(m.paga))}</i></span><span>recebe <i data-f-recebe>${h(reais(m.recebe))}</i></span></li>`).join("")}</ul>
      <div class="bh-comb-acoes"><button class="bh-comb-ok" type="submit">Salvar combinado</button>${combinado?'<button class="bh-comb-volta" type="submit" name="padrao" value="1">Voltar ao normal</button>':""}</div>
      <p class="bh-comb-nota">${h(nota)}</p>
    </form></dialog>`;
}
function combinarDialog(session,gameId,{n,v,sq}){
  const total=v*n,premio=sq?sq.premio:pv.premioDe(total*2,pv.taxaPct()),cheio=Boolean(sq&&sq.membros.length>=n);
  const cab=COMB_CAB;
  if(!cheio){
    const falta=n-(sq?sq.membros.length:1);
    return `<dialog class="bh-lob-dlg is-comb" id="pv-combinar" aria-labelledby="pv-combinar-t">${cab}
      <p class="bh-lob-dlg-sub">Com o ${h(pv.NOME_FILA[n])} completo, você escolhe quanto cada um paga dos ${h(reais(total))} do time e quanto cada um recebe do prêmio.</p>
      <div class="bh-comb-vazio"><b>Falta${falta>1?"m":""} ${falta} jogador${falta>1?"es":""}</b><button type="button" class="bh-comb-ok" data-pv-open="pv-amigos" aria-haspopup="dialog">Chamar amigos</button></div></dialog>`;
  }
  return combinarJanela(cab,session,{membros:sq.membros,igual:sq.recebeIgual,combinado:sq.combinado,total,premio,v,action:"/valendo/combinar",campos:`<input type="hidden" name="jogo" value="${h(gameId)}">`,nota:"Cada jogador vê a parte dele no cartão e confirma no Pronto."});
}
/** + ao lado do valor (dono, 2 Jan 2027): a pessoa põe um item nesta partida. vale = o que cobre a parte; maior = o maior que ela tem. */
function itensDialog(session,gameId,{N,v,sq,vale,maior,taxa}){
  const on=Boolean(vale&&vale.usando),onT=Boolean(taxa&&taxa.usando),url=(x,y=onT)=>`/jogo/${h(gameId)}/valendo?modo=1&amp;valor=${v/100}${x?"&amp;vale=1":""}${y?"&amp;semtaxa=1":""}`;
  let txt,acao="";
  if(sq&&sq.combinado)txt="Não entra com valor combinado. Volte para cada um pagar a sua parte.";
  else if(vale){
    txt=on?`Adicionado. Ele paga os seus ${h(reais(v))}.`:`Paga os seus ${h(reais(v))} no lugar da carteira.`;
    if(sq)acao=`<form method="post" action="/valendo/vale">${csrf(session)}<input type="hidden" name="jogo" value="${h(gameId)}"><input type="hidden" name="sim" value="${on?0:1}"><button type="submit"${on?' class="is-tira"':""}>${on?"Tirar":"Adicionar"}</button></form>`;
    else if(N===1)acao=`<a${on?' class="is-tira"':""} href="${url(!on)}">${on?"Tirar":"Adicionar"}</a>`;
    else txt="Monte o squad primeiro. Depois adicione o vale aqui.";
  }else if(maior){txt=`O seu maior vale é de ${h(reais(maior))} e não cobre ${h(reais(v))}.`;}
  else{txt="Você ainda não tem. Ele sai das Boxes, que você ganha jogando.";acao=`<a href="/minha-conta/boxes">Ver Boxes</a>`;}
  // Sem Taxa (src/sem-taxa.js): vem com o Passe Elite e só é gasto se a pessoa ganhar.
  const ST=require("../../src/sem-taxa"),teto=h(reais(ST.TETO_PARTE));
  let txtT,acaoT="";
  if(!taxa||!taxa.livres){txtT=`Ganhou, leva o prêmio sem a taxa do site. O Passe Elite dá ${ST.POR_MES} por mês.`;acaoT='<a href="/minha-conta/missoes">Ver o passe</a>';}
  else if(sq&&sq.combinado)txtT="Não entra com valor combinado. Volte para cada um pagar a sua parte.";
  else if(!taxa.cobre)txtT=`Você tem ${taxa.livres}. Vale em partidas de até ${teto} por jogador.`;
  else{
    txtT=onT?"Adicionado. Só é gasto se você ganhar.":`Você tem ${taxa.livres}. Ganhou, leva o prêmio sem a taxa. Perdeu, continua com ele.`;
    if(sq)acaoT=`<form method="post" action="/valendo/sem-taxa">${csrf(session)}<input type="hidden" name="jogo" value="${h(gameId)}"><input type="hidden" name="sim" value="${onT?0:1}"><button type="submit"${onT?' class="is-tira"':""}>${onT?"Tirar":"Adicionar"}</button></form>`;
    else if(N===1)acaoT=`<a${onT?' class="is-tira"':""} href="${url(on,!onT)}">${onT?"Tirar":"Adicionar"}</a>`;
    else txtT="Monte o squad primeiro. Depois adicione o Sem Taxa aqui.";
  }
  const item=(ico,nome,t,a,cls="")=>`<li class="bh-lob-it${cls}"><span class="bh-lob-it-ico" aria-hidden="true">${ico}</span><div><b>${nome}</b><p>${t}</p></div>${a}</li>`;
  return `<dialog class="bh-lob-dlg" id="pv-itens" aria-labelledby="pv-itens-t">
    <form method="dialog" class="bh-lob-dlg-x"><button aria-label="Fechar">×</button></form>
    <h2 id="pv-itens-t">Adicionar item</h2>
    <p class="bh-lob-dlg-sub">Vale só para você, nesta partida.</p>
    <ul class="bh-lob-its">${item('<svg viewBox="0 0 24 24"><path d="M3 7h18v3.2a1.8 1.8 0 0 0 0 3.6V17H3v-3.2a1.8 1.8 0 0 0 0-3.6Z"/><path d="M14.5 7.5v9" stroke-dasharray="2 2"/></svg>',vale?`Vale-inscrição de ${h(reais(vale.valor))}`:"Vale-inscrição",txt,acao,on?" is-on":"")}
      ${item('<svg viewBox="0 0 24 24"><path d="M18.5 5.5l-13 13"/><circle cx="7.5" cy="7.5" r="2.6"/><circle cx="16.5" cy="16.5" r="2.6"/></svg>',"Sem Taxa",txtT,acaoT,onT?" is-on":"")}</ul></dialog>`;
}

/** Box que a pessoa ganhou nesta partida (Passe Elite); sem passe, nada aparece. */
function boxDaPartida(me,v){
  let b=null;try{b=require("../../src/boxes").daPartidaDe(me,v.id);}catch{}
  if(!b)return "";
  return `<a class="bh-pe-box" href="/minha-conta/boxes" data-r="${h(b.raridade)}"><img src="${assetUrl(`images/caixa-${b.raridade}-p.webp`)}" alt="" width="112" height="80"><span><b>Box ${h(b.nome)}</b><small>${b.abertaEm?"Você já abriu":"Você ganhou nesta partida"}</small></span><em>${b.abertaEm?"Ver":"Abrir"}</em></a>`;
}

function hubPage(session,gameId,{saldo=0,ok="",erro="",modo="",valor="",filtro="",abrir="",comVale=false,semTaxa=false}={}){
  JOGO=String(gameId||"el-rush");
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
  const page=(body,extra="")=>comJogo(c.page({title:"Partida Valendo · "+(game?game.name:""),description:"Lobby da Partida Valendo do "+(game?game.name:""),
    body:body+toast(ok,erro)+apoio()+extra,styles:["valendo.css"],scripts:TELA_JS,bare:true}),gameId);
  // Salas personalizadas (abre também com a partida da fila achada: o Criar sala pergunta se quer sair dela).
  if(String(modo)==="sala")return page(salasTela(session,gameId,{saldo,filtro,v,sq,ativa:achou?pv.ver(ativa,me):null}).replace('id="pv-criar"',abrir==="criar"&&!achou?'id="pv-criar" data-pv-start-open':'id="pv-criar"'));
  const link=(m,val)=>`/jogo/${h(gameId)}/valendo?modo=${m}&valor=${val/100}`;
  const capMonta=sq&&sq.capitao&&sq.status==="montando";
  const pend=sq?pv.pendentesDoSquad(sq.id):[];
  // Perfil (nick e copiar ID) no canto esquerdo, com o Voltar embaixo dele (dono, 21 Dez 2026).
  const top=`<header class="bh-lob-top"><div class="bh-lob-left">${perfilChip(eu)}<a class="bh-lob-back" href="/jogo/${h(gameId)}">‹ Voltar <b>// Partida Valendo</b></a></div>
    <div class="bh-lob-right">${sonsBtns(true)}${achou?"":codigoEquipe(session,gameId,sq,{n,v})}${carteiraChip(saldo)}</div></header>`;
  let stage="",bar="",auto=false,dialogs="",comItem=false;
  if(achou){
    // Achou partida (modelo 8): os dois times com VS e cada um paga a parte.
    const vw=pv.ver(ativa,me);auto=true;
    const lado=L=>`<div class="bh-lob-side">${L.jogadores.map(j=>card(j,{me:j.id===me,cap:j.capitao,status:j.pago?"pago":"falta",trato:L.combinado&&vw.eu&&vw.eu.lado===L.lado?tratoDe(j):""})).join("")}</div>`;
    stage=`<p class="bh-lob-found">Partida encontrada! · ${h(vw.formato)} · ${h(reais(vw.valor))} por jogador · prêmio ${h(reais(vw.pote))}</p>
      <div class="bh-lob-cards is-vs n-${vw.porTime}">${lado(vw.lados[0])}<span class="bh-lob-vs" aria-hidden="true">VS</span>${lado(vw.lados[1])}</div>`;
    const valeP=vw.eu&&!vw.eu.pago&&ativa.origem==="fila"&&vw.eu.parte===vw.valor?pv.valePara(me,vw.eu.parte):null;
    bar=vw.eu&&!vw.eu.pago
      ?(valeP?`<form method="post" action="/valendo/pagar">${csrf(session)}<input type="hidden" name="id" value="${vw.id}"><input type="hidden" name="vale" value="1"><button class="bh-lob-box is-btn is-vale" type="submit"><small>Usar vale de</small><b>${h(reais(valeP.valor_cents))}</b></button></form>`:"")+`<form method="post" action="/valendo/pagar">${csrf(session)}<input type="hidden" name="id" value="${vw.id}"><button class="bh-lob-play" type="submit"${saldo<vw.eu.parte?" disabled":""}><span>Pagar ${h(reais(vw.eu.parte))}</span><small>Tempo para pagar <b data-pv-clock="${Number(vw.prazo)}">${pv.PRAZO_PAGAR_MIN}:00</b></small></button></form>
        <form method="post" action="/valendo/pix">${csrf(session)}<input type="hidden" name="id" value="${vw.id}"><button class="bh-lob-box is-btn" type="submit"><small>Ou pague com</small><b>Pix</b></button></form>`
      :`<div class="bh-lob-play is-wait is-paid"><span>Pago ✓</span><small>Esperando os outros · <b data-pv-clock="${Number(vw.prazo)}">${pv.PRAZO_PAGAR_MIN}:00</b></small></div>`;
  }else{
    const N=Number(n),nome=pv.NOME_FILA[N];
    const podeChamar=!sq||capMonta;
    const membros=sq?sq.membros:[{...eu,capitao:true}];
    // O selo só diz o que a pessoa apertou. Capitão montando o squad fica sem selo: o Jogar é o pronto dele.
    const selo=m=>m&&m.pronto?"pronto":m&&!m.capitao?"espera":"";
    const meuCard=card(membros.find(m=>m.id===me)||eu,{me:true,cap:sq?sq.capitao:true,status:selo(membros.find(m=>m.id===me)),trato:sq&&sq.combinado?tratoDe(membros.find(m=>m.id===me)):""});
    const outros=membros.filter(m=>m.id!==me).map(m=>{
      const c=card(m,{cap:m.capitao,status:selo(m),trato:sq&&sq.combinado?tratoDe(m):""});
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
    if(N>1&&podeChamar)dialogs+=amigosDialog(session,gameId,{n:N,v,sq})+combinarDialog(session,gameId,{n:N,v,sq});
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
    // Pagar para outro jogador (dono, 31 Dez 2026), depois dos valores.
    if(podeChamar)vItens+=`<button type="button" role="menuitem" class="is-comb"${N>1?' data-pv-open="pv-combinar" aria-haspopup="dialog"':" disabled"}${sq&&sq.combinado?' aria-current="true"':""}><span>Pagar para outro jogador<small>${N>1?"Escolha quanto cada um paga e recebe":"No Duo, Trio ou Squad"}</small></span></button>`;
    const meu$=sq&&sq.membros.find(m=>m.id===me),pagoEu=meu$?meu$.paga:v,trato=Boolean(sq&&sq.combinado);
    // Vale-inscrição: no squad, a escolha fica guardada; sozinho, vai junto com o Jogar (?vale=1).
    const meuVale=sq?sq.vale:(x=>x?{valor:Number(x.valor_cents),usando:comVale&&N===1}:null)(pv.valePara(me,v)),noVale=Boolean(meuVale&&meuVale.usando);comItem=noVale;
    const maior=Math.max(0,...require("../../src/vales").livres(me).map(x=>Number(x.valor_cents)));
    const ST=require("../../src/sem-taxa"),livresT=sq?0:ST.livres(me);
    const minhaTaxa=sq?sq.semTaxa:{livres:livresT,cobre:ST.cobre(v),usando:semTaxa&&N===1&&livresT>0&&ST.cobre(v)},noTaxa=Boolean(minhaTaxa&&minhaTaxa.usando);
    const itens=[noVale?"Vale":"",noTaxa?"Sem Taxa":""].filter(Boolean).join(" e ");
    dialogs+=itensDialog(session,gameId,{N,v,sq,vale:meuVale,maior,taxa:minhaTaxa});
    const valBox=`<div class="bh-lob-val">${caixa({label:trato?"Valor combinado":"Valor",value:reais(v),itens:vItens,cls:" is-right",tut:"valor"})}<button type="button" class="bh-lob-mais${itens?" is-on":""}" data-pv-open="pv-itens" aria-haspopup="dialog" aria-label="${itens?`${itens} na partida. Ver itens`:"Adicionar item"}" title="${itens?`${itens} na partida`:"Adicionar item"}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${itens?"M5.5 12.5l4.2 4.2 8.8-9.2":"M12 5v14M5 12h14"}"/></svg></button></div>`;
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
      play=`<form method="post" action="/valendo/pronto">${csrf(session)}${hid()}<input type="hidden" name="id" value="${sq.id}"><input type="hidden" name="sim" value="${pronto?0:1}"><input type="hidden" name="valor_cents" value="${sq.valor}"><input type="hidden" name="por_time" value="${sq.porTime}"><input type="hidden" name="combinado" value="${h(sq.termo)}"><button class="bh-lob-play${pronto?" is-wait":""}" type="submit"><span>${pronto?"Pronto ✓":"Pronto"}</span><small>${pronto?"Esperando o capitão · aperte para desfazer":!pagoEu?`Você não paga nada${meu$&&meu$.recebe?` · recebe ${h(reais(meu$.recebe))} se ganhar`:""}`:noVale?"O seu vale paga ao achar partida":saldo<pagoEu?`Falta saldo: você paga ${h(reais(pagoEu))} com Pix ao achar partida`:`${h(reais(pagoEu))} sai da sua carteira ao achar partida`}</small></button></form>`;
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
      play=sq.capitao?`<form method="post" action="/valendo/procurar">${csrf(session)}${hid()}<input type="hidden" name="id" value="${sq.id}"><button class="bh-lob-play" type="submit"><span>Jogar</span><small>${trato?pagoEu?`Você paga ${h(reais(pagoEu))}`:"Você não paga nada":noVale?"O seu vale paga a sua parte":`${h(reais(v))} por jogador`} · procurar partida</small></button></form>`
        :`<div class="bh-lob-play is-wait"><span>Jogar</span><small>Esperando o capitão apertar</small></div>`;
    }else{
      play=`<form method="post" action="/valendo/squad">${csrf(session)}${hid()}<input type="hidden" name="por_time" value="1"><input type="hidden" name="valor" value="${v/100}">${noVale?'<input type="hidden" name="vale" value="1">':""}${noTaxa?'<input type="hidden" name="sem_taxa" value="1">':""}<button class="bh-lob-play" type="submit"><span>Jogar</span><small>${noVale?"O seu vale paga":h(reais(v))} · procurar partida</small></button></form>`;
    }
    bar=sqBox+play+valBox;
  }
  // Aviso curto, numa linha só (dono, 29 Dez 2026): o valor já está na caixa ao lado.
  const hint=!achou?`<p class="bh-lob-hint">${comItem?"O seu vale paga ao achar partida":`O valor sai da carteira ao achar partida · sem saldo, ${pv.PRAZO_PAGAR_MIN} min para pagar`} · ${pv.taxaPct()?`taxa de ${pctTxt(pv.taxaPct())} no prêmio`:"sem taxa"}</p>`:"";
  const estado=achou?"pagando:"+ativa.id:sq?`${sq.status==="procurando"?"procurando":"squad"}:${sq.id}`:"lobby";
  const tirado=estado==="lobby"?pv.foiTirado(me):null;
  const body=`<section class="bh-lob" data-pv-estado="${h(estado)}"${tirado?` data-pv-tirado="${h(tirado)}"`:""}${auto?" data-pv-auto":""}${achou?"":" data-pv-tutorial"}><div class="bh-lob-bg" aria-hidden="true"><i></i></div>
    ${top}<div class="bh-lob-stage">${stage}</div><div class="bh-lob-bar">${bar}</div>${hint}</section>`;
  return page(body,abrir==="amigos"?dialogs.replace("<dialog","<dialog data-pv-start-open"):dialogs);
}

/* ---------------- página da partida ---------------- */
/* ---------------- Criar sala (dono, 31 Dez 2026: só Clash e mais organizado) ----------------
 * Nome, senha opcional (com olho), equipe com bonequinhos, valor em destaque, rodadas numa linha só (7 marcada) e opções com
 * liga/desliga. Embaixo quanto cada um recebe e o botão. Quem paga é escolhido dentro da sala, pelo capitão votado (dono,
 * 1 Jan 2027). A janela só fecha no X. */
const OLHO='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5C6.5 5 2.7 9.2 1.5 12c1.2 2.8 5 7 10.5 7s9.3-4.2 10.5-7C21.3 9.2 17.5 5 12 5Zm0 11.5a4.5 4.5 0 1 1 0-9 4.5 4.5 0 0 1 0 9Zm0-2.2a2.3 2.3 0 1 0 0-4.6 2.3 2.3 0 0 0 0 4.6Z"/></svg>';
/** Como o prêmio cai no time quando o capitão paga: "capitão R$ 28 · os outros R$ 12 cada". */
function textoPartes(partes,premioModo){
  if(premioModo==="capitao")return `tudo (${reais(partes[0])}) vai para o capitão`;
  if(premioModo==="patrocinio")return `capitão ${reais(partes[0])} · os outros ${reais(partes[1]||0)} cada`;
  return `${reais(partes[partes.length-1])} para cada um`;
}
const seg=(name,itens,{tipo="radio"}={})=>itens.map(([val,txt,on,extra="",sub="",ico=""])=>`<label class="bh-cs-opt${extra}"><input type="${tipo}" name="${name}" value="${h(val)}"${on?" checked":""}><span>${ico}${h(txt)}${sub?`<small>${h(sub)}</small>`:""}</span></label>`).join("");
const VALORES_SALA=[2,5,10,20,50];
function formSala(session,{gameId,v=500,confirma=""}){
  const recebe=pv.premioDe(v*2,pv.taxaPct());
  return `<form method="post" action="/valendo/criar" class="bh-cs is-grid" data-pv-resumo data-pv-taxa="${pv.taxaPct()}"${confirma?` data-pv-confirma="${confirma}"`:""}>${csrf(session)}<input type="hidden" name="jogo" value="${h(gameId)}"><input type="hidden" name="sair_fila" value="" data-pv-sair-fila>
    <label class="bh-cs-f a-nome"><small>Nome da sala</small><input name="nome" required minlength="3" maxlength="20" placeholder="3 a 20 letras" autocomplete="off"></label>
    <label class="bh-cs-f a-senha"><small>Senha (opcional)</small><span class="bh-cs-pass"><input type="password" name="senha" maxlength="24" placeholder="Vazio: criada quando começar" autocomplete="new-password">
      <button type="button" data-pv-eye aria-label="Mostrar senha" aria-pressed="false">${OLHO}</button></span></label>
    <fieldset class="a-equipe"><legend>Equipe</legend><div class="bh-cs-seg n3">${seg("por_time",[["1","Solo",true,"","1 contra 1",bonecos(1)],["2","Duo",false,"","2 contra 2",bonecos(2)],["4","Squad",false,"","4 contra 4",bonecos(4)]])}</div></fieldset>
    <fieldset class="a-valor"><legend>Cada jogador paga</legend><div class="bh-cs-vals">${VALORES_SALA.map(x=>`<button type="button" data-pv-vale="${x}" aria-pressed="${x*100===v}">R$ ${x}</button>`).join("")}
      <label><span>R$</span><input name="valor" inputmode="decimal" required maxlength="7" autocomplete="off" value="${v/100}" data-pv-valor aria-label="Outro valor por jogador, em reais"></label></div></fieldset>
    <fieldset class="a-rod"><legend>Rodadas para vencer</legend><div class="bh-cs-seg n13">${seg("rodadas",Array.from({length:13},(_,i)=>[String(i+1),String(i+1),i===6]))}</div></fieldset>
    <fieldset class="a-ops"><legend>Opções da partida</legend><div class="bh-cs-seg is-ops">${seg("opcoes",pv.OPCOES_DO.clash.map(k=>[k,pv.OPCOES[k],false," is-liga"]),{tipo:"checkbox"})}</div></fieldset>
    <div class="bh-cs-fecho"><div class="bh-cs-premio"><small>Se ganhar</small><b data-pv-recebe>${h(reais(recebe))}</b><span>para cada jogador do time</span></div>
      <button class="bh-salas-criar is-in a-btn" type="submit"><b>Criar sala</b><small>É grátis · você só paga no Pronto</small></button></div>
  </form>`;
}
function dlgSala(id,titulo,corpo,{saldo=null,lock=true,cls=""}={}){
  return `<dialog class="bh-lob-dlg is-sala${cls}" id="${id}"${lock?" data-pv-lock":""} aria-labelledby="${id}-t">
    <div class="bh-cs-head"><h2 id="${id}-t">${h(titulo)}</h2>${saldo!=null?`<span class="bh-cs-wallet">Carteira <b data-pv-saldo="${h(money(saldo))}">${h(money(saldo))}</b></span>`:""}
      <form method="dialog"><button class="bh-cs-x" aria-label="Fechar">×</button></form></div>${corpo}</dialog>`;
}

function salasTela(session,gameId,{saldo,filtro,v,sq=null,ativa=null}){
  JOGO=String(gameId||"el-rush");
  const todas=pv.abertas(gameId,60);
  const fx=["1","2","4"].includes(filtro)?filtro:"";
  const lista=fx?todas.filter(p=>p.porTime===Number(fx)):todas;
  const base=`/jogo/${h(gameId)}/valendo?modo=sala`;
  const side=[["","Todas",todas.length],...["1","2","4"].map(k=>[k,pv.EQUIPES[k],todas.filter(p=>p.porTime===Number(k)).length])].map(([k,name,cnt])=>
    `<a class="bh-salas-f${fx===k?" is-on":""}" href="${base}${k?"&f="+k:""}"${fx===k?' aria-current="page"':""}><span>${h(name)}</span><b>${cnt}</b></a>`).join("");
  // As configurações aparecem já na lista, antes de entrar (dono, 31 Dez 2026).
  const row=p=>{const dono=(p.lados.flatMap(l=>l.jogadores).find(j=>j.dono)||{}).name||"Jogador";
    const tem=[p.modoJogo==="br"?"Battle Royale":`${p.rodadas} rodada${p.rodadas>1?"s":""}`,...p.opcoesNomes,...(p.temSenha?["Com senha"]:[])];
    return `<li class="bh-salas-row" data-pv-k="${p.id}"><span class="bh-salas-fmt">${h(pv.EQUIPES[p.porTime]||"Sala")}</span>
      <span class="bh-salas-m"><b>${h(p.nome)}</b><small>de ${h(dono)}</small><span class="bh-salas-cfg">${tem.map(t=>`<em>${h(t)}</em>`).join("")}</span></span>
      <span class="bh-salas-t"><i><b>${p.jogadoresN}/${p.vagasTotal}</b> jogadores</i><i><b>${h(reais(p.valor))}</b> cada um paga</i><i class="is-premio"><b>${h(reais(p.recebeCada))}</b> cada um recebe</i></span>
      <a class="bh-salas-go" href="/valendo/${p.id}">Ver sala</a></li>`;};
  return `<section class="bh-salas" data-pv-auto>
    <header class="bh-salas-top"><h1>Salas personalizadas</h1><span>A lista atualiza sozinha</span>
      ${sonsBtns()}<a class="bh-salas-x" href="/jogo/${h(gameId)}/valendo" aria-label="Fechar e voltar ao lobby">×</a></header>
    <div class="bh-salas-grid">
      <nav class="bh-salas-side" aria-label="Tamanho da equipe">${side}</nav>
      <div class="bh-salas-main"><div class="bh-salas-head"><h2>Salas abertas</h2><span>${lista.length} sala${lista.length===1?"":"s"}</span>
          <a class="bh-salas-btn" href="${base}${fx?"&f="+fx:""}">Atualizar</a></div>
        <ul class="bh-salas-list">${lista.length?lista.map(row).join(""):`<li class="bh-salas-empty">Sem salas abertas. Crie agora!</li>`}</ul></div>
      <aside class="bh-salas-aside">
        <div class="bh-salas-card"><small>Sua carteira</small><div class="bh-salas-saldo"><b data-pv-saldo="${h(money(saldo))}">${h(money(saldo))}</b><button type="button" class="bh-lob-eye" data-pv-saldo-eye aria-pressed="false" aria-label="Esconder saldo"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5C6.5 5 2.7 9.2 1.5 12c1.2 2.8 5 7 10.5 7s9.3-4.2 10.5-7C21.3 9.2 17.5 5 12 5Zm0 11.5a4.5 4.5 0 1 1 0-9 4.5 4.5 0 0 1 0 9Zm0-2.2a2.3 2.3 0 1 0 0-4.6 2.3 2.3 0 0 0 0 4.6Z"/></svg></button></div>
          <p>Criar e entrar é grátis. Você só paga quando dá Pronto. ${h(fraseTaxa())}</p>
          <div class="bh-salas-links"><button type="button" class="bh-salas-link" data-wallet-open data-wallet-tab="dep">Adicionar saldo ›</button><button type="button" class="bh-salas-link" data-wallet-open data-wallet-tab="saq">Sacar ›</button></div></div>
        <form class="bh-salas-card" method="post" action="/valendo/codigo">${csrf(session)}<input type="hidden" name="jogo" value="${h(gameId)}">
          <label for="pv-sala-cod"><small>Entrar por código</small></label>
          <div class="bh-salas-cod"><input id="pv-sala-cod" name="codigo" placeholder="PV-XXXXXX" maxlength="9" required autocomplete="off" spellcheck="false"><button type="submit">Entrar</button></div></form>
        <button type="button" class="bh-salas-criar" data-pv-open="${ativa?"pv-ativa":"pv-criar"}" aria-haspopup="dialog"><b>Criar sala</b><small>Clash Solo, Duo ou Squad</small></button>
      </aside>
    </div></section>
    ${dlgSala("pv-criar","Criar sala",formSala(session,{gameId,v,confirma:sq&&sq.status==="procurando"?"pv-fila":""}),{saldo})}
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
 * à direita os espectadores e o PRONTO. Serve também para as partidas da fila (2 times).
 * Dono, 31 Dez 2026: o chat da partida à esquerda; no meio, embaixo dos times, a votação de capitão, quem paga, a revanche e as
 * configurações (quem ainda não entrou também vê). O X sai da sala.
 * Dono, 1 Jan 2027: nada de prêmio total, só quanto cada um paga e recebe. Todos dão PRONTO e os capitães apertam COMEÇAR. */
const NOMES_CLASH=["","Time Azul","Time Vermelho"];
const num=l=>String(l).padStart(2,"0");
/** Como é esta partida, para quem joga e para quem ainda está escolhendo. Prêmio e valor ficam no cartão verde. */
function configDaSala(v,sala){
  const quem=v.paga==="capitao"?`Capitão pagou o time · prêmio ${v.premioModo==="capitao"?"do capitão":v.premioModo==="patrocinio"?`com ${v.patrocinio}% a mais para ele`:"igual para todos"}`:"O capitão escolhe";
  const fatos=[["Modo",sala?pv.MODOS_JOGO[v.modoJogo]||"Clash":"Fila"],[v.modoJogo==="br"?"Equipe de":"Equipe",`${pv.NOME_FILA[v.porTime]==="X1"?"Solo":pv.EQUIPES[v.porTime]} · ${v.modoJogo==="br"?v.porTime:`${v.porTime} contra ${v.porTime}`}`],
    ...(v.modoJogo==="clash"?[["Rodadas para vencer",String(v.rodadas)]]:v.modoJogo==="br"?[["Times",`${v.times} de ${v.porTime}`]]:[]),
    ["Taxa",v.taxaPct?pctTxt(v.taxaPct)+", já fora do prêmio":"Sem taxa"],
    ...(sala&&v.porTime>1&&(v.status==="aberta"||v.paga==="capitao")?[["Quem paga",quem]]:[]),...(sala&&v.status==="aberta"?[["Senha","Aparece ao começar"]]:[])];
  return `<section class="bh-sala-cfg" data-pv-k="cfg"><h2>${sala?"Configurações da sala":"Como é a partida"}</h2>
    <dl>${fatos.map(([k,x])=>`<div><dt>${h(k)}</dt><dd>${h(x)}</dd></div>`).join("")}</dl>
    ${sala?`<ul>${pv.OPCOES_DO[v.modoJogo==="br"?"br":"clash"].map(k=>{const on=v.opcoes.includes(k);return `<li class="${on?"is-on":"is-no"}"><span>${h(pv.OPCOES[k])}</span><b>${on?"Ligado":"Desligado"}</b></li>`;}).join("")}</ul>`:""}</section>`;
}
function partidaPage(session,v,{saldo=0,ok="",erro="",abrir=""}={}){
  JOGO=String(v.game||"el-rush");
  const eu=v.eu,me=session.userId,aberta=v.status==="aberta",sala=v.origem==="sala";
  const dois=!sala||v.modoJogo==="clash";
  const nomeTime=l=>dois?(NOMES_CLASH[l]||"Time "+num(l)):"";
  const entrarLivre=!eu&&aberta;
  const pat=v.paga==="capitao";   // partida antiga, de quando o capitão pagava o time inteiro
  const esp=v.espectadores||[];
  const tag=(t,cls="")=>`<em class="bh-sala-tag${cls?" "+cls.trim():""}">${h(t)}</em>`;
  const hid=`${csrf(session)}<input type="hidden" name="id" value="${v.id}">`;
  const meuL=eu?v.lados[eu.lado-1]:null,mando=Boolean(eu&&eu.capitao&&aberta&&sala);
  const linha=(j,l)=>{
    // Capitão vale mais que Dono na etiqueta; o Pronto é o ✓ verde na foto.
    const cap=v.porTime>1&&j.capitao,tags=(j.dono&&!(cap&&aberta)?tag("Dono","is-y"):"")+(j.id===me?tag("Você","is-w"):"")+(pat&&j.capitao?tag("Pagou o time","is-ok"):cap?tag(dois?"Capitão":"Cap.","is-cap"):"")
      +(v.status==="pagando"?tag(j.pago?"Pago ✓":"Falta pagar",j.pago?" is-ok":" is-bad"):"");
    // Quanto cada um do meu time paga e recebe; no fim, os dois times.
    const trato=(eu&&eu.lado===l)||v.status==="finalizada"?`<small class="bh-sala-trato">${v.status==="finalizada"?`${h(j.paga?"Pagou "+reais(j.paga):"Não pagou")} · ${l===v.vencedor&&j.recebe?`recebeu ${h(reais(j.recebe))}`:"não recebeu"}`:`${h(j.paga?"Paga "+reais(j.paga):"Não paga")} · recebe ${h(j.recebe?reais(j.recebe):"nada")}`}</small>`:"";
    const ok=aberta&&j.pronto,corpo=`<span class="bh-sala-foto">${avatar(j)}${ok?'<em title="Pronto"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg><span class="bh-visually-hidden">Pronto</span></em>':""}</span><b>${h(j.name)}</b><span class="bh-sala-tags">${tags}</span>${trato}`,cls=(trato?" tem-trato":"")+(ok?" is-pronto":"");
    // O dono mexe em qualquer um; o capitão expulsa gente do time dele (dono, 31 Dez 2026).
    const expulso=aberta&&sala&&j.id!==me&&!j.dono&&(v.dono||(mando&&eu.lado===l));
    if(expulso)return `<details class="bh-sala-pl is-menu${cls}" data-gf-dd data-pv-k="${h(j.id)}"><summary title="Opções de ${h(j.name)}">${corpo}<i class="bh-sala-mais" aria-hidden="true"></i></summary><div class="bh-sala-plm">
      ${v.dono?`<form method="post" action="/valendo/lider">${hid}<input type="hidden" name="alvo" value="${h(j.id)}"><button type="submit">Passar a sala para ele</button></form>`:""}
      <form method="post" action="/valendo/remover">${hid}<input type="hidden" name="alvo" value="${h(j.id)}"><button type="submit" class="is-danger" data-pv-certeza="Expulsar mesmo?">Expulsar${j.pronto&&j.paga?` (devolve ${h(reais(j.paga))})`:""}</button></form></div></details>`;
    return `<div class="bh-sala-pl${j.id===me?" is-me":""}${cls}" data-pv-k="${h(j.id)}">${corpo}</div>`;
  };
  const vaga=l=>{
    if(eu&&aberta&&eu.lado!==l)return `<form method="post" action="/valendo/trocar">${hid}<input type="hidden" name="lado" value="${l}"><button class="bh-sala-free" type="submit"><span>Vaga livre</span><small>Trocar para cá</small></button></form>`;
    if(eu&&aberta)return `<button class="bh-sala-free" type="button" data-pv-open="pv-amigos" aria-haspopup="dialog"><span>Vaga livre</span><small>Convidar</small></button>`;
    if(entrarLivre)return `<form method="post" action="/valendo/entrar">${hid}<input type="hidden" name="lado" value="${l}"><button class="bh-sala-free is-entra" type="submit"><span>Vaga livre</span><small>Entrar</small></button></form>`;
    return `<div class="bh-sala-free is-static"><span>Vaga livre</span></div>`;
  };
  const time=L=>{
    const win=v.status==="finalizada"&&v.vencedor===L.lado;
    const disse=["resultado","disputa"].includes(v.status)&&L.resultado;
    return `<section class="bh-sala-time c${(L.lado-1)%8+1}${win?" is-win":""}${eu&&eu.lado===L.lado?" is-mine":""}">
      <header><span class="bh-sala-num">${num(L.lado)}</span>${dois?`<b>${h(nomeTime(L.lado))}</b>`:""}${win?tag("Venceu","is-y"):disse?tag("Informou","is-w"):""}<i>${L.jogadores.length}/${v.porTime}</i></header>
      ${L.jogadores.map(j=>linha(j,L.lado)).join("")}${Array.from({length:L.vagas},()=>vaga(L.lado)).join("")}</section>`;
  };
  const kv=(k,val)=>`<div class="bh-sala-kv"><span>${h(k)}</span>${val}</div>`;
  const senhaV=v.senha?`<b data-pv-code="${h(v.senha)}" data-pv-mask="••••••">••••••</b><button type="button" data-pv-reveal aria-pressed="false">Ver</button><button type="button" data-pv-copy="${h(v.senha)}">Copiar</button>`
    :`<b class="is-dim">${v.semSenha?"Esperando a API":aberta?"Aparece ao começar":v.status==="pagando"?"Aparece quando todos pagarem":"—"}</b>`;
  const convite=`Partida Valendo · ${v.nome} · ${v.modoNome} · ${reais(v.valor)} por jogador\nCódigo: ${v.codigo}\nEntre:`;
  const fim=v.status==="finalizada",euJ=eu&&meuL.jogadores.find(j=>j.id===me),ganhei=fim&&eu&&eu.lado===v.vencedor;
  // Só o individual (dono, 1 Jan 2027): quem joga vê a parte dele; quem está de fora, a de um jogador.
  const val=c=>h(c?reais(c):"nada"),conta=euJ?[fim?"Você pagou":"Você paga",val(euJ.paga),fim?"Você recebeu":"Se ganhar",val(fim&&!ganhei?0:euJ.recebe)]
    :["Cada um "+(fim?"pagou":"paga"),val(v.valor),fim?"Quem ganhou":"Se ganhar",val(v.recebeCada)];
  const left=`<aside class="bh-sala-left">
    <div class="bh-sala-card">${kv("ID",`<b>${h(v.codigo)}</b><button type="button" data-pv-copy="${h(v.codigo)}">Copiar</button>`)}${kv("Senha",senhaV)}
      ${v.salaJogo?kv("Sala no jogo",`<b>${h(v.salaJogo)}</b><button type="button" data-pv-copy="${h(v.salaJogo)}">Copiar</button>`):""}
      ${sala&&aberta?`<div class="bh-sala-chama">${eu&&v.jogadoresN<v.vagasTotal?`<button type="button" class="bh-sala-invite" data-pv-open="pv-amigos" aria-haspopup="dialog">Convidar amigos</button>`:""}<button type="button" class="bh-sala-invite is-copia" data-pv-copy="${h(convite)}" data-pv-copy-link="/valendo/${v.id}">Copiar convite</button></div>`:""}</div>
    <div class="bh-sala-premio"><div><small>${conta[0]}</small><b>${conta[1]}</b></div><div class="is-rec"><small>${conta[2]}</small><b>${conta[3]}</b></div>
      <progress max="${v.vagasTotal}" value="${v.jogadoresN}" aria-hidden="true"></progress><p>${v.jogadoresN} de ${v.vagasTotal} jogadores${v.status==="pagando"?` · ${v.lados.flatMap(l=>l.jogadores).filter(j=>j.pago).length} já pagaram`:""}</p></div>
    ${v.status==="cancelada"?`<p class="bh-sala-note is-bad">${h(v.motivo||"Cancelada. Quem pagou recebeu de volta.")}</p>`:""}
    ${v.negada&&eu&&["finalizada","cancelada"].includes(v.status)?'<p class="bh-sala-note is-bad">A staff já decidiu. O saque volta quando ela concluir o caso.</p>':""}
    ${(eu||v.souEspectador)&&v.status!=="cancelada"?`<section class="bh-sala-chat" data-pv-k="chat" data-pv-fixo data-sala-chat="${v.id}" aria-label="Chat da partida"><h2>Chat da partida</h2><ol data-sc-ls aria-live="polite"></ol>
      ${eu?`<form method="post" action="/valendo/chat" data-sc-form>${hid}<input type="hidden" name="time" value="0">${v.porTime>1?'<button type="button" class="bh-sc-para" data-sc-para aria-label="Falar com todos. Clique para falar só com o time">Todos</button>':""}<input name="texto" maxlength="200" placeholder="Mensagem" autocomplete="off" aria-label="Mensagem"><button type="submit">Enviar</button></form>`:""}</section>`:""}
  </aside>`;
  /* No meio, embaixo dos times: o que o meu time decide agora (capitão e quem paga) ou a revanche. */
  const T=v.time,nomeDe=id=>{const j=v.lados.flatMap(l=>l.jogadores).find(x=>x.id===id);return j?j.id===me?"Você":j.name:"Jogador";},avDe=id=>avatar(v.lados.flatMap(l=>l.jogadores).find(x=>x.id===id)||{});
  const cabP=(t,d,relogio)=>`<header><h2>${t} <em>${d}</em></h2>${relogio}</header>`;
  let painel="";
  if(T&&T.votacao){
    painel=`<section class="bh-sala-painel is-voto" data-pv-k="voto">${cabP("Vote no","capitão",`<b class="bh-sala-relogio" data-pv-falta="${Math.ceil(T.votacao.falta)}">${Math.ceil(T.votacao.falta/1000)}s</b>`)}
      <div class="bh-voto-ls">${meuL.jogadores.map(j=>{const n=T.votacao.votos[j.id]||0,meu=T.votacao.meu===j.id;return `<form method="post" action="/valendo/votar" data-pv-k="${h(j.id)}">${hid}<input type="hidden" name="alvo" value="${h(j.id)}"><button type="submit" class="bh-voto${meu?" is-meu":""}" aria-pressed="${meu}">${avatar(j)}<b>${h(j.id===me?"Você":j.name)}</b><small>${meu?"Seu voto":"Votar"}</small><i>${n} voto${n===1?"":"s"}</i></button></form>`;}).join("")}</div>
      <p>O capitão escolhe quem paga e começa a partida. ${T.votacao.votaram} de ${meuL.jogadores.length} votaram.</p></section>`;
  }else if(T&&T.podeCombinar){
    const op=(modo,txt)=>`<form method="post" action="/valendo/sala/combinar">${hid}<input type="hidden" name="modo" value="${modo}"><button type="submit" aria-pressed="${T.quem===modo}">${txt}</button></form>`;
    painel=`<section class="bh-sala-painel is-quem" data-pv-k="quem">${cabP("Quem","paga?",'<span>Você é o capitão</span>')}
      <div class="bh-quem">${op("cada","Cada um a sua")}${op("capitao","Capitão paga tudo")}<button type="button" data-pv-open="pv-combinar" aria-haspopup="dialog" aria-pressed="${T.quem==="outro"}">Escolher valores</button></div>
      <p>${meuL.jogadores.some(j=>j.pronto)?"Se você mudar, o seu time dá Pronto de novo.":"Depois, todos do time conferem a parte deles e dão Pronto."}</p></section>`;
  }else if(T){
    const cap=meuL.jogadores.find(j=>j.capitao)||{};
    painel=`<section class="bh-sala-painel is-cap" data-pv-k="cap">${!T.cheio?"<p><b>Quando o seu time completar</b>, vocês votam no capitão e ele escolhe quem paga.</p>"
      :`<p><b>${h(cap.name)} é o capitão</b> e escolhe quem paga. Confira a sua parte e dê Pronto.</p>`}</section>`;
  }else if(v.revanche&&eu){
    const R=v.revanche,todos=v.lados.flatMap(l=>l.jogadores);
    painel=`<section class="bh-sala-painel is-rev" data-pv-k="rev">${cabP("Quer","revanche?",`<b class="bh-sala-relogio" data-pv-clock="${R.ate}">10:00</b>`)}
      <ul class="bh-rev-ls n-${v.porTime}">${todos.map(j=>{const q=R.querem.includes(j.id);return `<li class="${q?"is-on":""}">${avatar(j)}<b>${h(j.id===me?"Você":j.name)}</b>${q?"<em>Quer</em>":""}</li>`;}).join("")}</ul>
      ${R.eu?`<form method="post" action="/valendo/revanche" class="bh-rev-f">${hid}<input type="hidden" name="sim" value="0"><div class="bh-rev-btn is-wait"><b>${R.querem.length} de ${R.total}</b><small>Começa quando todos aceitarem</small></div><button class="bh-comb-volta" type="submit">Desistir</button></form>`
        :saldo<R.custo?`<button type="button" class="bh-rev-btn" data-wallet-open data-wallet-tab="dep"><b>Adicionar saldo</b><small>A revanche custa ${h(reais(R.custo))}</small></button>`
        :`<form method="post" action="/valendo/revanche" class="bh-rev-f">${hid}<input type="hidden" name="sim" value="1"><button class="bh-rev-btn" type="submit"><b>Revanche</b><small>${R.custo?`${h(reais(R.custo))} saem da carteira quando todos aceitarem`:"Você não paga nada"}</small></button></form>`}</section>`;
  }
  // Botão grande da direita: PRONTO e COMEÇAR (sala), pagar (fila), informar resultado, ou o estado da partida.
  const big=(txt,sub,{btn="",dis=false,cls=""}={})=>btn?`<button class="bh-sala-play${cls}" ${btn}${dis?" disabled":""}><b>${h(txt)}</b><small>${sub}</small></button>`:`<div class="bh-sala-play is-wait${cls}"><b>${h(txt)}</b><small>${sub}</small></div>`;
  const informaram=v.lados.filter(l=>l.jogadores.length&&l.resultado).length,comGente=v.lados.filter(l=>l.jogadores.length).length;
  /* PRONTO e COMEÇAR (dono, 1 Jan 2027): cada um confere quanto paga e recebe e dá Pronto; com todos prontos, os capitães
   * começam. Quem não tem saldo para a parte dele vê o botão de depositar. */
  let acao;
  const nomes=js=>{const n=js.map(j=>h(j.id===me?"você":j.name));return n.length>2?`${n.length} jogadores`:n.join(" e ");};
  if(aberta&&eu){
    const faltam=v.lados.flatMap(l=>l.jogadores).filter(j=>!j.pronto),cheia=v.podeIniciar,parte=`Você ${euJ.paga?"paga "+h(reais(euJ.paga)):"não paga"}<br>Se ganhar, recebe ${val(euJ.recebe)}`;
    const tirar=`<form method="post" action="/valendo/sala/pronto">${hid}<input type="hidden" name="sim" value="0"><button class="bh-sala-act" type="submit">Tirar Pronto</button></form>`;
    if(eu.trava)acao=big("Pronto",h(eu.trava),{btn:'type="button"',dis:true});
    else if(!eu.pronto)acao=saldo<euJ.paga?big("Depositar",`Você paga ${h(reais(euJ.paga))}<br>Faltam ${h(reais(euJ.paga-saldo))} na carteira`,{btn:'type="button" data-wallet-open data-wallet-tab="dep"'})
      :`<form method="post" action="/valendo/sala/pronto">${hid}<input type="hidden" name="sim" value="1"><input type="hidden" name="termo" value="${h(eu.termo)}">${big("Pronto",parte,{btn:'type="submit"'})}</form>`;
    else if(!cheia||faltam.length)acao=big("Pronto ✓",faltam.length?`Falta${faltam.length>1?"m":""} ${nomes(faltam)}`:"Esperando o outro time completar",{cls:" is-ok"})+tirar;
    else if(eu.capitao&&!meuL.comecou)acao=`<form method="post" action="/valendo/iniciar">${hid}${big("Começar",v.lados.some(l=>l.comecou)?"O outro capitão já apertou":"Todos prontos",{btn:'type="submit"'})}</form>${tirar}`;
    else acao=big("Pronto ✓",eu.capitao?"Falta o outro capitão começar":"Esperando os capitães começarem",{cls:" is-ok"})+tirar;
  }else if(aberta){const livre=v.lados.find(l=>l.vagas>0);
    acao=livre?`<form method="post" action="/valendo/entrar">${hid}<input type="hidden" name="lado" value="${livre.lado}">${big("Entrar","É grátis<br>Você só paga no Pronto",{btn:'type="submit"'})}</form>`:big("Sala cheia","Assista ou espere uma vaga");}
  else if(v.status==="pagando")acao=eu&&!eu.pago?`<form method="post" action="/valendo/pagar">${csrf(session)}<input type="hidden" name="id" value="${v.id}">${big("Pagar "+reais(eu.parte),`Tempo para pagar <b data-pv-clock="${Number(v.prazo)}">${pv.PRAZO_PAGAR_MIN}:00</b>`,{btn:'type="submit"',dis:saldo<eu.parte})}</form>
      <form method="post" action="/valendo/pix">${csrf(session)}<input type="hidden" name="id" value="${v.id}"><button class="bh-sala-act" type="submit">Pagar com Pix</button></form>`
      :big("Pago ✓",`Esperando os outros · <b data-pv-clock="${Number(v.prazo)}">${pv.PRAZO_PAGAR_MIN}:00</b>`,{cls:" is-ok"});
  else if(["liberada","resultado"].includes(v.status))acao=eu&&eu.capitao
      ?big("Informar resultado",eu.reportei?`Você disse: Time ${num(eu.reportei.vencedor)} · ${informaram} de ${comGente} times informaram`:`${informaram} de ${comGente} times informaram`,{btn:'type="button" data-pv-open="pv-resultado" aria-haspopup="dialog"'})
      :big("Valendo",eu?"Boa partida! O capitão do seu time informa o resultado":`${informaram} de ${comGente} times informaram`,{cls:" is-live"});
  else if(v.negada&&v.status==="disputa")acao=eu?`${big("Partida pausada","Um capitão negou. Prêmio e saque dos jogadores esperam a staff",{cls:" is-bad"})}
      <a class="bh-sala-act is-link" href="${h(require("../../src/situacoes").ticketUrl())}" target="_blank" rel="noopener noreferrer">Abrir ticket no Discord</a>`
      :big("Partida pausada","Um capitão negou. A staff vai resolver.",{cls:" is-bad"});
  else if(v.status==="disputa")acao=big("Com a staff","Os capitães discordaram. A staff decide.",{cls:" is-bad"});
  else if(v.status==="finalizada")acao=big(`Time ${num(v.vencedor)} venceu`,pat?`${h(textoPartes(v.partes,v.premioModo))}, já na carteira`:(v.lados[v.vencedor-1]||{}).combinado?"O prêmio já está na carteira":`${h(reais(v.recebeCada))} para cada jogador do time, já na carteira`,{cls:" is-ok"});
  else acao=big("Cancelada","Quem pagou recebeu de volta",{cls:" is-bad"});
  const right=`<aside class="bh-sala-right"><div class="bh-sala-esp"><h2>Espectadores <span>${esp.length}/${v.maxEspectadores}</span></h2>
      <ul>${esp.map(e=>`<li>${avatar(e)}<b>${h(e.name)}</b>${e.id===me?tag("Você","is-w"):""}</li>`).join("")}
        ${sala&&aberta&&!eu&&!v.souEspectador&&esp.length<v.maxEspectadores?`<li><form method="post" action="/valendo/assistir">${csrf(session)}<input type="hidden" name="id" value="${v.id}"><button class="bh-sala-watch" type="submit">Assistir</button></form></li>`:""}</ul>
      <p>${v.maxEspectadores} vagas. Espectador só assiste e vê a senha quando a partida começar.</p></div><div class="bh-sala-acao">${acao}</div></aside>`;
  const auto=["aberta","pagando","liberada","resultado","disputa"].includes(v.status)||Boolean(eu&&v.revanche);
  // X (dono, 31 Dez 2026): na sala aberta ele sai de verdade; com a partida valendo ninguém sai, então só fecha a tela.
  const noMeio=eu&&["liberada","resultado","disputa"].includes(v.status);
  const xis=eu&&aberta?`<button type="button" class="bh-salas-x" data-pv-open="pv-sair" aria-haspopup="dialog" aria-label="Sair da sala">×</button>`
    :v.souEspectador&&aberta?`<form method="post" action="/valendo/assistir/sair" class="bh-sala-xf">${hid}<button type="submit" class="bh-salas-x" aria-label="Deixar de assistir">×</button></form>`
    :`<a class="bh-salas-x" href="/jogo/${h(v.game)}${noMeio?"":`/valendo${sala?"?modo=sala":""}`}" aria-label="Fechar">×</a>`;
  // Partida encontrada na fila (dono, 2 Jan 2027): prático e fácil. Eles se encontram, combinam a sala no chat (ID e
  // senha que eles mesmos passam, enquanto não há API do jogo), jogam e os dois votam em quem ganhou, tudo numa tela só.
  const encontrada=!sala&&eu&&["liberada","resultado","disputa","finalizada"].includes(v.status);
  if(encontrada){
    const vivo=["liberada","resultado"].includes(v.status),outro=v.lados.find(l=>l.lado!==eu.lado)||v.lados[1];
    const quem=L=>L.lado===eu.lado?(v.porTime>1?"Meu time ganhou":"Eu ganhei"):(v.porTime>1?"O outro time ganhou":((L.jogadores[0]||{}).name||"Adversário")+" ganhou");
    const capN=L=>{const c=L.jogadores.find(j=>j.capitao)||L.jogadores[0]||{};return c.id===me?"Você":c.name||"Capitão";};
    const lado=L=>{const win=fim&&v.vencedor===L.lado,disse=vivo&&L.resultado;
      return `<section class="bh-pe-lado c${(L.lado-1)%8+1}${win?" is-win":""}${eu.lado===L.lado?" is-mine":""}" data-pv-k="lado${L.lado}">
        <div class="bh-pe-fotos n-${Math.min(L.jogadores.length,4)}">${L.jogadores.map(j=>`<figure data-pv-k="${h(j.id)}"><img src="${h(artOf(j.id))}" alt="" decoding="async"><figcaption>${avatar(j)}<b>${h(j.id===me?"Você":j.name)}</b>${j.capitao&&v.porTime>1?"<small>Capitão</small>":""}</figcaption></figure>`).join("")}</div>
        <header><span class="bh-sala-num">${num(L.lado)}</span><b>${h(nomeTime(L.lado))}</b>${win?tag("Venceu","is-y"):disse?tag("Votou","is-w"):""}</header></section>`;};
    const passo=(n,t,st)=>`<li class="is-${st}"><i>${st==="ok"?"✓":n}</i><span>${t}</span></li>`;
    const votei=Boolean(eu.reportei),etapa=fim?4:v.status==="disputa"||votei||v.status==="resultado"?3:2;
    const passos=`<ol class="bh-pe-passos" data-pv-k="passos">${[["Se encontraram"],["Combinem a sala no chat e joguem"],["Votem em quem ganhou"]].map(([t],i)=>passo(i+1,t,i+1<etapa?"ok":i+1===etapa?"on":"off")).join("")}</ol>`;
    const vs=`<div class="bh-pe-vs"><span class="bh-pe-st is-${h(v.status)}">${h(v.negada&&v.status==="disputa"?"Pausada":STATUS[v.status]||v.status)}</span><b class="bh-pe-x" aria-hidden="true">VS</b>
      <div class="bh-pe-premio"><small>${fim?"Prêmio pago":"Prêmio"}</small><b>${h(reais(fim?v.pote:v.poteCheio))}</b><small>${h(reais(v.valor))} cada · taxa já fora</small></div></div>`;
    const chat=`<section class="bh-sala-chat bh-pe-chat" data-pv-k="chat" data-pv-fixo data-sala-chat="${v.id}" aria-label="Chat da partida">
      <header><h2>Chat da partida</h2><span>Só vocês ${v.porTime>1?"e os times":"dois"} leem</span></header>
      ${vivo?`<form class="bh-pe-sala" data-sc-sala><p><b>Criou a sala no jogo?</b> Mande o ID e a senha para ${h(v.porTime>1?"o outro time":(outro.jogadores[0]||{}).name||"o adversário")}.</p>
        <div><input name="sid" maxlength="40" placeholder="ID da sala" autocomplete="off" required aria-label="ID da sala"><input name="ssenha" maxlength="40" placeholder="Senha (se tiver)" autocomplete="off" aria-label="Senha da sala"><button type="submit">Mandar no chat</button></div></form>`:""}
      <ol data-sc-ls aria-live="polite"></ol>
      <form method="post" action="/valendo/chat" data-sc-form>${hid}<input type="hidden" name="time" value="0">${v.porTime>1?'<button type="button" class="bh-sc-para" data-sc-para aria-label="Falar com todos. Clique para falar só com o time">Todos</button>':""}<input name="texto" maxlength="200" placeholder="Escreva para ${h(v.porTime>1?"todos":(outro.jogadores[0]||{}).name||"o adversário")}" autocomplete="off" aria-label="Mensagem"><button type="submit">Enviar</button></form></section>`;
    let voto;
    if(vivo&&eu.capitao){
      const meu=eu.reportei&&eu.reportei.vencedor;
      // Os botões de quem ganhou aparecem 15 s depois de a partida começar (dono, 2 Jan 2027): ninguém vota sem querer.
      const libera=v.liberadaEm?v.liberadaEm+VOTO_APOS_MS:0,espera15=!meu&&libera>Date.now();
      voto=`<section class="bh-pe-voto" data-pv-k="voto"><h2>Quem ganhou?</h2>
        <p>${meu?"Seu voto foi enviado. Se os dois concordarem, o prêmio cai na hora.":"Acabou? Vote em quem ganhou. Se os dois concordarem, o prêmio cai na hora na carteira."}</p>
        ${espera15?`<p class="bh-pe-espera" data-pe-conta="${libera}">A votação abre em <b>15</b>s. Enquanto isso, combinem a sala no chat.</p>`:""}
        <form method="post" action="/valendo/resultado" class="bh-pe-votos"${espera15?` data-pe-libera="${libera}" hidden`:""}>${csrf(session)}<input type="hidden" name="id" value="${v.id}">
          ${[meuL,...v.lados.filter(L=>L!==meuL)].filter(L=>L.jogadores.length).map(L=>`<button type="submit" name="vencedor" value="${L.lado}" class="bh-pe-vt c${(L.lado-1)%8+1}${meu===L.lado?" is-meu":""}" aria-pressed="${meu===L.lado}">
            <span class="bh-pe-vt-av">${L.jogadores.slice(0,4).map(avatar).join("")}</span><b>${h(quem(L))}</b><small>${meu===L.lado?"Seu voto":h(L.jogadores.map(j=>j.id===me?"Você":j.name).join(", "))}</small></button>`).join("")}
          <details class="bh-pe-print"><summary>Mandar link do print (opcional)</summary><input name="prova" type="url" maxlength="300" placeholder="https://" aria-label="Link do print"></details></form>
        <p class="bh-pe-outro${outro.resultado?" is-ok":""}">${h(capN(outro))} ${outro.resultado?"já votou":"ainda não votou"}</p>
        <details class="bh-negar bh-pe-negar"><summary>Deu problema? Negar partida</summary>
          <form method="post" action="/valendo/negar" class="bh-cs">${csrf(session)}<input type="hidden" name="id" value="${v.id}">
            <p class="bh-lob-dlg-sub">A partida e o saque de todos ficam pausados até a staff resolver. Depois você vai para o ticket no Discord.</p>
            <label class="bh-cs-f"><small>O que aconteceu? <i>(opcional)</i></small><input name="motivo" maxlength="300" autocomplete="off"></label>
            <button class="bh-sala-act is-danger" type="submit">Negar e abrir ticket</button></form></details></section>`;
    }else if(vivo){
      voto=`<section class="bh-pe-voto" data-pv-k="voto"><h2>Quem ganhou?</h2><p>Boa partida! O capitão do seu time (${h(capN(meuL))}) vota em quem ganhou.</p>
        <ul class="bh-pe-quem">${v.lados.filter(L=>L.jogadores.length).map(L=>`<li class="${L.resultado?"is-ok":""}">${h(capN(L))}<em>${L.resultado?"Votou":"Ainda não votou"}</em></li>`).join("")}</ul></section>`;
    }else if(fim){
      const W=v.lados[v.vencedor-1]||{jogadores:[]},ganhei=W.lado===eu.lado,nomeW=v.porTime>1?nomeTime(W.lado):(W.jogadores[0]||{}).name||"Vencedor";
      voto=`<section class="bh-pe-voto is-fim" data-pv-k="voto"><div class="bh-pe-fim${ganhei?" is-ganhei":""}"><small>${ganhei?"Você venceu!":"Fim de partida"}</small><b>${h(ganhei&&v.porTime===1?"Vitória":nomeW+" venceu")}</b>
        <span>${h(reais(v.porTime>1?(W.jogadores.find(j=>j.id===me)||{recebe:v.pote}).recebe:v.pote))}${v.porTime>1?(ganhei?" para você":" para o time todo"):""}, já na carteira</span></div>${boxDaPartida(me,v)}${painel}</section>`;
    }else voto=`<section class="bh-pe-voto is-fim" data-pv-k="voto">${acao}${painel}</section>`;
    const body=`<section class="bh-sala bh-pe" data-pv-estado="${h(v.status)}:${v.id}"${v.revancheDe?` data-pv-revanche="${v.revancheDe}"`:""}${auto?" data-pv-auto":""}>
      <header class="bh-sala-top"><small>Partida encontrada</small><h1>${h(v.nome)}</h1><span class="bh-sala-mode">${h(v.modoNome)}</span><span class="bh-sala-st is-cod" title="Código da partida">${h(v.codigo)}</span>${sonsBtns()}${xis}</header>
      <div class="bh-pe-topo">${lado(v.lados[eu.lado-1])}${vs}${lado(outro)}</div>
      ${passos}
      <div class="bh-pe-baixo">${chat}${voto}</div></section>`;
    return comJogo(c.page({title:`${v.nome} · Partida Valendo`,body:body+toast(ok,erro)+apoio(),styles:["valendo.css"],scripts:TELA_JS,bare:true}),v.game);
  }
  const body=`<section class="bh-sala"${eu||v.souEspectador?` data-pv-estado="${h(v.status)}:${v.id}"${v.revancheDe?` data-pv-revanche="${v.revancheDe}"`:""}`:""}${auto?" data-pv-auto":""}${aberta&&eu&&v.jogadoresN>1?" data-pv-rapido":""}>
    <header class="bh-sala-top"><small>${sala?"Sala personalizada":"Partida Valendo"}</small><h1>${h(v.nome)}</h1><span class="bh-sala-mode">${h(v.modoNome)}</span>
      ${aberta&&sala?`<span class="bh-sala-st is-fecha" title="Se a partida não começar até lá, a sala fecha e quem pagou recebe de volta">Fecha em <b data-pv-clock="${v.fechaEm}">${pv.SALA_ABERTA_MIN}:00</b></span>`:""}
      ${aberta?"":`<span class="bh-sala-st is-${h(v.status)}">${h(v.negada&&v.status==="disputa"?"Pausada":STATUS[v.status]||v.status)}</span>`}
      ${sonsBtns()}${xis}</header>
    <div class="bh-sala-grid">${left}<main class="bh-sala-meio"><div class="bh-sala-times${dois?" is-2":""}">${v.lados.map(time).join("")}</div>${painel}${configDaSala(v,sala)}</main>${right}</div></section>`;
  // Janelas: convidar amigos, escolher valores (capitão), sair da sala, informar resultado.
  let dialogs="";
  if(aberta&&eu){
    let lista=[];try{lista=require("../../src/social").friends(me).friends||[];}catch{}
    const dentro=new Set(v.lados.flatMap(l=>l.jogadores.map(j=>j.id)));
    const chamados=pv.chamados({partidaId:v.id});
    const item=f=>linhaAmigo(f,{dentro:dentro.has(f.id)?"Na sala":"",convite:chamados.get(f.id),
      form:`<form method="post" action="/valendo/sala/convidar">${csrf(session)}<input type="hidden" name="id" value="${v.id}"><input type="hidden" name="para" value="${h(f.id)}"><button class="bh-lob-fr-call" type="submit">Chamar</button></form>`});
    dialogs+=dlgSala("pv-amigos","Convidar amigos",`<p class="bh-lob-dlg-sub">Chame quantos quiser. O convite aparece para o amigo por 15 segundos. Entrar é grátis.</p>
      ${lista.length>5?`<input class="bh-lob-dlg-in" type="search" placeholder="Procurar amigo" data-pv-filter autocomplete="off" aria-label="Procurar amigo">`:""}
      <ul class="bh-lob-frs">${lista.length?lista.map(item).join(""):`<li class="bh-lob-fr-empty">Você ainda não tem amigos aqui. Adicione no chat ou no lobby, ou mande o convite copiado.</li>`}</ul>`,{lock:false});
  }
  if(T&&T.podeCombinar)dialogs+=combinarJanela(COMB_CAB,session,{membros:meuL.jogadores,igual:!meuL.combinado||meuL.jogadores.some(j=>j.recebePct==null),combinado:meuL.combinado,total:T.total,premio:T.premio,v:v.valor,
    action:"/valendo/sala/combinar",campos:`<input type="hidden" name="id" value="${v.id}">`,nota:"Ninguém é cobrado agora. Cada um confere a parte dele e dá Pronto."});
  if(eu&&aberta){
    const sos=v.jogadoresN<=1;
    dialogs+=dlgSala("pv-sair","Sair da sala?",`<p class="bh-lob-dlg-sub">${eu.pronto&&euJ.paga?`<b>${h(reais(euJ.paga))}</b> voltam para a sua carteira na hora.`:"Você ainda não pagou nada."}${v.dono?sos?" A sala fecha.":" A sala passa para outro jogador.":""}</p>
      <div class="bh-cs-pay"><form method="post" action="/valendo/sair">${hid}<button class="bh-sala-act is-danger" type="submit">Sair da sala</button></form>
        ${v.dono&&!sos?`<form method="post" action="/valendo/cancelar">${hid}<input type="hidden" name="jogo" value="${h(v.game)}"><button class="bh-sala-act" type="submit">Fechar a sala</button></form>`:""}
        <form method="dialog"><button class="bh-sala-act">Ficar</button></form></div>`,{lock:false,cls:" is-mini"});
  }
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
  return comJogo(c.page({title:`${v.nome} · Partida Valendo`,body:body+toast(ok,erro)+apoio()+dialogs,styles:["valendo.css"],scripts:TELA_JS,bare:true}),v.game);
}

module.exports={hubPage,partidaPage};
