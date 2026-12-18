"use strict";
// Criar campeonato pelo jogador (dono, 17 Dez 2026): /criar. Duas abas (Campeonato e Anti-cheat), resumo ao vivo e
// um botão final. A taxa é R$ 1,00 (carteira ou Pix). Sem JavaScript a página continua inteira (todos os passos
// aparecem um embaixo do outro) e o servidor valida do mesmo jeito (src/criar-campeonato.js).
const c=require("./index");
const {html:h,money,fmtDayTime}=require("../../src/security");
const {config}=require("../../src/config");
const {assetUrl}=require("../../src/static-assets");
const C=require("../../src/criar-campeonato");
const games=require("../../src/games");
const types=require("../../src/tournament-types");

const ICO={
  trophy:'<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/>',
  shield:'<path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z"/><path d="m9 12 2 2 4-4"/>',
  check:'<path d="m5 12 5 5L20 7"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  bolt:'<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  hand:'<path d="M8 12V5a1.5 1.5 0 0 1 3 0v6M11 11V3.5a1.5 1.5 0 0 1 3 0V11M14 11V5a1.5 1.5 0 0 1 3 0v8c0 4-2.5 7-6 7-2.5 0-4-1.3-5.2-3.2L4 14a1.5 1.5 0 0 1 2.4-1.7L8 14"/>',
  plug:'<path d="M9 2v6M15 2v6M6 8h12v3a6 6 0 0 1-12 0zM12 17v5"/>',
  copy:'<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/>',
  lock:'<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>'
};
const ico=(k,s=20)=>`<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ICO[k]}</svg>`;
const hidden=(session)=>`<input type="hidden" name="csrf" value="${h(session.csrf)}">`;

/** Prompt pronto para o jogador colar na IA (ou ler): usa a API de resultados da BLACK HOLE (a mesma dos campeonatos oficiais). */
function promptApi({base,token,jogo="o meu jogo",nome="o meu campeonato",id}){
  const tk=token||"SUA_CHAVE_AQUI",cid=id||"ID_DO_CAMPEONATO";
  return `Você é um(a) desenvolvedor(a) sênior. Quero que ${jogo} envie sozinho os resultados de ${nome} para a plataforma BLACK HOLE, queda por queda, sem ninguém digitar nada.

AUTENTICAÇÃO (nas duas chamadas)
Authorization: Bearer ${tk}
A chave é secreta e vale só para este campeonato (número ${cid}). Guarde em variável de ambiente no servidor do jogo, nunca no cliente nem no GitHub.

1) LER OS TIMES (uma vez, antes de cada queda)
GET ${base}/api/v1/campeonatos/${cid}/times
Devolve {"ok":true,"queda_da_vez":1,"times":[{"inscricao":123,"nome":"Time Alfa","jogadores":[{"jogador":456,"nick":"Fulano"}]}]}
Use "inscricao" (time) e "jogador" (id) exatamente como vierem. "queda_da_vez" é a queda que pode ser enviada agora.

2) ENVIAR O RESULTADO (ao fim de cada queda)
POST ${base}/api/v1/resultados   (Content-Type: application/json, até 64 KB)
{
  "campeonato": ${cid},
  "queda": 1,
  "envio": "ID-UNICO-DESTE-ENVIO",
  "times": [
    { "inscricao": 123, "colocacao": 1, "jogadores": [ { "jogador": 456, "kills": 7 }, { "jogador": 457, "kills": 3 } ] },
    { "inscricao": 124, "colocacao": 2, "jogadores": [ { "jogador": 458, "kills": 2 } ] }
  ]
}
Regras: todos os times confirmados entram, cada um com colocação única (1 = campeão da queda); "kills" do time = soma dos jogadores; "envio" é um id novo por queda (6 a 64 letras, números, _ . : -). Repetir o MESMO envio com o MESMO conteúdo é seguro (devolve "repetido"); o mesmo "envio" com outro conteúdo dá 409. As quedas vão em ordem (1, 2, 3...).

RESPOSTAS
200 {"ok":true,"publicado":true} = publicado. 401 = chave errada ou trocada. 404 = campeonato não é deste token. 409 "nao_iniciado" = o organizador ainda não iniciou o campeonato (espere); "queda_fora_de_ordem" = mande a queda da vez. 422 = dado inválido (leia "mensagem"). 429 = muitas chamadas, espere 1 minuto. Em 5xx ou timeout, tente de novo com espera crescente (2 s, 4 s, 8 s; no máximo 5 vezes). Em 4xx não repita: corrija.

TESTE RÁPIDO (curl)
curl -H "Authorization: Bearer ${tk}" ${base}/api/v1/campeonatos/${cid}/times

ENTREGUE
1) o código que lê os times e envia o resultado ao fim de cada queda; 2) o tratamento de falha de rede e de 4xx/5xx; 3) como testar sem publicar de verdade (rode só o GET primeiro).`;
}
const baseUrl=()=>(config.publicBaseUrl||"https://blackholecup.com.br").replace(/\/+$/,"");
function cartaoFormato(f){
  return `<label class="cr-card cr-fmt" data-formato="${h(f.id)}"${f.solo?' data-solo="1"':""}${f.quedas?` data-quedas="${f.rounds}"`:""}>
    <input type="radio" name="formato" value="${h(f.id)}" required>
    <span class="cr-card-in"><b>${h(f.nome)}</b><small>${h(f.resumo)}</small>
      <details class="cr-more"><summary>Como funciona</summary><ol>${f.como.map(x=>`<li>${h(x)}</li>`).join("")}</ol></details>
    </span></label>`;
}
function cartaoModo(m){
  return `<label class="cr-card cr-modo" data-modo="${h(m.id)}" data-vagas="${m.vagas}" data-unidade="${h(m.unidade)}" data-size="${m.size}">
    <input type="radio" name="modo" value="${h(m.id)}" required>
    <span class="cr-card-in"><b>${h(m.nome)}</b><small>${h(m.texto)}</small></span></label>`;
}
function cartaoJogo(g){
  const art=c.GAME_ART&&c.GAME_ART[g.id],th=art&&(art.thumb||art);
  const src=assetUrl(th?th.src:"images/jogo-"+g.id+".webp");
  return `<label class="cr-card cr-game" data-game="${h(g.id)}" data-nome="${h(g.name)}" data-genero="${h(types.genreOf(g.id))}">
    <input type="radio" name="game" value="${h(g.id)}" required>
    <span class="cr-card-in"><img src="${h(src)}" alt="" width="84" height="84" loading="lazy"><b>${h(g.name)}</b></span></label>`;
}

