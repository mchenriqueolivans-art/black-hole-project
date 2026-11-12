"use strict";
/*
 * GUILDAS — diretório (/guildas, /admin/preview/guildas) e página da guilda
 * (/guilda/:id). Recriado no visual minimalista (web/pages.css): heróis
 * tipográficos, listas-linha com fios e formulários limpos — sem cartões de
 * vidro. Posta nos mesmos endpoints de account-http.js; nada do backend muda.
 */
const c=require("./index");
const {GAMES,findGame}=require("../../src/games");
const community=require("../../src/community");
const {html:h}=require("../../src/security");

const csrf=s=>`<input type="hidden" name="csrf" value="${h(s.csrf)}">`;
const avatar=u=>community.avatarUrl({discord_id:u.discord_id,avatar_hash:u.avatar_hash});
const opt=(g,sel)=>`<option value="${h(g.id)}"${sel===g.id?" selected":""}>${h(g.name)}</option>`;

function guildRow(g){
  const game=findGame(g.game_id,{includeLegacy:true});
  const members=Number(g.member_count)||0;
  return `<a class="bh-pg-row" href="/guilda/${Number(g.id)}">
    <span class="bh-pg-tag">${h(g.tag)}</span>
    <span class="bh-pg-row-body"><span class="bh-pg-row-title">${h(g.name)}</span>
      <span class="bh-pg-row-sub">${h(game?.name||"Jogo")}<span>${members} ${members===1?"membro":"membros"}</span></span></span>
  </a>`;
}
function sectionHead(title,n){
  return `<div class="bh-pg-section-head"><h2>${h(title)}</h2>${n!=null?`<span class="bh-pg-count">${String(n).padStart(2,"0")}</span>`:""}</div>`;
}
function empty(title,text,link){
  return `<div class="bh-pg-empty"><strong>${h(title)}</strong><p>${h(text)}${link?` <a href="${h(link[1])}">${h(link[0])}</a>`:""}</p></div>`;
}

function guildDirectory(session,selectedGame="",{preview=false}={}){
  const game=findGame(selectedGame)?selectedGame:"";
  const mine=community.guildsFor(session.userId);
  const browse=(game?[findGame(game)]:GAMES).flatMap(g=>community.guildsByGame(g.id));

  const createBlock=`<div class="bh-pg-block"><h3>Criar guilda</h3>
    <p>Sua conta Discord será a líder. Até 3 guildas por líder.</p>
    <form class="bh-stack" method="post" action="/guildas/criar">${csrf(session)}
      <div class="bh-field"><label for="g-name">Nome</label><input class="bh-input" id="g-name" name="name" required minlength="3" maxlength="48" placeholder="Ex.: Black Hole"></div>
      <div class="bh-row"><div class="bh-field"><label for="g-tag">TAG</label><input class="bh-input" id="g-tag" name="tag" required minlength="2" maxlength="6" placeholder="BHL"></div>
      <div class="bh-field"><label for="g-game">Jogo</label><select class="bh-input" id="g-game" name="game" required><option value="" disabled${game?"":" selected"}>Escolha</option>${GAMES.map(x=>opt(x,game)).join("")}</select></div></div>
      <div class="bh-field"><label for="g-desc">Descrição</label><textarea class="bh-input" id="g-desc" name="description" rows="3" maxlength="300" placeholder="Apresente seu clã"></textarea></div>
      ${c.button({label:"Criar minha guilda",type:"submit"})}</form></div>`;
  const joinBlock=`<div class="bh-pg-block"><h3>Entrar com convite</h3>
    <p>Peça ao líder o código privado de convite.</p>
    <form class="bh-stack" method="post" action="/guildas/entrar">${csrf(session)}
      <div class="bh-field"><label for="g-inv">Código de convite</label><input class="bh-input" id="g-inv" name="invite" required minlength="32" maxlength="32" autocomplete="off" placeholder="Cole o convite"></div>
      ${c.button({label:"Entrar na guilda",variant:"ghost",type:"submit"})}</form></div>`;
  const filters=`<div class="bh-pg-filters"><a href="/guildas"${game?"":' aria-current="page"'}>Todos</a>${GAMES.map(g=>`<a href="/guildas?game=${h(g.id)}"${game===g.id?' aria-current="page"':""}>${h(g.name)}</a>`).join("")}</div>`;

  const body=`${preview?'<div class="bh-preview-flag">Pré-visualização de Guildas — ainda não publicada</div>':""}
  <div class="bh-pg">
    <section class="bh-pg-hero"><div class="bh-wrap" data-reveal="fade">
      <h1 class="bh-pg-title">Guildas do VOID</h1>
      <p class="bh-pg-lead">Crie seu clã, escolha seu jogo e convide jogadores pelo Discord.</p>
    </div></section>
    <div class="bh-wrap bh-pg-body">
      <section class="bh-pg-section">${sectionHead("Minhas guildas",mine.length)}
        <div class="bh-pg-list">${mine.map(guildRow).join("")||empty("Nenhuma guilda ainda","Crie a primeira abaixo ou entre com um convite.")}</div></section>
      <section class="bh-pg-section">${sectionHead("Criar ou entrar")}
        <div class="bh-pg-forms">${createBlock}${joinBlock}</div></section>
      <section class="bh-pg-section">${sectionHead("Explorar guildas")}${filters}
        <div class="bh-pg-list">${browse.map(guildRow).join("")||empty("Nenhuma guilda neste filtro","Seja a primeira guilda deste jogo.")}</div></section>
    </div>
  </div>`;
  return c.page({title:"Guildas",body,styles:["pages.css"]});
}

