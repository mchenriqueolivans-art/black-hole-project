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
  const art=game?assetUrl(GAME_ART(game.id)):"";
  const card=(kind,icon,title,text,inner,on=false)=>`<form class="bh-sn-card${on?" is-on":""}${game&&ENTRY_ART.has(game.id)?" has-photo":""}" data-kind="${kind}" data-sn-form="${kind}">
    ${game?`<img class="bh-sn-art" src="${h(assetUrl(entryArt(game.id,kind)))}" alt="" aria-hidden="true">`:""}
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
      <header class="bh-sn-head">${formatTag(t)}<h1>Como você vai entrar?</h1><p>${h(t.title)} · ${h(cupLine(t))}</p></header>
      <div class="bh-sn-grid">
        ${card("criar","+","Criar sala","Você é o capitão. Abre a sala e chama o time.",`<label class="bh-visually-hidden" for="sn-nome">Nome do time</label>
          <input class="bh-sn-input" id="sn-nome" name="nome" maxlength="32" placeholder="Nome do time" autocomplete="off">
          <button class="bh-btn" type="submit">Abrir sala</button>`,true)}
        ${card("salvo","↺","Time salvo",saved?"Os jogadores do seu último time recebem o convite na hora.":"Você ainda não tem time salvo neste jogo.",savedInner)}
        ${card("codigo","#","Tenho código","Seu capitão já abriu a sala? Cole o código.",`<label class="bh-visually-hidden" for="sn-codigo">Código da sala</label>
          <span class="bh-sn-code"><input class="bh-sn-input" id="sn-codigo" name="codigo" maxlength="11" placeholder="BH-7K2Q9XMA" autocomplete="off" spellcheck="false"><button class="bh-btn" type="submit" data-variant="gold">Entrar</button></span>`)}
      </div>
      ${Number(t.fee_cents)>0&&!payOn()?`<div class="bh-sn-warn" role="note">As inscrições pagas pelo site ainda não foram liberadas. Você já pode montar a sala e chamar o squad; o pagamento abre quando for liberado. Nenhuma cobrança é feita agora.</div>`:""}
      <div class="bh-sn-error" role="alert" hidden></div>
    </div></section>`;
  return c.page({title:"Inscrição · "+t.title,body,styles:["game.css","sala.css"],scripts:["ui/sala-nova.js"],motion:false});
}