const MEDALHAS=[["first","1º lugar","gold","1"],["second","2º lugar","silver","2"],["third","3º lugar","bronze","3"],["mvp","MVP","mvp","★"]];
function premios(){
  return `<div class="cr-prizes">${MEDALHAS.map(([name,label,k,sym])=>`<label class="cr-prize is-${k}"><span class="cr-medal">${sym}</span><b>${label}</b>
    <input class="cr-input" name="${name}" maxlength="90" placeholder="A definir" autocomplete="off"></label>`).join("")}</div>`;
}

/** Aba Campeonato: passos de 1 a 6. */
function abaCampeonato(ac){
  const gamesList=games.GAMES;
  return `<section class="cr-pane" data-pane="campeonato" id="campeonato">
  <ol class="cr-steps" data-steps aria-label="Passos"><li data-go="1">Básico</li><li data-go="2">Formato</li><li data-go="3">Times</li><li data-go="4">Prêmios</li><li data-go="5">Cronograma</li><li data-go="6">Resultados</li><li data-go="7">Anti-cheat</li></ol>

  <fieldset class="cr-step" data-step="1"><legend><em>1</em> O básico</legend>
    <label class="cr-label" for="cr-title">Nome do campeonato</label>
    <input class="cr-input" id="cr-title" name="title" required minlength="3" maxlength="80" placeholder="Ex.: VOID CUP · Abertura" autocomplete="off">
    <span class="cr-label">Jogo</span>
    <div class="cr-grid cr-games">${gamesList.map(cartaoJogo).join("")}</div>
    <span class="cr-label">Banner</span>
    <div class="cr-banner">
      <label class="cr-pick"><input type="radio" name="banner_modo" value="oficial" checked><span>Arte oficial do jogo <small>(recomendado)</small></span></label>
      <label class="cr-pick"><input type="radio" name="banner_modo" value="meu"><span>Meu banner <small>(link HTTPS)</small></span></label>
      <input class="cr-input" name="banner" type="url" maxlength="1000" placeholder="https://..." data-banner-url hidden>
    </div>
    <div class="cr-preview" data-preview aria-live="polite"><div class="cr-prev-art" data-prev-art></div><div class="cr-prev-body"><small data-prev-formato>DUELO 1X1</small><b data-prev-title>Nome do campeonato</b><span data-prev-info>Escolha o jogo</span></div></div>
    <div class="cr-nav"><span></span><button type="button" class="cr-btn" data-next>Continuar</button></div>
  </fieldset>

  <fieldset class="cr-step" data-step="2"><legend><em>2</em> Como o campeonato funciona</legend>
    <p class="cr-help">Escolha o formato. Toque em <b>Como funciona</b> se tiver dúvida: está explicado em linguagem simples.</p>
    <div class="cr-grid cr-fmts" data-genero="br">${C.FORMATOS_BR.map(cartaoFormato).join("")}</div>
    <div class="cr-grid cr-fmts" data-genero="fps">${C.FORMATOS_FPS.map(cartaoFormato).join("")}</div>
    <div class="cr-quedas" data-quedas-box hidden><label class="cr-label" for="cr-rounds">Quantas quedas (partidas)?</label>
      <input class="cr-input cr-short" id="cr-rounds" name="rounds" type="number" min="1" max="20" value="3"></div>
    <div class="cr-nav"><button type="button" class="cr-btn is-ghost" data-prev>Voltar</button><button type="button" class="cr-btn" data-next>Continuar</button></div>
  </fieldset>

  <fieldset class="cr-step" data-step="3"><legend><em>3</em> Quem joga</legend>
    <div class="cr-grid cr-modos">${C.MODOS.map(cartaoModo).join("")}</div>
    <label class="cr-label" for="cr-capacity" data-vagas-label>Vagas</label>
    <input class="cr-input cr-short" id="cr-capacity" name="capacity" type="number" min="2" max="${C.MAX_VAGAS}" value="16" required>
    <p class="cr-help" data-vagas-help>Solo: vagas de jogadores. Duo em diante: vagas de times.</p>
    <div class="cr-nav"><button type="button" class="cr-btn is-ghost" data-prev>Voltar</button><button type="button" class="cr-btn" data-next>Continuar</button></div>
  </fieldset>

  <fieldset class="cr-step" data-step="4"><legend><em>4</em> Inscrição e premiação</legend>
    <div class="cr-money"><div class="cr-money-in">
    <label class="cr-label" for="cr-fee">Valor da inscrição (R$)</label>
    <input class="cr-input cr-short" id="cr-fee" name="fee" type="number" min="0" max="10000" step="0.01" value="0" inputmode="decimal">
    <p class="cr-help">Coloque 0 para inscrição grátis.</p>
      <div><label class="cr-label" for="cr-pct">Porcentagem do organizador (%)</label>
        <input class="cr-input cr-short" id="cr-pct" name="organizador_pct" type="number" min="0" max="100" step="1" value="10" inputmode="numeric">
        <p class="cr-help">Quanto você fica do total arrecadado com as inscrições. O resto vai para a premiação.</p></div>
    </div>
      <div class="cr-calc" data-calc aria-live="polite"><span class="cr-k">SOMA DAS INSCRIÇÕES</span>
        <div class="cr-calc-line"><span data-calc-conta>16 vagas × R$ 0,00</span><b data-calc-total>R$ 0,00</b></div>
        <div class="cr-calc-line is-me"><span data-calc-pct>Você fica com 10%</span><b data-calc-org>R$ 0,00</b></div>
        <div class="cr-calc-line"><span>Sobra para a premiação</span><b data-calc-premio>R$ 0,00</b></div></div>
    </div>
    <span class="cr-label">Premiação</span>${premios()}
    <div class="cr-nav"><button type="button" class="cr-btn is-ghost" data-prev>Voltar</button><button type="button" class="cr-btn" data-next>Continuar</button></div>
  </fieldset>

  <fieldset class="cr-step" data-step="5"><legend><em>5</em> Cronograma</legend>
    <p class="cr-help">O primeiro dia é o início do campeonato. Horário de Brasília.</p>
    <ol class="cr-days" data-days>
      <li class="cr-day"><span class="cr-day-n">Dia 1 · início</span><div class="cr-when"><input class="cr-input cr-d" inputmode="numeric" maxlength="10" placeholder="dd/mm/aaaa" autocomplete="off" data-d required><input class="cr-input cr-t" inputmode="numeric" maxlength="5" placeholder="hh:mm" autocomplete="off" data-t required><input type="hidden" name="dia" data-dia></div><div class="cr-chips"><button type="button" data-qd="0">Hoje</button><button type="button" data-qd="1">Amanhã</button><button type="button" data-qd="sab">Sábado</button><button type="button" data-qd="dom">Domingo</button><i></i><button type="button" data-qt="18:00">18:00</button><button type="button" data-qt="19:00">19:00</button><button type="button" data-qt="20:00">20:00</button><button type="button" data-qt="21:00">21:00</button><button type="button" data-qt="22:00">22:00</button></div></li>
    </ol>
    <button type="button" class="cr-btn is-ghost" data-add-day>${ico("plus",16)} Adicionar mais um dia</button>
    <label class="cr-check"><input type="checkbox" name="auto_inicio" value="1" checked><span><b>Começar sozinho na hora marcada</b><small>Sem precisar abrir nada no horário.</small></span></label>
    <div class="cr-nav"><button type="button" class="cr-btn is-ghost" data-prev>Voltar</button><button type="button" class="cr-btn" data-next>Continuar</button></div>
  </fieldset>

  <fieldset class="cr-step" data-step="6"><legend><em>6</em> Como entram os resultados</legend>
    <div class="cr-grid cr-two">
      <label class="cr-card cr-res"><input type="radio" name="resultado" value="manual" checked>
        <span class="cr-card-in"><i>${ico("hand",26)}</i><b>Manual</b><small>Você lança o resultado de cada partida. Simples e sem código.</small></span></label>
      <label class="cr-card cr-res"><input type="radio" name="resultado" value="api">
        <span class="cr-card-in"><i>${ico("plug",26)}</i><b>Automático com API</b><small>O seu jogo manda os resultados sozinho. O campeonato anda sem você.</small></span></label>
    </div>
    <div class="cr-api" data-api hidden>
      <p class="cr-help">Depois de criar, você recebe o <b>token</b> e o <b>prompt pronto</b>: é só colar na IA ou no jogo. Pré-visualização:</p>
      <textarea class="cr-code" readonly rows="10" data-prompt>${h(promptApi({base:baseUrl()}))}</textarea>
      <button type="button" class="cr-btn is-ghost" data-copy="[data-prompt]">${ico("copy",16)} Copiar prompt</button>
      <label class="cr-label" for="cr-api-url">API do seu jogo <small>(opcional, para ler o histórico depois)</small></label>
      <input class="cr-input" id="cr-api-url" name="api_url" type="url" maxlength="300" placeholder="https://api.meujogo.com/partidas">
    </div>
    <div class="cr-nav"><button type="button" class="cr-btn is-ghost" data-prev>Voltar</button><button type="button" class="cr-btn" data-next>Continuar</button></div>
  </fieldset>

  ${passoAnticheat(ac)}
  </section>`;
}

