"use strict";
/*
 * PERFIL de jogador (/perfil/:discordId, preview em /admin/preview/perfil/:id).
 * Recriado no visual minimalista (web/pages.css): identidade sobre o buraco
 * negro 3D, estatísticas em números grandes e listas limpas. Visitante vê só o
 * que foi oficialmente homologado (community.history publicOnly).
 */
const c=require("./index");
const {findGame}=require("../../src/games");
const community=require("../../src/community");
const profiles=require("../../src/profiles");
const {html:h}=require("../../src/security");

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
const sectionHead=(title,n)=>`<div class="bh-pg-section-head"><h2>${h(title)}</h2>${n!=null?`<span class="bh-pg-count">${String(n).padStart(2,"0")}</span>`:""}</div>`;
function empty(title,text,link){
  return `<div class="bh-pg-empty"><strong>${h(title)}</strong><p>${h(text)}${link?` <a href="${h(link[1])}">${h(link[0])}</a>`:""}</p></div>`;
}
function guildRow(g){
  const game=findGame(g.game_id,{includeLegacy:true});
  const members=Number(g.member_count)||0;
  return `<a class="bh-pg-row" href="/guilda/${Number(g.id)}">
    <span class="bh-pg-tag">${h(g.tag)}</span>
    <span class="bh-pg-row-body"><span class="bh-pg-row-title">${h(g.name)}</span>
      <span class="bh-pg-row-sub">${h(game?.name||"Jogo")}<span>${members} ${members===1?"membro":"membros"}</span></span></span>
  </a>`;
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
  const stats=summarize(history);
  const statCells=[[stats.tournaments,"campeonatos"],[stats.matches,"partidas oficiais"],
    [stats.wins,"quedas em 1º"],[stats.kills,"abates"],[stats.best??"—","melhor colocação"]];

  const perfis=gameProfiles.length?`<div class="bh-pg-list">${gameProfiles.map(p=>{
    const game=findGame(p.game_id,{includeLegacy:true});
    const meta=[p.ingame_id&&("ID: "+p.ingame_id),p.platform&&p.platform.toUpperCase(),p.region].filter(Boolean).join(" · ");
    return `<div class="bh-pg-chip"><div class="bh-pg-chip-top"><span class="bh-pg-tag">${h(game?.tag||"—")}</span>
      <span class="bh-pg-chip-nick">${h(p.nickname)}</span><span class="bh-pg-chip-game">${h(game?.name||"Jogo não definido")}</span></div>
      ${meta?`<p class="bh-pg-chip-meta">${h(meta)}</p>`:""}</div>`;}).join("")}</div>`
    : empty("Nenhum perfil de jogo ainda","Este jogador ainda não criou um perfil competitivo por jogo.");

  const guildas=guilds.length?`<div class="bh-pg-list">${guilds.map(guildRow).join("")}</div>`
    : empty("Sem guildas","Este jogador ainda não faz parte de uma guilda.");

  const historico=history.length?`<div class="bh-table-scroll" tabindex="0" role="region" aria-label="Histórico de partidas">
    <table class="bh-table"><caption>Histórico oficial</caption>
    <thead><tr><th scope="col">Jogo</th><th scope="col">Campeonato</th><th scope="col">Equipe</th>
      <th scope="col" class="is-num">Queda</th><th scope="col" class="is-num">Posição</th><th scope="col" class="is-num">Abates</th></tr></thead>
    <tbody>${history.slice(0,40).map(m=>`<tr><td>${h(findGame(m.game_id,{includeLegacy:true})?.name||"—")}</td>
      <td><a href="/torneio/${Number(m.tournament_id)}">${h(m.title)}</a></td><td>${h(m.team_name)}</td>
      <td class="is-num">${Number(m.round_no)}</td><td class="is-num">${Number(m.placement)}º</td>
      <td class="is-num">${Number(m.player_kills||0)}</td></tr>`).join("")}</tbody></table></div>`
    : empty("Sem partidas homologadas","Apenas quedas oficialmente homologadas aparecem no histórico público.");

  const body=`${preview?'<div class="bh-preview-flag">Pré-visualização do perfil — ainda não publicada</div>':""}
  <div class="bh-pg">
    <section class="bh-pg-hero bh-pg-hero--scene">
      <div class="bh-pg-scene" aria-hidden="true"><div class="bh-pg-bh" data-blackhole data-bh-mode="dashboard"></div></div>
      <div class="bh-pg-scrim" aria-hidden="true"></div>
      <div class="bh-wrap" data-reveal="fade">
        <div class="bh-pg-head">
          <img class="bh-pg-avatar" src="${h(avatar)}" alt="Foto de ${h(account.display_name)}" referrerpolicy="no-referrer">
          <h1 class="bh-pg-title">${h(account.display_name)}</h1>
        </div>
        ${account.bio?`<p class="bh-pg-lead">${h(account.bio)}</p>`:""}
        <div class="bh-pg-stats">${statCells.map(([v,l])=>`<div class="bh-pg-stat"><b>${h(String(v))}</b><span>${h(l)}</span></div>`).join("")}</div>
      </div>
    </section>
    <div class="bh-wrap bh-pg-body">
      <section class="bh-pg-section" id="perfis">${sectionHead("Perfis por jogo",gameProfiles.length)}<div>${perfis}</div></section>
      <section class="bh-pg-section" id="guildas">${sectionHead("Guildas",guilds.length)}<div>${guildas}</div></section>
      <section class="bh-pg-section" id="historico">${sectionHead("Histórico")}<div>${historico}</div></section>
    </div>
  </div>`;
  return c.page({title:account.display_name,description:`Perfil de ${account.display_name} na BLACK HOLE.`,body,styles:["pages.css"],modules:["motion/blackhole.js"]});
}
module.exports={playerProfile};
