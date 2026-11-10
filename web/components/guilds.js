"use strict";
/*
 * Guildas — PROTÓTIPO (Plano Mestre, Fase 7).
 * /admin/preview/guildas e /admin/preview/guilda/:id. Diretório (minhas
 * guildas + criar/entrar + explorar por jogo) e página da guilda (membros +
 * controles do líder). Posta nos endpoints que já existem em account-http.js.
 */
const c=require("./index");
const {GAMES,findGame}=require("../../src/games");
const community=require("../../src/community");
const {html:h}=require("../../src/security");

const csrf=s=>`<input type="hidden" name="csrf" value="${h(s.csrf)}">`;
const avatar=u=>community.avatarUrl({discord_id:u.discord_id,avatar_hash:u.avatar_hash});

function guildDirectory(session,selectedGame="",{preview=false}={}){
  const game=findGame(selectedGame)?selectedGame:"";
  const mine=community.guildsFor(session.userId);
  const browse=(game?[findGame(game)]:GAMES).flatMap(g=>community.guildsByGame(g.id));
  const createForm=c.glassCard(`<div class="bh-stack"><h4>Criar guilda</h4>
    <p class="bh-muted">Sua conta Discord será a líder. Até 3 guildas por líder.</p>
    <form class="bh-stack" method="post" action="/guildas/criar">${csrf(session)}
      <div class="bh-field"><label for="g-name">Nome</label><input class="bh-input" id="g-name" name="name" required minlength="3" maxlength="48" placeholder="Ex.: Black Hole"></div>
      <div class="bh-row"><div class="bh-field"><label for="g-tag">TAG</label><input class="bh-input" id="g-tag" name="tag" required minlength="2" maxlength="6" placeholder="BHL"></div>
      <div class="bh-field"><label for="g-game">Jogo</label><select class="bh-input" id="g-game" name="game" required><option value="" disabled${game?"":" selected"}>Escolha</option>${GAMES.map(x=>`<option value="${h(x.id)}"${game===x.id?" selected":""}>${h(x.name)}</option>`).join("")}</select></div></div>
      <div class="bh-field"><label for="g-desc">Descrição</label><textarea class="bh-input" id="g-desc" name="description" rows="3" maxlength="300" placeholder="Apresente seu clã"></textarea></div>
      ${c.button({label:"Criar minha guilda",variant:"gold",type:"submit"})}</form></div>`,{tone:"solid"});
  const joinForm=c.glassCard(`<div class="bh-stack"><h4>Entrar com convite</h4>
    <p class="bh-muted">Peça ao líder o código privado de convite.</p>
    <form class="bh-stack" method="post" action="/guildas/entrar">${csrf(session)}
      <div class="bh-field"><label for="g-inv">Código de convite</label><input class="bh-input" id="g-inv" name="invite" required minlength="32" maxlength="32" autocomplete="off" placeholder="Cole o convite"></div>
      ${c.button({label:"Entrar na guilda",type:"submit"})}</form></div>`,{tone:"solid"});
  const filters=`<div class="bh-row"><a class="bh-tag" href="/guildas">Todos</a>${GAMES.map(g=>`<a class="bh-tag" href="/guildas?game=${h(g.id)}">${h(g.name)}</a>`).join("")}</div>`;

  const body=`${preview?'<div class="bh-preview-flag">Pré-visualização de Guildas — ainda não publicada</div>':""}
  <section class="bh-section"><div class="bh-wrap">
    <div class="bh-stack" data-reveal><span class="bh-label">Comunidade</span><h1>Guildas do VOID</h1>
      <p class="bh-lead">Crie seu clã, escolha seu jogo e convide jogadores pelo Discord.</p></div>
    <div class="bh-stack" data-reveal><h2>Minhas guildas</h2>
      ${mine.length?`<div class="bh-grid">${mine.map(c.guildCard).join("")}</div>`:c.emptyState({title:"Nenhuma guilda ainda",text:"Crie a primeira ou use um convite abaixo."})}</div>
    <div class="bh-grid">${createForm}${joinForm}</div>
    <div class="bh-stack" data-reveal><h2>Explorar guildas</h2>${filters}
      ${browse.length?`<div class="bh-grid">${browse.map(c.guildCard).join("")}</div>`:c.emptyState({title:"Nenhuma guilda neste filtro",text:"Seja a primeira guilda deste jogo."})}</div>
  </div></section>`;
  return c.page({title:"Guildas",body});
}

