"use strict";
/*
 * Telas da sala do time (dono, 2026-12-01), no visual da "Sala do time" escolhida no quadro:
 *   /sala/nova/:torneio  Passo 1: cartas "Criar sala", "Time salvo" e "Tenho código".
 *   /sala/:id            Passos 2 a 6: a sala (vagas, painel de convite, prêmio, pagamento).
 *   /torneio/:id/chave   Passo 7: chave espelhada (mata-mata) ou pontos por queda.
 * O conteúdo da sala é montado por web/ui/sala.js a partir de /api/salas/:id.
 */
const c=require("./index");
const store=require("../../src/store");
const games=require("../../src/games");
const squads=require("../../src/squads");
const brackets=require("../../src/brackets");
const social=require("../../src/social");
const {html:h,fmtDay,fmtDayTime}=require("../../src/security");
const {assetUrl}=require("../../src/static-assets");

const payOn=()=>{const {config}=require("../../src/config");return config.paymentsEnabled||config.simulatedPayments;};
const money=cents=>(Number(cents||0)/100).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
const GAME_ART=id=>`images/jogo-${id}.webp`;
// Cada card da entrada tem a sua foto por jogo (dono, 2026-12-01); jogo sem foto usa a arte do jogo.
const ENTRY_ART=new Set(["free-fire","valorant","fortnite","fate-trigger","superhero"]);
const entryArt=(gameId,kind)=>ENTRY_ART.has(gameId)?`images/entrada-${gameId}-${kind}.webp`:GAME_ART(gameId);
function cupLine(t){
  const n=Math.max(1,Number(t.players_per_team)||1);
  const parts=[fmtDay(t.starts_at),n>1?`Time de ${n} + 1 reserva`:"Solo",Number(t.fee_cents)>0?money(t.fee_cents)+" por time":"Inscrição grátis"];
  if(t.prize_first&&t.prize_first!=="A definir")parts.push("1º lugar "+t.prize_first);
  return parts.filter(Boolean).join(" · ");
}
const formatTag=t=>`<span class="bh-sala-tag" data-format="${h(t.format||"quedas")}"><i aria-hidden="true"></i>${t.format==="mata-mata"?"Mata-mata":"Por quedas"}</span>`;
function avatarHtml(p,cls="bh-sala-av"){
  return `<span class="${cls}">${p.avatar?`<img src="${h(p.avatar)}" alt="" referrerpolicy="no-referrer">`:h((p.name||"?").charAt(0))}</span>`;
}

/** Passo 1: como você vai entrar (cartas grandes). */
function newRoomPage(session,t){
  const game=games.findGame(t.game_id);
  const saved=squads.savedTeam(session.userId,t.game_id);
  const doGuilda=squads.guildTeamsFor(session.userId,t.game_id);
  const art=game?assetUrl(GAME_ART(game.id)):"";
  const card=(kind,icon,title,text,inner,on=false)=>`<form class="bh-sn-card${on?" is-on":""}${game&&ENTRY_ART.has(game.id)?" has-photo":""}" data-kind="${kind}" data-sn-form="${kind}">
    ${game?`<img class="bh-sn-art" src="${h(assetUrl(entryArt(game.id,kind==="guilda"?"salvo":kind)))}" alt="" aria-hidden="true">`:""}
    <span class="bh-sn-icon" aria-hidden="true">${icon}</span>
    <strong class="bh-sn-title">${h(title)}</strong>
    <span class="bh-sn-text">${h(text)}</span>
    ${inner}
  </form>`;
  const savedInner=saved?`<span class="bh-sn-team">${saved.members.slice(0,5).map(p=>avatarHtml(p,"bh-sn-mini")).join("")}<b>${h(saved.name)}</b></span>
      <button class="bh-btn" type="submit" data-variant="ghost">Chamar este time</button>`
    :`<span class="bh-sn-muted">Quando você montar um time, ele fica salvo aqui para a próxima copa.</span>`;
  const body=`<section class="bh-sn" data-tournament="${Number(t.id)}">
    <div class="bh-wrap">
      <nav class="bh-ga-crumb" aria-label="Você está em"><a href="/campeonatos">Campeonatos</a> <span aria-hidden="true">/</span> <a href="/jogo/${h(t.game_id)}">${h(game?game.name:"Jogo")}</a> <span aria-hidden="true">/</span> Inscrição</nav>
      <header class="bh-sn-head">${formatTag(t)}<h1>Como você vai entrar?</h1><p>${h(t.title)} · ${h(cupLine(t))}</p><p><a href="/torneio/${Number(t.id)}/chave">Ver a chave</a></p></header>
      <div class="bh-sn-grid">
        ${card("criar","+","Criar um time","Você é o capitão. Dá o nome e chama o time.",`<label class="bh-visually-hidden" for="sn-nome">Nome do time</label>
          <input class="bh-sn-input" id="sn-nome" name="nome" maxlength="32" placeholder="Nome do time" autocomplete="off">
          <button class="bh-btn" type="submit">Criar time</button>`,true)}
        ${card("guilda","⛨","Usar um time da minha guilda",doGuilda.length?"Escolha o time, mesmo incompleto. Os jogadores dele recebem o convite e quem faltar você chama na sala.":"Você ainda não tem time em nenhuma guilda.",
          doGuilda.length?`<label class="bh-visually-hidden" for="sn-guilda">Time da guilda</label>
          <select class="bh-sn-input bh-sn-select" id="sn-guilda" name="time_guilda">${doGuilda.map(x=>`<option value="${x.id}">${h(x.name)} · ${h(x.guild)}${x.sameGame?"":" · "+h(x.gameName||x.game)} (${x.count} ${x.count===1?"jogador":"jogadores"})</option>`).join("")}</select>
          <button class="bh-btn" type="submit" data-variant="ghost">Usar este time</button>`
          :`<a class="bh-btn" data-variant="ghost" href="/minhas-guildas">Montar time na guilda</a>`)}
        ${card("codigo","#","Tenho código","Seu capitão já abriu a sala? Cole o código.",`<label class="bh-visually-hidden" for="sn-codigo">Código da sala</label>
          <span class="bh-sn-code"><input class="bh-sn-input" id="sn-codigo" name="codigo" maxlength="11" placeholder="BH-7K2Q9XMA" autocomplete="off" spellcheck="false"><button class="bh-btn" type="submit" data-variant="gold">Entrar</button></span>`)}
      </div>
      ${Number(t.fee_cents)>0&&!payOn()?`<div class="bh-sn-warn" role="note">As inscrições pagas pelo site ainda não foram liberadas. Você já pode montar a sala e chamar o squad; o pagamento abre quando for liberado. Nenhuma cobrança é feita agora.</div>`:""}
      <div class="bh-sn-error" role="alert" hidden></div>
    </div></section>`;
  return c.page({title:"Inscrição · "+t.title,body,styles:["game.css","sala.css"],scripts:["ui/sala-nova.js"],motion:false});
}

