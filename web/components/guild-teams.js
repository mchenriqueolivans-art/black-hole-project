"use strict";
/*
 * Página da guilda: times, sublíderes, taxa da guilda e plano mensal (dono, 2026-12-05).
 * Renderização no servidor, no visual das guildas (bh-gu-*) com estilos extras em guild-times.css.
 * Formulários sem JavaScript obrigatório: cada vaga do time é um <select> próprio
 * (starter_1..N, reserve_1..N) e a divisão da taxa usa split_id_N / split_pct_N.
 */
const c=require("./index");
const community=require("../../src/community");
const gt=require("../../src/guild-teams");
const store=require("../../src/store");
const {findGame}=require("../../src/games");
const {assetUrl}=require("../../src/static-assets");
const {html:h,fmtDay}=require("../../src/security");

const csrf=s=>`<input type="hidden" name="csrf" value="${h(s.csrf)}">`;
const guildId=id=>`<input type="hidden" name="guild_id" value="${Number(id)}"><input type="hidden" name="id" value="${Number(id)}">`;
const button=(label,{variant="",type="button",open="",extra=""}={})=>`<button type="${type}" class="bh-gu-btn${variant?` bh-gu-btn--${variant}`:""}"${open?` data-bh-open="${h(open)}"`:""}${extra}>${h(label)}</button>`;
const message=()=>'<p class="bh-gu-message" data-guild-message role="status" aria-live="polite" hidden></p>';
const avatar=u=>community.avatarUrl({discord_id:u.discord_id,avatar_hash:u.avatar_hash});
function modal(id,title,body,wide=false){return `<dialog class="bh-modal bh-gu-dialog${wide?" bh-gu-dialog--wide":""}" data-lenis-prevent id="${h(id)}" aria-labelledby="${h(id)}-title"><div class="bh-gu-window"><div class="bh-gu-modal-head"><h2 id="${h(id)}-title">${h(title)}</h2><button type="button" class="bh-gu-close" data-bh-close aria-label="Fechar painel">×</button></div>${body}</div></dialog>`;}
const money=cents=>"R$ "+(Math.round(cents)/100).toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2});

function planChip(p){
  if(!p||p.id==="livre")return "";
  return `<span class="bh-gq-plan bh-gq-plan--${h(p.id)}">Plano ${h(p.name)}</span>`;
}

function roleOf(g,u,vices){
  if(u.discord_id===g.owner_discord_id)return "Líder";
  if(vices.includes(u.discord_id))return "Sublíder";
  return "";
}

function person(u,{captain=false,slot="starter"}={}){
  return `<li class="bh-gq-person"><img class="bh-gq-av${captain?" is-captain":""}" src="${h(avatar(u))}" alt="" loading="lazy" referrerpolicy="no-referrer"><span class="bh-gq-pname">${h(u.display_name)}</span><span class="bh-gq-prole">${captain?"Capitão":slot==="reserve"?"Reserva":"Titular"}</span></li>`;
}
function emptySeat(label){return `<li class="bh-gq-person is-empty" aria-label="${h(label)} vaga"><span class="bh-gq-av" aria-hidden="true">+</span><span class="bh-gq-pname">Vaga</span><span class="bh-gq-prole">${h(label)}</span></li>`;}

function teamCard(t,{manage=false}={}){
  const f=t.format;
  const starters=t.starters.map(u=>person(u,{captain:u.discord_id===t.captain_id})).join("")+Array.from({length:Math.max(0,f.starters-t.starters.length)},()=>emptySeat("Titular")).join("");
  const reserves=t.reserves.map(u=>person(u,{slot:"reserve"})).join("")+Array.from({length:Math.max(0,f.reserves-t.reserves.length)},()=>emptySeat("Reserva")).join("");
  const status=t.complete?`<span class="bh-gq-status is-ok">● Pronto para se inscrever</span>`:`<span class="bh-gq-status is-wait">● Falta ${h(t.missing.join(" e "))}</span>`;
  return `<article class="bh-gq-team bh-gu-glass"><header class="bh-gq-team-head"><div><h3>${h(t.name)} <span class="bh-gq-game">${h(t.game_name)}</span></h3>${status}</div>${manage?button("Editar time",{open:"guild-team-"+Number(t.id)}):""}</header>
   <div class="bh-gq-lines"><div><p class="bh-gq-label">Titulares ${t.starters.length}/${f.starters}</p><ul class="bh-gq-row">${starters}</ul></div>
   <div><p class="bh-gq-label">Reservas ${t.reserves.length}/${f.reserves}</p><ul class="bh-gq-row">${reserves}</ul></div></div></article>`;
}

/**
 * Formulário de time (novo ou edição). Cada vaga é um select com os integrantes.
 * Jogo (dono, 15 Dez): o líder escolhe para qual jogo da guilda é o time. Trocar o jogo ajusta na hora o número de
 * vagas e quem pode entrar (ui/guildas.js); o servidor confere tudo de novo ao salvar.
 */
