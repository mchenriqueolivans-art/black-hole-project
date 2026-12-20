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

/* ---------------- página do jogo ---------------- */
function hubPage(session,gameId,{saldo=0,ok="",erro=""}={}){
  const game=findGame(gameId);
  const ativa=pv.ativaDe(session.userId);
  const sq=pv.verFila(pv.filaDe(session.userId),session.userId);
  const abertas=pv.abertas(gameId);
  const historico=pv.minhas(session.userId,6);
  const ativaBox=ativa?(()=>{const v=pv.ver(ativa,session.userId);return `<a class="bh-pv-now" href="/valendo/${v.id}"${v.status==="pagando"&&!(v.eu&&v.eu.pago)?` data-pv-go="/valendo/${v.id}"`:""}><span class="bh-pv-now-k">Sua partida agora</span>
      <b>${h(v.formato)} · ${h(reais(v.valor))} por jogador</b>${pill(v.status)}<span class="bh-pv-now-go">Abrir →</span></a>`;})():"";
  const squadBox=sq?`<section class="bh-pv-squad" ${sq.status==="procurando"?"data-pv-auto":""}>
      <div class="bh-pv-squad-h"><span class="bh-pv-k">Seu squad · ${h(sq.nome)} · ${h(reais(sq.valor))} por jogador</span>
        <form method="post" action="/valendo/squad/sair">${csrf(session)}<button class="bh-pv-link" type="submit">${sq.capitao?"Desfazer squad":"Sair do squad"}</button></form></div>
      <ul class="bh-pv-members">${sq.membros.map(m=>`<li>${avatar(m)}<span>${h(m.name)}</span>${m.capitao?'<em>capitão</em>':""}</li>`).join("")}${Array.from({length:sq.faltam},()=>'<li class="is-empty"><span class="bh-pv-av">+</span><span>Vaga</span></li>').join("")}</ul>
      ${sq.status==="procurando"
        ?`<div class="bh-pv-search"><span class="bh-pv-spin" aria-hidden="true"></span><b>Procurando adversário…</b><small>${sq.naFila>1?`${sq.naFila} squads na fila desse valor`:"Você é o primeiro na fila desse valor"}</small>
          ${sq.capitao?`<form method="post" action="/valendo/parar">${csrf(session)}<button class="bh-pv-link" type="submit">Parar de procurar</button></form>`:""}</div>`
        :sq.faltam?`<p class="bh-pv-code">Mande o código para o seu time: <b>${h(sq.codigo)}</b></p>`
        :sq.capitao?`<form method="post" action="/valendo/procurar">${csrf(session)}<input type="hidden" name="id" value="${sq.id}"><button class="bh-pv-btn is-main" type="submit">Procurar partida</button></form>`
        :`<p class="bh-pv-code">Squad completo. O capitão clica em Procurar partida.</p>`}
    </section>`:"";
  const fmt=[1,2,3,4].map(n=>`<label class="bh-pv-chip"><input type="radio" name="por_time" value="${n}"${n===1?" checked":""}><span>${pv.NOME_FORMATO[n]}</span></label>`).join("");
  const filaFmt=[1,2,3].map(n=>`<label class="bh-pv-chip"><input type="radio" name="por_time" value="${n}"${n===1?" checked":""}><span>${pv.NOME_FILA[n]}</span></label>`).join("");
  const filaVal=pv.VALORES_FILA.map((v,i)=>`<label class="bh-pv-chip"><input type="radio" name="valor" value="${v/100}"${i===1?" checked":""}><span>${h(reais(v))}</span></label>`).join("");
  const livre=!ativa&&!sq;
  const criar=`<section class="bh-pv-card">
      <span class="bh-pv-ic" aria-hidden="true"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12h14"/></svg></span>
      <h2>Criar sala</h2><p>Você define o valor, quantos contra quantos e a senha da sala do jogo. A senha só aparece quando todos pagarem.</p>
      ${livre?`<form method="post" action="/valendo/criar" class="bh-pv-form">${csrf(session)}<input type="hidden" name="jogo" value="${h(gameId)}">
        <fieldset><legend>Quantos contra quantos</legend><div class="bh-pv-chips">${fmt}</div></fieldset>
        <label class="bh-pv-field"><span>Valor por jogador (R$)</span><input name="valor" inputmode="decimal" required placeholder="5" maxlength="7" autocomplete="off"></label>
        <div class="bh-pv-2"><label class="bh-pv-field"><span>Senha da sala</span><input name="senha" required minlength="3" maxlength="24" autocomplete="off" placeholder="ex.: rush123"></label>
        <label class="bh-pv-field"><span>ID da sala <small>(opcional)</small></span><input name="sala" maxlength="32" autocomplete="off" placeholder="ex.: 845120"></label></div>
        <button class="bh-pv-btn is-main" type="submit">Criar e pagar a minha parte</button>
        <small class="bh-pv-hint">Sua carteira: ${h(reais(saldo))}. Sem taxa: o time que ganhar leva tudo.</small></form>`
        :`<p class="bh-pv-busy">Termine a sua partida ou saia do squad para criar outra sala.</p>`}
    </section>`;
  const procurar=`<section class="bh-pv-card">
      <span class="bh-pv-ic" aria-hidden="true"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg></span>
      <h2>Procurar partida</h2><p>Monte o squad, escolha o valor e entre na fila. Achou adversário: todos pagam em ${pv.PRAZO_PAGAR_MIN} minutos e a senha é liberada.</p>
      ${livre?`<form method="post" action="/valendo/squad" class="bh-pv-form">${csrf(session)}<input type="hidden" name="jogo" value="${h(gameId)}">
        <fieldset><legend>Seu squad</legend><div class="bh-pv-chips">${filaFmt}</div></fieldset>
        <fieldset><legend>Valor por jogador</legend><div class="bh-pv-chips">${filaVal}</div></fieldset>
        <button class="bh-pv-btn is-main" type="submit">Montar squad e procurar</button>
        <small class="bh-pv-hint">X1 entra na fila na hora. Duo e trio ganham um código para o time entrar.</small></form>
        <form method="post" action="/valendo/squad/entrar" class="bh-pv-join">${csrf(session)}<label class="bh-visually-hidden" for="pv-sq">Código do squad</label>
          <input id="pv-sq" name="codigo" placeholder="SQ-XXXXXX" maxlength="9" autocomplete="off" spellcheck="false"><button class="bh-pv-btn" type="submit">Entrar no squad</button></form>`
        :`<p class="bh-pv-busy">Você já está numa partida ou num squad.</p>`}
    </section>`;
  const linhas=abertas.length?abertas.map(p=>{
    const [a,b]=p.lados;
    const meu=ativa&&ativa.id===p.id;
    return `<li class="bh-pv-row"><div class="bh-pv-row-m"><b>${h(p.formato)}</b><span>${h(reais(p.valor))} por jogador</span></div>
      <div class="bh-pv-row-p"><small>Prêmio por jogador</small><b>${h(reais(p.premioPorJogador))}</b></div>
      <div class="bh-pv-row-s"><span>Time A ${p.porTime-a.vagas}/${p.porTime}</span><span>Time B ${p.porTime-b.vagas}/${p.porTime}</span></div>
      <a class="bh-pv-btn${meu?"":" is-main"}" href="/valendo/${p.id}">${meu?"Sua sala":"Ver e entrar"}</a></li>`;}).join("")
    :`<li class="bh-pv-empty">Nenhuma sala aberta agora. Crie a sua ou procure partida.</li>`;
  const hist=historico.length?`<section class="bh-pv-sec"><h3>Suas últimas partidas</h3><ul class="bh-pv-hist">${historico.map(p=>{
      const ganhou=p.status==="finalizada"&&p.eu&&p.vencedor===p.eu.lado;
      return `<li><a href="/valendo/${p.id}"><span>${h(p.formato)} · ${h(reais(p.valor))}</span><b class="${p.status==="cancelada"?"":ganhou?"is-win":"is-loss"}">${p.status==="cancelada"?"Cancelada · devolvido":ganhou?"Ganhou "+h(reais(p.premioPorJogador)):"Perdeu"}</b></a></li>`;}).join("")}</ul></section>`:"";
  const body=`<section class="bh-pv"><div class="bh-wrap">
    <a class="bh-pv-back" href="/jogo/${h(gameId)}">← ${h(game?game.name:"Jogo")}</a>
    <header class="bh-pv-head"><p class="bh-pv-k">${h(game?game.name:"")}</p><h1>Partida Valendo</h1>
      <p>Desafie outro time valendo dinheiro. Todos pagam a parte, a senha da sala aparece e quem ganhar leva tudo.</p>
      <span class="bh-pv-wallet">Carteira <b>${h(reais(saldo))}</b></span></header>
    ${flash(ok,erro)}${ativaBox}${squadBox}
    <div class="bh-pv-grid">${criar}${procurar}</div>
    <section class="bh-pv-sec"><h3>Salas abertas</h3><ul class="bh-pv-list">${linhas}</ul></section>
    <section class="bh-pv-sec"><h3>Como funciona</h3><ol class="bh-pv-how">
      <li><b>Monte ou entre</b><span>Crie uma sala com valor e senha, ou procure partida com o seu squad.</span></li>
      <li><b>Todos pagam</b><span>Cada jogador paga a parte com a carteira ou Pix. Quem sair antes recebe de volta.</span></li>
      <li><b>Senha liberada</b><span>Com todos pagos, a senha da sala aparece só para quem vai jogar.</span></li>
      <li><b>Resultado</b><span>Os dois capitães dizem quem ganhou. Se discordarem, a staff decide pelos prints.</span></li></ol></section>
    ${hist}
  </div></section>`;
  return c.page({title:"Partida Valendo · "+(game?game.name:""),description:"Crie sala ou procure partida valendo no "+(game?game.name:""),body,styles:["valendo.css"],scripts:["ui/valendo.js"]});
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