/** Passo 7 (na hora de criar): com ou sem anti-cheat, e a compra do HIDRA Security (o painel é pago pelo organizador; o jogador baixa de graça). */
function passoAnticheat({acesso,planos,aviso}){
  const tem=acesso&&acesso.ok;
  const vida=acesso&&acesso.ate>=Date.parse("2900-01-01");
  const status=tem?`<p class="cr-ok">${ico("check",16)} ${acesso.staff?"Acesso da organização":vida?"HIDRA Security vitalício ativo":"HIDRA Security ativo até "+h(fmtDayTime(new Date(Number(acesso.ate)).toISOString()))}</p>`:"";
  const [sem,vit]=planos;
  const preco=p=>p?money(p.price_cents):"";
  const card=(p,tipo)=>p?`<div class="cr-plan${tipo==="vit"?" is-best":""}">
      ${tipo==="vit"?'<span class="cr-tag">RECOMENDADO</span>':""}
      <b>${tipo==="vit"?"Vitalício":"Semanal"}</b>
      ${tipo==="vit"&&Number(p.price_cents)===30000?'<s>R$ 700,00</s>':""}
      <strong>${h(preco(p))}</strong><small>${tipo==="vit"?"pague uma vez, use para sempre":"a cada 7 dias, bom para campeonato semanal"}</small>
      <a class="cr-btn cr-buy" href="/loja/checkout?plano=${encodeURIComponent(p.slug)}" target="_blank" rel="noopener">Assinar ${tipo==="vit"?"vitalício":"semanal"}</a></div>`:"";
  return `<fieldset class="cr-step" data-step="7"><legend><em>7</em> Anti-cheat</legend>
    <p class="cr-q">Deseja iniciar o campeonato com ou sem o anti-cheat?</p>
    <p class="cr-help">Os jogadores baixam o anti-cheat <b>de graça</b>. Quem assina é você, o organizador: é o painel que mostra as telas ao vivo, libera o código de cada jogador e bane quem trapacear.</p>
    ${aviso?`<p class="cr-warn">${h(aviso)}</p>`:""}
    <div class="cr-grid cr-two">
      <label class="cr-card cr-ac"><input type="radio" name="anticheat" value="sem" checked>
        <span class="cr-card-in"><i>${ico("bolt",26)}</i><b>Sem anti-cheat</b><small>Jogo na confiança. Não custa nada.</small></span></label>
      <label class="cr-card cr-ac is-pro"><input type="radio" name="anticheat" value="com">
        <span class="cr-card-in"><i>${ico("shield",26)}</i><b>Com HIDRA Security</b><small>O mesmo anti-cheat das copas da BLACK HOLE, em qualquer jogo.</small></span></label>
    </div>
    <div class="cr-ac-more" data-ac-more hidden>
      <ul class="cr-list"><li><b>Ao vivo:</b> telas, alertas e quem ficou sem sinal.</li><li><b>PC verificado:</b> programas suspeitos aparecem na hora.</li><li><b>Códigos por jogador:</b> um código para cada um, uso único.</li><li><b>Banir do campeonato:</b> com motivo registrado.</li></ul>
      ${status}
      ${tem?"":`<div class="cr-plans">${card(sem,"sem")}${card(vit,"vit")}</div>
        <p class="cr-help">Depois de pagar, <a href="/criar">atualize esta tela</a>: o seu rascunho fica guardado neste navegador.</p>`}
      <p class="cr-help">Com o plano ativo, o campeonato já nasce ligado ao seu painel <b>Hidra Controle</b> (aba no launcher).</p>
    </div>
    <div class="cr-nav"><button type="button" class="cr-btn is-ghost" data-prev>Voltar</button><span></span></div>
  </fieldset>`;
}

