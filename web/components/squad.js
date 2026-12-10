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
const {html:h,fmtDay}=require("../../src/security");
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
  // Teste local (dono, 2026-12-09): barra para trocar o estilo da sala entre os quadros 1, 4, 5, 7 e 9.
  // Só aparece com o pagamento simulado (testar-local.js); no site publicado a sala fica como está.
  const {config}=require("../../src/config");
  const estilos=config.simulatedPayments?`<div class="bh-sala-estilos" data-sala-estilos role="group" aria-label="Estilo da sala (teste)"><span>Estilo (teste)</span>${[["","Atual"],["1","1 · Transmissão"],["4","4 · Pôster"],["5","5 · Lobby"],["7","7 · Cartas"],["9","9 · Quadrados"]].map(([v,l])=>`<button type="button" data-estilo="${v}" aria-pressed="false">${l}</button>`).join("")}</div>`:"";
  const body=estilos+`<div class="bh-sala is-sd" data-room="${Number(v.room.id)}" data-game="${h(t.game_id)}" data-chat-game="${h(t.game_id)}" data-chat-name="${h(game?game.name:"este jogo")}" data-captain="${v.me.captain?"1":"0"}">
    <section class="bh-sala-top">
      <div class="bh-sala-top-copy"><span class="bh-sala-hero-line">${formatTag(t)}<span>${h(t.title)} · ${h(cupLine(t))}</span></span>
        <h1>Sala do <span data-sala-name>${h(v.room.name)}</span>${v.me.captain&&v.room.status==="open"?` <button class="bh-sala-rename" type="button" data-sala-rename aria-label="Mudar o nome do time" title="Mudar o nome do time">✎</button>`:""}</h1></div>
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

/** Passo 7: chave (mata-mata espelhada) ou tabela de pontos por queda. */
function bracketPage(session,t,{canWatch}){
  const game=games.findGame(t.game_id);
  const mine=session?squads.activeRoomFor(session.userId,t.id):null;
  const myReg=mine&&mine.registration_id;
  const head=`<header class="bh-ch-head"><div>
      <span class="bh-sala-hero-line">${formatTag(t)}<span>${h(game?game.name:"")} · ${h(fmtDay(t.starts_at))} · ${Number(store.counts(t.id).confirmed)} times confirmados</span></span>
      <h1>${h(t.title)}</h1></div>
      <div class="bh-ch-head-actions">${mine?c.button({label:"Voltar para a minha sala",variant:"ghost",href:"/sala/"+Number(mine.id)}):""}${t.status==="closed"&&game
        ?c.button({label:"Voltar para "+game.name,variant:"ghost",href:`/jogo/${game.id}/campeonatos?tipo=ao-vivo#campeonatos`})
        :c.button({label:"Página do campeonato",variant:"ghost",href:"/torneio/"+Number(t.id)})}</div></header>`;
  // Por quedas: a Central do campeonato (dono, 2026-12-02) substitui a tabela simples.
  if(canWatch&&t.format!=="mata-mata"){
    // Dono (2026-12-03): "Minha sala" em dourado, o "Voltar" discreto ao lado.
    const actions=(mine?`<a class="bh-cc-btn is-gold" href="/sala/${Number(mine.id)}"><span aria-hidden="true">🎮</span> Minha sala</a>`:"")
      +(game?`<a class="bh-cc-btn" href="/jogo/${h(game.id)}">Voltar para ${h(game.name)}</a>`:"");
    const body=`<section class="bh-ch bh-ch--center" data-tournament="${Number(t.id)}">${require("./cup-center").cupCenter(t.id,{myReg,me:session?session.userId:"",gameName:game?game.name:"",formatTag:formatTag(t),actions})}</section>`;
    return c.page({title:"Campeonato · "+t.title,body,styles:["sala.css","cup-center.css"],scripts:["ui/cup-center.js"],motion:false});
  }
  let content;
  if(!canWatch){
    content=`<p class="bh-ch-note">A chave aparece para os times inscritos e para a organização.</p>`;
  }else if(t.format==="mata-mata"){
    content=mirrored(t,brackets.build(t.id),myReg,session&&session.isAdmin);
  }else{
    content=pointsTable(t,myReg);
  }
  if(canWatch&&t.format==="mata-mata"){
    const bracket=brackets.build(t.id);
    const matches=bracket.rounds.flatMap(r=>r.matches.map(m=>({...m,roundName:r.name}))).filter(m=>m.a||m.b);
    const played=matches.filter(m=>m.a&&m.b&&m.winner&&!m.bye);
    const upcoming=matches.filter(m=>m.a&&m.b&&!m.winner);
    const lead=upcoming[0]||played.at(-1)||matches[0];
    const special=Number(t.id)===45&&t.game_id==="valorant";
    const art=special?assetUrl("images/vct-champions-istanbul.jpg"):/^https:\/\//i.test(String(t.banner_url||""))?t.banner_url:game?assetUrl(GAME_ART(game.id)):"";
    const eventStatus=bracket.champion?"Concluído":played.length?"Em andamento":"Chave aberta";
    const duel=m=>`<span>${h(m&&m.a?m.a.name:"A definir")}</span><b>VS</b><span>${h(m&&m.b?m.b.name:"A definir")}</span>`;
    const matchCards=upcoming.length?upcoming.map((m,i)=>`<article class="bh-live-match"><div class="bh-live-match-top"><span>${h(m.roundName)} · Partida ${i+1}</span><em>Próxima</em></div><div class="bh-live-duel">${duel(m)}</div><p>Resultado aguardando confirmação da organização</p></article>`).join(""):
      played.length?`<p class="bh-live-empty">Todas as partidas da chave foram decididas.</p>`:
      `<p class="bh-live-empty">${bracket.teams===1?"Um time confirmado. Aguardando adversário para começar a partida.":"As partidas aparecerão quando os times forem confirmados."}</p>`;
    const history=played.length?played.slice().reverse().map(m=>{const winner=m.winner===m.a.reg?m.a:m.b;return `<article class="bh-live-result"><span class="bh-live-result-round">${h(m.roundName)}</span><div class="bh-live-duel">${duel(m)}</div><strong>Vencedor: ${h(winner.name)}</strong></article>`;}).join(""):
      `<p class="bh-live-empty">Nenhuma partida finalizada ainda. Os resultados aparecerão aqui assim que a organização os registrar.</p>`;
    const trophy=bracket.champion?`<strong>${h(bracket.champion.name)}</strong><span>Campeão desta edição</span>`:`<strong>Troféu em disputa</strong><span>O campeão será revelado após a grande final.</span>`;
    const live=`<div class="bh-live"><div class="bh-live-hero">${art?`<img class="bh-live-art" src="${h(art)}" alt="" referrerpolicy="no-referrer" fetchpriority="high">`:""}<div class="bh-live-hero-shade"></div><div class="bh-live-hero-copy"><span class="bh-live-eyebrow">${h(game?game.name:"Campeonato")} <i></i> ${h(eventStatus)}</span><h1>${h(t.title)}</h1><p>Acompanhe a chave, as partidas e a disputa pelo troféu.</p><div class="bh-live-meta"><span>${h(fmtDay(t.starts_at))}</span><span>${bracket.teams} ${bracket.teams===1?"time confirmado":"times confirmados"}</span><span>Mata-mata</span></div></div></div><div class="bh-live-shell"><div class="bh-live-actions">${mine?c.button({label:"Minha sala",variant:"ghost",href:"/sala/"+Number(mine.id)}):""}${game?c.button({label:"Voltar para "+game.name,variant:"ghost",href:`/jogo/${game.id}/campeonatos` }):""}</div><nav class="bh-live-nav" aria-label="Seções do campeonato"><a href="#partidas">Partidas</a><a href="#historico">Histórico</a><a href="#trofeu">Troféu</a></nav><section class="bh-live-section" id="partidas"><div class="bh-live-section-head"><span>01 / CONFRONTOS</span><h2>Partidas</h2><p>Os próximos confrontos e a chave completa do campeonato.</p></div><div class="bh-live-match-grid">${matchCards}</div><h3 class="bh-live-subtitle">Chave do campeonato</h3>${content}</section><section class="bh-live-section" id="historico"><div class="bh-live-section-head"><span>02 / RESULTADOS</span><h2>Histórico</h2><p>Partidas decididas pela organização.</p></div><div class="bh-live-history">${history}</div></section><section class="bh-live-section" id="trofeu"><div class="bh-live-section-head"><span>03 / CONQUISTA</span><h2>Troféu</h2><p>A glória espera o vencedor da final.</p></div><div class="bh-live-trophy"><div class="bh-live-trophy-icon" aria-hidden="true">✦</div><div>${trophy}${t.prize_first&&t.prize_first!=="A definir"?`<small>Prêmio do 1º lugar <b>${h(t.prize_first)}</b></small>`:""}</div></div></section></div></div>`;
    const body=`<section class="bh-ch bh-ch--live" data-tournament="${Number(t.id)}">${live}</section>`;
    return c.page({title:"Campeonato · "+t.title,body,styles:["sala.css","chave-live.css"],scripts:session&&session.isAdmin?["ui/chave.js"]:[],motion:false});
  }
  const body=`<section class="bh-ch" data-tournament="${Number(t.id)}"><div class="bh-wrap">${head}${content}</div></section>`;
  return c.page({title:"Chave · "+t.title,body,styles:["sala.css"],scripts:session&&session.isAdmin&&t.format==="mata-mata"?["ui/chave.js"]:[],motion:false});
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
