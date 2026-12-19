"use strict";
/*
 * Página pública de um campeonato (/torneio/:id) — tema VOID (roxo e preto),
 * refeita em 2026-11-20 no mesmo desenho do placar por quedas (score.css).
 * Leitura: situação, início, inscrição, vagas, premiação, classificação e
 * equipes. Inscrição e resultados seguem o backend atual; rascunho nunca abre.
 */
const c=require("./index");
const {findGame}=require("../../src/games");
const store=require("../../src/store");
const community=require("../../src/community");
const {config}=require("../../src/config");
const {html:h,fmtDay,fmtDayTime,fmtRoundTime,money}=require("../../src/security");
const requestContext=require("../../src/request-context");
const {assetUrl}=require("../../src/static-assets");
const {trofeuAttrs}=require("./trofeu");
const REG_STATES={confirmed:"Confirmada",pending:"Pagamento pendente",review:"Em análise"};

/**
 * Quem pode ver o campeonato acontecendo (classificação, placar, equipes):
 * a organização com a hora de painel válida, quem está inscrito (capitão ou jogador
 * ligado à conta) e todos os membros de uma guilda inscrita.
 */
function canWatch(t,session){
  if(!session)return false;
  if(session.isAdmin)return true;
  // Quem criou o campeonato (organizador, tela CRIAR) acompanha as quedas e o painel (18 Dez 2026).
  if(t.owner_id&&String(t.owner_id)===String(session.userId))return true;
  return Boolean(store.row(`SELECT 1 x FROM registrations r LEFT JOIN players p ON p.registration_id=r.id
    WHERE r.tournament_id=? AND r.status IN ('pending','confirmed') AND (r.captain_discord_id=? OR p.discord_id=?
      OR EXISTS(SELECT 1 FROM esports_guild_members m WHERE m.guild_id=r.esports_guild_id AND m.discord_id=?)) LIMIT 1`,t.id,session.userId,session.userId,session.userId));
}
/**
 * Regulamento na página (rodada de testes, 19 Dez 2026): quem entra vê antes como os pontos são contados, a ordem
 * de desempate e quem organiza. Mata-mata: só quem organiza e que o vencedor do jogo avança.
 */