function teamDialog(g,session,members,t=null){
  const games=gt.teamGames(g);
  const game=t?t.game_id:games[0];
  const f=gt.format(game);
  const maxS=Math.max(...games.map(x=>gt.format(x).starters)),maxR=Math.max(...games.map(x=>gt.format(x).reserves));
  const dialogId=t?"guild-team-"+Number(t.id):"guild-team-new";
  const others=gt.teams(g.id).filter(x=>!t||x.id!==t.id);
  const busyIn=(uid,gm)=>{const x=others.find(o=>o.game_id===gm&&[...o.starters,...o.reserves].some(u=>u.discord_id===uid));return x?x.name:"";};
  const gamesOf=u=>u.discord_id===g.owner_discord_id?games:community.memberGames(g.id,u.discord_id);
  const busyAttr=u=>games.map(gm=>{const n=busyIn(u.discord_id,gm);return n?gm+":"+n:"";}).filter(Boolean).join("|");
  const pick=(name,label,current,hidden)=>`<label class="bh-gu-field"${hidden?" hidden":""} data-team-slot><span>${h(label)}</span><select class="bh-gu-input" name="${name}"><option value="">Vaga livre</option>${members.map(u=>{
    const plays=gamesOf(u).includes(game),other=busyIn(u.discord_id,game);
    return `<option value="${h(u.discord_id)}" data-games="${h(gamesOf(u).join(" "))}" data-busy="${h(busyAttr(u))}" data-name="${h(u.display_name)}"${current===u.discord_id?" selected":""}${other||!plays?" disabled":""}>${h(u.display_name)}${other?" · no "+h(other):!plays?" · não joga esse jogo":""}</option>`;}).join("")}</select></label>`;
  const s=t?t.starters.map(u=>u.discord_id):[],r=t?t.reserves.map(u=>u.discord_id):[];
  const meFirst=!t&&!busyIn(session.userId,game)&&gamesOf({discord_id:session.userId}).includes(game)?session.userId:"";
  const starters=Array.from({length:maxS},(_,i)=>pick("starter_"+(i+1),"Titular "+(i+1),s[i]||(i===0?meFirst:""),i>=f.starters)).join("");
  const reserves=Array.from({length:maxR},(_,i)=>pick("reserve_"+(i+1),"Reserva "+(i+1),r[i]||"",i>=f.reserves)).join("");
  const captainOptions=members.map(u=>`<option value="${h(u.discord_id)}"${(t?t.captain_id:session.userId)===u.discord_id?" selected":""}>${h(u.display_name)}</option>`).join("");
  const gameName=x=>findGame(x,{includeLegacy:true})?.name||x;
  const gameOptions=games.map(x=>`<option value="${h(x)}" data-starters="${gt.format(x).starters}" data-reserves="${gt.format(x).reserves}" data-label="${h(gameName(x)+": "+gt.formatLabel(x))}"${x===game?" selected":""}>${h(gameName(x))}</option>`).join("");
  const del=t?`<form method="post" action="/guildas/time/excluir" data-guild-form="refresh" data-bh-confirm="O time ${h(t.name)} deixa de existir. Os jogadores continuam na guilda." data-bh-confirm-title="Excluir time?" data-bh-confirm-ok="Excluir time">${csrf(session)}${guildId(g.id)}<input type="hidden" name="team_id" value="${Number(t.id)}">${button("Excluir time",{variant:"danger",type:"submit"})}${message()}</form>`:"";
  return modal(dialogId,t?"Editar "+t.name:"Montar time",`
  <form class="bh-gu-stack" method="post" action="/guildas/time/salvar" data-guild-form="refresh" data-team-form>${csrf(session)}${guildId(g.id)}${t?`<input type="hidden" name="team_id" value="${Number(t.id)}">`:""}
   <p class="bh-gu-muted"><b data-team-format>${h(gameName(game))}: ${h(gt.formatLabel(game))}</b>. Cada jogador fica em um time por jogo da guilda. Para se inscrever, o time precisa dos titulares completos e de pelo menos 1 reserva.</p>
   <label class="bh-gu-field bh-gq-gamefield"><span>Jogo do time</span><select class="bh-gu-input" name="game" data-team-game>${gameOptions}</select></label>
   <div class="bh-gu-two"><label class="bh-gu-field"><span>Nome do time</span><input class="bh-gu-input" name="name" required minlength="2" maxlength="24" value="${h(t?t.name:"")}" placeholder="Ex.: Squad Alpha"></label>
   <label class="bh-gu-field"><span>Capitão (um dos titulares)</span><select class="bh-gu-input" name="captain">${captainOptions}</select></label></div>
   <fieldset class="bh-gq-fset"><legend>Titulares</legend><div class="bh-gq-grid">${starters}</div></fieldset>
   <fieldset class="bh-gq-fset"><legend>Reservas</legend><div class="bh-gq-grid">${reserves}</div></fieldset>
   <p class="bh-gu-note">Ao entrar num time, cada jogador vê a taxa da guilda (${gt.fee(g.id).pct}% do prêmio).</p>
   ${message()}<div class="bh-gu-actions">${button("Cancelar",{extra:" data-bh-close"})}${button("Salvar time",{variant:"primary",type:"submit"})}</div></form>${del}`,true);
}