/** Aba Anti-cheat (painel): bloqueada até existir um campeonato; depois libera o painel Hidra Controle. */
function abaPainel({lista,acesso,aba}){
  const tem=acesso&&acesso.ok;
  const com=lista.filter(t=>Number(t.anticheat)===1);
  const corpo=!lista.length
    ?`<div class="cr-lock">${ico("lock",34)}<b>Bloqueado</b><span>Crie um campeonato para desbloquear.</span><button type="button" class="cr-btn" data-goto-tab="campeonato">Ir para o campeonato</button></div>`
    :`<h2 class="cr-h2">Painel do anti-cheat</h2>
      <p class="cr-help">${com.length?"Seus campeonatos com anti-cheat ligado:":"Nenhum campeonato seu usa anti-cheat ainda. Escolha \"Com HIDRA Security\" no último passo ao criar o próximo."}</p>
      ${com.length?`<ul class="cr-list">${com.map(t=>`<li><a href="/criar/meu/${Number(t.id)}">${h(t.title)}</a></li>`).join("")}</ul>`:""}
      ${tem?`<a class="cr-btn is-big" href="/hidra/controle">Abrir o painel Hidra Controle</a>`:`<p class="cr-warn">O painel precisa do HIDRA Security ativo. Assine no último passo do campeonato.</p>`}`;
  return `<section class="cr-pane" data-pane="anticheat" id="anticheat" hidden>${corpo}</section>`;
}
/** Com a taxa paga não aparece nada: a tela liberada já diz tudo (dono, 17 Dez 2026). */
const taxa=()=>"";
/** Tela de criar BLOQUEADA até pagar a taxa: só o cartão de pagamento (formulários próprios, fora do principal). */
function paywall(session,{preco,saldo}){
  const pay=(path,label,cls="")=>`<form method="post" action="${path}" class="cr-inline">${hidden(session)}<input type="hidden" name="slug" value="${h(C.SLUG)}"><input type="hidden" name="origem" value="criar"><button class="cr-btn${cls}" type="submit">${h(label)}</button></form>`;
  const semSaldo=saldo<preco;
  return `<div class="cr-lock cr-paywall" data-paywall>${ico("lock",34)}<b>Bloqueado</b><span>Pague ${h(money(preco))} para liberar a criação do campeonato.<br>Um pagamento, um campeonato. Seu saldo: ${h(money(saldo))}.</span>
    <div class="cr-fee-act">${semSaldo?`<a class="cr-btn" href="/minha-conta/carteira">Adicionar saldo</a>`:pay("/loja/carteira","Pagar "+money(preco)+" com a carteira")}${config.paymentsEnabled?pay("/loja/comprar","Pagar com Pix"," is-ghost"):""}</div></div>`;
}
function meusLista(lista){
  if(!lista.length)return "";
  return `<div class="cr-mine"><span class="cr-k">SEUS CAMPEONATOS</span><ul>${lista.slice(0,5).map(t=>`<li><a href="/criar/meu/${Number(t.id)}">${h(t.title)}</a><small>${t.status==="draft"?"Rascunho":t.status==="open"?"Inscrições abertas":h(t.status)}</small></li>`).join("")}</ul></div>`;
}