/** Passos 2 a 6: esqueleto da sala; o conteúdo vem do script (atualiza sozinho). */
function roomPage(session,roomId){
  const v=squads.view(session.userId,roomId,session);
  const t=store.tournament(v.tournament.id);
  const game=games.findGame(t.game_id);
  // Sala no modelo "Equilibrado" do quadro (dono, 2026-12-03): foto do time no fundo da página inteira,
  // nome e código no topo, vagas altas, faixa Prêmio · Inscrição · O que aconteceu e o botão no pé;
  // chamar jogadores fixo à direita. O código vem oculto (olhinho mostra; copiar funciona oculto).
  const code=String(v.room.code||"");
  const masked=code?code.replace(/^(\w+-).*/,"$1")+"•".repeat(Math.max(4,code.length-3)):"";
  const body=`<div class="bh-sala is-sd" data-room="${Number(v.room.id)}" data-game="${h(t.game_id)}" data-chat-game="${h(t.game_id)}" data-chat-name="${h(game?game.name:"este jogo")}" data-captain="${v.me.captain?"1":"0"}">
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
  return c.page({title:"Sala · "+v.room.name,body,styles:["sala.css","sala-estilos.css"],scripts:["ui/sala.js"],motion:false});
}

/*
 * Passo 7: tela padrão de todo campeonato (dono, 12 Dez 2026): banner no topo, faixa de informações, linha divisória
 * e a barra deitada com PARTIDAS, CRONOGRAMA, PREMIAÇÃO, TIMES, MINHA SALA e VOLTAR PARA O JOGO. Histórico entrou
 * dentro de Partidas (era a mesma coisa). Vale para mata-mata e para pontos por queda (a Central das quedas vai
 * dentro de Partidas). As abas trocam sem recarregar (CSS :target); sem âncora, abre em Partidas.
 */
const PRIZE_ROWS=[["1º lugar","prize_first","1"],["2º lugar","prize_second","2"],["3º lugar","prize_third","3"],["MVP","prize_mvp","mvp"]];
const prizeOk=v=>v!=null&&String(v).trim()!==""&&String(v).trim()!=="A definir";
function bracketPage(session,t,{canWatch}){
  const game=games.findGame(t.game_id);
  const mine=session?squads.activeRoomFor(session.userId,t.id):null;
  const myReg=mine&&mine.registration_id;
  const admin=Boolean(session&&session.isAdmin);
  const isMM=t.format==="mata-mata";
  const bracket=isMM?brackets.build(t.id):null;
  const confirmed=store.registrations(t.id,true);
  const teamsN=isMM?bracket.teams:confirmed.length;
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
    partidas=canWatch
      ?`<div class="bh-live-match-grid">${matchCards}</div><h3 class="bh-live-subtitle">Chave do campeonato</h3>${mirrored(t,bracket,myReg,admin)}<h3 class="bh-live-subtitle">Resultados</h3><div class="bh-live-history">${history}</div>`
      :"";
    rounds=bracket.rounds.map(r=>{const real=r.matches.filter(m=>m.a&&m.b&&!m.bye),done=real.filter(m=>m.winner).length;
      return {name:r.name,state:real.length&&done===real.length?"done":done?"live":"next",text:real.length?`${done} de ${real.length} ${real.length===1?"partida decidida":"partidas decididas"}`:"Aguardando times"};});
  }else{
    const total=Number(t.rounds)||3;
    const doneRounds=new Set(store.all("SELECT DISTINCT round_no FROM matches WHERE tournament_id=?",t.id).map(r=>Number(r.round_no)));
    eventStatus=t.status==="closed"?"Encerrado":doneRounds.size?"Em andamento":"Inscrições";
    partidas=canWatch?require("./cup-center").cupCenter(t.id,{myReg,me:session?session.userId:"",gameName:game?game.name:"",embed:true}):"";
    rounds=[...Array(total)].map((_,i)=>({name:`Queda ${i+1}`,state:doneRounds.has(i+1)?"done":"next",text:doneRounds.has(i+1)?"Resultado registrado":"Ainda não jogada"}));
  }
  if(!canWatch)partidas=`<p class="bh-live-empty">As partidas e a chave aparecem para os times inscritos e para a organização.</p>`;

  // ---- CRONOGRAMA ----
  const STATE={done:"Concluída",live:"Em andamento",next:"A jogar"};
  const cronograma=`<ol class="bh-live-plan">
    <li data-state="done"><span>Início</span><b>${h(fmtDayTime(t.starts_at))}</b><em>${h(eventStatus)}</em></li>
    ${rounds.map(r=>`<li data-state="${r.state}"><span>${h(r.name)}</span><b>${h(r.text)}</b><em>${STATE[r.state]}</em></li>`).join("")}
  </ol>`;

  // ---- PREMIAÇÃO ----
  const champ=isMM&&bracket.champion?`<p class="bh-live-champ">Campeão desta edição: <b>${h(bracket.champion.name)}</b></p>`:isMM?`<p class="bh-live-champ">Troféu em disputa. O campeão será revelado após a grande final.</p>`:"";
  const premiacao=`${champ}<div class="bh-live-prizes">${PRIZE_ROWS.map(([label,key,k])=>`<div class="bh-live-prize" data-p="${k}"><span>${label}</span><b>${h(prizeOk(t[key])?t[key]:"A definir")}</b></div>`).join("")}</div>`;

  // ---- TIMES ----
  const times=confirmed.length?`<ul class="bh-live-teams">${confirmed.map(r=>`<li${r.id===myReg?' class="is-me"':""}><span class="bh-live-team-logo">${h(String(r.team_name||"?").slice(0,2).toUpperCase())}</span><div><b>${h(r.team_name)}</b><small>${r.players.length?h(r.players.map(p=>p.game_name).filter(Boolean).join(" · ")):"Elenco a confirmar"}</small></div></li>`).join("")}</ul>`
    :`<p class="bh-live-empty">Nenhum time confirmado ainda.</p>`;

  // ---- TOPO ----
  // Banner padr\u00e3o de todo campeonato: trof\u00e9u dourado da HIDRA (dono, 12 Dez 2026; 2048 px, WebP 90).
  const art=assetUrl("images/campeonato-banner.webp");
  const hero=`<div class="bh-live-hero">${art?`<img class="bh-live-art" src="${h(art)}" alt="" width="2048" height="875" fetchpriority="high" decoding="async">`:""}<div class="bh-live-hero-shade"></div><div class="bh-live-hero-copy"><span class="bh-live-eyebrow">${h(game?game.name:"Campeonato")} <i></i> ${h(eventStatus)}</span><h1>${h(t.title)}</h1><p>Acompanhe a chave, as partidas e a disputa pelo troféu.</p><div class="bh-live-meta"><span>${h(fmtDay(t.starts_at))}</span><span>${teamsN} ${teamsN===1?"time confirmado":"times confirmados"}</span><span>${isMM?"Mata-mata":"Por quedas"}</span></div></div></div>`;
  const tabs=`<nav class="bh-live-nav" aria-label="Seções do campeonato">
    <a href="#partidas">Partidas</a><a href="#cronograma">Cronograma</a><a href="#premiacao">Premiação</a><a href="#times">Times</a>
    ${mine?`<a class="is-room" href="/sala/${Number(mine.id)}">Minha sala</a>`:""}
    ${game?`<a class="is-back" href="/jogo/${h(game.id)}/campeonatos">Voltar para ${h(game.name)}</a>`:`<a class="is-back" href="/torneio/${Number(t.id)}">Página do campeonato</a>`}
  </nav>`;
  const sections=`<div class="bh-live-sections">
    <section class="bh-live-section" id="partidas">${head("01","CONFRONTOS","Partidas",isMM?"Próximos confrontos, a chave completa e os resultados.":"Classificação geral e o resultado de cada queda.")}${partidas}</section>
    <section class="bh-live-section" id="cronograma">${head("02","AGENDA","Cronograma","Quando começa e em que fase o campeonato está.")}${cronograma}</section>
    <section class="bh-live-section" id="premiacao">${head("03","CONQUISTA","Premiação","O que cada colocação leva para casa.")}${premiacao}</section>
    <section class="bh-live-section" id="times">${head("04","ELENCOS","Times",`${teamsN} ${teamsN===1?"time confirmado":"times confirmados"} neste campeonato.`)}${times}</section>
  </div>`;
  const body=`<section class="bh-ch bh-ch--live" data-tournament="${Number(t.id)}"><div class="bh-live">${hero}<div class="bh-live-shell"><hr class="bh-live-divider">${tabs}${sections}</div></div></section>`;
  const styles=["sala.css","chave-live.css"].concat(isMM?[]:["cup-center.css"]);
  const scripts=["ui/campeonato-abas.js"].concat(admin&&isMM?["ui/chave.js"]:[]).concat(!isMM&&canWatch?["ui/cup-center.js"]:[]);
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
module.exports={newRoomPage,roomPage,bracketPage,needGuildPage};