function viceDialog(g,session,members,vices){
  const rows=members.filter(u=>u.discord_id!==g.owner_discord_id).map(u=>{
    const on=vices.includes(u.discord_id);
    return `<form class="bh-gq-vice-row" method="post" action="/guildas/sublider" data-guild-form="refresh">${csrf(session)}${guildId(g.id)}<input type="hidden" name="target_id" value="${h(u.discord_id)}"><input type="hidden" name="on" value="${on?"0":"1"}">
     <img class="bh-gq-av" src="${h(avatar(u))}" alt="" loading="lazy" referrerpolicy="no-referrer"><span class="bh-gq-pname">${h(u.display_name)}${on?' <span class="bh-gq-badge">Sublíder</span>':""}</span>
     ${button(on?"Tirar de sublíder":"Tornar sublíder",{type:"submit",variant:on?"danger":""})}${message()}</form>`;}).join("")||'<p class="bh-gu-muted">Convide integrantes para escolher sublíderes.</p>';
  return modal("guild-vices","Sublíderes",`<p class="bh-gu-muted">Até ${gt.MAX_VICES} sublíderes. Eles montam e editam os times com você. A taxa e o plano continuam só com o líder.</p><div class="bh-gu-stack">${rows}</div>`);
}

function feeDialog(g,session,members,fee){
  const rows=Array.from({length:4},(_,i)=>{
    const cur=fee.split[i]||{};
    return `<div class="bh-gq-split"><label class="bh-gu-field"><span>Recebe ${i+1}</span><select class="bh-gu-input" name="split_id_${i+1}"><option value="">Ninguém</option>${members.map(u=>`<option value="${h(u.discord_id)}"${cur.discord_id===u.discord_id?" selected":""}>${h(u.display_name)}${u.discord_id===g.owner_discord_id?" (líder)":""}</option>`).join("")}</select></label>
     <label class="bh-gu-field bh-gq-pct"><span>%</span><input class="bh-gu-input" name="split_pct_${i+1}" type="number" min="0" max="${gt.FEE_MAX}" step="1" value="${cur.pct?Number(cur.pct):""}" inputmode="numeric"></label></div>`;}).join("");
  const sim=gt.simulate(g.id,100000,gt.format(g.game_id).starters);
  return modal("guild-fee","Taxa da guilda",`<p class="bh-gu-muted">Uma parte do prêmio que os times da guilda ganham vai para o líder, ou para quem ele escolher. O resto é dos jogadores.</p>
  <form class="bh-gu-stack" method="post" action="/guildas/taxa" data-guild-form="refresh">${csrf(session)}${guildId(g.id)}
   <label class="bh-gu-field"><span>Taxa sobre o prêmio (0% a ${gt.FEE_MAX}%)</span><input class="bh-gu-input bh-gq-big" name="fee_pct" type="number" min="0" max="${gt.FEE_MAX}" step="1" required value="${Number(fee.pct)}" inputmode="numeric"></label>
   <fieldset class="bh-gq-fset"><legend>Quem recebe a taxa</legend><p class="bh-gu-note">A soma precisa fechar na taxa. Deixe em branco para tudo ir para o líder.</p>${rows}</fieldset>
   <div class="bh-gq-lock"><strong>A taxa trava na inscrição.</strong> Mudar a taxa só vale para os próximos campeonatos. Cada jogador vê a taxa antes de entrar no time.</div>
   ${message()}<div class="bh-gu-actions">${button("Cancelar",{extra:" data-bh-close"})}${button("Salvar taxa",{variant:"primary",type:"submit"})}</div></form>
  <section class="bh-gq-sim"><h3>Exemplo: o time ganha ${money(sim.total)}</h3><dl>
   <div><dt>Taxa da guilda (${fee.pct}%)</dt><dd class="is-gold">${money(sim.feeCents)}</dd></div>
   ${sim.split.map(s=>`<div class="is-sub"><dt>${h(s.display_name)} · ${Number(s.pct)}%</dt><dd>${money(s.cents)}</dd></div>`).join("")}
   <div><dt>Jogadores (${100-fee.pct}%)</dt><dd>${money(sim.players)}</dd></div>
   <div class="is-sub"><dt>Cada titular (${gt.format(g.game_id).starters})</dt><dd>${money(sim.each)}</dd></div></dl>
   <p class="bh-gu-note">Exemplo com os valores salvos. Salve a taxa para atualizar a conta.</p></section>`,true);
}

