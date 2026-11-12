"use strict";
/*
 * DASHBOARD — "Minha conta" (conta real e preview da organização em
 * /admin/preview/conta). Recriado no visual minimalista: a identidade (seu
 * nome) é o herói tipográfico sobre o buraco negro 3D que reage ao scroll, e
 * perfis/guildas/inscrições viram listas limpas separadas por fios. Visual em
 * web/account.css. Os formulários (perfil por jogo) seguem POSTs com CSRF,
 * inclusive sem JavaScript (disclosures nativos).
 */
const c=require("./index");
const {GAMES,findGame}=require("../../src/games");
const community=require("../../src/community");
const profiles=require("../../src/profiles");
const {PLATFORMS,REGIONS}=profiles;
const {html:h}=require("../../src/security");

const csrf=s=>`<input type="hidden" name="csrf" value="${h(s.csrf)}">`;
const opt=(value,label,sel)=>`<option value="${h(value)}"${sel===value?" selected":""}>${h(label)}</option>`;

function profileForm(session,existing){
  const taken=new Set(profiles.profilesFor(session.userId).map(p=>p.game_id));
  // Novo: só jogos ainda sem perfil. Editar: trava o jogo.
  const options=GAMES.filter(g=>existing?g.id===existing.game_id:!taken.has(g.id));
  if(!options.length&&!existing)return "";
  const p=existing||{};
  const uid=h(p.game_id||"novo");
  const gameField=existing
    ? `<input type="hidden" name="game" value="${h(existing.game_id)}"><p class="bh-label">${h(findGame(existing.game_id)?.name||existing.game_id)}</p>`
    : `<select class="bh-input" id="game-novo" name="game" required><option value="" disabled selected>Escolha o jogo</option>${options.map(g=>opt(g.id,g.name)).join("")}</select>`;
  return `<form class="bh-stack" method="post" action="/perfil/jogo">${csrf(session)}
    <div class="bh-field"><label${existing?"":' for="game-novo"'}>Jogo</label>${gameField}</div>
    <div class="bh-field"><label for="nick-${uid}">Apelido no jogo</label>
      <input class="bh-input" id="nick-${uid}" name="nickname" required minlength="2" maxlength="32" value="${h(p.nickname||"")}" placeholder="Seu nome competitivo"></div>
    <div class="bh-field"><label for="ingame-${uid}">ID no jogo (opcional)</label><input class="bh-input" id="ingame-${uid}" name="ingame_id" maxlength="40" value="${h(p.ingame_id||"")}" placeholder="Ex.: Nome#BR1"></div>
    <div class="bh-row">
      <div class="bh-field"><label for="platform-${uid}">Plataforma</label><select class="bh-input" id="platform-${uid}" name="platform"><option value="">—</option>${PLATFORMS.map(x=>opt(x,x.toUpperCase(),p.platform)).join("")}</select></div>
      <div class="bh-field"><label for="region-${uid}">Região</label><select class="bh-input" id="region-${uid}" name="region"><option value="">—</option>${REGIONS.map(x=>opt(x,x,p.region)).join("")}</select></div>
    </div>
    <div class="bh-dash-form-actions">${c.button({label:existing?"Salvar perfil":"Criar perfil",type:"submit"})}
      <button class="bh-btn" data-variant="ghost" type="reset" data-account-cancel>Cancelar</button></div></form>`;
}

function profileRow(session,p){
  const game=findGame(p.game_id,{includeLegacy:true});
  const name=h(game?.name||"Jogo");
  return `<article class="bh-dash-profile">
    <div class="bh-dash-profile-main">
      <span class="bh-dash-tag">${h(game?.tag||"—")}</span>
      <span class="bh-dash-nick">${h(p.nickname)}</span>
      <span class="bh-dash-game">${name}</span>
      <span class="bh-dash-meta">${h(p.platform?p.platform.toUpperCase():"Plataforma não definida")}${p.region?" · "+h(p.region):""}</span>
    </div>
    <details class="bh-dash-edit"><summary aria-label="Editar perfil de ${name}">Editar</summary>
      <div class="bh-dash-editor">${profileForm(session,p)}
        <details class="bh-dash-remove"><summary aria-label="Remover perfil de ${name}">Remover perfil</summary>
          <div class="bh-dash-remove-body"><p>Remover o perfil de ${name}?</p>
            <p>Os outros perfis não serão alterados.</p>
            <form class="bh-dash-remove-form" method="post" action="/perfil/jogo/remover">${csrf(session)}<input type="hidden" name="game" value="${h(p.game_id)}">
              ${c.button({label:"Confirmar remoção",variant:"danger",type:"submit"})}</form></div>
        </details></div>
    </details></article>`;
}

function guildRow(g){
  const game=findGame(g.game_id,{includeLegacy:true});
  const members=Number(g.member_count)||0;
  return `<a class="bh-dash-row" href="/guilda/${Number(g.id)}">
    <span class="bh-dash-row-tag">${h(g.tag)}</span>
    <span class="bh-dash-row-body"><span class="bh-dash-row-title">${h(g.name)}</span>
      <span class="bh-dash-row-sub">${h(game?.name||"Jogo")}<span>${members} ${members===1?"membro":"membros"}</span></span></span>
  </a>`;
}