/** Página principal. */
function criarPage(session,{credito=null,saldo=0,acesso=null,erro="",ok="",aba="campeonato",lista=[],planos=[null,null],avisoAc=""}={}){
  const preco=Number((C.produto()||{}).price_cents||100);
  const body=`<div class="cr">
  <aside class="cr-side">
    <div class="cr-brand">${ico("trophy",30)}<div><small>BLACK HOLE</small><b>Criar campeonato</b></div></div>
    <nav class="cr-tabs" aria-label="Seções">
      <button type="button" class="cr-tab${aba==="campeonato"?" is-on":""}" data-tab="campeonato">${ico("trophy",18)}<span>Campeonato</span></button>
      <button type="button" class="cr-tab${aba==="anticheat"?" is-on":""}" data-tab="anticheat">${ico("shield",18)}<span>Anti-cheat</span></button>
    </nav>
    <div class="cr-summary" aria-live="polite"><span class="cr-k">RESUMO</span><ul data-summary><li class="is-empty">Preencha os passos ao lado.</li></ul></div>
    ${meusLista(lista)}
  </aside>
  <main class="cr-main">
    ${erro?`<p class="cr-flash is-bad" role="alert">${h(erro)}</p>`:ok?`<p class="cr-flash" role="status">${h(ok)}</p>`:""}
    ${taxa({credito,preco})}
    ${credito?"":paywall(session,{preco,saldo})}
    <form method="post" action="/criar" class="cr-form${credito?"":" is-locked"}" data-form data-credito="${credito?"1":"0"}" data-aba="${h(aba)}" novalidate>
      ${hidden(session)}
      ${abaCampeonato({acesso,planos,aviso:avisoAc})}
      ${abaPainel({lista,acesso,aba})}
      <div class="cr-final"><div class="cr-final-sum" data-final-sum></div>
        <button class="cr-btn is-big" type="submit"${credito?"":" disabled"} data-submit>${credito?"Criar campeonato":"Pague a taxa para criar"}</button></div>
    </form>
  </main></div>`;
  return c.page({title:"Criar campeonato",bare:true,motion:false,styles:["criar.css"],scripts:["ui/criar.js"],body});
}