/** Bloco da página da guilda: plano, taxa, sublíderes e times. */
function guildTeamsSection(g,session,members,{preview=false}={}){
  const owner=Boolean(session&&session.userId===g.owner_discord_id);
  const manage=Boolean(session&&!preview&&gt.canManage(g,session.userId));
  const isMember=Boolean(session&&community.member(g.id,session.userId));
  const list=gt.teams(g.id),vices=gt.vices(g.id),fee=gt.fee(g.id),p=gt.plan(g.id);
  const f=gt.format(g.game_id);
  const viceNames=members.filter(u=>vices.includes(u.discord_id)).map(u=>u.display_name);
  const stats=`<div class="bh-gq-stats">
   <div class="bh-gq-stat bh-gu-glass"><span class="bh-gq-label">Integrantes</span><strong>${members.length} / ${community.guildMemberLimit(g.game_id)}</strong><progress class="bh-gq-bar" max="${community.guildMemberLimit(g.game_id)}" value="${members.length}" aria-label="Vagas preenchidas"></progress></div>
   <div class="bh-gq-stat bh-gu-glass"><span class="bh-gq-label">Times</span><strong>${list.length}</strong><span class="bh-gu-note">${h(gt.formatLabel(g.game_id))}</span></div>
   <div class="bh-gq-stat bh-gu-glass"><span class="bh-gq-label">Taxa da guilda</span><strong>${Number(fee.pct)}%</strong><span class="bh-gu-note">${fee.pct?h(fee.split.map(s=>s.display_name+" "+s.pct+"%").join(" · ")):"Sem taxa: o prêmio é todo dos jogadores"}</span>${owner&&!preview?button("Configurar taxa",{open:"guild-fee",extra:' data-gt-mini'}):""}</div>
   <div class="bh-gq-stat bh-gu-glass"><span class="bh-gq-label">Plano</span><strong>${h(p.name)}</strong><span class="bh-gu-note">${p.id==="livre"?"Campeonatos abertos":"Renova em "+h(fmtDay(p.renews_at))+" · exclusivos liberados"}</span><a class="bh-gq-link" href="/guilda/${Number(g.id)}/plano">${owner?"Ver planos":"Sobre os planos"} →</a></div>
  </div>`;
  const viceLine=`<p class="bh-gu-note bh-gq-vices">Sublíderes: ${viceNames.length?h(viceNames.join(", ")):"nenhum ainda"}${owner&&!preview?` · <button type="button" class="bh-gq-inline" data-bh-open="guild-vices">escolher</button>`:""}</p>`;
  const cards=list.length?list.map(t=>teamCard(t,{manage})).join(""):`<div class="bh-gq-empty bh-gu-glass"><p>Nenhum time ainda.</p><p class="bh-gu-note">${manage?`Monte o primeiro: ${h(gt.formatLabel(g.game_id))}.`:"O líder e os sublíderes montam os times da guilda."}</p></div>`;
  const section=`<section class="bh-gu-section bh-gq" aria-labelledby="guild-teams-title"><div class="bh-gu-section-head"><h2 id="guild-teams-title">Times</h2><div class="bh-gq-head-actions">${manage?button("+ Novo time",{open:"guild-team-new"}):""}<span class="bh-gu-count">${list.length}</span></div></div>
   ${stats}${viceLine}<div class="bh-gq-teams">${cards}</div></section>`;
  let dialogs="";
  if(manage){
    dialogs+=teamDialog(g,session,members)+list.map(t=>teamDialog(g,session,members,t)).join("");
  }
  if(owner&&!preview)dialogs+=viceDialog(g,session,members,vices)+feeDialog(g,session,members,fee);
  return {section,dialogs,plan:p,isMember};
}