/*
 * Sala do time no jeito do lobby (dono, 21 Dez 2026: "quero tudo" dos layouts 1 a 10 do quadro): tela cheia com o
 * fundo do jogo borrado, perfil e Voltar no canto esquerdo, código da equipe e carteira à direita, os cartões com você
 * no meio e embaixo Prêmio · botão grande · Inscrição. O conteúdo continua vindo de web/ui/sala.js (atualiza sozinho).
 */
function timePage(session,v,t,game){
  const me=String(session.userId);
  const eu={id:me,name:session.name||session.username||"Você",avatar:session.avatar||""};
  try{Object.assign(eu,social.person(me,t.game_id)||{});eu.id=me;}catch{}
  let nv=null;try{nv=require("../../src/missions").nivelAtual(me);}catch{}
  let saldo=0;try{saldo=Number(require("../../src/referrals").balance(me).available)||0;}catch{}
  const code=String(v.room.code||"");
  const masked=code?code.replace(/^(\w+-).*/,"$1")+"•".repeat(6):"";
  const chips=[`<em class="is-y">${h(t.title)}</em>`,game?`<em>${h(game.name)}</em>`:"",`<em>${t.format==="mata-mata"?"Mata-mata":"Por quedas"}</em>`,
    `<em>${h(fmtDayTime(t.starts_at))}</em>`,t.prize_first&&t.prize_first!=="A definir"?`<em>1º lugar ${h(t.prize_first)}</em>`:""].join("");
  const perfil=`<button type="button" class="bh-tl-me" data-tl-copy="${h(me)}" title="Copiar meu ID: ${h(me)}" aria-label="Copiar meu ID">
    ${eu.avatar?`<img src="${h(eu.avatar)}" alt="" referrerpolicy="no-referrer">`:`<span class="bh-tl-me-av" aria-hidden="true">${h(String(eu.name||"?").slice(0,1).toUpperCase())}</span>`}
    <span class="bh-tl-me-t"><b>${h(eu.name||"Você")}</b><small data-tl-copy-label>${nv?`Nível ${Number(nv)} · `:""}copiar ID</small></span></button>`;
  const eye=`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5C6.5 5 2.7 9.2 1.5 12c1.2 2.8 5 7 10.5 7s9.3-4.2 10.5-7C21.3 9.2 17.5 5 12 5Zm0 11.5a4.5 4.5 0 1 1 0-9 4.5 4.5 0 0 1 0 9Zm0-2.2a2.3 2.3 0 1 0 0-4.6 2.3 2.3 0 0 0 0 4.6Z"/></svg>`;
  const codigo=code?`<span class="bh-tl-code"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm-8 0a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm0 2c-2.7 0-8 1.3-8 4v3h10v-3c0-1.1.4-2.1 1.2-3-.9-.6-2-1-3.2-1Zm8 0c-2.7 0-8 1.3-8 4v3h16v-3c0-2.7-5.3-4-8-4Z"/></svg>
      <span class="bh-tl-code-l">Código da equipe</span><b data-sala-code-text data-masked="${h(masked)}">${h(masked)}</b>
      <button type="button" class="bh-tl-eye" data-sala-eye aria-pressed="false" aria-label="Mostrar o código" title="Mostrar o código">${eye}</button>
      <button type="button" class="bh-sala-code" data-sala-copy="${h(code)}" aria-label="Copiar o código" title="Copiar o código (funciona mesmo oculto)">⧉</button></span>`:"";
  const carteira=`<span class="bh-tl-wallet">Carteira <b data-tl-saldo="${h(money(saldo))}">${h(money(saldo))}</b>
    <button type="button" class="bh-tl-eye" data-tl-saldo-eye aria-pressed="false" aria-label="Esconder saldo">${eye}</button></span>`;
  const top=`<header class="bh-tl-top">
      <div class="bh-tl-left">${perfil}<a class="bh-tl-back" href="/jogo/${h(t.game_id)}/campeonatos">‹ Voltar <b>// Campeonatos</b></a></div>
      <div class="bh-tl-head"><h1>Time <i aria-hidden="true">·</i> <span data-sala-name>${h(v.room.name)}</span>${v.me.captain&&v.room.status==="open"?`<button class="bh-tl-rename" type="button" data-sala-rename aria-label="Mudar o nome do time" title="Mudar o nome do time">✎</button>`:""}</h1>
        <p class="bh-tl-chips">${chips}</p></div>
      <div class="bh-tl-right">${codigo}${carteira}</div>
    </header>`;
  const body=`${game?`<img class="bh-tl-bg" src="${h(assetUrl(GAME_ART(game.id)))}" alt="" aria-hidden="true">`:""}<div class="bh-tl-vig" aria-hidden="true"></div><div class="bh-sala is-tl" data-room="${Number(v.room.id)}" data-game="${h(t.game_id)}" data-chat-game="${h(t.game_id)}" data-chat-name="${h(game?game.name:"este jogo")}" data-captain="${v.me.captain?"1":"0"}">
    ${top}
    <div class="bh-sala-main">
      <div class="bh-sala-over" data-sala-over><div class="bh-sala-over-card" role="dialog" aria-label="Sala do jogo">
        <p class="bh-sala-over-head"><span class="bh-sala-over-pill">● A partida começou</span><b>Entre na sala do jogo</b></p>
        <div class="bh-sala-banner" data-sala-banner></div>
        <section class="bh-sala-game" data-sala-lobby hidden aria-live="polite"></section>
        <div class="bh-tl-over-foot"><a class="bh-tl-over-chave" href="/torneio/${Number(t.id)}/chave">Ver a chave</a>
          <button class="bh-sala-over-hide" type="button" data-sala-over-hide hidden>Fechar · ver o time</button></div>
      </div></div>
      <div class="bh-tl-stage"><div class="bh-tl-cards" data-sala-slots></div></div>
      <div class="bh-tl-bar"><div class="bh-tl-slot is-l" data-sala-pbox></div><div class="bh-tl-cta" data-sala-cta></div><div class="bh-tl-slot is-r" data-sala-ibox></div></div>
    </div>
    <div class="bh-tl-foot"><button class="bh-tl-chat" type="button" data-tl-chat aria-label="Abrir o chat do time"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-5 4v-4H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z"/></svg><span>Chat do time</span><i data-tl-unread hidden></i></button>
      <div class="bh-sala-foot" data-sala-foot></div></div>
    <aside class="bh-sala-side" data-sala-side hidden></aside>
    <div class="bh-sala-modal" data-sala-modal hidden></div>
  </div>`;
  return c.page({title:"Sala · "+v.room.name,body,styles:["sala.css","sala-estilos.css","sala-time.css"],scripts:["ui/sala.js"],motion:false,bare:true});
}