/** Depois de criar (e na lista): estado, publicar, anti-cheat, token e prompt da API. */
function meuPage(session,t,{token="",erro="",ok="",eventos=[]}={}){
  const dias=(()=>{try{return JSON.parse(t.dias_json||"[]");}catch{return [];}})();
  const aberto=t.status==="open";
  const publicar=t.status==="draft"?`<form method="post" action="/criar/publicar" class="cr-inline">${hidden(session)}<input type="hidden" name="id" value="${Number(t.id)}"><button class="cr-btn is-big" type="submit">Publicar e abrir inscrições</button></form>
    <p class="cr-help">Enquanto for rascunho, ninguém vê o campeonato.</p>`
    :`<p class="cr-ok">${ico("check",16)} ${aberto?"Inscrições abertas":h(t.status)}. <a href="/torneio/${Number(t.id)}">Ver a página do campeonato</a></p>
    <a class="cr-btn is-big" href="/criar">← Voltar ao painel</a>`;
  const api=t.resultado==="api"?`<section class="cr-card-box"><h2 class="cr-h2">Resultados automáticos (API)</h2>
    ${token?`<p class="cr-warn">Este é o seu token. <b>Ele aparece só agora</b>: copie e guarde. Se perder, gere outro (o antigo para de valer).</p>
      <label class="cr-label">Token</label><div class="cr-copyrow"><input class="cr-input" readonly value="${h(token)}" data-token><button type="button" class="cr-btn is-ghost" data-copy="[data-token]">${ico("copy",16)} Copiar</button></div>`
      :`<p class="cr-help">O token foi mostrado uma vez, na criação. Se perdeu, gere outro: o antigo para de valer.</p>
        <form method="post" action="/criar/chave" class="cr-inline">${hidden(session)}<input type="hidden" name="id" value="${Number(t.id)}"><button class="cr-btn is-ghost" type="submit">Gerar novo token</button></form>`}
    <label class="cr-label">Prompt pronto (cole na IA ou envie para quem faz o jogo)</label>
    <textarea class="cr-code" readonly rows="14" data-prompt>${h(promptApi({base:baseUrl(),id:t.id,token,jogo:(games.findGame(t.game_id)||{}).name||"o meu jogo",nome:t.title}))}</textarea>
    <button type="button" class="cr-btn is-ghost" data-copy="[data-prompt]">${ico("copy",16)} Copiar prompt</button>
    <p class="cr-help">Envios recebidos pela API: <b>${eventos.length}</b>${eventos.filter(e=>e.status==="published").length?" ("+eventos.filter(e=>e.status==="published").length+" publicados)":""}.</p></section>`:"";
  const ac=t.anticheat?`<section class="cr-card-box"><h2 class="cr-h2">Anti-cheat ligado</h2><p class="cr-help">Abra o painel <b>Hidra Controle</b> (aba no launcher BLACK HOLE) para gerar o código de cada jogador e acompanhar ao vivo.</p><a class="cr-btn" href="/hidra/controle">Abrir o Hidra Controle</a></section>`:"";
  // Prévia antes de publicar (dono, 17 Dez 2026): topo igual ao da página do campeonato (troféu dourado da HIDRA).
  const MESES=["Jan","Fev","Mar","Abr","Mai","Jun","Jul","Ago","Set","Out","Nov","Dez"];
  const curto=s=>{const m=/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(String(s||""));return m?{dia:Number(m[3])+" "+MESES[Number(m[2])-1],hora:m[4]+":"+m[5]}:null;};
  const dd=dias.map(curto).filter(Boolean);
  const jogo=(games.findGame(t.game_id)||{}).name||"";
  const modo=C.MODOS.find(m=>m.mode===t.mode&&m.size===Number(t.players_per_team))||C.MODOS.find(m=>m.mode===t.mode)||{nome:"",unidade:"vagas"};
  const fmt=[...C.FORMATOS_BR,...C.FORMATOS_FPS].find(f=>f.id===t.formato)||{nome:"",resumo:""};
  const rascunho=t.status==="draft";
  const chip=x=>`<span class="cr-pub-chip">${h(x)}</span>`;
  const chips=[dd[0]?dd[0].dia:"",Number(t.capacity)+" "+modo.unidade,modo.nome,fmt.nome].filter(Boolean).map(chip).join("");
  const premios=[["1º lugar","gold","1",t.prize_first],["2º lugar","silver","2",t.prize_second],["3º lugar","bronze","3",t.prize_third],["MVP","mvp","★",t.prize_mvp]]
    .map(([l,k,s,v])=>`<li class="cr-pub-prize cr-prize is-${k}"><span class="cr-medal">${s}</span><b>${l}</b><em>${h(v||"A definir")}</em></li>`).join("");
  const crono=dd.length?dd.map((d,i)=>`<li><span class="cr-pub-n">${String(i+1).padStart(2,"0")}</span><div><b>${i===0?"Início":"Dia "+(i+1)}</b><small>${h(d.dia)} · ${h(d.hora)}</small></div></li>`).join("")
    :`<li><div><b>A definir</b></div></li>`;
  const regras=[
    ["Inscrição",Number(t.fee_cents)>0?money(t.fee_cents):"Grátis"],
    ["Formato",fmt.nome||"—"],
    ["Resultados",t.resultado==="api"?"Automático (API)":"Manual"],
    ["Anti-cheat",t.anticheat?"HIDRA Security ligado":"Sem anti-cheat"],
    ["Começa sozinho",Number(t.auto_inicio)?"Sim, na hora marcada":"Não"],
  ].map(([k,v])=>`<li><span>${h(k)}</span><b>${h(v)}</b></li>`).join("");
  const acao=rascunho?`<form method="post" action="/criar/publicar">${hidden(session)}<input type="hidden" name="id" value="${Number(t.id)}">
      <button class="cr-btn cr-pub-go" type="submit">Publicar e abrir inscrições</button></form>
      <p class="cr-help">Enquanto for rascunho, só você vê esta prévia. Depois de publicar, as inscrições abrem na hora.</p>`
    :`<p class="cr-ok">${ico("check",16)} ${aberto?"Inscrições abertas":h(t.status)}</p>
      <a class="cr-btn cr-pub-go" href="/torneio/${Number(t.id)}">Ver a página do campeonato</a>`;
  const body=`<div class="cr cr-pub">
    <section class="cr-pub-hero">
      <img class="cr-pub-art" src="${h(assetUrl("images/campeonato-banner.webp"))}" alt="" width="2048" height="875" fetchpriority="high">
      <div class="cr-pub-shade"></div>
      <div class="cr-pub-copy">
        <a class="cr-pub-back" href="/criar">Voltar ao painel</a>
        <p class="cr-pub-kick">${h(jogo.toUpperCase())}<i></i>${rascunho?"PRÉVIA · RASCUNHO":"INSCRIÇÕES ABERTAS"}</p>
        <h1>${h(t.title)}</h1>
        <p class="cr-pub-lead">${rascunho?"É assim que os jogadores vão ver o seu campeonato.":"Seu campeonato está no ar. Acompanhe as inscrições."}</p>
        <div class="cr-pub-chips">${chips}</div>
      </div>
      <div class="cr-pub-line"><span></span></div>
    </section>
    <div class="cr-pub-body">
      ${erro?`<p class="cr-flash is-bad" role="alert">${h(erro)}</p>`:ok?`<p class="cr-flash" role="status">${h(ok)}</p>`:""}
      <div class="cr-pub-grid">
        <div class="cr-pub-main">
          <section class="cr-pub-card"><h2 class="cr-h2">Premiação</h2><ul class="cr-pub-prizes">${premios}</ul></section>
          <div class="cr-pub-two">
            <section class="cr-pub-card"><h2 class="cr-h2">Cronograma</h2><ol class="cr-pub-days">${crono}</ol></section>
            <section class="cr-pub-card"><h2 class="cr-h2">Como vai ser</h2><ul class="cr-pub-rules">${regras}</ul>${fmt.resumo?`<p class="cr-help">${h(fmt.resumo)}</p>`:""}</section>
          </div>
          ${ac}${api}
        </div>
        <aside class="cr-pub-side">
          <div class="cr-pub-card is-cta">
            <span class="cr-k">${rascunho?"PRONTO PARA PUBLICAR?":"PUBLICADO"}</span>
            <b class="cr-pub-big">${h(t.title)}</b>
            <small class="cr-help">${h(jogo)} · ${Number(t.capacity)} ${h(modo.unidade)}${dd[0]?" · "+h(dd[0].dia):""}</small>
            ${acao}
            <a class="cr-btn is-ghost" href="/criar">Voltar ao painel</a>
          </div>
        </aside>
      </div>
    </div>
  </div>`;  return c.page({title:t.title,bare:true,motion:false,styles:["criar.css"],scripts:["ui/criar.js"],body});
}

module.exports={criarPage,meuPage,promptApi};
