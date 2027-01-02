"use strict";
/*
 * PERFIL de jogador (/perfil/:discordId).
 * Mesmo desenho do Meu perfil (hole-profile.js, modelo Abas de 2 Jan 2027). Visitante vê só o histórico homologado (community.history publicOnly).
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
  // Carreira: uma linha por queda homologada (foto, campeonato, equipe, queda, abates e posição).
  const historico=history.length?`<div class="bh-dash-hist" aria-label="Histórico oficial">${history.map(m=>{const k=Number(m.player_kills||0),pos=Number(m.placement)||0;
    return `<a class="bh-hist-row" href="/torneio/${Number(m.tournament_id)}">${hp.fotoCamp(m)}<span class="bh-hist-body"><span class="bh-hist-title">${h(m.title)}</span><span class="bh-hist-meta">Queda ${Number(m.round_no)} · ${k} ${k===1?"abate":"abates"} · ${h(m.team_name)} · ${h(findGame(m.game_id,{includeLegacy:true})?.name||"—")}</span></span><span class="bh-hist-result" data-result="${pos===1?"win":"loss"}">${pos?`${pos}º lugar`:"—"}</span></a>`;}).join("")}</div>`
    : empty("Sem partidas homologadas","Apenas quedas oficialmente homologadas aparecem no histórico público.");

  // Resumo: os 4 últimos campeonatos homologados, com a melhor posição da equipe e os abates do jogador somados.
  const porCamp=new Map();
  for(const m of history){const k=Number(m.tournament_id),x=porCamp.get(k)||{id:k,title:m.title,game_id:m.game_id,team:m.team_name,melhor:99,abates:0};x.melhor=Math.min(x.melhor,Number(m.placement)||99);x.abates+=Number(m.player_kills||0);porCamp.set(k,x);}
  const ultimos=[...porCamp.values()].slice(0,4).map(x=>`<a class="bh-hist-row" href="/torneio/${x.id}">${hp.fotoCamp(x)}<span class="bh-hist-body"><span class="bh-hist-title">${h(x.title)}</span><span class="bh-hist-meta">${h(x.team)} · ${x.abates} ${x.abates===1?"abate":"abates"}</span></span><span class="bh-hist-result" data-result="${x.melhor===1?"win":"loss"}">${x.melhor===99?"—":`${x.melhor}º lugar`}</span></a>`).join("");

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
  <div class="bh-dash bh-dash--public bh-pf-pg">
    <div class="bh-wrap bh-dash-body bh-ph">
      ${hp.layout({account,avatar,guild,extras,hub,achievements,showcase,career,gameProfiles,records:competitiveRecords,
        editable:false,ownPublic:own,donateBtn,highlights:extras.highlights,historyHtml:historico,historyCount:porCamp.size,
        ultimosHtml:ultimos?`<div class="bh-dash-hist is-curta">${ultimos}</div>`:'<p class="bh-pf-vazio">Nenhum campeonato oficial ainda.</p>'})}
    </div>
  </div>
  ${ph.cardModal({own,profileId:account.discord_id})}
  ${identity.socialsModal(extras)}
  ${canDonate&&logged?doar.modal({account,hub,own}):""}`;
  return c.page({title:account.display_name,description:`Perfil de ${account.display_name} na BLACK HOLE.`,body,
    styles:["pages.css","account.css","identity.css","player-hub.css","doar.css","perfil.css"],scripts:["ui/identity.js","ui/player.js","ui/player-hub.js","ui/doar.js"]});
}
module.exports={playerProfile};