// ---- topo da página da guilda: layout "Escalação + histórico embaixo" (dono, 2026-12-05) ----
const medal=pos=>`<span class="bh-gl-medal${pos&&pos<=3?" is-"+pos:""}">${pos?Number(pos)+"º":"–"}</span>`;
function face(u,{size="",captain=false}={}){
  return `<img class="bh-gl-av${size?" bh-gl-av--"+size:""}${captain?" is-captain":""}" src="${h(avatar(u))}" alt="" loading="lazy" referrerpolicy="no-referrer">`;
}
function lineupPlayer(u,role,captain,size){
  return `<li class="bh-gl-player">${face(u,{size,captain})}<a href="/perfil/${h(u.discord_id)}">${h(u.display_name)}</a><span${captain?' class="is-captain"':""}>${h(role)}</span></li>`;
}
function emptyPlayer(role,size){return `<li class="bh-gl-player is-empty"><span class="bh-gl-av bh-gl-av--${size} bh-gl-av--empty" aria-hidden="true">+</span><b>Vaga</b><span>${h(role)}</span></li>`;}
function histRow(t){
  const res=t.placement?`${Number(t.placement)}º de ${Number(t.totalTeams)||"?"} times`:"Em andamento";
  const inner=`${medal(t.placement)}<span class="bh-gl-hname"><b>${h(t.title)}</b><small>${t.rounds?`${t.rounds} ${t.rounds===1?"queda":"quedas"}`:"Campeonato"}${t.mvp?" · MVP "+h(t.mvp):""}</small></span><span class="bh-gl-team">${t.team?h(t.team):"—"}</span><span class="bh-gl-res">${h(res)}</span><span class="bh-gl-date">${h(fmtDay(t.starts_at))}</span>`;
  return t.archived?`<button type="button" class="bh-gl-hrow" data-bh-open="guild-hist-${Number(t.id)}">${inner}</button>`:`<a class="bh-gl-hrow" href="/torneio/${Number(t.id)}">${inner}</a>`;
}
function guildTop(g,session,members,{preview=false,teamId=null,actions="",intro="",parts=false}={}){
  const owner=Boolean(session&&session.userId===g.owner_discord_id);
  const isMember=Boolean(session&&community.member(g.id,session.userId));
  const manage=Boolean(session&&!preview&&gt.canManage(g,session.userId));
  const game=findGame(g.game_id,{includeLegacy:true});
  const p=gt.plan(g.id),fee=gt.fee(g.id),list=gt.teams(g.id),hist=gt.history(g.id),ach=gt.achievements(g.id,hist);
  const limit=community.guildMemberLimit(g.game_id);
  const team=list.find(t=>String(t.id)===String(teamId))||list[0]||null;
  const logo=require("../../src/community").guildLogo(g);
  const cover=game&&game.id!=="legacy"?`<img class="bh-gl-cover" src="${h(assetUrl(`images/jogo-${game.id}.webp`))}" alt="" aria-hidden="true" loading="eager">`:"";
  const header=`<section class="bh-gl-hero">${cover}<div class="bh-gl-hero-inner"><header class="bh-gl-head"><div class="bh-gl-id"><span class="bh-gl-logo">${logo?`<img src="${h(logo)}" alt="Logo da guilda ${h(g.name)}" referrerpolicy="no-referrer">`:`<span aria-hidden="true">${h(g.tag||"BH")}</span>`}</span>
   <div><div class="bh-gl-title"><h1>${h(g.name)}</h1>${planChip(p)}</div>
   <p>${h(game?.name||"Jogo não definido")} · Líder ${h(g.owner_name||"")}</p></div></div>${actions}</header>${intro}</div></section>`;
  // coluna da esquerda
  const stack=members.slice(0,7).map(u=>face(u,{size:"xs"})).join("");
  const left=`<div class="bh-gl-col">
   <section class="bh-gl-card"><div class="bh-gl-card-head"><span class="bh-gq-label">Integrantes</span><a class="bh-gq-link" href="#elenco">Elenco →</a></div>
    <p class="bh-gl-big">${members.length}<small> / ${limit}</small></p><progress class="bh-gq-bar" max="${limit}" value="${members.length}" aria-label="Vagas preenchidas"></progress><div class="bh-gl-stack">${stack}</div>${(()=>{const v=members.filter(u=>gt.vices(g.id).includes(u.discord_id)).map(u=>u.display_name);return (v.length||owner)&&!preview?`<p class="bh-gu-note">Sublíderes: ${v.length?h(v.join(", ")):"nenhum"}${owner?' · <button type="button" class="bh-gq-inline" data-bh-open="guild-vices">escolher</button>':""}</p>`:"";})()}</section>
   ${isMember?`<section class="bh-gl-card"><div class="bh-gl-card-head"><span class="bh-gq-label">Taxa da guilda</span>${owner&&!preview?'<button type="button" class="bh-gq-inline" data-bh-open="guild-fee">Ajustar →</button>':""}</div>
    <p class="bh-gl-big is-gold">${Number(fee.pct)}%</p><div class="bh-gl-split" aria-hidden="true">${fee.split.map((x,i)=>`<i class="is-${i%2?"b":"a"}" data-pct="${Number(x.pct)}"></i>`).join("")}</div>
    <p class="bh-gu-note">${fee.pct?h(fee.split.map(x=>x.display_name+" "+x.pct+"%").join(" · "))+` · jogadores ${100-fee.pct}%`:"Sem taxa: o prêmio é todo dos jogadores"}</p></section>`:""}
   <section class="bh-gl-card bh-gl-card--plan"><div class="bh-gl-card-head"><span class="bh-gq-label">Plano</span>${p.id==="pro"?'<span class="bh-gq-plan">Pro</span>':'<span class="bh-gu-tag">Livre</span>'}</div>
    <p class="bh-gu-note">${p.id==="pro"?`Exclusivos liberados até <b>${h(fmtDay(p.renews_at))}</b>`:"Campeonatos abertos. O Pro libera os exclusivos."}</p><a class="bh-gq-link" href="/guilda/${Number(g.id)}/plano">${p.id==="pro"?"Ver plano":"Conhecer o Pro"} →</a></section>
  </div>`;
  // centro: escalação
  let stage;
  const tabs=list.length?`<nav class="bh-gl-tabs" aria-label="Times da guilda">${list.map(t=>`<a href="/guilda/${Number(g.id)}?aba=times&amp;time=${Number(t.id)}"${team&&t.id===team.id?' aria-current="true"':""}><i class="${t.complete?"is-ok":"is-wait"}"></i>${h(t.name)}<small class="bh-gl-tabgame">${h(t.game_name)}</small></a>`).join("")}${manage?'<button type="button" data-bh-open="guild-team-new">+ Novo time</button>':""}</nav>`:"";
  if(team){
    const f=team.format,rec=gt.record(hist,team.name);
    const starters=team.starters.map(u=>lineupPlayer(u,u.discord_id===team.captain_id?"Capitão":"Titular",u.discord_id===team.captain_id,"lg")).join("")+Array.from({length:Math.max(0,f.starters-team.starters.length)},()=>emptyPlayer("Titular","lg")).join("");
    const reserves=team.reserves.map(u=>lineupPlayer(u,"Reserva",false,"md")).join("")+Array.from({length:Math.max(0,f.reserves-team.reserves.length)},()=>emptyPlayer("Reserva","md")).join("");
    const recText=rec.played?`${rec.titles} ${rec.titles===1?"título":"títulos"} · ${rec.podiums} ${rec.podiums===1?"pódio":"pódios"}`:"Ainda sem campeonato";
    const cta=team.complete?`<a class="bh-gu-btn bh-gu-btn--primary" href="/jogo/${h(team.game_id)}/campeonatos">Inscrever num campeonato</a>`:`<span class="bh-gu-btn" aria-disabled="true">Complete o time para se inscrever</span>`;
    stage=`${tabs}<div class="bh-gl-team-title"><h2>${h(team.name)}<span class="bh-gl-teamgame">${h(team.game_name)}</span></h2><p><b class="${team.complete?"is-ok":"is-wait"}">● ${team.complete?"Pronto para se inscrever":"Falta "+h(team.missing.join(" e "))}</b><span>${h(recText)}</span></p></div>
     <ul class="bh-gl-line">${starters}</ul><p class="bh-gl-divider"><span>Reservas</span></p><ul class="bh-gl-line">${reserves}</ul>
     ${isMember?`<div class="bh-gl-actions">${manage?`<button type="button" class="bh-gu-btn" data-bh-open="guild-team-${Number(team.id)}">Editar time</button>`:""}${cta}</div>`:""}`;
  }else{
    stage=`<div class="bh-gl-noteam"><h2>Nenhum time ainda</h2><p class="bh-gu-muted">${h(game?.name||"")}: ${h(gt.formatLabel(g.game_id))}. ${manage?"Monte o primeiro time com os integrantes da guilda.":"O líder e os sublíderes montam os times."}</p>${manage?'<button type="button" class="bh-gu-btn bh-gu-btn--primary" data-bh-open="guild-team-new">+ Montar primeiro time</button>':""}</div>`;
  }
  const center=`<div class="bh-gl-col bh-gl-center"><section class="bh-gl-stage${team?"":" bh-gl-stage--empty"}" id="time" aria-label="Escalação">${stage}</section></div>`;
  // direita: conquistas e exclusivos
  const top=ach.trophies[0];
  const trophy=top?`<div class="bh-gl-trophy is-${Number(top.placement)}"><svg class="bh-gl-cup" width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4zM7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4"/></svg><b>${top.placement===1?"Campeão":top.placement===2?"Vice":"3º lugar"}</b><span>${h(top.title)}</span>${top.team?`<small>${h(top.team)}</small>`:""}</div>`:`<div class="bh-gl-trophy is-none"><b>Sem troféus ainda</b><span>O primeiro pódio aparece aqui.</span></div>`;
  const badges=ach.badges.map(b=>`<li><i aria-hidden="true">${h(b.icon)}</i><span><b>${h(b.title)}</b><small>${h(b.text)}</small></span></li>`).join("");
  const ex=gt.openExclusives(g.game_id);
  const exHtml=ex.length?ex.map(t=>`<a class="bh-gl-ex" href="/torneio/${Number(t.id)}"><span class="bh-gl-ex-top"><span class="bh-gq-plan">Pro</span><small>${Number(t.taken)}/${Number(t.capacity)}</small></span><b>${h(t.title)}</b><span class="bh-gl-ex-top"><small>${h(fmtDay(t.starts_at))}</small><span class="bh-gq-link">${p.id==="pro"?"Ver":"Precisa do Pro"} →</span></span></a>`).join(""):'<p class="bh-gu-note">Nenhum exclusivo aberto agora.</p>';
  const right=`<div class="bh-gl-col"><section class="bh-gl-card"><div class="bh-gl-card-head"><span class="bh-gq-label">Conquistas</span>${ach.trophies.length>1?`<span class="bh-gu-note">${ach.trophies.length} troféus</span>`:""}</div>${trophy}${badges?`<ul class="bh-gl-badges">${badges}</ul>`:""}</section>
   ${ex.length?`<section class="bh-gl-card"><span class="bh-gq-label">Exclusivos Pro</span>${exHtml}</section>`:""}</div>`;
  if(parts)return {header,times:`<div class="bh-gl-grid">${center}<div class="bh-gl-sidebar">${left}</div></div>`,achievements:right};
  return `${header}<div class="bh-gl-grid">${center}<div class="bh-gl-sidebar">${left}${right}</div></div>`;
}

