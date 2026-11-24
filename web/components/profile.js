"use strict";
/*
 * PERFIL de jogador (/perfil/:discordId, preview em /admin/preview/perfil/:id).
 * Identidade sobre o buraco negro 3D: avatar com assinatura Singularity (emblema
 * único por ID do Discord), nome, guilda e redes sociais em modal. A Ficha
 * Profissional (idade, aparelho, país, estado e selos de atuação) é só leitura.
 * Perfis de jogo e conquistas ficam abaixo; visitante vê só o histórico homologado
 * (community.history publicOnly) e campeonatos já confirmados.
 */
const c=require("./index");
const {findGame}=require("../../src/games");
const community=require("../../src/community");
const profiles=require("../../src/profiles");
const {html:h}=require("../../src/security");
const {competitiveBlock}=require("./player-competitive");
const identity=require("./identity");
const requestContext=require("../../src/request-context");

const sectionHead=(title,n)=>`<div class="bh-pg-section-head"><h2>${h(title)}</h2>${n!=null?`<span class="bh-pg-count">${String(n).padStart(2,"0")}</span>`:""}</div>`;
function empty(title,text,link){
  return `<div class="bh-pg-empty"><strong>${h(title)}</strong><p>${h(text)}${link?` <a href="${h(link[1])}">${h(link[0])}</a>`:""}</p></div>`;
}
// Ficha Profissional (grid idade/aparelho/país/estado + selos), acima das abas.
function fichaGrid(account,extras){
  const p=account&&account.profile&&typeof account.profile==="object"?account.profile:{};
  const roles=Array.isArray(p.roles)?p.roles:[];
  const vazio=t=>`<span class="bh-id-empty">${h(t)}</span>`;
  const txt=v=>(typeof v==="string"&&v.trim())?`<b class="bh-num">${h(v.trim())}</b>`:vazio("Não informado");
  const idade=extras.age===null?vazio("Não informada"):`<b class="bh-num">${extras.age}</b> anos`;
  const badges=[roles.includes("creator")?'<span class="bh-fp-badge" data-role="creator">Criador de conteúdo</span>':"",roles.includes("pro")?'<span class="bh-fp-badge" data-role="pro">Jogador profissional</span>':""].filter(Boolean).join("");
  return `<div class="bh-fp"><dl class="bh-fp-grid">
    <div><dt>Idade</dt><dd>${idade}</dd></div><div><dt>Aparelho</dt><dd>${txt(p.device)}</dd></div>
    <div><dt>País</dt><dd>${txt(p.country)}</dd></div><div><dt>Estado</dt><dd>${txt(p.state)}</dd></div></dl>
    ${badges?`<div class="bh-fp-roles">${badges}</div>`:""}${identity.setupBlock(account)}</div>`;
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
  const edit=own?`<a class="bh-id-public bh-id-edit" href="/minha-conta"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4Z"/><path d="m13.5 6.5 4 4"/></svg><span>Editar perfil</span></a>`:"";
  const body=`${preview?'<div class="bh-preview-flag">Pré-visualização do perfil — ainda não publicada</div>':""}
  <div class="bh-dash bh-dash--public">
    <div class="bh-dash-scene" aria-hidden="true"></div>
    <section class="bh-dash-hero">
      <div class="bh-wrap bh-dash-hero-inner">
        <div class="bh-dash-card">
          ${identity.identityCard({account,avatar,guild})}
          ${edit}
          ${account.bio?`<p class="bh-dash-bio">${h(account.bio)}</p>`:""}
        </div>
      </div>
    </section>
    <div class="bh-wrap bh-dash-body">
      <section class="bh-dash-sec" id="ficha" aria-labelledby="ficha-title">
        <div class="bh-dash-sec-head"><h2 id="ficha-title">Ficha Profissional</h2></div>
        ${fichaGrid(account,extras)}
      </section>
      ${extras.highlights.length?`<section class="bh-dash-sec" id="highlights" aria-labelledby="highlights-title">
        <div class="bh-dash-sec-head"><h2 id="highlights-title">Highlights</h2><span class="bh-dash-count">${String(extras.highlights.length).padStart(2,"0")}</span></div>
        ${identity.highlightsGrid(extras.highlights)}
      </section>`:""}
      ${competitiveBlock({gameProfiles,extras,records:competitiveRecords})}
      <section class="bh-dash-sec bh-player-history" id="historico" aria-labelledby="historico-title">
        <div class="bh-dash-sec-head"><h2 id="historico-title">Histórico de campeonatos</h2></div>${historico}
      </section>
    </div>
  </div>
  ${identity.socialsModal(extras)}`;
  return c.page({title:account.display_name,description:`Perfil de ${account.display_name} na BLACK HOLE.`,body,
    styles:["pages.css","account.css","identity.css","player.css"],scripts:["ui/identity.js","ui/player.js"]});
}
module.exports={playerProfile};
