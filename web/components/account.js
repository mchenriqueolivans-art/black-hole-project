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
const {html:h}=require("../../src/security");
const {assetUrl}=require("../../src/static-assets");

const csrf=s=>`<input type="hidden" name="csrf" value="${h(s.csrf)}">`;
const opt=(value,label,sel)=>`<option value="${h(value)}"${sel===value?" selected":""}>${h(label)}</option>`;
const icon=name=>`<img class="bh-console-icon" src="${assetUrl("vendor/phosphor/"+name+".svg")}" width="24" height="24" alt="" aria-hidden="true">`;

function profileForm(session,existing){
  const taken=new Set(profiles.profilesFor(session.userId).map(p=>p.game_id));
  // No modo "novo", só oferece jogos sem perfil ainda; no modo "editar", trava o jogo.
  const options=GAMES.filter(g=>existing?g.id===existing.game_id:!taken.has(g.id));
  if(!options.length&&!existing)return "";
  const p=existing||{};
  const gameField=existing
    ? `<input type="hidden" name="game" value="${h(existing.game_id)}"><p class="bh-label">${h(findGame(existing.game_id)?.name||existing.game_id)}</p>`
    : `<select class="bh-input" id="game-novo" name="game" required><option value="" disabled selected>Escolha o jogo</option>${options.map(g=>opt(g.id,g.name)).join("")}</select>`;
  return `<form class="bh-stack" method="post" action="/perfil/jogo">${csrf(session)}
    <div class="bh-field"><label${existing?"":' for="game-novo"'}>Jogo</label>${gameField}</div>
    <div class="bh-field"><label for="nick-${h(p.game_id||"novo")}">Apelido no jogo</label>
      <input class="bh-input" id="nick-${h(p.game_id||"novo")}" name="nickname" required minlength="2" maxlength="32" value="${h(p.nickname||"")}" placeholder="Seu nome competitivo"></div>
    <div class="bh-field"><label for="ingame-${h(p.game_id||"novo")}">ID no jogo (opcional)</label><input class="bh-input" id="ingame-${h(p.game_id||"novo")}" name="ingame_id" maxlength="40" value="${h(p.ingame_id||"")}" placeholder="Ex.: Nome#BR1"></div>
    <div class="bh-row">
      <div class="bh-field"><label for="platform-${h(p.game_id||"novo")}">Plataforma</label><select class="bh-input" id="platform-${h(p.game_id||"novo")}" name="platform"><option value="">—</option>${PLATFORMS.map(x=>opt(x,x.toUpperCase(),p.platform)).join("")}</select></div>
      <div class="bh-field"><label for="region-${h(p.game_id||"novo")}">Região</label><select class="bh-input" id="region-${h(p.game_id||"novo")}" name="region"><option value="">—</option>${REGIONS.map(x=>opt(x,x,p.region)).join("")}</select></div>
    </div>
    <div class="bh-console-form-actions">${c.button({label:existing?"Salvar perfil":"Criar perfil",variant:"gold",type:"submit"})}
      <button class="bh-btn" data-variant="ghost" type="reset" data-account-cancel>Cancelar</button></div></form>`;
}