/** Passos 2 a 6: esqueleto da sala; o conteúdo vem do script (atualiza sozinho). */
function roomPage(session,roomId,{lobby=false}={}){
  const v=squads.view(session.userId,roomId,session);
  const t=store.tournament(v.tournament.id);
  const game=games.findGame(t.game_id);
  if(!lobby)return timePage(session,v,t,game);
  // Sala no modelo "Equilibrado" do quadro (dono, 2026-12-03): foto do time no fundo da página inteira,
  // nome e código no topo, vagas altas, faixa Prêmio · Inscrição · O que aconteceu e o botão no pé;
  // chamar jogadores fixo à direita. O código vem oculto (olhinho mostra; copiar funciona oculto).
  const code=String(v.room.code||"");
  const masked=code?code.replace(/^(\w+-).*/,"$1")+"•".repeat(Math.max(4,code.length-3)):"";
  const fundo=lobby&&game?`<img class="bh-lob-bg" src="${h(assetUrl(GAME_ART(game.id)))}" alt="" aria-hidden="true">`:"";
  const body=`${fundo}<div class="bh-sala is-sd${lobby?" is-lobby":""}" data-room="${Number(v.room.id)}" data-game="${h(t.game_id)}" data-chat-game="${h(t.game_id)}" data-chat-name="${h(game?game.name:"este jogo")}" data-captain="${v.me.captain?"1":"0"}">
    <section class="bh-sala-top">
      <div class="bh-sala-top-copy"><span class="bh-sala-hero-line">${formatTag(t)}<span>${h(t.title)} · ${h(cupLine(t))}</span></span>
        <h1>Time <span class="bh-sala-h1-sep" aria-hidden="true">·</span> <span data-sala-name>${h(v.room.name)}</span>${v.me.captain&&v.room.status==="open"?` <button class="bh-sala-rename" type="button" data-sala-rename aria-label="Mudar o nome do time" title="Mudar o nome do time">✎</button>`:""}</h1></div>
      <div class="bh-sala-top-actions">
        <button class="bh-btn" type="button" data-sala-over-open hidden>🎮 Sala do jogo</button>
        <button class="bh-btn" type="button" data-variant="ghost" data-sala-prize hidden>🏆 Configurar premiação</button>
        <span class="bh-sala-codebox" title="Código da sala"><b data-sala-code-text data-masked="${h(masked)}">${h(masked)}</b>
          <button type="button" data-sala-eye aria-pressed="false" aria-label="Mostrar o código" title="Mostrar o código">👁</button>
          <button type="button" class="bh-sala-code" data-sala-copy="${h(code)}" aria-label="Copiar o código" title="Copiar o código (funciona mesmo oculto)">⧉</button></span>
      </div>
    </section>
    <div class="bh-sala-main">
      <div class="bh-sala-over" data-sala-over><div class="bh-sala-over-card" role="dialog" aria-label="Sala do jogo">
        <p class="bh-sala-over-head"><span class="bh-sala-over-pill">● A partida começou</span><b>Entre na sala do jogo</b></p>
        <div class="bh-sala-banner" data-sala-banner></div>
        <section class="bh-sala-game" data-sala-lobby hidden aria-live="polite"></section>
        <button class="bh-btn bh-sala-over-hide" type="button" data-variant="ghost" data-sala-over-hide hidden>Fechar · ver o time</button>
      </div></div>
      <div class="bh-sala-slots" data-sala-slots></div>
      <div class="bh-sala-boxes" data-sala-boxes></div>
      <div class="bh-sala-bottom"><div class="bh-sala-cta" data-sala-cta></div><div class="bh-sala-foot" data-sala-foot></div></div>
    </div>
    <aside class="bh-sala-side" data-sala-side hidden></aside>
    <div class="bh-sala-modal" data-sala-modal hidden></div>
  </div>`;
  return c.page({title:"Sala · "+v.room.name,body,styles:lobby?["sala.css","sala-estilos.css","sala-lobby.css"]:["sala.css","sala-estilos.css"],scripts:["ui/sala.js"],motion:false});
}
/** Launcher sem campeonato ativo (o troféu some sozinho; isto só aparece se a pessoa chegar aqui de outro jeito). */
function semSalaPage(session){
  const body=`<section class="bh-lob-vazio"><h1>Nenhum campeonato ativo</h1><p>Quando você se inscrever num campeonato, a sala de espera do seu time aparece aqui.</p>
    <a class="bh-btn" href="/campeonatos">Ver campeonatos</a></section>`;
  return c.page({title:"Sala de espera",body,styles:["sala.css","sala-lobby.css"],motion:false});
}

