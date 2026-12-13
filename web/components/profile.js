"use strict";
/*
 * PERFIL de jogador (/perfil/:discordId).
 * Perfil remasterizado (hole-profile.js): cartão à esquerda e, à direita, HOLE LIST SYSTEM,
 * Redes e Carreira. Visitante vê só o histórico homologado (community.history publicOnly).
 */
const c=require("./index");
const {findGame}=require("../../src/games");
const community=require("../../src/community");
const profiles=require("../../src/profiles");
const {html:h}=require("../../src/security");
const identity=require("./identity");
const requestContext=require("../../src/request-context");
const ph=require("./player-hub");
const hp=require("./hole-profile");
const doar=require("./doar");
const hubData=require("../../src/player-hub");

function empty(title,text,link){
  return `<div class="bh-pg-empty"><strong>${h(title)}</strong><p>${h(text)}${link?` <a href="${h(link[1])}">${h(link[0])}</a>`:""}</p></div>`;
}
function playerProfile(discordId,{preview=false}={}){
  const account=community.account(discordId);
  if(!account)return c.page({title:"Jogador",styles:["pages.css"],body:`<div class="bh-pg"><section class="bh-pg-hero"><div class="bh-wrap">
    <h1 class="bh-pg-title">Jogador não encontrado</h1>
    <p class="bh-pg-lead">Ainda não existe um perfil vinculado a esta conta Discord.</p>
    <p class="bh-pg-meta">${c.button({label:"Ver guildas",href:"/guildas"})}</p></div></section></div>`});

  const avatar=community.avatarUrl(account);
  const gameProfiles=profiles.profilesFor(account.discord_id);
  const guilds=community.guildsFor(account.discord_id);
  const history=community.history(account.discord_id,{publicOnly:true});
  const competitiveRecords=community.competitiveRecordsFor(account.discord_id);
  const extras=identity.extrasOf(account);
  const hub=hubData.hub(account.discord_id);
  const achievements=hubData.achievementsFor(account.discord_id);
  const showcase=hubData.showcaseFor(achievements,hub.showcase);
  const career=hubData.careerOf(account.discord_id);
  const historico=history.length?`<div class="bh-table-scroll" tabindex="0" role="region" aria-label="Histórico de partidas">
    <table class="bh-table"><caption>Histórico oficial</caption>
    <thead><tr><th scope="col">Jogo</th><th scope="col">Campeonato</th><th scope="col">Equipe</th>
      <th scope="col" class="is-num">Queda</th><th scope="col" class="is-num">Posição</th><th scope="col" class="is-num">Abates</th></tr></thead>
    <tbody>${history.map(m=>`<tr><td>${h(findGame(m.game_id,{includeLegacy:true})?.name||"—")}</td>
      <td><a href="/torneio/${Number(m.tournament_id)}">${h(m.title)}</a></td><td>${h(m.team_name)}</td>
      <td class="is-num">${Number(m.round_no)}</td><td class="is-num">${Number(m.placement)}º</td>
      <td class="is-num">${Number(m.player_kills||0)}</td></tr>`).join("")}</tbody></table></div>`
    : empty("Sem partidas homologadas","Apenas quedas oficialmente homologadas aparecem no histórico público.");

  const guild=guilds[0]||null;
  // O dono vendo o próprio perfil público (pelo olhinho "Ver como público") ganha o botão
  // "Editar perfil", que volta para Meu perfil (dono, 2026-11-24). Visitantes não veem.
  const own=!preview&&requestContext.current()?.session?.userId===account.discord_id;
  // DOAR (dono, 13 Dez 2026): s\u00f3 no perfil de outra pessoa; sem login, o bot\u00e3o leva para entrar.
  // Dono, 13 Dez: o pr\u00f3prio jogador tamb\u00e9m v\u00ea o DOAR (pr\u00e9via do cart\u00e3o, sem doar).
  const canDonate=!preview;
  const logged=Boolean(requestContext.current()?.session?.userId);
  const donateBtn=canDonate?doar.button({logged,profileId:account.discord_id}):"";
  const body=`${preview?'<div class="bh-preview-flag">Pré-visualização do perfil — ainda não publicada</div>':""}
  <div class="bh-dash bh-dash--public bh-dash--hl">
    <div class="bh-dash-scene" aria-hidden="true"></div>
    <div class="bh-wrap bh-dash-body bh-ph">
      ${hp.layout({account,avatar,guild,extras,hub,achievements,showcase,career,gameProfiles,records:competitiveRecords,
        editable:false,ownPublic:own,donateBtn,highlights:extras.highlights,historyHtml:historico,historyCount:null})}
    </div>
  </div>
  ${ph.cardModal({own,profileId:account.discord_id})}
  ${identity.socialsModal(extras)}
  ${canDonate&&logged?doar.modal({account,hub,own}):""}`;
  return c.page({title:account.display_name,description:`Perfil de ${account.display_name} na BLACK HOLE.`,body,
    styles:["pages.css","account.css","identity.css","player.css","player-hub.css","doar.css"],scripts:["ui/identity.js","ui/player.js","ui/player-hub.js","ui/doar.js"]});
}
module.exports={playerProfile};