// ---- página dos planos -------------------------------------------------------------
const PLAN_COPY={
  livre:{price:"R$ 0",lead:"Para montar a guilda e jogar os campeonatos abertos.",items:["Até 12 integrantes","Times dentro da guilda","Taxa da guilda","Campeonatos abertos da BLACK HOLE"]},
  pro:{price:"",lead:"Para guildas que querem disputar prêmios maiores todo mês.",items:["Tudo do Livre","Campeonatos exclusivos Pro, só entre guildas assinantes","Selo de verificado no perfil do líder","Selo Pro na página da guilda","O dobro de vagas: até 24 integrantes","30 dias por pagamento, sem renovação automática"]}
};
function exclusiveTournaments(gameId){
  return store.all("SELECT id,title,starts_at,exclusive_tier,capacity,status,(SELECT COUNT(*) FROM registrations r WHERE r.tournament_id=t.id AND r.status IN ('pending','confirmed')) taken FROM tournaments t WHERE game_id=? AND exclusive_tier<>'' AND status IN ('open','closed') ORDER BY starts_at LIMIT 12",gameId);
}
function planPage(g,session){
  const owner=Boolean(session&&session.userId===g.owner_discord_id);
  const current=gt.plan(g.id),canSub=false;
  const price=gt.proPriceCents();
  const bal=owner?require("../../src/referrals").balance(String(session.userId)).available:0;
  const pixOk=owner&&require("../../src/wallet").canMove(String(session.userId));
  const game=findGame(g.game_id,{includeLegacy:true});
  const card=p=>{
    const copy=PLAN_COPY[p.id],isCurrent=current.id===p.id,hi=p.id==="pro";
    let action;
    if(p.id==="pro"&&owner){
      // Pagar (ou renovar: soma 30 dias ao vencimento). Saldo paga na hora; Pix cai na carteira e paga sozinho.
      const enough=bal>=price;
      action=`<div class="bh-gq-pay">${isCurrent?`<span class="bh-gq-paystate">Ativo até <b>${h(fmtDay(current.renews_at))}</b></span>`:""}
       <form method="post" action="/guildas/plano/pagar" data-guild-form="refresh" data-bh-confirm="${h(money(price))} saem do seu saldo agora e a guilda ganha 30 dias de Pro${isCurrent?" a mais":""}." data-bh-confirm-title="${isCurrent?"Renovar":"Assinar"} o Pro?" data-bh-confirm-ok="Pagar ${h(money(price))}">${csrf(session)}${guildId(g.id)}<button type="submit" class="bh-gu-btn bh-gu-btn--primary"${enough?"":" disabled"}>${isCurrent?"Renovar":"Assinar"} com o saldo</button>
       <span class="bh-gu-note">${enough?"Seu saldo: "+h(money(bal)):"Saldo "+h(money(bal))+" · falta "+h(money(price-bal))}</span>${message()}</form>
       ${pixOk?`<form method="post" action="/guildas/plano/pix" data-guild-form="pix">${csrf(session)}${guildId(g.id)}<button type="submit" class="bh-gu-btn">Pagar com Pix</button><span class="bh-gu-note">Abre o Mercado Pago com ${h(money(price))}; ao cair, o Pro liga sozinho.</span>${message()}</form>`:""}</div>`;
    }
    else if(isCurrent)action=`<span class="bh-gu-btn bh-gq-current" aria-current="true">Plano atual</span>`;
    else if(!owner)action=`<span class="bh-gu-note">Só o líder assina o plano da guilda.</span>`;
    else if(p.id!=="livre"&&!canSub)action=`<span class="bh-gu-btn" aria-disabled="true">Em breve</span>`;
    else action=`<form method="post" action="/guildas/plano" data-guild-form="refresh">${csrf(session)}${guildId(g.id)}<input type="hidden" name="plan" value="${h(p.id)}">${button(p.id==="livre"?"Voltar para o Livre":"Assinar "+p.name+(canSub?" (teste)":""),{type:"submit",variant:hi?"primary":""})}${message()}</form>`;
    return `<article class="bh-gq-pcard bh-gu-glass${hi?" is-hi":""}${isCurrent?" is-current":""}">${hi?'<span class="bh-gq-ribbon">Mais escolhido</span>':""}
     <h2>${h(p.name)}</h2><p class="bh-gu-muted">${h(copy.lead)}</p><p class="bh-gq-price"><strong>${h(p.id==="pro"?money(price):copy.price)}</strong>${p.id==="livre"?"":"<span>/ mês</span>"}</p>${action}
     <ul>${copy.items.map(i=>`<li>${h(i)}</li>`).join("")}</ul></article>`;
  };
  const ex=exclusiveTournaments(g.game_id);
  const exList=ex.length?`<ul class="bh-gq-exlist">${ex.map(t=>{
    const need=gt.PLANS.find(p=>p.id==="pro"),ok=current.rank>=need.rank;
    return `<li class="bh-gu-glass"><span class="bh-gq-plan bh-gq-plan--pro">${h(need.name)}</span><a href="/torneio/${Number(t.id)}"><strong>${h(t.title)}</strong></a><span class="bh-gu-note">${h(fmtDay(t.starts_at))} · ${Number(t.taken)} de ${Number(t.capacity)} vagas</span><span class="bh-gq-ex-state ${ok?"is-ok":"is-lock"}">${ok?"Liberado para a sua guilda":"Precisa do plano "+h(need.name)}</span></li>`;}).join("")}</ul>`:'<p class="bh-gu-muted">Nenhum campeonato exclusivo aberto neste jogo agora.</p>';
  const body=`<div class="bh-guilds" data-guild-root data-guild-page="plans"><div class="bh-gu-wrap">
   <nav class="bh-gu-crumb" aria-label="Navegação"><a href="/guildas">Guildas</a><span aria-hidden="true">/</span><a href="/guilda/${Number(g.id)}">${h(g.name)}</a><span aria-hidden="true">/</span><span>Plano</span></nav>
   <header class="bh-gq-phead"><span class="bh-gu-eyebrow">Plano mensal da guilda</span><h1>Plano Pro da guilda</h1><p class="bh-gu-muted">A guilda assina por mês e libera campeonatos exclusivos, só entre guildas assinantes, com premiação mais alta. ${h(g.name)} está no plano <strong>${h(current.name)}</strong>${current.renews_at?" até "+h(fmtDay(current.renews_at)):""}.</p>
</header>
   <div class="bh-gq-plans">${gt.PLANS.map(card).join("")}</div>
   <section class="bh-gq-how bh-gu-glass"><div><h3>Selo de verificado</h3><p>Enquanto o Pro estiver em dia, o líder ganha o selo de verificado no perfil, no ranking e no cartão.</p></div><div><h3>Sem cobrança automática</h3><p>Cada pagamento vale 30 dias. Renovar antes soma ao vencimento: você não perde nenhum dia.</p></div><div><h3>Jogo limpo</h3><p>Hidra AC obrigatório e resultado homologado pela organização.</p></div></section>
   <section class="bh-gu-section"><div class="bh-gu-section-head"><h2>Campeonatos exclusivos de ${h(game?.name||"")}</h2></div>${exList}</section>
  </div></div>`;
  return c.page({title:"Plano · "+g.name,body,styles:["guildas.css","guild-times.css"],scripts:["ui/guildas.js"]});
}

/** Lê o formulário de time (starter_N / reserve_N) para gt.saveTeam. */
function teamFromForm(form,defaultGame){
  const get=k=>String(form.get(k)||"").trim();
  const gameId=get("game")||defaultGame,f=gt.format(gameId);
  const starters=Array.from({length:f.starters},(_,i)=>get("starter_"+(i+1))).filter(Boolean);
  const reserves=Array.from({length:f.reserves},(_,i)=>get("reserve_"+(i+1))).filter(Boolean);
  const dup=[...starters,...reserves].find((x,i,a)=>a.indexOf(x)!==i);
  if(dup)throw new Error("O mesmo jogador foi escolhido em duas vagas.");
  return {teamId:get("team_id")||null,name:form.get("name"),captainId:get("captain"),starters,reserves,gameId};
}
function splitFromForm(form){
  return Array.from({length:4},(_,i)=>({id:String(form.get("split_id_"+(i+1))||"").trim(),pct:String(form.get("split_pct_"+(i+1))||"").trim()}))
    .filter(x=>x.id||x.pct).map(x=>({id:x.id,pct:x.pct===""?NaN:Number(x.pct)}));
}

module.exports={guildTop,guildTeamsSection,planPage,planChip,teamFromForm,splitFromForm};
