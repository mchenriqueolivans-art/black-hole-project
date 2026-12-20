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
 * Lobby da Partida Valendo (dono, 20 Dez 2026, modelo 2 do quadro + estados do 6, 7 e 8):
 * abas X1 / Duo / Trio / Squad / Sala personalizada no topo, cartões dos jogadores lado a lado (como o
 * Valorant), e embaixo SQUAD · JOGAR · VALOR. O cartão de quem entra no squad aparece sozinho; procurando,
 * o JOGAR vira contador; achou, os dois times aparecem com VS e cada um paga a parte. */
const MODOS=[["1","X1"],["2","Duo"],["3","Trio"],["4","Squad"],["sala","Sala personalizada"]];
function artOf(id){let n=0;for(const ch of String(id))n=(n*31+ch.charCodeAt(0))>>>0;return `/images/valendo-p${n%5+1}.webp`;}
function nivelOf(id){try{return require("../../src/missions").nivelAtual(String(id));}catch{return null;}}
function card(p,{me=false,cap=false,status="",w=""}={}){
  const nv=nivelOf(p.id);
  return `<div class="bh-lob-card${me?" is-me":""}"${w}><img src="${h(artOf(p.id))}" alt="" loading="lazy" decoding="async">
    ${status?`<span class="bh-lob-ready${status==="falta"?" is-wait":""}">${status==="falta"?"FALTA PAGAR":status==="pago"?"PAGO ✓":"PRONTO"}</span>`:""}${cap?'<span class="bh-lob-crown" aria-label="Capitão">♛</span>':""}
    <div class="bh-lob-nick">${p.avatar?`<img class="bh-lob-av" src="${h(p.avatar)}" alt="" referrerpolicy="no-referrer">`:""}<b>${h(p.name||"Jogador")}</b><small>${nv?`Nível ${nv}`:""}${cap?(nv?" · ":"")+"Capitão":""}</small></div></div>`;
}
function plusSlot(session,{form="",code="",label="Convidar"}={}){
  const inner=`<span class="bh-lob-plus" aria-hidden="true">+</span><span class="bh-lob-inv">${h(label)}</span>`;
  if(form)return `<form class="bh-lob-card is-empty" method="post" action="/valendo/squad">${csrf(session)}${form}<button type="submit" aria-label="Convidar amigo (cria o squad)">${inner}</button></form>`;
  if(code)return `<div class="bh-lob-card is-empty is-code">${inner}<span class="bh-lob-code">Código<b>${h(code)}</b></span><button class="bh-lob-copy" type="button" data-pv-copy="${h(code)}">Copiar</button></div>`;
  return `<div class="bh-lob-card is-empty">${inner}</div>`;
}
/** Coloca você no meio, como no Valorant. */
function centro(meHtml,outros,n){
  const pos=n<=2?0:1,arr=[...outros];arr.splice(pos,0,meHtml);return arr.slice(0,Math.max(n,1)).join("");
}
function hubPage(session,gameId,{saldo=0,ok="",erro="",modo="",valor=""}={}){
  const game=findGame(gameId);
  const me=session.userId;
  const ativa=pv.ativaDe(me);
  const sq=pv.verFila(pv.filaDe(me),me);
  const eu={id:me,name:session.name||session.username||"Você",avatar:session.avatar||""};
  try{Object.assign(eu,require("../../src/social").person(me,gameId)||{});eu.id=me;}catch{}
  const vals=pv.VALORES_FILA;
  let n=sq?sq.porTime:(MODOS.some(m=>m[0]===String(modo))?String(modo):"2");
  const v=sq?sq.valor:(vals.includes(Math.round(Number(valor)*100))?Math.round(Number(valor)*100):500);
  const link=(m,val)=>`/jogo/${h(gameId)}/valendo?modo=${m}&valor=${val/100}`;
  const achou=ativa&&ativa.status==="pagando";
  if(achou)n=String(ativa.por_time);
  const tabs=`<nav class="bh-lob-tabs" id="modos" aria-label="Modo">${MODOS.map(([id,name])=>{
      const on=String(n)===id,lock=(sq||achou)&&!on;
      return lock?`<span class="bh-lob-tab is-off" aria-disabled="true">${h(name)}</span>`:`<a class="bh-lob-tab${on?" is-on":""}" href="${link(id,v)}"${on?' aria-current="page"':""}>${h(name)}</a>`;}).join("")}</nav>`;
  const top=`<header class="bh-lob-top"><a class="bh-lob-back" href="/jogo/${h(gameId)}">‹ Voltar <b>// Partida Valendo</b></a><span class="bh-lob-wallet">Carteira <b>${h(money(saldo))}</b></span></header>`;
  let stage="",bar="",auto=false;
  if(ativa&&ativa.status==="pagando"){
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
  }else if(n==="sala"){
    const abertas=pv.abertas(gameId);
    const fmt=[1,2,3,4].map(k=>`<label class="bh-pv-chip"><input type="radio" name="por_time" value="${k}"${k===1?" checked":""}><span>${pv.NOME_FORMATO[k]}</span></label>`).join("");
    stage=`<div class="bh-lob-sala"><section class="bh-lob-panel"><h2>Criar sala</h2><p>Você define o valor, quantos contra quantos e a senha da sala do jogo. A senha só aparece quando todos pagarem.</p>
        ${sq?`<p class="bh-pv-busy">Saia do squad da fila para criar uma sala.</p>`:`<form method="post" action="/valendo/criar" class="bh-pv-form">${csrf(session)}<input type="hidden" name="jogo" value="${h(gameId)}">
          <fieldset><legend>Quantos contra quantos</legend><div class="bh-pv-chips">${fmt}</div></fieldset>
          <label class="bh-pv-field"><span>Valor por jogador (R$)</span><input name="valor" inputmode="decimal" required placeholder="5" maxlength="7" autocomplete="off"></label>
          <div class="bh-pv-2"><label class="bh-pv-field"><span>Senha da sala</span><input name="senha" required minlength="3" maxlength="24" autocomplete="off" placeholder="ex.: rush123"></label>
          <label class="bh-pv-field"><span>ID da sala <small>(opcional)</small></span><input name="sala" maxlength="32" autocomplete="off" placeholder="ex.: 845120"></label></div>
          <button class="bh-pv-btn is-main" type="submit">Criar e pagar a minha parte</button><small class="bh-pv-hint">Sem taxa: o time que ganhar leva tudo.</small></form>`}</section>
      <section class="bh-lob-panel"><h2>Salas abertas</h2><ul class="bh-pv-list">${abertas.length?abertas.map(p=>{const [A,B]=p.lados;
          return `<li class="bh-pv-row is-lob"><div class="bh-pv-row-m"><b>${h(p.formato)}</b><span>${h(reais(p.valor))} por jogador · prêmio ${h(reais(p.premioPorJogador))} cada</span></div>
            <div class="bh-pv-row-s"><span>Time A ${p.porTime-A.vagas}/${p.porTime}</span><span>Time B ${p.porTime-B.vagas}/${p.porTime}</span></div><a class="bh-pv-btn is-main" href="/valendo/${p.id}">Entrar</a></li>`;}).join("")
        :`<li class="bh-pv-empty">Nenhuma sala aberta agora. Crie a sua.</li>`}</ul></section></div>`;
  }else{
    const N=Number(n),nome=pv.NOME_FILA[N];
    const membros=sq?sq.membros:[{...eu,capitao:true}];
    const meuCard=card(membros.find(m=>m.id===me)||eu,{me:true,cap:sq?sq.capitao:true,status:"pronto"});
    const outros=membros.filter(m=>m.id!==me).map(m=>card(m,{cap:m.capitao,status:"pronto"}));
    const cria=`<input type="hidden" name="jogo" value="${h(gameId)}"><input type="hidden" name="por_time" value="${N}"><input type="hidden" name="valor" value="${v/100}">`;
    while(outros.length<N-1)outros.push(sq?plusSlot(session,{code:sq.status==="montando"?sq.codigo:"",label:sq.status==="montando"?"Convidar":"Vaga"}):plusSlot(session,{form:cria}));
    stage=`<div class="bh-lob-cards n-${N}">${centro(meuCard,outros,N)}</div>
      ${!sq&&N>1?`<form method="post" action="/valendo/squad/entrar" class="bh-lob-join">${csrf(session)}<label class="bh-visually-hidden" for="lob-code">Código do squad de um amigo</label><input id="lob-code" name="codigo" placeholder="Código SQ-XXXXXX" maxlength="9" autocomplete="off" spellcheck="false"><button type="submit">Entrar no squad</button></form>`:""}`;
    // SQUAD · TROCAR/SAIR
    const sqBox=sq?`<form method="post" action="/valendo/squad/sair" class="bh-lob-box">${csrf(session)}<small>Squad</small><b>${h(nome)} · ${sq.membros.length}/${N}</b><button class="bh-lob-tr" type="submit">${sq.capitao?"Desfazer":"Sair"}</button></form>`
      :`<div class="bh-lob-box"><small>Squad</small><b>${h(nome)}</b><a class="bh-lob-tr" href="#modos">Trocar</a></div>`;
    // VALOR · TROCAR
    const valBox=sq?`<div class="bh-lob-box"><small>Valor</small><b>${h(reais(v))}</b><span class="bh-lob-tr is-fixed">Por jogador</span></div>`
      :`<details class="bh-lob-box is-dd" data-gf-dd><summary><small>Valor</small><b>${h(reais(v))}</b><span class="bh-lob-tr">Trocar</span></summary><div class="bh-lob-menu">${vals.map(x=>`<a href="${link(N,x)}"${x===v?' aria-current="true"':""}>${h(reais(x))} <small>por jogador</small></a>`).join("")}</div></details>`;
    // JOGAR (modelo 2) / procurando (modelo 7)
    let play;
    if(sq&&sq.status==="procurando"){
      auto=true;
      play=`<div class="bh-lob-play is-search" role="status"><span data-pv-since="${Number(sq.procurandoDesde)||Date.now()}">00:00</span><small>Procurando adversário · ${sq.naFila>1?`${sq.naFila} squads na fila`:"você é o primeiro na fila"}</small></div>
        ${sq.capitao?`<form method="post" action="/valendo/parar">${csrf(session)}<button class="bh-lob-box is-btn is-cancel" type="submit"><b>Cancelar</b></button></form>`:""}`;
    }else if(sq){
      auto=true;
      play=sq.faltam?`<div class="bh-lob-play is-wait"><span>Jogar</span><small>Falta${sq.faltam>1?"m":""} ${sq.faltam} no squad · código ${h(sq.codigo)}</small></div>`
        :sq.capitao?`<form method="post" action="/valendo/procurar">${csrf(session)}<input type="hidden" name="id" value="${sq.id}"><button class="bh-lob-play" type="submit"><span>Jogar</span><small>${h(reais(v))} por jogador · procurar partida</small></button></form>`
        :`<div class="bh-lob-play is-wait"><span>Jogar</span><small>Esperando o capitão apertar</small></div>`;
    }else{
      play=`<form method="post" action="/valendo/squad">${csrf(session)}${cria}<button class="bh-lob-play" type="submit"><span>Jogar</span><small>${N===1?`${h(reais(v))} · procurar partida`:"Criar squad e convidar"}</small></button></form>`;
    }
    bar=sqBox+play+valBox;
  }
  const hint=n!=="sala"&&!(ativa&&ativa.status==="pagando")?`<p class="bh-lob-hint">Quando achar a partida, cada jogador paga ${h(reais(v))} (carteira ou Pix) em até ${pv.PRAZO_PAGAR_MIN} minutos. Todos pagaram: a senha da sala aparece. Sem taxa: o time que ganhar leva tudo.</p>`:"";
  const body=`<section class="bh-lob"${auto?" data-pv-auto":""}><div class="bh-lob-bg" aria-hidden="true"></div>
    ${top}${tabs}${flash(ok,erro)}<div class="bh-lob-stage">${stage}</div>${bar?`<div class="bh-lob-bar">${bar}</div>`:""}${hint}</section>`;
  return c.page({title:"Partida Valendo · "+(game?game.name:""),description:"Lobby da Partida Valendo do "+(game?game.name:""),body,styles:["valendo.css"],scripts:["ui/valendo.js"]});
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
