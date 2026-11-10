"use strict";
/*
 * Perfil de jogador — PROTÓTIPO (Plano Mestre, Fase 7).
 * /admin/preview/perfil/:discordId. Inspirado no goatroyale: identidade +
 * perfis por jogo + estatísticas + guildas. Visitante vê só o que foi
 * oficialmente homologado (community.history publicOnly).
 */
const c=require("./index");
const {findGame}=require("../../src/games");
const community=require("../../src/community");
const profiles=require("../../src/profiles");
const {html:h,fmtDate}=require("../../src/security");

function summarize(rows){
  const tournaments=new Set();
  let kills=0,wins=0,best=null;
  for(const r of rows){
    tournaments.add(r.tournament_id);
    kills+=Number(r.player_kills||0);
    if(Number(r.placement)===1)wins++;
    if(best===null||Number(r.placement)<best)best=Number(r.placement);
  }
  return {matches:rows.length,tournaments:tournaments.size,kills,wins,best};
}

function playerProfile(discordId,{preview=false}={}){
  const account=community.account(discordId);
  if(!account)return c.page({title:"Jogador",body:`<section class="bh-section"><div class="bh-wrap">${
    c.emptyState({title:"Jogador não encontrado",text:"Ainda não existe um perfil vinculado a esta conta Discord.",action:c.button({label:"Ver guildas",variant:"gold",href:"/guildas"})})}</div></section>`});

  const avatar=community.avatarUrl(account);
  const gameProfiles=profiles.profilesFor(account.discord_id);
  const guilds=community.guildsFor(account.discord_id);
  const history=community.history(account.discord_id,{publicOnly:true});
  const stats=summarize(history);

  const hero=`<section class="bh-section bh-profile-hero"><div class="bh-wrap">
    <div class="bh-profile-head" data-reveal>
      <img class="bh-profile-avatar" src="${h(avatar)}" alt="Foto de ${h(account.display_name)}" referrerpolicy="no-referrer">
      <div class="bh-stack">
        <span class="bh-label">Jogador BLACK HOLE</span>
        <h1>${h(account.display_name)}</h1>
        ${account.bio?`<p class="bh-lead">${h(account.bio)}</p>`:""}
      </div>
    </div>
    <div class="bh-stats" data-reveal-group>
      <div class="bh-stat"><b class="bh-num">${stats.tournaments}</b><span>campeonatos</span></div>
      <div class="bh-stat"><b class="bh-num">${stats.matches}</b><span>partidas oficiais</span></div>
      <div class="bh-stat"><b class="bh-num">${stats.wins}</b><span>quedas em 1º</span></div>
      <div class="bh-stat"><b class="bh-num">${stats.kills}</b><span>abates</span></div>
      <div class="bh-stat"><b class="bh-num">${stats.best??"—"}</b><span>melhor colocação</span></div>
    </div></div></section>`;

  const perfis=gameProfiles.length?`<div class="bh-grid" data-reveal-group>${gameProfiles.map(p=>{
    const game=findGame(p.game_id,{includeLegacy:true});
    const meta=[p.ingame_id&&("ID: "+p.ingame_id),p.platform&&p.platform.toUpperCase(),p.region].filter(Boolean).join(" · ");
    return `<article class="bh-card"><div class="bh-row"><span class="bh-tag">${h(game?.tag||"—")}</span><h4>${h(p.nickname)}</h4></div>
      <p class="bh-muted">${h(game?.name||"Jogo não definido")}</p>${meta?`<p class="bh-card-meta">${h(meta)}</p>`:""}</article>`;}).join("")}</div>`
    : c.emptyState({title:"Nenhum perfil de jogo ainda",text:"Este jogador ainda não criou um perfil competitivo por jogo."});

  const guildas=guilds.length?`<div class="bh-grid" data-reveal-group>${guilds.map(c.guildCard).join("")}</div>`
    : c.emptyState({title:"Sem guildas",text:"Este jogador ainda não faz parte de uma guilda."});

  const historico=history.length?`<div class="bh-table-scroll" tabindex="0" role="region" aria-label="Histórico de partidas">
    <table class="bh-table"><caption>Histórico oficial</caption>
    <thead><tr><th scope="col">Jogo</th><th scope="col">Campeonato</th><th scope="col">Equipe</th>
      <th scope="col" class="is-num">Queda</th><th scope="col" class="is-num">Posição</th><th scope="col" class="is-num">Abates</th></tr></thead>
    <tbody>${history.slice(0,40).map(m=>`<tr><td>${h(findGame(m.game_id,{includeLegacy:true})?.name||"—")}</td>
      <td><a href="/torneio/${Number(m.tournament_id)}">${h(m.title)}</a></td><td>${h(m.team_name)}</td>
      <td class="is-num">${Number(m.round_no)}</td><td class="is-num">${Number(m.placement)}º</td>
      <td class="is-num">${Number(m.player_kills||0)}</td></tr>`).join("")}</tbody></table></div>`
    : c.emptyState({title:"Sem partidas homologadas",text:"Apenas quedas oficialmente homologadas aparecem no histórico público."});

  const block=(id,label,title,inner)=>`<section class="bh-section" id="${id}"><div class="bh-wrap">
    <div class="bh-stack" data-reveal><span class="bh-label">${h(label)}</span><h2>${h(title)}</h2></div><div>${inner}</div></div></section>`;

  const body=`${preview?'<div class="bh-preview-flag">Pré-visualização do perfil — ainda não publicada</div>':""}
    ${hero}
    ${block("perfis","Identidade competitiva","Perfis por jogo",perfis)}
    ${block("guildas","Comunidade","Guildas",guildas)}
    ${block("historico","Desempenho","Histórico",historico)}`;
  return c.page({title:account.display_name,description:`Perfil de ${account.display_name} na BLACK HOLE.`,body,motion:true});
}
module.exports={playerProfile};