function myAccount(session,{preview=false}={}){
  const account=community.account(session.userId);
  const gameProfiles=profiles.profilesFor(session.userId);
  const guilds=community.guildsFor(session.userId);
  const registrations=community.registrationsFor(session.userId);

  const profileCards=gameProfiles.map(p=>{
    const game=findGame(p.game_id,{includeLegacy:true});
    return `<article class="bh-console-profile">
      <div class="bh-console-profile-info"><span class="bh-console-game-tag">${h(game?.tag||"—")}</span>
        <div><h3>${h(game?.name||"Jogo")}</h3><p>${h(p.nickname)}</p></div>
        <span class="bh-console-platform">${h(p.platform?p.platform.toUpperCase():"Plataforma não definida")}${p.region?" · "+h(p.region):""}</span></div>
      <details class="bh-inline-form bh-console-edit"><summary aria-label="Editar perfil de ${h(game?.name||"Jogo")}">Editar</summary>
        <div class="bh-console-editor">${profileForm(session,p)}
          <details class="bh-console-remove"><summary aria-label="Remover perfil de ${h(game?.name||"Jogo")}">Remover perfil</summary>
            <div class="bh-console-confirmation"><p class="bh-console-remove-title">Remover o perfil de ${h(game?.name||"Jogo")}?</p>
              <p>Os outros perfis não serão alterados.</p>
              <form class="bh-console-remove-form" method="post" action="/perfil/jogo/remover">${csrf(session)}<input type="hidden" name="game" value="${h(p.game_id)}">
                ${c.button({label:"Confirmar remoção",variant:"danger",type:"submit"})}
                <button class="bh-btn" data-variant="ghost" type="button" data-account-cancel-remove>Voltar</button>
              </form></div>
          </details></div>
      </details></article>`;
  }).join("");

  const addForm=profileForm(session,null);
  const states={confirmed:"Confirmada",pending:"Pagamento pendente",expired:"Expirada",review:"Em análise",refunded:"Estornada",cancelled:"Cancelada"};
  const regRows=registrations.map(r=>`<a class="bh-console-registration" href="/torneio/${Number(r.tournament_id)}">
    ${icon("trophy")}<div><h3>${h(r.title)}</h3><p>Equipe: ${h(r.team_name)}<span>${h(findGame(r.game_id,{includeLegacy:true})?.name||"Jogo")}</span></p></div>
    <span class="bh-console-status" data-status="${h(r.status)}">${h(states[r.status]||"Consultar inscrição")}</span>${icon("arrow-up-right")}</a>`).join("");
  const guildCards=guilds.map(g=>`<article class="bh-console-guild">
    <div class="bh-console-guild-heading"><span class="bh-console-guild-tag">${h(g.tag)}</span><div><h3>${h(g.name)}</h3>
      <p>${h(findGame(g.game_id,{includeLegacy:true})?.name||"Jogo")} · ${Number(g.member_count)||0} ${(Number(g.member_count)||0)===1?"membro":"membros"}</p></div></div>
    ${g.description?`<p class="bh-console-guild-description">${h(g.description)}</p>`:""}
    <a class="bh-console-text-link" href="/guilda/${Number(g.id)}">Abrir guilda ${icon("arrow-up-right")}</a></article>`).join("");
  const navItems=[["visao-geral","house","Início"],["perfis","game-controller","Perfis"],["guildas","users-three","Guildas"],["inscricoes","trophy","Inscrições"]];
  const count=(n,singular,plural)=>`${n} ${n===1?singular:plural}`;
  const avatar=`<img class="bh-console-avatar" src="${h(community.avatarUrl(account))}" width="48" height="48" alt="Sua foto" referrerpolicy="no-referrer">`;
  const body=`${preview?'<div class="bh-preview-flag">Pré-visualização de Minha conta — ainda não publicada</div>':""}
  <div class="bh-console">
    <nav class="bh-console-rail" aria-label="Navegação da conta">
      <a class="bh-console-rail-brand" href="/" aria-label="Black Hole Esports — início"><img src="${assetUrl("images/void-observatory.png")}" width="56" height="56" alt=""></a>
      <div class="bh-console-rail-links">${navItems.map(([id,glyph,label],i)=>`<a href="#${id}" data-account-nav${i===0?' aria-current="location"':""}>${icon(glyph)}<span>${label}</span></a>`).join("")}</div>
      <a class="bh-console-rail-back" href="/" aria-label="Voltar ao site">${icon("arrow-left")}</a>
    </nav>
    <div class="bh-console-frame" id="visao-geral">
      <div class="bh-console-kicker"><span>TERMINAL <b>VOID</b></span><span>ÁREA DO JOGADOR</span></div>
      <div class="bh-console-layout">
        <aside class="bh-console-identity" aria-label="Sua identidade">
          <div class="bh-console-art" aria-hidden="true"><div class="bh-console-orbit"><img src="${assetUrl("images/void-observatory.png")}" width="1254" height="1254" alt=""></div></div>
          <div class="bh-console-identity-body"><div class="bh-console-person">${avatar}<div><p class="bh-console-name">${h(account.display_name)}</p><span>Conectado com Discord</span></div></div>
            <div class="bh-console-counts">
              <a href="#perfis">${icon("game-controller")}<span>${count(gameProfiles.length,"perfil","perfis")}</span>${icon("arrow-up-right")}</a>
              <a href="#guildas">${icon("users-three")}<span>${count(guilds.length,"guilda","guildas")}</span>${icon("arrow-up-right")}</a>
              <a href="#inscricoes">${icon("trophy")}<span>${count(registrations.length,"inscrição como capitão","inscrições como capitão")}</span>${icon("arrow-up-right")}</a>
            </div>
            <a class="bh-console-return" href="/">${icon("arrow-left")} Voltar ao site</a>
          </div>
        </aside>
        <div class="bh-console-work">
          <header class="bh-console-heading"><h1>Sua central de jogador</h1><p>Tudo pronto para entrar em órbita.</p></header>
          <section class="bh-console-profiles" id="perfis" aria-labelledby="perfis-title">
            <div class="bh-console-section-title"><h2 id="perfis-title">Perfis por jogo</h2><span>${String(gameProfiles.length).padStart(2,"0")}</span></div>
            <div class="bh-console-profile-list">${profileCards||'<div class="bh-console-empty"><h3>Sua jornada começa aqui.</h3><p>Adicione seu primeiro perfil e leve sua identidade para o jogo.</p></div>'}</div>
            ${addForm?`<details class="bh-console-new" id="novo-perfil"><summary class="bh-console-add">${icon("plus")}Adicionar perfil</summary><div class="bh-console-editor">${addForm}</div></details>`:'<p class="bh-console-complete">Você já tem perfil em todos os jogos disponíveis.</p>'}
          </section>
          <section class="bh-console-signups" id="inscricoes" aria-labelledby="inscricoes-title"><div class="bh-console-section-title"><h2 id="inscricoes-title">Inscrições como capitão</h2></div>
            ${regRows||'<div class="bh-console-empty"><h3>Seu próximo desafio está lá fora.</h3><p>Você ainda não inscreveu uma equipe.</p><a class="bh-console-text-link" href="/#jogos">Explorar campeonatos '+icon("arrow-up-right")+'</a></div>'}
          </section>
        </div>
        <section class="bh-console-community" id="guildas" aria-labelledby="guildas-title"><div class="bh-console-section-title"><h2 id="guildas-title">Sua comunidade</h2></div>
          ${guildCards||'<div class="bh-console-empty"><h3>Encontre sua equipe.</h3><p>Crie uma guilda ou entre com um convite.</p><a class="bh-console-text-link" href="/guildas">Ir para guildas '+icon("arrow-up-right")+'</a></div>'}
          <div class="bh-console-community-note"><span>JUNTOS, MAIS LONGE.</span><p>Sua equipe faz parte da sua jornada.</p></div>
        </section>
      </div>
    </div>
  </div>`;
  return c.page({title:"Minha conta",body,modules:["ui/account.js"]});
}
function logoutConfirmation(session){
  const body=`<section class="bh-section"><div class="bh-wrap bh-stack">
    <h1>Sair da sua conta?</h1><p>Você precisará entrar com Discord novamente para acessar o site.</p>
    <form class="bh-row" method="post" action="/sair">${csrf(session)}
      ${c.button({label:"Confirmar saída",variant:"gold",type:"submit"})}
      ${c.button({label:"Permanecer conectado",variant:"ghost",href:"/minha-conta"})}
    </form></div></section>`;
  return c.page({title:"Sair da conta",body,motion:false});
}
module.exports={myAccount,logoutConfirmation};