const REG_STATES={confirmed:"Confirmada",pending:"Pagamento pendente",expired:"Expirada",review:"Em análise",refunded:"Estornada",cancelled:"Cancelada"};
function registrationRow(r){
  const game=findGame(r.game_id,{includeLegacy:true});
  return `<a class="bh-dash-row" href="/torneio/${Number(r.tournament_id)}">
    <span class="bh-dash-row-tag">${h(game?.tag||"—")}</span>
    <span class="bh-dash-row-body"><span class="bh-dash-row-title">${h(r.title)}</span>
      <span class="bh-dash-row-sub">Equipe ${h(r.team_name)}<span>${h(game?.name||"Jogo")}</span></span></span>
    <span class="bh-dash-reg-state" data-status="${h(r.status)}">${h(REG_STATES[r.status]||"Ver inscrição")}</span>
  </a>`;
}

function emptyState(title,text,link){
  return `<div class="bh-dash-empty"><strong>${h(title)}</strong><p>${h(text)}${link?` <a href="${h(link[1])}">${h(link[0])}</a>`:""}</p></div>`;
}

function myAccount(session,{preview=false}={}){
  const account=community.account(session.userId);
  const gameProfiles=profiles.profilesFor(session.userId);
  const guilds=community.guildsFor(session.userId);
  const registrations=community.registrationsFor(session.userId);

  const profileRows=gameProfiles.map(p=>profileRow(session,p)).join("");
  const addForm=profileForm(session,null);
  const avatar=`<img class="bh-dash-avatar" src="${h(community.avatarUrl(account))}" width="48" height="48" alt="Sua foto" referrerpolicy="no-referrer">`;

  const body=`${preview?'<div class="bh-preview-flag">Pré-visualização de Minha conta — ainda não publicada</div>':""}
  <div class="bh-dash">
    <section class="bh-dash-hero" id="visao-geral">
      <div class="bh-dash-scene" aria-hidden="true"><div class="bh-dash-bh" data-blackhole data-bh-mode="dashboard"></div></div>
      <div class="bh-dash-scrim" aria-hidden="true"></div>
      <div class="bh-wrap bh-dash-hero-inner" data-reveal="fade">
        <div class="bh-dash-person">${avatar}<span class="bh-dash-hello">Minha conta</span></div>
        <h1 class="bh-dash-name">${h(account.display_name)}</h1>
        <p class="bh-dash-sub">Você entrou com o Discord. Nenhuma senha é guardada.</p>
        <div class="bh-dash-jump">
          <a href="#perfis"><b>${gameProfiles.length}</b> ${gameProfiles.length===1?"perfil":"perfis"}</a>
          <a href="#guildas"><b>${guilds.length}</b> ${guilds.length===1?"guilda":"guildas"}</a>
          <a href="#inscricoes"><b>${registrations.length}</b> ${registrations.length===1?"inscrição":"inscrições"}</a>
        </div>
      </div>
    </section>
    <div class="bh-wrap bh-dash-body">
      <section class="bh-dash-sec" id="perfis" aria-labelledby="perfis-title">
        <div class="bh-dash-sec-head"><h2 id="perfis-title">Perfis por jogo</h2><span class="bh-dash-count">${String(gameProfiles.length).padStart(2,"0")}</span></div>
        <div class="bh-dash-list">${profileRows||emptyState("Sua jornada começa aqui.","Adicione seu primeiro perfil de jogo.")}</div>
        ${addForm?`<details class="bh-dash-add-wrap" id="novo-perfil"><summary class="bh-dash-add">Adicionar perfil</summary><div class="bh-dash-editor">${addForm}</div></details>`:'<p class="bh-dash-complete">Você já tem perfil em todos os jogos disponíveis.</p>'}
      </section>
      <section class="bh-dash-sec" id="guildas" aria-labelledby="guildas-title">
        <div class="bh-dash-sec-head"><h2 id="guildas-title">Guildas</h2><span class="bh-dash-count">${String(guilds.length).padStart(2,"0")}</span></div>
        <div class="bh-dash-list">${guilds.map(guildRow).join("")||emptyState("Encontre sua equipe.","Crie uma guilda ou entre com um convite.",["Ir para guildas","/guildas"])}</div>
      </section>
      <section class="bh-dash-sec" id="inscricoes" aria-labelledby="inscricoes-title">
        <div class="bh-dash-sec-head"><h2 id="inscricoes-title">Inscrições como capitão</h2><span class="bh-dash-count">${String(registrations.length).padStart(2,"0")}</span></div>
        <div class="bh-dash-list">${registrations.map(registrationRow).join("")||emptyState("Seu próximo desafio está lá fora.","Você ainda não inscreveu uma equipe.",["Explorar campeonatos","/#jogos"])}</div>
      </section>
    </div>
  </div>`;
  return c.page({title:"Minha conta",body,styles:["account.css"],modules:["motion/blackhole.js"]});
}

function logoutConfirmation(session){
  const body=`<section class="bh-section"><div class="bh-wrap bh-stack">
    <h1>Sair da sua conta?</h1><p>Você precisará entrar com Discord novamente para acessar o site.</p>
    <form class="bh-row" method="post" action="/sair">${csrf(session)}
      ${c.button({label:"Confirmar saída",type:"submit"})}
      ${c.button({label:"Permanecer conectado",variant:"ghost",href:"/minha-conta"})}
    </form></div></section>`;
  return c.page({title:"Sair da conta",body,motion:false});
}
module.exports={myAccount,logoutConfirmation};