function regrasBox(t){
  let linhas="";
  if(t.format==="mata-mata"){
    linhas=`<div><dt>Formato</dt><dd>Mata-mata: quem vence o jogo avança. A chave é sorteada quando o campeonato começa.</dd></div>`;
  }else{
    try{
      const S=require("../../src/scoring");
      const r=S.scoringRules(t);
      const tabela=Object.entries(r.placements||{}).map(([p,v])=>[Number(p),Number(v)]).filter(([p])=>p>0).sort((a,b)=>a[0]-b[0]);
      const txt=tabela.slice(0,12).map(([p,v])=>`${p}º ${v}`).join(" · ")+(tabela.length>12?" · …":"");
      linhas=`<div><dt>Pontos por colocação</dt><dd>${h(txt||"Definidos pela organização")}</dd></div>
        <div><dt>Por abate</dt><dd>${Number(r.killPoints)||0} ponto${Number(r.killPoints)===1?"":"s"}</dd></div>
        <div><dt>Desempate</dt><dd>Pontos, vitórias, abates, melhor colocação na última queda, menos mortes.</dd></div>
        <div><dt>W.O.</dt><dd>Time que não joga a queda fica com 0 ponto, depois do último que jogou.</dd></div>`;
    }catch{linhas="";}
  }
  let org="";
  try{
    const cj=store.row("SELECT owner_id FROM campeonato_jogador WHERE tournament_id=?",t.id);
    if(cj){
      const nome=require("../../src/social").displayName(cj.owner_id,t.game_id);
      const n=Number(store.row("SELECT COUNT(*) n FROM campeonato_jogador c JOIN tournaments x ON x.id=c.tournament_id WHERE c.owner_id=? AND x.status!='draft'",cj.owner_id).n);
      org=`<div><dt>Organizado por</dt><dd>${h(nome)}<small>${n} campeonato${n===1?"":"s"} no site</small></dd></div>`;
    }
  }catch{org="";}
  if(!linhas&&!org)return "";
  return `<section class="bh-tn-box" aria-label="Regras"><h2>Regras</h2><dl class="bh-tn-facts bh-tn-facts--rules">${org}${linhas}</dl></section>`;
}
function tournamentPage(id,{preview=false,tab=""}={}){
  const t=store.tournament(Number(id));
  if(!t||t.status==="draft")return c.page({title:"Campeonato",body:`<section class="bh-section"><div class="bh-wrap">${
    c.emptyState({title:"Campeonato indisponível",text:"Este campeonato não está publicado.",action:c.button({label:"Ver jogos",variant:"gold",href:"/campeonatos"})})}</div></section>`});

  const game=findGame(t.game_id,{includeLegacy:true});
  const counts=store.counts(t.id);
  const taken=counts.confirmed+counts.pending;
  const standings=store.standings(t.id);
  const teams=store.registrations(t.id,true);
  const official=store.officialState(t.id).published;
  const free=Number(t.fee_cents)===0;
  const upcomingOpen=t.status==="open"; // aberto até a organização fechar (dono, 2026-11-20)
  const canEnroll=free&&upcomingOpen;
  const paidOpen=!free&&upcomingOpen;
  // Botão de pagar "inteligente": só vira CTA de pagamento quando o Mercado Pago
  // está ligado (config.paymentsEnabled). Desligado, mostra "em breve" com o valor
  // e NÃO manda a pessoa para a inscrição (que hoje recusa pago): sem beco sem saída.
  // Teste local: o pagamento da sala do time é simulado e conta como ligado.
  const paymentsOn=config.paymentsEnabled||config.simulatedPayments;
  const canPay=paidOpen&&paymentsOn;
  const paySoon=paidOpen&&!paymentsOn;
  const base="/torneio/"+t.id;

  // Contagem regressiva até starts_at (script local tournament-countdown.js). Sem data válida, não aparece.
  const startMs=Date.parse(t.starts_at);
  // Iniciado pelo ADM (status closed) conta como começado mesmo antes da hora marcada.
  const started=t.status==="closed"||(Number.isFinite(startMs)&&startMs<=Date.now());
  const countdown=started?"":Number.isFinite(startMs)?`<div class="bh-tn-count" data-countdown="${h(new Date(startMs).toISOString())}" data-state="upcoming">
      <span class="bh-tn-count-label" data-countdown-label>Começa em</span>
      <div class="bh-tn-units">${[["d","dias"],["h","horas"],["m","min"],["s","seg"]].map(([u,name])=>`<div class="bh-tn-unit"><b data-unit="${u}">--</b><span>${name}</span></div>`).join("")}</div>
      <p class="bh-tn-date">${h(fmtDayTime(t.starts_at))}</p>
    </div>`:"";

  // Quem está vendo já tem vaga neste campeonato? Mostra a vaga aqui mesmo (sem tela à parte).
  const session=preview?null:(requestContext.current()?.session||null);
  const mine=session?store.activeRegistration(t.id,session.userId):null;
  let myTeam="";
  if(mine){
    const roster=store.all("SELECT game_name,role FROM players WHERE registration_id=? ORDER BY id",mine.id);
    const canCancel=free&&mine.status==="confirmed"&&t.status==="open"&&Date.parse(t.starts_at)>Date.now()&&
      !store.row("SELECT 1 FROM matches WHERE registration_id=? LIMIT 1",mine.id)&&
      !store.row("SELECT 1 FROM official_rounds WHERE tournament_id=? LIMIT 1",t.id);
    const myGuild=mine.esports_guild_id?community.guild(mine.esports_guild_id):null;
    const myLogo=myGuild?community.guildLogo(myGuild):"";
    const confirmed=mine.status==="confirmed";
    // Vidro compacto ao lado do cronômetro. Fechado mostra só o estado; aberto mostra a equipe e a ação.
    myTeam=`<details class="bh-tn-ok" id="minha-vaga" data-state="${confirmed?"ok":"pending"}">
      <summary><span class="bh-tn-ok-seal" aria-hidden="true">${confirmed?'<svg viewBox="0 0 24 24" width="22" height="22"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>':'<svg viewBox="0 0 24 24" width="22" height="22"><path d="M12 7v5.5l3.5 2"/><circle cx="12" cy="12" r="8.5"/></svg>'}</span>
        <span class="bh-tn-ok-text"><b>${confirmed?"Inscrição confirmada":"Inscrição "+h(String(REG_STATES[mine.status]||mine.status).toLowerCase())}</b><small>${h(mine.team_name)}</small></span>
        <span class="bh-tn-ok-chevron" aria-hidden="true"></span></summary>
      <div class="bh-tn-ok-body">
        <div class="bh-tn-ok-team"><span class="bh-tn-mine-logo">${myLogo?`<img src="${h(myLogo)}" alt="" referrerpolicy="no-referrer">`:`<b>${h(String(myGuild?myGuild.tag:mine.team_name).slice(0,3).toUpperCase())}</b>`}</span>
          <span><span class="bh-tn-ok-kicker">Sua equipe está inscrita</span><strong>${h(mine.team_name)}</strong></span></div>
        <ul class="bh-rg-roster">${roster.map(p=>`<li${p.role==="capitão"?' data-captain="1"':""}>${h(p.game_name)}</li>`).join("")}</ul>
        ${mine.status==="pending"&&mine.checkout_url?`<div class="bh-tn-ok-actions">${c.button({label:"Concluir pagamento",href:mine.checkout_url})}</div>`:""}
        ${canCancel?`<form class="bh-tn-ok-actions" method="post" action="/inscricao/cancelar"><input type="hidden" name="csrf" value="${h(session.csrf)}">
          <input type="hidden" name="registration_id" value="${mine.id}"><span class="bh-tn-ok-ask">Deseja cancelar a inscrição?</span>${c.button({label:"Cancelar inscrição",variant:"danger",size:"sm",type:"submit"})}</form>`
          :`<p class="bh-tn-ok-note">${confirmed?"O cancelamento pelo site fica disponível até o início do campeonato. Depois disso, fale com a organização.":""}</p>`}
      </div></details>`;
  }
  const inside=preview||canWatch(t,session);
  const role=session?require("../../src/site-registration").entryRole(session.userId,t):{owned:null,memberOf:null};
  const leaderNote=role.memberOf?`Só o líder de [${h(role.memberOf.tag)}] ${h(role.memberOf.name)} inscreve a guilda. Quando ela estiver inscrita, o campeonato abre para você.`
    :"As equipes entram pela guilda, e quem inscreve é o líder. Crie ou entre em uma guilda deste jogo.";
  // Sala do time (2026-12-01): qualquer jogador abre a sala e vira capitão; não depende mais de liderar guilda.
  const room=session?require("../../src/squads").activeRoomFor(session.userId,t.id):null;
  const salaHref=room?"/sala/"+Number(room.id):"/sala/nova/"+t.id;
  const notLeader=false&&session&&!role.owned&&(canEnroll||canPay)
    ?`<div class="bh-tn-cta">${role.memberOf?c.button({label:"Ver minha guilda",variant:"ghost",size:"lg",href:"/guilda/"+Number(role.memberOf.id)}):c.button({label:"Criar ou entrar em uma guilda",size:"lg",href:"/jogo/"+h(game?.id||"")+"/guildas"})}<p class="bh-tn-note" role="note">${leaderNote}</p></div>`:"";
  const chaveBtn=`<div class="bh-tn-cta">${c.button({label:t.format==="mata-mata"?"Ver a chave":"Ver a tabela de pontos",variant:"ghost",size:"lg",href:"/torneio/"+t.id+"/chave"})}</div>`;
  const verChave=c.button({label:"Ver chave",variant:"ghost",size:"lg",href:"/torneio/"+t.id+"/chave"}); // ao lado do inscrever (dono, 17 Dez 2026)
  const cta=mine?myTeam+chaveBtn:notLeader?notLeader:canEnroll?`<div class="bh-tn-cta"><span class="bh-tn-ctas">${c.button({label:room?"Abrir minha sala":"Inscrever minha equipe",size:"lg",href:salaHref})}${verChave}</span></div>`
    :canPay?`<div class="bh-tn-cta"><span class="bh-tn-ctas">${c.button({label:room?"Abrir minha sala":"Inscrever minha equipe",size:"lg",href:salaHref})}${verChave}</span>
        <p class="bh-tn-note" role="note">Monte a sala, chame o squad e cada um paga a sua parte de ${h(money(t.fee_cents))}.</p></div>`
    :paySoon?`<div class="bh-tn-cta">${c.button({label:"Inscrições pagas em breve",size:"lg",disabled:true})}
        <p class="bh-tn-note" role="note">As inscrições pagas abrem quando o Mercado Pago for ativado. Valor: ${h(money(t.fee_cents))}. Nenhuma cobrança é feita agora.</p></div>`
    :free?"":`<p class="bh-tn-note">Inscrições pagas dependem da verificação financeira oficial.</p>`;

  // ---- Campeonato por dentro: só para inscritos e organização ----
  const TABS=[["guildas","Guildas inscritas"],["jogadores","Jogadores"],["quedas","Quedas"]];
  const current=TABS.some(([key])=>key===tab)?tab:(started?"quedas":"guildas");
  const games=inside?store.matchResults(t.id):[];
  const rounds=inside?store.roundsForTournament(t.id):[];
  const officialState=inside?store.officialState(t.id):{rounds:[],published:false};
  const playedRounds=new Set(games.map(g=>g.round_no)).size;
  const myGuildIds=new Set(session?community.guildsFor(session.userId).map(g=>Number(g.id)):[]);
  let arena="";
  if(inside&&current==="guildas"){
    const cards=teams.map(r=>{
      const guild=r.esports_guild_id?community.guild(r.esports_guild_id):null;
      const logo=guild?community.guildLogo(guild):"";
      const yours=Boolean((guild&&myGuildIds.has(Number(guild.id)))||(mine&&mine.id===r.id));
      return `<article class="bh-ar-guild bh-ar-glass"${yours?' data-mine="1"':""}>
        <header><span class="bh-ar-logo">${logo?`<img src="${h(logo)}" alt="" loading="lazy" referrerpolicy="no-referrer">`:`<b>${h(String(guild?guild.tag:r.team_name).slice(0,3).toUpperCase())}</b>`}</span>
          <div class="bh-ar-guild-name"><h3>${h(r.team_name)}</h3><p>${guild?`<span class="bh-ar-tag">${h(guild.tag)}</span>${h(guild.name)}`:"Equipe independente"}</p></div>
          ${yours?'<span class="bh-ar-yours">Sua guilda</span>':""}</header>
        <ul class="bh-ar-roster">${r.players.map((p,i)=>`<li${i===0?' data-captain="1"':""}>${h(p.game_name)}</li>`).join("")}</ul>
        ${guild?`<footer><a href="/guilda/${Number(guild.id)}">Ver guilda →</a></footer>`:""}</article>`;
    }).join("");
    arena=`<div class="bh-ar-head"><div><h2>Guildas inscritas</h2><p>${teams.length} de ${t.capacity} vagas confirmadas.</p></div></div>
      ${cards?`<div class="bh-ar-guilds">${cards}</div>`:'<p class="bh-ar-empty bh-ar-glass">Nenhuma guilda confirmada ainda.</p>'}`;
  }
  if(inside&&current==="jogadores"){
    // Só jogadores: quem lidera em abates é o MVP. Conta o que foi lançado por jogador.
    const players=store.playerResults(t.id).filter(r=>r.games>0);
    const kd=r=>r.deaths===0?Number(r.kills).toFixed(1):(r.kills/r.deaths).toFixed(2);
    const medal=["MVP","2º lugar","3º lugar"];
    const podium=players.length?`<div class="bh-ar-podium">${players.slice(0,3).map((r,i)=>`<article class="bh-ar-step bh-ar-glass" data-place="${i+1}"><span>${medal[i]}</span><h3>${h(r.game_name)}</h3><b>${Number(r.kills)}<small> abates</small></b><p>${h(r.team_name)} · K/D ${kd(r)}</p></article>`).join("")}</div>`:"";
    const rows=players.slice(0,50).map((r,i)=>`<tr data-rank="${i+1}"><td class="is-rank">${i+1}</td><td><b>${h(r.game_name)}</b><div class="bh-hint">${h(r.team_name)}</div></td>
      <td class="is-num">${Number(r.games)}</td><td class="is-num is-points">${Number(r.kills)}</td><td class="is-num">${Number(r.deaths)}</td><td class="is-num">${kd(r)}</td></tr>`).join("");
    arena=`<div class="bh-ar-head"><div><h2>Classificação dos jogadores</h2><p>Quem está na frente na disputa de MVP.</p></div></div>${podium}
      ${players.length?`<div class="bh-ar-glass bh-ar-table"><div class="bh-table-scroll" tabindex="0" role="region" aria-label="Classificação dos jogadores"><table class="bh-table"><thead><tr><th scope="col">#</th><th scope="col">Jogador</th><th scope="col" class="is-num">Partidas</th><th scope="col" class="is-num">Abates</th><th scope="col" class="is-num">Mortes</th><th scope="col" class="is-num">K/D</th></tr></thead><tbody>${rows}</tbody></table></div></div>`
        :'<p class="bh-ar-empty bh-ar-glass">Ainda não há números de jogadores. Eles aparecem aqui quando a organização lançar os abates e mortes de cada jogador.</p>'}
      <p class="bh-ar-foot">Ordem: mais abates; no empate, menos mortes. Só entram os números lançados por jogador.</p>`;
  }
  if(inside&&current==="quedas"){
    const STATE={scheduled:"Agendada",live:"Em andamento",finished:"Encerrada"};
    const cards=rounds.map(meta=>{
      const items=games.filter(m=>m.round_no===meta.round_no).sort((x,y)=>x.placement-y.placement);
      const homologated=officialState.rounds.some(r=>r.round_no===meta.round_no);
      const list=items.map(m=>`<li${mine&&mine.id===m.registration_id?' data-mine="1"':""} data-place="${Number(m.placement)}"><span class="bh-ar-pos">${Number(m.placement)}º</span><b>${h(m.team_name)}</b><span class="bh-ar-kd">${Number(m.kills)} abates · ${Number(m.deaths)} mortes</span></li>`).join("");
      return `<article class="bh-ar-round bh-ar-glass" data-state="${h(homologated?"official":meta.status)}"><span class="bh-ar-dot" aria-hidden="true"></span>
        <header><div><h3>${h(meta.label)}</h3><p>${h([meta.map_name&&meta.map_name!=="Livre"?"Mapa: "+meta.map_name:"",fmtRoundTime(meta.scheduled_at)].filter(Boolean).join(" · ")||"Mapa livre")}</p></div>
          <span class="bh-ar-state">${homologated?"Homologada":h(STATE[meta.status]||meta.status)}</span></header>
        ${list?`<ol class="bh-ar-results">${list}</ol>`:'<p class="bh-ar-wait">Sem resultado ainda. Aparece aqui assim que a organização lançar.</p>'}
        ${homologated?`<footer><a href="${base}/queda/${Number(meta.round_no)}/resultado">Ver resultado oficial desta queda →</a></footer>`:""}</article>`;
    }).join("");
    arena=`<div class="bh-ar-head"><div><h2>Histórico das quedas</h2><p>${playedRounds} de ${t.rounds} quedas com resultado.</p></div></div><div class="bh-ar-timeline">${cards}</div>`;
  }
  const tabsNav=`<nav class="bh-ar-tabs" aria-label="Seções do campeonato">${TABS.map(([key,text])=>`<a href="${base}${"?aba="+key}#arena"${key===current?' aria-current="page"':""}>${text}${key==="guildas"?`<span>${teams.length}</span>`:key==="quedas"?`<span>${playedRounds}/${t.rounds}</span>`:""}</a>`).join("")}</nav>`;

  // Campeonato em andamento: o que está acontecendo agora.
  const allRounds=started?store.roundsForTournament(t.id):[];
  const liveRound=allRounds.find(r=>r.status==="live");
  const nextRound=allRounds.find(r=>r.status==="scheduled");
  const doneRounds=allRounds.filter(r=>r.status==="finished").length;
  // "Mapa: Livre" não diz nada: só aparece mapa escolhido. A próxima queda mostra o horário (Bahia) quando houver.
  const mapOf=r=>r.map_name&&r.map_name!=="Livre"?" · Mapa "+r.map_name:"";
  const nowText=liveRound?`${liveRound.label} em andamento${mapOf(liveRound)}`
    :nextRound&&doneRounds<allRounds.length?`Próxima: ${nextRound.label}${mapOf(nextRound)}${nextRound.scheduled_at?" · "+fmtRoundTime(nextRound.scheduled_at):""}`
    :allRounds.length&&doneRounds===allRounds.length?"Todas as quedas encerradas. Aguardando a homologação.":"";
  const liveBox=`<div class="bh-tn-live"><span class="bh-tn-live-top"><b>Campeonato em andamento</b><em>${Date.parse(t.starts_at)<=Date.now()?`Começou ${h(fmtDayTime(t.starts_at))}`:"Iniciado pela organização"}</em></span>
      ${inside&&nowText?`<strong>${h(nowText)}</strong>`:""}
      <span class="bh-tn-live-bar" role="img" aria-label="${doneRounds} de ${allRounds.length} quedas encerradas">${allRounds.map(r=>`<i data-state="${h(r.status)}"></i>`).join("")}</span>
      <small>${doneRounds} de ${allRounds.length} quedas encerradas</small></div>`;
  // Final homologada: campeão, vice, 3º e MVP no topo.
  let champBox="";
  if(official){
    const top=standings.slice(0,3);
    const champion=top[0]?teams.find(r=>r.id===top[0].registration_id):null;
    const champGuild=champion&&champion.esports_guild_id?community.guild(champion.esports_guild_id):null;
    const champLogo=champGuild?community.guildLogo(champGuild):"";
    const mvp=store.playerResults(t.id).filter(p=>p.games>0)[0]||null;
    const deadline=store.retentionDeadline(t.id);
    champBox=`<div class="bh-tn-champ">
      <span class="bh-tn-champ-top">Campeão</span>
      <div class="bh-tn-champ-main"><span class="bh-tn-champ-logo">${champLogo?`<img src="${h(champLogo)}" alt="" referrerpolicy="no-referrer">`:`<b>${h(String(champGuild?champGuild.tag:(top[0]?top[0].team_name:"—")).slice(0,3).toUpperCase())}</b>`}</span>
        <div><strong>${top[0]?h(top[0].team_name):"A definir"}</strong>${champGuild?`<small>[${h(champGuild.tag)}] ${h(champGuild.name)}</small>`:""}</div></div>
      ${champion?`<ul class="bh-rg-roster">${champion.players.map((p,i)=>`<li${i===0?' data-captain="1"':""}>${h(p.game_name)}</li>`).join("")}</ul>`:""}
      <dl class="bh-tn-champ-rest">
        ${top[1]?`<div><dt>Vice-campeão</dt><dd>${h(top[1].team_name)}</dd></div>`:""}
        ${top[2]?`<div><dt>3º lugar</dt><dd>${h(top[2].team_name)}</dd></div>`:""}
        ${mvp?`<div data-tone="mvp"><dt>MVP</dt><dd>${h(mvp.game_name)}<small>${Number(mvp.kills)} abates · ${h(mvp.team_name)}</small></dd></div>`:""}
      </dl>
      ${inside?`<div class="bh-tn-champ-actions">${c.button({label:"Ver histórico das quedas",href:base+"?aba=quedas#arena"})}</div>`:""}
      ${deadline?`<p class="bh-tn-champ-note">Este campeonato fica no ar até ${h(fmtDay(deadline))}. Depois, o resultado segue no histórico das guildas e dos jogadores.</p>`:""}</div>`;
  }
  const prize=(label,value,tone="")=>`<div class="bh-tn-prize"${tone?` data-tone="${tone}"`:""}><span>${label}</span><b>${h(value)}</b></div>`;
  const locked=`<section class="bh-sc-section"><div class="bh-wrap"><div class="bh-tn-locked"><span class="bh-tn-lock" aria-hidden="true"></span><div><h2>O campeonato abre para quem está inscrito</h2><p>${started?"As inscrições estão encerradas: o campeonato já começou. Guildas inscritas, jogadores e o histórico das quedas ficam visíveis só para quem está inscrito.":"Guildas inscritas, jogadores e o histórico das quedas aparecem aqui assim que a sua guilda estiver inscrita pelo líder."}</p></div>${(canEnroll||canPay)?c.button({label:"Inscrever minha equipe",href:"/sala/nova/"+t.id}):""}</div></div></section>`;

  const body=`${preview?'<div class="bh-preview-flag">Pré-visualização do campeonato — ainda não publicada</div>':""}
  <div class="bh-sc bh-tn${inside?" bh-ar":""}">
  <section class="bh-sc-hero"><div class="bh-wrap">
    <nav class="bh-breadcrumb"><a href="/">BLACK HOLE</a> <span aria-hidden="true">/</span> <a href="/jogo/${h(game?.id||"")}">${h(game?.name||"Jogo")}</a> <span aria-hidden="true">/</span> Campeonato</nav>
    <div class="bh-tn-hero"${official?' data-state="done"':""}>
      <div class="bh-tn-hero-text">
        <div class="bh-tn-hero-top"><span class="bh-sc-eyebrow">Campeonato</span>${official?'<span class="bh-status" data-state="done">Encerrado</span>':c.status(started&&t.status!=="cancelled"?"live":t.status)}</div>
        <h1 class="bh-tn-title">${h(t.title)}</h1>
        <ul class="bh-tn-meta"><li>${h(game?.name||"Jogo")}</li><li>${h(String(t.mode).toUpperCase())}</li><li>${t.players_per_team} ${Number(t.players_per_team)===1?"jogador":"jogadores"} por equipe</li></ul>
        <div class="bh-tn-clock-row">${official?champBox:started?liveBox:countdown}${mine?cta:""}</div>
        ${mine?"":cta}
      </div>
      <div class="bh-tn-trophy${t.game_id==="fate-trigger"?" bh-tn-trophy--mono":""}" aria-hidden="true"><span class="bh-tn-trophy-rays"></span><span class="bh-tn-trophy-glow"></span><img ${trofeuAttrs("(max-width: 760px) 136px, 256px")} alt=""></div>
    </div>
    <div class="bh-tn-info">
      <section class="bh-tn-box" aria-label="Números do campeonato"><h2>Resumo</h2>
        <dl class="bh-tn-facts">
          <div><dt>Vagas</dt><dd>${taken}<small>/${t.capacity}</small></dd></div>
          <div><dt>Guildas confirmadas</dt><dd>${counts.confirmed}</dd></div>
          <div><dt>Inscrição</dt><dd>${free?"Grátis":h(money(t.fee_cents))}</dd></div>
          <div><dt>${inside?"Quedas jogadas":"Quedas"}</dt><dd>${inside?`${playedRounds}<small>/${t.rounds}</small>`:t.rounds}</dd></div>
        </dl></section>
      <section class="bh-tn-box" aria-label="Premiação"><h2>Premiação</h2>
        <dl class="bh-tn-facts bh-tn-facts--prizes">
          <div data-tone="first"><dt>1º lugar</dt><dd>${h(t.prize_first)}</dd></div>
          <div><dt>2º lugar</dt><dd>${h(t.prize_second)}</dd></div>
          <div><dt>MVP</dt><dd>${h(t.prize_mvp)}</dd></div>
        </dl></section>
      ${regrasBox(t)}
    </div>
  </div></section>
  ${inside?`<section class="bh-sc-section" id="arena"><div class="bh-wrap">${tabsNav}${arena}</div></section>`:locked}</div>`;
  return c.page({title:t.title,description:`${t.title} — campeonato de ${game?.name||"esports"} na BLACK HOLE.`,body,motion:false,styles:["score.css"],modules:["tournament-countdown.js"]});
}
module.exports={tournamentPage,canWatch};
