"use strict";
/*
 * Minha conta — conta real e preview da organização em /admin/preview/conta.
 * Inclui o formulário de PERFIL POR JOGO que faltava (posta em /perfil/jogo).
 * Só a própria pessoa vê sua conta; o preview usa a sessão da organização.
 */
const c=require("./index");
const {GAMES,findGame}=require("../../src/games");
const community=require("../../src/community");
const profiles=require("../../src/profiles");
const {PLATFORMS,REGIONS}=profiles;
const {html:h,fmtDate}=require("../../src/security");

const csrf=s=>`<input type="hidden" name="csrf" value="${h(s.csrf)}">`;
const opt=(value,label,sel)=>`<option value="${h(value)}"${sel===value?" selected":""}>${h(label)}</option>`;

function profileForm(session,existing){
  const taken=new Set(profiles.profilesFor(session.userId).map(p=>p.game_id));
  // No modo "novo", só oferece jogos sem perfil ainda; no modo "editar", trava o jogo.
  const options=GAMES.filter(g=>existing?g.id===existing.game_id:!taken.has(g.id));
  if(!options.length&&!existing)return "";
  const p=existing||{};
  const gameField=existing
    ? `<input type="hidden" name="game" value="${h(existing.game_id)}"><p class="bh-label">${h(findGame(existing.game_id)?.name||existing.game_id)}</p>`
    : `<select class="bh-input" name="game" required><option value="" disabled selected>Escolha o jogo</option>${options.map(g=>opt(g.id,g.name)).join("")}</select>`;
  return `<form class="bh-stack" method="post" action="/perfil/jogo">${csrf(session)}
    <div class="bh-field"><label>Jogo</label>${gameField}</div>
    <div class="bh-field"><label for="nick-${h(p.game_id||"novo")}">Apelido no jogo</label>
      <input class="bh-input" id="nick-${h(p.game_id||"novo")}" name="nickname" required minlength="2" maxlength="32" value="${h(p.nickname||"")}" placeholder="Seu nome competitivo"></div>
    <div class="bh-field"><label>ID no jogo (opcional)</label><input class="bh-input" name="ingame_id" maxlength="40" value="${h(p.ingame_id||"")}" placeholder="Ex.: Nome#BR1"></div>
    <div class="bh-row">
      <div class="bh-field"><label>Plataforma</label><select class="bh-input" name="platform"><option value="">—</option>${PLATFORMS.map(x=>opt(x,x.toUpperCase(),p.platform)).join("")}</select></div>
      <div class="bh-field"><label>Região</label><select class="bh-input" name="region"><option value="">—</option>${REGIONS.map(x=>opt(x,x,p.region)).join("")}</select></div>
    </div>
    ${c.button({label:existing?"Salvar perfil":"Criar perfil",variant:"gold",type:"submit"})}</form>`;
}

function myAccount(session,{preview=false}={}){
  const account=community.account(session.userId);
  const gameProfiles=profiles.profilesFor(session.userId);
  const guilds=community.guildsFor(session.userId);
  const registrations=community.registrationsFor(session.userId);

  const profileCards=gameProfiles.map(p=>{
    const game=findGame(p.game_id,{includeLegacy:true});
    return c.glassCard(`<div class="bh-stack"><div class="bh-row"><span class="bh-tag">${h(game?.tag||"—")}</span><h4>${h(p.nickname)}</h4></div>
      <p class="bh-muted">${h(game?.name||"Jogo")}${p.region?" · "+h(p.region):""}${p.platform?" · "+h(p.platform.toUpperCase()):""}</p>
      <details class="bh-inline-form"><summary class="bh-label">Editar</summary>${profileForm(session,p)}
        <form method="post" action="/perfil/jogo/remover">${csrf(session)}<input type="hidden" name="game" value="${h(p.game_id)}">
          ${c.button({label:"Remover perfil",variant:"danger",type:"submit"})}</form></details>`,{tone:"solid"});
  }).join("");

  const addForm=profileForm(session,null);
  const regRows=registrations.length?`<div class="bh-stack">${registrations.map(r=>`<a class="bh-card" href="/torneio/${Number(r.tournament_id)}">
    ${c.status(r.status==="confirmed"?"open":"closed")}<h4>${h(r.title)}</h4>
    <p class="bh-card-meta"><span>${h(findGame(r.game_id,{includeLegacy:true})?.name||"Jogo")}</span><span>Equipe: ${h(r.team_name)}</span></p></a>`).join("")}</div>`
    : c.emptyState({title:"Sem inscrições",text:"Você ainda não inscreveu uma equipe. Encontre um campeonato aberto.",action:c.button({label:"Ver jogos",variant:"ghost",href:"/#jogos"})});

  const body=`${preview?'<div class="bh-preview-flag">Pré-visualização de Minha conta — ainda não publicada</div>':""}
  <div class="bh-account-stage" data-bh-stage>
  <div class="bh-bh" data-blackhole data-bh-mode="dashboard" aria-hidden="true"></div>
  <div class="bh-account-content">
  <section class="bh-section bh-profile-hero"><div class="bh-wrap">
    <div class="bh-profile-head" data-reveal>
      <img class="bh-profile-avatar" src="${h(community.avatarUrl(account))}" alt="Sua foto" referrerpolicy="no-referrer">
      <div class="bh-stack"><span class="bh-label">Minha conta</span><h1>${h(account.display_name)}</h1>
        <p class="bh-muted">Entrou com Discord. Nenhuma senha é guardada.</p></div></div>
  </div></section>
  <section class="bh-section"><div class="bh-wrap">
    <div class="bh-stack" data-reveal><span class="bh-label">Identidade competitiva</span><h2>Perfis por jogo</h2>
      <p class="bh-muted">Crie um perfil por jogo para aparecer no ranking e ser encontrado por guildas.</p></div>
    <div class="bh-grid">${profileCards}</div>
    ${addForm?c.glassCard(`<div class="bh-stack"><h4>Adicionar perfil de jogo</h4>${addForm}</div>`,{tone:"solid"}):'<p class="bh-muted">Você já tem perfil em todos os jogos disponíveis.</p>'}
  </div></section>
  <section class="bh-section"><div class="bh-wrap">
    <div class="bh-stack" data-reveal><span class="bh-label">Comunidade</span><h2>Minhas guildas</h2></div>
    <div>${guilds.length?`<div class="bh-grid">${guilds.map(c.guildCard).join("")}</div>`:c.emptyState({title:"Nenhuma guilda",text:"Crie uma guilda ou entre com um convite.",action:c.button({label:"Ir para guildas",variant:"gold",href:"/guildas"})})}</div>
  </div></section>
  <section class="bh-section"><div class="bh-wrap">
    <div class="bh-stack" data-reveal><span class="bh-label">Competição</span><h2>Minhas inscrições</h2></div><div>${regRows}</div>
  </div></section>
  </div></div>`;
  return c.page({title:"Minha conta",body,modules:["motion/blackhole.js"]});
}
module.exports={myAccount};