function guildPage(g,session,{preview=false,invite=null}={}){
  const members=community.guildMembers(g.id);
  // Convite recém-gerado: aparece UMA vez, logo após criar a guilda ou girar o código.
  const invitePanel=invite?c.glassCard(`<div class="bh-stack"><h4>Convite criado — copie agora</h4>
    <p class="bh-muted">Este código aparece só nesta tela. Compartilhe apenas com quem você quer convidar.</p>
    <input class="bh-input" aria-label="Código privado de convite" readonly value="${h(invite)}"></div>`,{tone:"solid"}):"";
  const role=session?community.member(g.id,session.userId):null;
  const owner=session&&session.userId===g.owner_discord_id;
  const game=findGame(g.game_id,{includeLegacy:true});
  const memberRows=members.map(u=>`<div class="bh-card bh-member-card">
    <img class="bh-member-avatar" loading="lazy" referrerpolicy="no-referrer" alt="Foto de ${h(u.display_name)}" src="${h(avatar(u))}">
    <div class="bh-stack"><a href="/perfil/${h(u.discord_id)}"><b>${h(u.display_name)}</b></a>
      <small class="bh-muted">@${h(u.username)} · ${u.role==="owner"?"Líder":"Integrante"}</small></div>
    ${owner&&u.role!=="owner"?`<form method="post" action="/guildas/remover">${csrf(session)}<input type="hidden" name="id" value="${g.id}"><input type="hidden" name="user" value="${h(u.discord_id)}">${c.button({label:"Remover",variant:"ghost",type:"submit"})}</form>`:""}</div>`).join("");

  const ownerPanel=owner?`<section class="bh-section"><div class="bh-wrap">
    <div class="bh-stack" data-reveal><span class="bh-label">Liderança</span><h2>Gerenciar guilda</h2></div>
    <div class="bh-grid">
      ${c.glassCard(`<div class="bh-stack"><h4>Convite</h4><p class="bh-muted">Gerar um novo convite revoga o anterior.</p>
        <form method="post" action="/guildas/convite">${csrf(session)}<input type="hidden" name="id" value="${g.id}">${c.button({label:"Gerar novo convite",variant:"gold",type:"submit"})}</form></div>`,{tone:"solid"})}
      ${c.glassCard(`<div class="bh-stack"><h4>Editar identidade</h4>
        <form class="bh-stack" method="post" action="/guildas/editar">${csrf(session)}<input type="hidden" name="id" value="${g.id}">
          <div class="bh-field"><label>Nome</label><input class="bh-input" name="name" maxlength="48" required value="${h(g.name)}"></div>
          <div class="bh-row"><div class="bh-field"><label>TAG</label><input class="bh-input" name="tag" maxlength="6" required value="${h(g.tag)}"></div>
          <div class="bh-field"><label>Jogo</label><select class="bh-input" name="game" required>${GAMES.map(x=>`<option value="${h(x.id)}"${g.game_id===x.id?" selected":""}>${h(x.name)}</option>`).join("")}</select></div></div>
          <div class="bh-field"><label>Descrição</label><textarea class="bh-input" name="description" rows="2" maxlength="300">${h(g.description)}</textarea></div>
          ${c.button({label:"Salvar",type:"submit"})}</form></div>`,{tone:"solid"})}
      ${c.glassCard(`<div class="bh-stack"><h4>Encerrar guilda</h4><p class="bh-muted">Remova os outros integrantes antes. Digite a TAG para confirmar.</p>
        <form class="bh-stack" method="post" action="/guildas/excluir">${csrf(session)}<input type="hidden" name="id" value="${g.id}">
          <div class="bh-field"><label>Confirme a TAG ${h(g.tag)}</label><input class="bh-input" name="confirm_tag" maxlength="6" required autocomplete="off"></div>
          ${c.button({label:"Excluir definitivamente",variant:"danger",type:"submit"})}</form></div>`,{tone:"solid"})}
    </div></div></section>`:"";
  const leave=role&&!owner?`<section class="bh-section"><div class="bh-wrap">
    <form method="post" action="/guildas/sair">${csrf(session)}<input type="hidden" name="id" value="${g.id}">${c.button({label:"Sair da guilda",variant:"ghost",type:"submit"})}</form></div></section>`:"";
  const joinHint=!role?`<section class="bh-section"><div class="bh-wrap">${c.emptyState({title:"Quer entrar?",text:"Peça ao líder o código de convite e entre pela página de guildas.",action:c.button({label:"Ir para guildas",href:"/guildas"})})}</div></section>`:"";

  const body=`${preview?'<div class="bh-preview-flag">Pré-visualização da guilda — ainda não publicada</div>':""}
  <section class="bh-section bh-profile-hero"><div class="bh-wrap">
    <nav class="bh-breadcrumb"><a href="/guildas">Guildas</a> <span aria-hidden="true">/</span> ${h(game?.name||"Jogo")}</nav>
    <div class="bh-stack" data-reveal><div class="bh-row"><span class="bh-tag">${h(g.tag)}</span><h1>${h(g.name)}</h1></div>
      ${g.description?`<p class="bh-lead">${h(g.description)}</p>`:""}
      <p class="bh-muted">${h(game?.name||"Jogo")} · Líder ${h(g.owner_name)} · ${members.length} membro(s)</p></div>
  </div></section>
  ${invitePanel?`<section class="bh-section"><div class="bh-wrap">${invitePanel}</div></section>`:""}
  <section class="bh-section"><div class="bh-wrap">
    <div class="bh-stack" data-reveal><span class="bh-label">Elenco</span><h2>Integrantes</h2></div>
    <div class="bh-grid" data-reveal-group>${memberRows}</div></div></section>
  ${ownerPanel}${leave}${joinHint}`;
  return c.page({title:g.name,body});
}
module.exports={guildDirectory,guildPage};