/*
 * Sala de espera do organizador (dono, 18 Dez 2026): o campeonato publicado fica aberto para todos se inscreverem
 * com o time; aqui o organizador vê quem já confirmou, quem está montando o time e as vagas livres, e copia o link.
 */
function salaOrgPage(session,t,link){
  const game=games.findGame(t.game_id);
  const cap=Math.max(1,Number(t.capacity)||1),size=Math.max(1,Number(t.players_per_team)||1);
  const regs=store.registrations(t.id).filter(r=>r.status==="confirmed"||r.status==="pending");
  const regIds=new Set(regs.map(r=>String(r.captain_discord_id)));
  const montando=store.all(`SELECT r.id,r.name,r.captain_id,(SELECT COUNT(*) FROM squad_members m WHERE m.room_id=r.id) n
    FROM squad_rooms r WHERE r.tournament_id=? AND r.status='open' ORDER BY r.id`,t.id).filter(r=>!regIds.has(String(r.captain_id)));
  const conf=regs.filter(r=>r.status==="confirmed").length;
  const vaga=(cls,nome,info,st)=>`<li class="bh-org-slot ${cls}"><b>${h(nome)}</b><small>${h(info)}</small><span>${h(st)}</span></li>`;
  const cards=[
    ...regs.map(r=>r.status==="confirmed"?vaga("is-ok",r.team_name,r.captain?"Capitão "+r.captain:"Time confirmado","Confirmado"):vaga("is-wait",r.team_name,r.captain?"Capitão "+r.captain:"Time inscrito","Aguardando pagamento")),
    ...montando.map(r=>vaga("is-build",r.name,`${Number(r.n)}/${size} jogadores`,"Montando o time")),
  ];
  const livres=Math.max(0,cap-cards.length);
  const lista=cards.slice(0,cap).join("")+Array.from({length:livres},(_,i)=>`<li class="bh-org-slot is-free"><b>Vaga ${cards.length+i+1}</b><small>Esperando um time</small><span>Livre</span></li>`).join("");
  const fundo=game?`<img class="bh-lob-bg" src="${h(assetUrl(GAME_ART(game.id)))}" alt="" aria-hidden="true">`:"";
  const body=`${fundo}<section class="bh-org">
    <header class="bh-org-top"><span class="bh-org-kick">Sala de espera · você organiza</span><h1>${h(t.title)}</h1><p>${h(cupLine(t))}</p></header>
    <div class="bh-org-stats">
      <span><b>${conf}/${cap}</b>times confirmados</span>
      <span><b>${regs.length-conf+montando.length}</b>montando ou pagando</span>
      <span><b>${h(fmtDayTime(t.starts_at))}</b>início</span>
    </div>
    <ul class="bh-org-slots${cap>8?" is-many":""}">${lista}</ul>
    <footer class="bh-org-foot">
      <div class="bh-org-link"><span>Aberto para todos. Mande o link para os times se inscreverem:</span>
        <span class="bh-org-copy"><input id="org-link" value="${h(link)}" readonly aria-label="Link do campeonato"><button class="bh-btn" type="button" data-org-copy="#org-link">Copiar link</button></span></div>
      <a class="bh-btn" data-variant="ghost" href="/torneio/${Number(t.id)}">Ver a página do campeonato</a>
    </footer>
    <p class="bh-org-help">Pontos, quedas e pagamentos ficam no PAINEL HIDRA CONTROLE, na aba do troféu com + (CRIAR). Esta tela se atualiza sozinha.</p>
  </section>`;
  return c.page({title:"Sala de espera · "+t.title,body,styles:["sala.css","sala-lobby.css"],scripts:["ui/sala-org.js"],motion:false});
}

/*
 * Passo 7: tela padrão de todo campeonato (dono, 12 Dez 2026): banner no topo, faixa de informações, linha divisória
 * e a barra deitada com PARTIDAS, CRONOGRAMA, PREMIAÇÃO, TIMES, MINHA SALA e VOLTAR PARA O JOGO. Histórico entrou
 * dentro de Partidas (era a mesma coisa). Vale para mata-mata e para pontos por queda (a Central das quedas vai
 * dentro de Partidas). As abas trocam sem recarregar (CSS :target); sem âncora, abre em Partidas.
 */