function guildPage(g,session,{preview=false,invite=null}={}){
  const members=community.guildMembers(g.id);
  const role=session?community.member(g.id,session.userId):null;
  const owner=session&&session.userId===g.owner_discord_id;
  const game=findGame(g.game_id,{includeLegacy:true});

  const memberRows=members.map(u=>`<div class="bh-pg-member">
    <img class="bh-pg-member-avatar" loading="lazy" referrerpolicy="no-referrer" alt="Foto de ${h(u.display_name)}" src="${h(avatar(u))}">
    <span class="bh-pg-member-body"><a href="/perfil/${h(u.discord_id)}">${h(u.display_name)}</a>
      <span class="bh-pg-member-role">@${h(u.username)} · ${u.role==="owner"?"Líder":"Integrante"}</span></span>
    ${owner&&u.role!=="owner"?`<form method="post" action="/guildas/remover">${csrf(session)}<input type="hidden" name="id" value="${Number(g.id)}"><input type="hidden" name="user" value="${h(u.discord_id)}">${c.button({label:"Remover",variant:"ghost",type:"submit"})}</form>`:""}</div>`).join("");

  const invitePanel=invite?`<section class="bh-pg-section"><div class="bh-pg-invite"><h3>Convite criado — copie agora</h3>
    <p>Este código aparece só nesta tela. Compartilhe apenas com quem você quer convidar.</p>
    <input class="bh-input" aria-label="Código privado de convite" readonly value="${h(invite)}"></div></section>`:"";

  const ownerPanel=owner?`<section class="bh-pg-section">${sectionHead("Gerenciar guilda")}
    <div class="bh-pg-forms">
      <div class="bh-pg-block"><h3>Convite</h3><p>Gerar um novo convite revoga o anterior.</p>
        <form method="post" action="/guildas/convite">${csrf(session)}<input type="hidden" name="id" value="${Number(g.id)}">${c.button({label:"Gerar novo convite",type:"submit"})}</form></div>
      <div class="bh-pg-block"><h3>Editar identidade</h3>
        <form class="bh-stack" method="post" action="/guildas/editar">${csrf(session)}<input type="hidden" name="id" value="${Number(g.id)}">
          <div class="bh-field"><label for="ge-name">Nome</label><input class="bh-input" id="ge-name" name="name" maxlength="48" required value="${h(g.name)}"></div>
          <div class="bh-row"><div class="bh-field"><label for="ge-tag">TAG</label><input class="bh-input" id="ge-tag" name="tag" maxlength="6" required value="${h(g.tag)}"></div>
          <div class="bh-field"><label for="ge-game">Jogo</label><select class="bh-input" id="ge-game" name="game" required>${GAMES.map(x=>opt(x,g.game_id)).join("")}</select></div></div>
          <div class="bh-field"><label for="ge-desc">Descrição</label><textarea class="bh-input" id="ge-desc" name="description" rows="2" maxlength="300">${h(g.description||"")}</textarea></div>
          ${c.button({label:"Salvar",type:"submit"})}</form></div>
      <div class="bh-pg-block bh-pg-block--danger"><h3>Encerrar guilda</h3><p>Remova os outros integrantes antes. Digite a TAG para confirmar.</p>
        <form class="bh-stack" method="post" action="/guildas/excluir">${csrf(session)}<input type="hidden" name="id" value="${Number(g.id)}">
          <div class="bh-field"><label for="gx-tag">Confirme a TAG ${h(g.tag)}</label><input class="bh-input" id="gx-tag" name="confirm_tag" maxlength="6" required autocomplete="off"></div>
          ${c.button({label:"Excluir definitivamente",variant:"danger",type:"submit"})}</form></div>
    </div></section>`:"";
  const leave=role&&!owner?`<section class="bh-pg-section">
    <form method="post" action="/guildas/sair">${csrf(session)}<input type="hidden" name="id" value="${Number(g.id)}">${c.button({label:"Sair da guilda",variant:"ghost",type:"submit"})}</form></section>`:"";
  const joinHint=!role?`<section class="bh-pg-section">${empty("Quer entrar?","Peça ao líder o código de convite e entre pela página de guildas.",["Ir para guildas","/guildas"])}</section>`:"";

  const body=`${preview?'<div class="bh-preview-flag">Pré-visualização da guilda — ainda não publicada</div>':""}
  <div class="bh-pg">
    <section class="bh-pg-hero bh-pg-hero--scene">
      <div class="bh-pg-scene" aria-hidden="true"><div class="bh-pg-bh" data-blackhole data-bh-mode="dashboard"></div></div>
      <div class="bh-pg-scrim" aria-hidden="true"></div>
      <div class="bh-wrap" data-reveal="fade">
        <p class="bh-pg-crumb"><a href="/guildas">Guildas</a><span aria-hidden="true">/</span>${h(game?.name||"Jogo")}</p>
        <div class="bh-pg-badge"><span class="bh-pg-tag">${h(g.tag)}</span></div>
        <h1 class="bh-pg-title">${h(g.name)}</h1>
        ${g.description?`<p class="bh-pg-lead">${h(g.description)}</p>`:""}
        <p class="bh-pg-meta">${h(game?.name||"Jogo")} · Líder ${h(g.owner_name)} · ${members.length} ${members.length===1?"membro":"membros"}</p>
      </div>
    </section>
    <div class="bh-wrap bh-pg-body">
      ${invitePanel}
      <section class="bh-pg-section">${sectionHead("Integrantes",members.length)}<div>${memberRows}</div></section>
      ${ownerPanel}${leave}${joinHint}
    </div>
  </div>`;
  return c.page({title:g.name,body,styles:["pages.css"],modules:["motion/blackhole.js"]});
}
module.exports={guildDirectory,guildPage};