const PRIZE_ROWS=[["1º lugar","prize_first","1"],["2º lugar","prize_second","2"],["3º lugar","prize_third","3"],["MVP","prize_mvp","mvp"]];
const prizeOk=v=>v!=null&&String(v).trim()!==""&&String(v).trim()!=="A definir";
function bracketPage(session,t,{canWatch,demo=false,app=false}){
  const game=games.findGame(t.game_id);
  const mine=session?squads.activeRoomFor(session.userId,t.id):null;
  const myReg=mine&&mine.registration_id;
  const admin=Boolean(session&&session.isAdmin);
  const isMM=t.format==="mata-mata";
  const kind=require("../../src/formatos").kindOf(t),proKind=kind==="profissional";
  let proBracket=null;
  const bracket=isMM?brackets.build(t.id):null;
  const confirmed=store.registrations(t.id,true);
  let teamsN=isMM?bracket.teams:confirmed.length;
  const duel=m=>`<span>${h(m&&m.a?m.a.name:"A definir")}</span><b>VS</b><span>${h(m&&m.b?m.b.name:"A definir")}</span>`;
  const head=(n,kicker,title,text)=>`<div class="bh-live-section-head"><span>${n} / ${kicker}</span><h2>${title}</h2><p>${text}</p></div>`;

  // ---- PARTIDAS (próximas + chave + resultados) ----
  let partidas,eventStatus,rounds=[];
  if(isMM){
    const matches=bracket.rounds.flatMap(r=>r.matches.map(m=>({...m,roundName:r.name}))).filter(m=>m.a||m.b);
    const played=matches.filter(m=>m.a&&m.b&&m.winner&&!m.bye);
    const upcoming=matches.filter(m=>m.a&&m.b&&!m.winner);
    eventStatus=bracket.champion?"Concluído":played.length?"Em andamento":"Chave aberta";
    const matchCards=upcoming.length?upcoming.map((m,i)=>`<article class="bh-live-match"><div class="bh-live-match-top"><span>${h(m.roundName)} · Partida ${i+1}</span><em>Próxima</em></div><div class="bh-live-duel">${duel(m)}</div><p>Resultado aguardando confirmação da organização</p></article>`).join(""):
      played.length?`<p class="bh-live-empty">Todas as partidas da chave foram decididas.</p>`:
      `<p class="bh-live-empty">${bracket.teams===1?"Um time confirmado. Aguardando adversário para começar a partida.":"As partidas aparecerão quando os times forem confirmados."}</p>`;
    const history=played.length?played.slice().reverse().map(m=>{const winner=m.winner===m.a.reg?m.a:m.b;return `<article class="bh-live-result"><span class="bh-live-result-round">${h(m.roundName)}</span><div class="bh-live-duel">${duel(m)}</div><strong>Vencedor: ${h(winner.name)}</strong></article>`;}).join(""):
      `<p class="bh-live-empty">Nenhuma partida finalizada ainda. Os resultados aparecerão aqui assim que a organização os registrar.</p>`;
    void matchCards;void history;
    // A chave n\u00e3o \u00e9 mais operada aqui (dono, 12 Dez 2026): o acompanhamento fica na aba do campeonato.
    partidas="";void mirrored;
    rounds=bracket.rounds.map(r=>{const real=r.matches.filter(m=>m.a&&m.b&&!m.bye),done=real.filter(m=>m.winner).length;
      return {name:r.name,state:real.length&&done===real.length?"done":done?"live":"next",text:real.length?`${done} de ${real.length} ${real.length===1?"partida decidida":"partidas decididas"}`:"Aguardando times"};});
  }else{
    const total=Number(t.rounds)||3;
    const doneRounds=new Set(store.all("SELECT DISTINCT round_no FROM matches WHERE tournament_id=?",t.id).map(r=>Number(r.round_no)));
    // "Encerrado" só depois que o resultado oficial sai (rodada 19 Dez 2026: iniciado com quedas faltando dizia ENCERRADO).
    eventStatus=store.officialState(t.id).published?"Encerrado":t.status==="closed"||doneRounds.size?"Em andamento":"Inscrições";
    partidas="";
    rounds=[...Array(total)].map((_,i)=>({name:`Queda ${i+1}`,state:doneRounds.has(i+1)?"done":"next",text:doneRounds.has(i+1)?"Resultado registrado":"Ainda não jogada"}));
    // Modo Profissional (dono, 12 Dez 2026): depois das quedas, os 4 melhores jogam a chave final (1\u00ba x 4\u00ba, 2\u00ba x 3\u00ba).
    if(proKind&&!demo){
      const fin=require("../../src/formatos").finalists(t);
      if(fin.length){
        proBracket=brackets.build(t.id);
        partidas=`<section class="bh-ch bh-ch--pro" aria-label="Chave final"><h3 class="bh-ch-pro-title">Final: os 4 melhores das quedas</h3><p class="bh-ch-note">Semifinais 1\u00ba x 4\u00ba e 2\u00ba x 3\u00ba; quem vence faz a final.</p>${mirrored(t,proBracket,myReg,false)}</section>`;
        for(const r of proBracket.rounds){const real=r.matches.filter(m=>m.a&&m.b&&!m.bye),d=real.filter(m=>m.winner).length;
          rounds.push({name:r.name,state:real.length&&d===real.length?"done":d?"live":"next",text:real.length?`${d} de ${real.length} ${real.length===1?"partida decidida":"partidas decididas"}`:"Aguardando times"});}
        if(!proBracket.champion&&t.status==="closed")eventStatus="Final em andamento";
      }else rounds.push({name:"Final (top 4)",state:"next",text:"Os 4 melhores das quedas"});
    }
  }
  // ---- QUEDAS (Queda 1, 2, 3\u2026 + Resultado Total; clique na guilda mostra as kills de cada jogador) ----
  const data=demo?require("../../src/cup-demo").demoData(t):require("../../src/cup-center").build(t.id);
  const showQ=canWatch||demo;
  const quedas=showQ
    ?require("./cup-center").cupCenter(t.id,{myReg,me:session?session.userId:"",gameName:game?game.name:"",embed:true,data})+partidas
    :`<p class="bh-live-empty">As quedas e o hist\u00f3rico aparecem para os times inscritos e para a organiza\u00e7\u00e3o.</p>`+partidas;
  if(demo){teamsN=data.teams.length;eventStatus="Demonstra\u00e7\u00e3o";rounds=data.rounds.map(r=>({name:r.label,state:"done",text:"Resultado registrado"}));}

  // ---- PAINEL (dono, 18 Dez 2026): a soma total, no jeito da classificação geral das transmissões ----
  const painel=showQ
    ?require("./campeonato-painel").painel(t,data,{isMM:isMM&&!demo,bracket,myReg})
    :`<p class="bh-live-empty">O painel aparece para os times inscritos e para a organiza\u00e7\u00e3o.</p>`;
  // Mata-mata: a primeira aba é a chave (confrontos), não quedas.
  const chaveMM=isMM&&!demo?require("./campeonato-painel").chave(t,bracket,data,{myReg}):"";
  const estilo=isMM&&!demo?({relampago:"Copa Relâmpago",duelo:"Duelo 1x1",liga:"Liga sala contra sala"}[t.category]||"Mata-mata")
    :({eliminatoria:"Eliminação por queda",matchpoint:"Match Point",profissional:"Profissional"}[kind]||(t.category==="liga"?"Liga · pontos corridos":"Por quedas"));

  // ---- CRONOGRAMA ----
  const STATE={done:"Concluída",live:"Em andamento",next:"A jogar"};
  const cronograma=`<ol class="bh-live-plan">
    <li data-state="done"><span>Início</span><b>${h(fmtDayTime(t.starts_at))}</b><em>${h(eventStatus)}</em></li>
    ${rounds.map(r=>`<li data-state="${r.state}"><span>${h(r.name)}</span><b>${h(r.text)}</b><em>${STATE[r.state]}</em></li>`).join("")}
  </ol>`;

  // ---- PREMIAÇÃO ----
  const champ=proBracket?(proBracket.champion?`<p class="bh-live-champ">Campe\u00e3o desta edi\u00e7\u00e3o: <b>${h(proBracket.champion.name)}</b></p>`:`<p class="bh-live-champ">Trof\u00e9u em disputa na chave final.</p>`):isMM&&bracket.champion?`<p class="bh-live-champ">Campeão desta edição: <b>${h(bracket.champion.name)}</b></p>`:isMM?`<p class="bh-live-champ">Troféu em disputa. O campeão será revelado após a grande final.</p>`:"";
  const prize=key=>h(prizeOk(t[key])?t[key]:"A definir");
  const finished=demo||(isMM?Boolean(bracket.champion):proKind?Boolean(proBracket&&proBracket.champion)||Boolean(store.officialState(t.id).published):Boolean(store.officialState(t.id).published));
  let podiumTeams=data.teams.filter(tm=>!tm.forming);
  // Eliminat\u00f3ria BR e Profissional: o p\u00f3dio segue a classifica\u00e7\u00e3o do formato, n\u00e3o a soma de pontos.
  if(kind&&!demo){const order=new Map(store.standings(t.id).map((r,i)=>[r.registration_id,i]));podiumTeams=podiumTeams.slice().sort((a,b)=>(order.get(a.id)??1e9)-(order.get(b.id)??1e9));}
  // Mata-mata: o p\u00f3dio sai da chave (campe\u00e3o e quem perdeu a final), n\u00e3o dos pontos.
  const finalM=isMM&&bracket.rounds.length?bracket.rounds[bracket.rounds.length-1].matches[0]:null;
  const mmPodium=isMM&&!demo?[bracket.champion,finalM&&finalM.winner&&finalM.a&&finalM.b?(finalM.winner===finalM.a.reg?finalM.b:finalM.a):null].filter(Boolean).map(x=>({name:x.name})):null;
  const who=i=>{const p=(mmPodium||podiumTeams)[i];return finished&&p?`<small class="bh-pod-who">${h(p.name)}</small>`:`<small class="bh-pod-who is-open">Em disputa</small>`;};
  const step=(pos,key,i)=>`<div class="bh-pod" data-p="${pos}"><div class="bh-pod-card"><span class="bh-pod-rank">${pos}\u00ba</span><span class="bh-pod-label">${pos}\u00ba lugar</span><b class="bh-pod-prize">${prize(key)}</b>${who(i)}</div><div class="bh-pod-base"><span>${pos}</span></div></div>`;
  const mvpWho=data.summary.topKiller&&showQ&&(finished||demo)?`<small class="bh-pod-who">${h(data.summary.topKiller.name)} \u00b7 ${h(data.summary.topKiller.team||"")} \u00b7 ${Number(data.summary.topKiller.kills)||0} kills</small>`:`<small class="bh-pod-who is-open">Quem mais matar no campeonato</small>`;
  const premiacao=`<div class="bh-podium">
    <div class="bh-podium-glow" aria-hidden="true"></div>
    <img class="bh-podium-trophy" src="${h(assetUrl("images/campeonato-trofeu.webp"))}" alt="" width="640" height="700" loading="lazy">
    <div class="bh-podium-steps">${step(2,"prize_second",1)}${step(1,"prize_first",0)}${step(3,"prize_third",2)}</div>
    <div class="bh-mvp"><span class="bh-mvp-tag">MVP</span><div><span class="bh-pod-label">Destaque do campeonato</span><b class="bh-pod-prize">${prize("prize_mvp")}</b>${mvpWho}</div></div>
    ${champ}
  </div>`;

  // ---- TIMES ----
  const tPlayers=tm=>tm.players.length?tm.players.map(p=>`<li><span>${h(String(p.name||"?").slice(0,1).toUpperCase())}</span><b>${h(p.name)}</b>${showQ&&p.played?`<em>${Number(p.kills)||0} kills</em>`:""}</li>`).join(""):`<li class="is-empty">Elenco a confirmar</li>`;
  const teamCards=podiumTeams.map((tm,i)=>{const g=tm.guild||{},logo=g.logo_url?`<img src="${h(g.logo_url)}" alt="" loading="lazy" data-bh-img-fallback>`:`<span>${h(String(g.tag||tm.name||"?").slice(0,3).toUpperCase())}</span>`;
    return `<article class="bh-tm${tm.id===myReg?" is-me":""}"><header><div class="bh-tm-logo">${logo}</div><div class="bh-tm-name"><b>${h(tm.name)}</b><small>${g.tag?"["+h(g.tag)+"] \u00b7 ":""}${tm.players.length} ${tm.players.length===1?"jogador":"jogadores"}</small></div>${tm.id===myReg?'<em class="bh-tm-you">Seu time</em>':""}${showQ?`<div class="bh-tm-pts"><b>${Number(tm.points)||0}</b><small>pts</small></div>`:""}</header><ul>${tPlayers(tm)}</ul></article>`;}).join("");
  const times=podiumTeams.length?`<div class="bh-tms">${teamCards}</div>`:false?`<ul class="bh-live-teams">${confirmed.map(r=>`<li${r.id===myReg?' class="is-me"':""}><span class="bh-live-team-logo">${h(String(r.team_name||"?").slice(0,2).toUpperCase())}</span><div><b>${h(r.team_name)}</b><small>${r.players.length?h(r.players.map(p=>p.game_name).filter(Boolean).join(" · ")):"Elenco a confirmar"}</small></div></li>`).join("")}</ul>`
    :`<p class="bh-live-empty">Nenhum time confirmado ainda.</p>`;

  // ---- TOPO ----
  // Banner padr\u00e3o de todo campeonato: trof\u00e9u dourado da HIDRA (dono, 12 Dez 2026; 2048 px, WebP 90).
  const art=assetUrl("images/campeonato-banner.webp");
  const hero=`<div class="bh-live-hero">${art?`<img class="bh-live-art" src="${h(art)}" alt="" width="2048" height="875" fetchpriority="high" decoding="async">`:""}<div class="bh-live-hero-shade"></div><div class="bh-live-hero-copy"><span class="bh-live-eyebrow">${h(game?game.name:"Campeonato")} <i></i> ${h(eventStatus)}</span><h1>${h(t.title)}</h1><p>Acompanhe a chave, as partidas e a disputa pelo troféu.</p><div class="bh-live-meta"><span>${h(fmtDay(t.starts_at))}</span><span>${teamsN} ${teamsN===1?"time confirmado":"times confirmados"}</span><span>${isMM?"Mata-mata":"Por quedas"}</span></div></div></div>`;
  const tabs=`<nav class="bh-live-nav" aria-label="Seções do campeonato">
    <a href="#quedas">${chaveMM?"Chave":"Quedas"}</a><a href="#painel">Painel</a><a href="#cronograma">Cronograma</a><a href="#premiacao">Premiação</a><a href="#times">Times</a><a href="#regras">Regras</a>
    ${app
      // No launcher (dono, 18 Dez 2026): "Minha sala" volta para a sala de espera do app e não existe "Voltar para o
      // jogo" (a aba do troféu não abre o resto do site, o botão não fazia nada).
      ?(mine?`<a class="is-room" href="/launcher/sala?ver=sala">Minha sala</a>`:"")
      :`${mine?`<a class="is-room" href="/sala/${Number(mine.id)}">Minha sala</a>`:""}
    ${game?`<a class="is-back" href="/jogo/${h(game.id)}/campeonatos">Voltar para ${h(game.name)}</a>`:`<a class="is-back" href="/torneio/${Number(t.id)}">Página do campeonato</a>`}`}
  </nav>`;
  const sections=`<div class="bh-live-sections">
    <section class="bh-live-section" id="quedas">${chaveMM
      ?head("01","CONFRONTOS","Chave","Quem vence o confronto avança. A final decide o campeão.")+chaveMM
      :head("01","CLASSIFICA\u00c7\u00c3O","Quedas","Resultado de cada queda e o resultado total, com as kills de cada jogador.")+(demo?'<p class="bh-live-demo">Demonstra\u00e7\u00e3o com guildas fict\u00edcias. Nada disso est\u00e1 salvo.</p>':"")+quedas}</section>
    <section class="bh-live-section is-painel" id="painel"><h2 class="bh-sr">Painel · ${h(estilo)}</h2>${painel}</section>
    <section class="bh-live-section" id="cronograma">${head("03","AGENDA","Cronograma","Quando começa e em que fase o campeonato está.")}${cronograma}</section>
    <section class="bh-live-section" id="premiacao">${head("04","CONQUISTA","Premiação","O que cada colocação leva para casa.")}${premiacao}</section>
    <section class="bh-live-section" id="times">${head("05","ELENCOS","Times",`${podiumTeams.length||teamsN} ${(podiumTeams.length||teamsN)===1?"time confirmado":"times confirmados"} neste campeonato.`)}${times}</section>
    <section class="bh-live-section" id="regras">${head("06","REGULAMENTO","Regras","Como funciona a pontua\u00e7\u00e3o e o que vale neste campeonato.")}${require("./campeonato-regras").regras(t,{isMM:isMM&&!demo})}</section>
  </div>`;
  // Abertura (dono, 12 Dez 2026, na pegada da entrada do sipi): o trof\u00e9u surge num anel dourado com brilho,
  // o nome do campeonato ao lado e "Abrindo a chave"; some sozinha em ~2,4 s (clique pula).
  const intro=`<div class="bh-intro" data-bh-intro aria-hidden="true"><div class="bh-intro-in">
    <div class="bh-intro-ring"><span class="bh-intro-halo"></span><img src="${h(assetUrl("images/campeonato-trofeu.webp"))}" alt="" width="640" height="700" fetchpriority="high"><i class="bh-intro-shine"></i></div>
    <div class="bh-intro-copy"><span class="bh-intro-kicker">BLACK HOLE \u00b7 ${h(game?game.name:"Campeonato")}</span><strong>${h(t.title)}</strong><em>${h(fmtDay(t.starts_at))} \u00b7 ${h(estilo)}</em><span class="bh-intro-load"><b></b></span><small>Abrindo a chave</small></div>
  </div></div>`;
  const body=`${intro}<section class="bh-ch bh-ch--live${app?" is-app":""}" data-tournament="${Number(t.id)}"><div class="bh-live">${hero}<div class="bh-live-shell"><hr class="bh-live-divider">${tabs}${sections}</div></div></section>`;
  const styles=["sala.css","chave-live.css","cup-center.css","campeonato-painel.css"].concat(app?["chave-app.css"]:[]);
  const scripts=["ui/campeonato-abas.js"].concat(showQ?["ui/cup-center.js"]:[]);
  return c.page({title:"Campeonato · "+t.title,body,styles,scripts,motion:false});
}
function teamRow(team,match,myReg,admin){
  if(!team)return `<div class="bh-ch-team is-empty"><span class="bh-ch-logo"></span><b>${match&&match.bye?"—":"A definir"}</b></div>`;
  const won=match&&match.winner===team.reg&&!match.bye, lost=match&&match.winner&&match.winner!==team.reg;
  const pick=admin&&match&&match.a&&match.b?` data-pick="${Number(team.reg)}" data-round="${Number(match.round)}" data-slot="${Number(match.slot)}" role="button" tabindex="0" title="Marcar vencedor"`:"";
  return `<div class="bh-ch-team${team.reg===myReg?" is-me":""}${won?" is-won":""}${lost?" is-lost":""}"${pick}><span class="bh-ch-logo">${h(team.name.slice(0,2).toUpperCase())}</span><b>${h(team.name)}</b>${won?'<i aria-label="venceu">✓</i>':""}</div>`;
}
function matchBox(m,myReg,admin){
  const me=m.a&&m.a.reg===myReg||m.b&&m.b.reg===myReg;
  return `<div class="bh-ch-match${me?" is-me":""}">${teamRow(m.a,m,myReg,admin)}<span class="bh-ch-sep"></span>${teamRow(m.b,m,myReg,admin)}</div>`;
}
/** Chave espelhada: metade dos jogos à esquerda, metade à direita, final no meio. */
function mirrored(t,b,myReg,admin){
  if(b.teams===0)return `<p class="bh-ch-note">A chave aparece quando houver um time confirmado.</p>`;
  const rounds=b.rounds.slice(0,-1);
  const final=b.rounds[b.rounds.length-1];
  const side=(half)=>rounds.map(r=>{
    const n=r.matches.length/2;
    const list=half==="L"?r.matches.slice(0,n):r.matches.slice(n);
    return `<div class="bh-ch-col"><span class="bh-ch-round">${h(r.name)}</span><div class="bh-ch-col-list">${list.map(m=>matchBox(m,myReg,admin)).join("")}</div></div>`;
  });
  const left=side("L").join(""),right=side("R").reverse().join("");
  const f=final.matches[0];
  const champ=b.champion;
  const center=`<div class="bh-ch-final"><span class="bh-ch-trophy" aria-hidden="true">🏆</span><span class="bh-ch-round is-gold">${champ?"Campeão":b.teams===1?"Aguardando adversário":"Grande final"}</span>
    ${champ?`<strong class="bh-ch-champ">${h(champ.name)}</strong>`:matchBox(f,myReg,admin)}
    ${t.prize_first&&t.prize_first!=="A definir"?`<b class="bh-ch-prize">${h(t.prize_first)}</b>`:""}</div>`;
  return `${admin?'<p class="bh-ch-note is-admin">Organização: clique no time que venceu cada jogo para avançar a chave.</p>':""}
    <div class="bh-ch-mirror">${rounds.length?`<div class="bh-ch-side">${left}</div>`:""}${center}${rounds.length?`<div class="bh-ch-side is-right">${right}</div>`:""}</div>`;
}
/** Pontos por queda: os 12 squads na mesma sala, pontos por colocação + abates. */
function pointsTable(t,myReg){
  const rows=store.standings(t.id);
  const regs=store.registrations(t.id,true);
  const rounds=Number(t.rounds)||3;
  const perRound=new Map();
  for(const m of store.all("SELECT registration_id,round_no,placement,kills,score FROM matches WHERE tournament_id=?",t.id))perRound.set(m.registration_id+":"+m.round_no,m);
  const list=rows.length?rows:regs.map(r=>({id:r.id,team_name:r.team_name,points:0,kills:0}));
  const th=[...Array(rounds)].map((_,i)=>`<th scope="col">Queda ${i+1}</th>`).join("");
  const body=list.map((r,i)=>{
    const regId=r.registration_id||r.id;
    const cells=[...Array(rounds)].map((_,k)=>{const m=perRound.get(regId+":"+(k+1));return `<td>${m?`${Number(m.placement)}º · ${Number(m.kills)} abates`:'<span class="bh-ch-muted">—</span>'}</td>`;}).join("");
    return `<tr class="${regId===myReg?"is-me":""}"><td class="bh-ch-pos" data-pos="${i+1}">${i+1}º</td><th scope="row">${h(r.team_name)}</th>${cells}<td class="bh-ch-total">${Number(r.points||0)}</td></tr>`;
  }).join("");
  return `<p class="bh-ch-note">Todos os squads jogam na mesma sala, ${rounds} quedas seguidas. Ganha pontos pela colocação e mais pontos por abate.</p>
    <div class="bh-ch-table-wrap"><table class="bh-ch-table"><thead><tr><th scope="col">#</th><th scope="col">Squad</th>${th}<th scope="col">Total</th></tr></thead>
    <tbody>${body||`<tr><td colspan="${rounds+3}" class="bh-ch-muted">Nenhum time confirmado ainda.</td></tr>`}</tbody></table></div>`;
}
/** Sem guilda no jogo não dá para colocar um time (regra do dono, 2026-12-01). */
function needGuildPage(t){
  const game=games.findGame(t.game_id);
  const name=game?game.name:"este jogo";
  return c.page({title:"Inscrição",body:`<section class="bh-section"><div class="bh-wrap">${c.emptyState({
    title:"Você precisa de uma guilda",
    text:`Para inscrever um time em ${name}, você precisa fazer parte de uma guilda desse jogo. Crie a sua ou entre em uma.`,
    action:c.button({label:"Criar ou entrar em uma guilda",href:"/jogo/"+t.game_id+"/guildas"})})}</div></section>`});
}
// Chave do mata-mata operada dentro do painel (dono, 12 Dez 2026: "nada ser\u00e1 feito pela chave" p\u00fablica).
function adminBracket(t){
  return `<section class="bh-ch bh-ch--admin" data-tournament="${Number(t.id)}">${mirrored(t,brackets.build(t.id),null,true)}</section>`;
}
module.exports={newRoomPage,roomPage,semSalaPage,salaOrgPage,bracketPage,needGuildPage,adminBracket};
