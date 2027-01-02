"use strict";
const {assetUrl}=require("../../src/static-assets");
const {trofeuAttrs}=require("./trofeu");
// Renderização no servidor. Vidro e comportamento ficam nos assets próprios de guildas.
const c=require("./index");
const {GAMES,findGame}=require("../../src/games");
const community=require("../../src/community");
const {html:h,fmtDay}=require("../../src/security");
const csrf=s=>`<input type="hidden" name="csrf" value="${h(s.csrf)}">`;
const guildId=id=>`<input type="hidden" name="guild_id" value="${Number(id)}"><input type="hidden" name="id" value="${Number(id)}">`;
const avatar=u=>community.avatarUrl({discord_id:u.discord_id,avatar_hash:u.avatar_hash});
const options=selected=>GAMES.map(g=>community.GUILDS_SOON.has(g.id)?`<option value="${h(g.id)}" disabled>${h(g.name)} — em breve</option>`:`<option value="${h(g.id)}"${selected===g.id?" selected":""}>${h(g.name)}</option>`).join("");
const button=(label,{variant="",type="button",open="",extra=""}={})=>`<button type="${type}" class="bh-gu-btn${variant?` bh-gu-btn--${variant}`:""}"${open?` data-bh-open="${h(open)}"`:""}${extra}>${h(label)}</button>`;
const message=()=>'<p class="bh-gu-message" data-guild-message role="status" aria-live="polite" hidden></p>';
function date(value){const text=String(value||"").replace(" ","T"),d=new Date(text+(/Z$|[+-]dd:dd$/.test(text)?"":"Z"));return Number.isNaN(d.getTime())?"Não informada":fmtDay(d.toISOString());}
function logo(g,large=false){const src=community.guildLogo(g);return `<span class="bh-gu-logo${large?" bh-gu-logo--large":""}">${src?`<img src="${h(src)}" alt="Logo da guilda ${h(g.name)}" loading="${large?"eager":"lazy"}" referrerpolicy="no-referrer">`:`<span aria-hidden="true">${h(g.tag||"BH")}</span>`}</span>`;}
const heading=(title,count)=>`<div class="bh-gu-section-head"><h2>${h(title)}</h2>${count!=null?`<span class="bh-gu-count">${Number(count)}</span>`:""}</div>`;
function modal(id,title,body,wide=false){return `<dialog class="bh-modal bh-gu-dialog${wide?" bh-gu-dialog--wide":""}" data-lenis-prevent id="${h(id)}" aria-labelledby="${h(id)}-title"><div class="bh-gu-window"><div class="bh-gu-modal-head"><h2 id="${h(id)}-title">${h(title)}</h2><button type="button" class="bh-gu-close" data-bh-close aria-label="Fechar painel">×</button></div>${body}</div></dialog>`;}
function guildCard(g){const n=Number(g.member_count)||0;return `<a class="bh-gu-card bh-gu-glass" href="/guilda/${Number(g.id)}">${logo(g)}<div class="bh-gu-card-title"><h3>${h(g.name)}</h3><span class="bh-gu-tag">${h(g.tag)}</span></div><p class="bh-gu-muted">${h(findGame(g.game_id,{includeLegacy:true})?.name||"Jogo não definido")}</p><p class="bh-gu-card-description">${h(g.description||"Uma nova história começa com a sua equipe.")}</p><div class="bh-gu-card-foot"><span>${n} ${n===1?"membro":"membros"}</span><span>Conhecer guilda ↗</span></div></a>`;}
function photoDialog(scope,session,g=null){
 const formId=g?"guild-identity-form":"guild-create-form";
 const upload=`<div data-guild-photo-panel="upload"><p class="bh-gu-muted">PNG, JPG ou WebP. Até 2 MB.</p>${g?`<form class="bh-gu-stack" method="post" action="/guildas/logo" enctype="multipart/form-data" data-guild-form="refresh">${csrf(session)}${guildId(g.id)}`:""}<label class="bh-gu-field"><span>Enviar arquivo</span><input type="file" class="bh-gu-input" name="logo" accept="image/png,image/jpeg,image/webp"${g?" required":` form="${formId}"`} data-guild-photo-input="${scope}"></label><img class="bh-gu-photo-preview" data-guild-photo-preview="${scope}" alt="Prévia da foto escolhida" hidden>${g?`${message()}${button("Salvar foto",{variant:"primary",type:"submit"})}</form>`:'<p class="bh-gu-note">A foto será enviada quando você criar a guilda.</p>'}</div>`;
 // Logo só por arquivo enviado: o link externo foi retirado (o servidor recusa logo_url).
 const remove=g?`<label class="bh-gu-check"><input type="checkbox" name="remove_logo" form="${formId}" value="1"><span>Remover foto atual ao salvar a identidade</span></label>`:"";
 return modal(`guild-photo-${scope}`,"Escolher foto da guilda",`<p class="bh-gu-muted">Envie a foto da guilda.</p>${upload}${remove}<div class="bh-gu-actions">${button("Concluir escolha",{extra:" data-bh-close"})}</div>`);
}
function createDialog(session,game){return modal("guild-create","Criar sua guilda",`<p class="bh-gu-muted">Reúna sua equipe. Sua conta será a líder da guilda.</p><form id="guild-create-form" class="bh-gu-stack" method="post" action="/guildas/criar" enctype="multipart/form-data" data-guild-form="navigate">${csrf(session)}<div class="bh-gu-photo-select"><span class="bh-gu-logo"><span data-guild-create-tag>BH</span></span>${button("Escolher foto / logo",{open:"guild-photo-create"})}</div><label class="bh-gu-field"><span>Nome da guilda</span><input class="bh-gu-input" name="name" required minlength="3" maxlength="48" placeholder="O nome da sua organização"></label><div class="bh-gu-two"><label class="bh-gu-field"><span>TAG</span><input class="bh-gu-input" name="tag" required minlength="2" maxlength="6" pattern="[A-Za-z0-9]{2,6}" placeholder="BHL" data-guild-tag-input></label><label class="bh-gu-field"><span>Jogo</span><select class="bh-gu-input" name="game" required><option value="" disabled${game?"":" selected"}>Escolha um jogo</option>${options(game)}</select></label></div><label class="bh-gu-field"><span>Descrição</span><textarea class="bh-gu-input" name="description" rows="3" maxlength="300" placeholder="O que faz a sua equipe ser única?"></textarea></label>${message()}<div class="bh-gu-actions">${button("Cancelar",{extra:" data-bh-close"})}${button("Criar guilda",{variant:"primary",type:"submit"})}</div></form>`);}
function joinDialog(session){return modal("guild-join","Entrar com convite",`<p class="bh-gu-muted">Cole o código ou o link recebido do líder. Confira a guilda antes de entrar.</p><form class="bh-gu-stack" method="post" action="/guildas/entrar" data-guild-form="join">${csrf(session)}<label class="bh-gu-field"><span>Código ou link do convite</span><input class="bh-gu-input" name="invite" required maxlength="2048" autocomplete="off" placeholder="Cole seu convite aqui" data-guild-invite-code></label>${button("Ver guilda",{variant:"primary",extra:" data-guild-peek"})}${message()}<section class="bh-gu-invite-preview bh-gu-glass" data-guild-preview hidden aria-live="polite"><div class="bh-gu-preview-identity"><span class="bh-gu-logo" data-guild-preview-logo></span><div><h3 data-guild-preview-name></h3><span class="bh-gu-tag" data-guild-preview-tag></span><p class="bh-gu-muted" data-guild-preview-meta></p></div></div><p class="bh-gu-confirm-question">Deseja confirmar a entrada na guilda?</p><div class="bh-gu-actions">${button("Sim",{variant:"success",type:"submit",extra:" data-guild-confirm"})}${button("Não",{variant:"danger",extra:" data-guild-decline"})}</div></section><noscript>${button("Confirmar entrada com este convite",{type:"submit"})}</noscript></form>`);}
function guildDirectory(session,selectedGame="",{preview=false}={}){
 const game=findGame(selectedGame)?.id||"",mine=session?community.guildsFor(session.userId):[],grouped=community.guildsGroupedByGame({includeLegacy:false});
 // Visitante conhece as guildas; criar ou entrar pede login e volta para cá.
 const loginHref="/entrar?next="+encodeURIComponent("/guildas"+(game?"?game="+game:""));
 const act=(label,open,variant="")=>session?button(label,{variant,open}):`<a class="bh-gu-btn${variant?` bh-gu-btn--${variant}`:""}" href="${h(loginHref)}">${h(label)}</a>`;
 // Tela refeita (dono, 2 Jan 2027: "ta feia q doi"): arte do jogo no topo, sua guilda em destaque, busca e cartões novos.
 const gName=game?findGame(game).name:"";
 const lists=(game?[findGame(game)]:GAMES).map(g=>({g,list:grouped[g.id]||[]}));
 const total=lists.reduce((n,x)=>n+x.list.length,0),players=lists.reduce((n,x)=>n+x.list.reduce((m,r)=>m+(Number(r.member_count)||0),0),0);
 const card=r=>{const n=Number(r.member_count)||0;return `<a class="bh-gl-card" href="/guilda/${Number(r.id)}" data-gl-nome="${h((r.name+" "+(r.tag||"")).toLowerCase())}">${logo(r)}<div class="bh-gl-card-t"><h3>${h(r.name)}</h3>${r.tag?`<span class="bh-gl-tag">${h(r.tag)}</span>`:""}</div><p>${h(r.description||"Uma nova história começa com a sua equipe.")}</p><footer><span>${n} ${n===1?"membro":"membros"}</span><b>Ver guilda</b></footer></a>`;};
 const vazio=nome=>`<div class="bh-gl-vazio"><h3>Ainda não há guildas ${nome?"no "+h(nome):""}</h3><p>Reúna seus jogadores e seja a primeira.</p>${act("Criar a primeira guilda","guild-create","primary")}</div>`;
 const minha=game?(mine.find(m=>m.game_id===game)||mine[0]):mine[0];
 const minhaBox=minha?`<a class="bh-gl-minha" href="/guilda/${Number(minha.id)}"><span class="bh-gl-eye">SUA GUILDA</span><div class="bh-gl-minha-l">${logo(minha)}<div><strong>${h(minha.name)}</strong><small>${Number(minha.member_count)||0} ${Number(minha.member_count)===1?"membro":"membros"} · ${h(findGame(minha.game_id,{includeLegacy:true})?.name||"")}</small></div></div><b>Abrir minha guilda</b></a>`:"";
 const chips=`<nav class="bh-gl-jogos" aria-label="Escolher o jogo"><a href="/guildas"${!game?' aria-current="page"':""}><span class="bh-gl-todos" aria-hidden="true">✦</span>Todos</a>${GAMES.map(g=>`<a href="/guildas?game=${h(g.id)}"${game===g.id?' aria-current="page"':""}><img src="/images/jogo-${h(g.id)}-thumb.webp" alt="" loading="lazy">${h(g.name)}</a>`).join("")}</nav>`;
 const secoes=game?`<section class="bh-gl-sec">${lists[0].list.length?`<div class="bh-gl-grid">${lists[0].list.map(card).join("")}</div>`:vazio(gName)}</section>`
   :lists.filter(x=>x.list.length).map(x=>`<section class="bh-gl-sec"><h2>${h(x.g.name)} <span>${x.list.length}</span></h2><div class="bh-gl-grid">${x.list.map(card).join("")}</div></section>`).join("")||vazio("");
 const body=`<div class="bh-guilds bh-gl" data-guild-root data-guild-page="directory" data-jogo="${h(game)}">${preview?'<p class="bh-gu-preview-flag">Pré-visualização local de guildas</p>':""}<div class="bh-gl-wrap"><header class="bh-gl-hero">${game?`<img class="bh-gl-hero-img" src="/images/jogo-${h(game)}-destaque.webp" alt="" fetchpriority="high">`:""}<div class="bh-gl-hero-in"><span class="bh-gl-eye">BLACK HOLE · GUILDAS</span><h1>${game?"Guildas do "+h(gName):"Todas as guildas"}</h1><p>${total} ${total===1?"guilda":"guildas"} · ${players} ${players===1?"jogador":"jogadores"}</p><div class="bh-gl-acts">${act("Criar guilda","guild-create","primary")}${act("Entrar com convite","guild-join")}</div></div>${minhaBox}</header>${chips}<label class="bh-gl-busca" aria-label="Buscar guilda"><input type="search" placeholder="Buscar guilda pelo nome ou tag" autocomplete="off" data-gl-busca></label><p class="bh-gl-nada" data-gl-nada hidden>Nenhuma guilda com esse nome.</p>${secoes}</div>${session?createDialog(session,game)+joinDialog(session)+photoDialog("create",session):""}</div>`;
 return c.page({title:game?"Guildas do "+gName:"Guildas",description:"Encontre sua equipe no universo BLACK HOLE Esports.",body,styles:["guildas.css","guildas-lista.css"],scripts:["ui/guildas.js","ui/guildas-lista.js"]});
}
function memberCard(u,tag="",menu=false){const position=u.custom_role||(u.role==="owner"?"Líder":Number(u.is_staff)===1?"Staff":u.member_group==="code_vibe"?"Code Vibe":u.member_group==="streamer"?"Streamer":"Jogador"),nick=u.profile_nickname||u.display_name,photo=String(u.profile_photo_url||""),name=tag?`${tag} - ${nick}`:nick;return `<article class="bh-player-card"${menu?" data-menu":""}><span class="bh-player-card__shine" aria-hidden="true"></span>${menu?`<button type="button" class="bh-player-card__hit" data-bh-open="pm-${h(u.discord_id)}" aria-label="Opções de ${h(name)}"></button>`:""}<div class="bh-player-card__top"><span class="bh-player-card__rating">${u.role==="owner"?"C":Number(u.is_staff)===1?"S":"J"}</span><span class="bh-player-card__position">${h(position)}</span></div>${photo?`<img class="bh-player-card__avatar" src="${h(photo)}" alt="Foto de jogador de ${h(nick)}" loading="lazy" referrerpolicy="no-referrer">`:`<span class="bh-player-card__avatar bh-player-card__avatar--empty" aria-label="Sem foto de jogador">${h(String(nick).slice(0,1).toUpperCase())}</span>`}<div class="bh-player-card__bottom"><a href="/perfil/${h(u.discord_id)}" aria-label="Ver perfil de ${h(name)}">${h(name)}</a><span>@${h(u.username)}</span><small>${u.role==="owner"?"CAPITÃO":Number(u.is_staff)===1?"STAFF":"BLACK HOLE ESPORTS"}</small></div></article>`;}
// Só convites que ainda funcionam: revogados, vencidos e esgotados somem da lista (ficam no banco para auditoria).
function inviteList(g,session){const list=community.listInvites(g.id,session.userId).filter(i=>!Number(i.revoked)&&i.active!==0);return `<div class="bh-gu-stack" data-guild-invite-list>${list.length?list.map(i=>`<div class="bh-gu-invite-row"><div><strong>Convite #${Number(i.id)}</strong><p class="bh-gu-note">${i.revoked?"Revogado":i.expires_at?"Vence em "+date(i.expires_at):"Sem expiração"} · ${i.max_uses===1?"Uso único":Number(i.uses||0)+" usos"}</p></div>${!i.revoked?`<form method="post" action="/guildas/convite/revogar" data-guild-form="refresh">${csrf(session)}${guildId(g.id)}<input type="hidden" name="invite_id" value="${Number(i.id)}">${button("Revogar",{variant:"danger",type:"submit"})}${message()}</form>`:""}</div>`).join(""):'<p class="bh-gu-muted">Nenhum convite ativo.</p>'}</div>`;}
function inviteDialog(g,session,invite){return modal("guild-invite","Convidar Membro",`<p class="bh-gu-muted">Gere um convite e compartilhe apenas com quem você deseja na equipe. Até 5 convites ativos.</p><form class="bh-gu-stack" method="post" action="/guildas/convite/criar" data-guild-form="invite">${csrf(session)}${guildId(g.id)}<label class="bh-gu-field"><span>Validade do link</span><select class="bh-gu-input" name="expires_in"><option value="5m">5 minutos</option><option value="10m">10 minutos</option><option value="30m" selected>30 minutos</option><option value="1h">1 hora</option><option value="24h">24 horas</option><option value="">Link indeterminado</option></select></label><label class="bh-gu-check"><input type="checkbox" name="single_use" value="1"><span>Uso único — só 1 jogador pode entrar</span></label><p class="bh-gu-note">Depois do prazo, o link deixa de funcionar. Um convite de uso único vence assim que um jogador entra.</p>${message()}${button("Gerar convite",{type:"submit",variant:"primary"})}</form><section class="bh-gu-invite-output bh-gu-glass" data-guild-invite-output${invite?"":" hidden"}><h3>Convite pronto — copie agora</h3><p class="bh-gu-note" data-guild-invite-expiry>O código é exibido apenas agora. Copie antes de fechar.</p><label class="bh-gu-field"><span>Link / código do convite</span><input class="bh-gu-input" readonly value="${h(invite||"")}" data-guild-invite-link></label>${button("Copiar convite",{extra:" data-guild-copy"})}</section>`);}
// Em qual grupo da página o integrante aparece. O líder está sempre em STAFF.
const SECTIONS=[["membros","Membros"],["staff","STAFF"],["code_vibe","VIBE CODING"],["streamer","Streamers (criadores de conteúdo)"]];
function sectionOf(u){return u.role==="owner"||Number(u.is_staff)===1?"staff":u.member_group==="code_vibe"?"code_vibe":u.member_group==="streamer"?"streamer":"membros";}
// Sugestões de cargo (o líder também pode digitar outro, até 24 caracteres).
const ROLE_OPTIONS=["Vice-líder","Capitão","Coringa","Suporte","Rushador","Sniper","Treinador","Reserva"];
function gamesManagement(g,session,members){
 const available=community.guildGames(g.id).map(id=>findGame(id)).filter(Boolean);
 return `<section class="bh-gu-config-section"><h3>Jogadores por jogo</h3><p class="bh-gu-note">O líder e os sublíderes escolhem em quais jogos cada integrante atua. Uma pessoa pode representar a guilda em várias modalidades.</p><div class="bh-guild-game-management">${members.map(u=>{const selected=new Set(community.memberGames(g.id,u.discord_id));return `<form class="bh-guild-game-manager" method="post" action="/guildas/membro/jogos" data-guild-form="refresh">${csrf(session)}${guildId(g.id)}<input type="hidden" name="target_id" value="${h(u.discord_id)}"><div class="bh-guild-game-manager__person"><strong>${h(u.profile_nickname||u.display_name)}</strong><small>@${h(u.username)}</small></div><div class="bh-guild-game-choices">${available.map(game=>`<label><input type="checkbox" name="game_${h(game.id.replace(/-/g,"_"))}" value="1"${selected.has(game.id)?" checked":""}><span>${h(game.name)}</span></label>`).join("")}</div>${message()}${button("Salvar elenco",{variant:"primary",type:"submit"})}</form>`;}).join("")}</div></section>`;
}
function guildGamesForm(g,session){
 const active=new Set(community.guildGames(g.id)),available=GAMES.filter(game=>!community.GUILDS_SOON.has(game.id));
 return `<section class="bh-gu-config-section"><h3>Jogos representados</h3><p class="bh-gu-note">Escolha as modalidades da guilda. Depois, distribua os integrantes em cada elenco. O jogo principal permanece selecionado; resultados antigos continuam no ranking do jogo em que foram conquistados.</p><form class="bh-gu-stack" method="post" action="/guildas/jogos" data-guild-form="refresh">${csrf(session)}${guildId(g.id)}<input type="hidden" name="game_${h(g.game_id.replace(/-/g,"_"))}" value="1"><div class="bh-guild-game-choices">${available.map(game=>`<label><input type="checkbox" name="game_${h(game.id.replace(/-/g,"_"))}" value="1"${active.has(game.id)?" checked":""}${game.id===g.game_id?" disabled":""}><span>${h(game.name)}${game.id===g.game_id?" · principal":""}</span></label>`).join("")}</div>${message()}${button("Salvar jogos da guilda",{variant:"primary",type:"submit"})}</form></section>`;
}
function configDialog(g,session,members){
 const identity=`<section class="bh-gu-config-section"><h3>Identidade da guilda</h3><form id="guild-identity-form" class="bh-gu-stack" method="post" action="/guildas/editar" data-guild-form="refresh">${csrf(session)}${guildId(g.id)}<div class="bh-gu-photo-select">${logo(g)}${button("Alterar foto / logo",{open:"guild-photo-edit"})}</div><label class="bh-gu-field"><span>Nome</span><input class="bh-gu-input" name="name" required minlength="3" maxlength="48" value="${h(g.name)}"></label><div class="bh-gu-two"><label class="bh-gu-field"><span>TAG</span><input class="bh-gu-input" name="tag" required minlength="2" maxlength="6" pattern="[A-Za-z0-9]{2,6}" value="${h(g.tag)}"></label><label class="bh-gu-field"><span>Jogo</span><select class="bh-gu-input" name="game" required>${g.game_id==="legacy"?'<option value="legacy" selected>Jogo não definido</option>':""}${options(g.game_id)}</select></label></div><label class="bh-gu-field"><span>Descrição</span><textarea class="bh-gu-input" name="description" rows="3" maxlength="300">${h(g.description||"")}</textarea></label>${message()}${button("Salvar identidade",{variant:"primary",type:"submit"})}</form></section>`;
 const roleForms=members.map(u=>`<article class="bh-gu-management-member"><div class="bh-gu-management-name"><img class="bh-gu-avatar" src="${h(avatar(u))}" alt="" loading="lazy" referrerpolicy="no-referrer"><strong>${h(u.display_name)}${u.role==="owner"?" · Líder":""}</strong></div><form class="bh-gu-stack" method="post" action="/guildas/membro/cargo" data-guild-form="refresh">${csrf(session)}${guildId(g.id)}<input type="hidden" name="target_id" value="${h(u.discord_id)}"><label class="bh-gu-field"><span>Cargo de ${h(u.display_name)}</span><input class="bh-gu-input" name="custom_role" maxlength="24" list="guild-role-options" value="${h(u.custom_role||"")}" placeholder="Ex.: Vice-líder, Coringa, Suporte, Rushador"></label>${u.role!=="owner"?`<label class="bh-gu-field"><span>Aparece em</span><select class="bh-gu-input" name="section">${SECTIONS.map(([value,label])=>`<option value="${value}"${sectionOf(u)===value?" selected":""}>${h(label)}</option>`).join("")}</select></label>`:'<p class="bh-gu-note">O líder sempre aparece na liderança.</p>'}${message()}${button("Salvar cargo",{type:"submit"})}</form>${u.role!=="owner"?`<form method="post" action="/guildas/remover" data-guild-form="refresh" data-bh-confirm="Remover ${h(u.display_name)} da guilda?" data-bh-confirm-ok="Remover">${csrf(session)}${guildId(g.id)}<input type="hidden" name="user" value="${h(u.discord_id)}">${button("Remover integrante",{variant:"danger",type:"submit"})}${message()}</form><details class="bh-gu-transfer" data-bh-center="Passar a liderança"><summary>Passar a liderança para ${h(u.display_name)}</summary><form class="bh-gu-stack" method="post" action="/guildas/transferir" data-guild-form="refresh">${csrf(session)}${guildId(g.id)}<input type="hidden" name="target" value="${h(u.discord_id)}"><p class="bh-gu-note">Você deixa de ser o líder e vira integrante. Só o novo líder pode desfazer.</p>${message()}${button("Confirmar: tornar líder",{variant:"danger",type:"submit"})}</form></details>`:""}</article>`).join("");
 const management=`<section class="bh-gu-config-section"><h3>Integrantes e cargos</h3><p class="bh-gu-note">Os cargos e a marcação de staff são visuais. Apenas o líder gerencia a guilda.</p><datalist id="guild-role-options">${ROLE_OPTIONS.map(r=>`<option value="${h(r)}"></option>`).join("")}</datalist><div class="bh-gu-management-list">${roleForms}</div></section>`;
 const invites=`<section class="bh-gu-config-section"><div class="bh-gu-section-head"><h3>Convites</h3>${button("Criar convite",{open:"guild-invite"})}</div><p class="bh-gu-note">O link de cada convite é exibido apenas ao criá-lo. Você pode revogar um convite a qualquer momento.</p>${inviteList(g,session)}</section>`;
 const mode=community.joinMode(g);
 const option=(value,title,text)=>`<label class="bh-gu-mode"><input type="radio" name="join_mode" value="${value}"${mode===value?" checked":""}><span><strong>${h(title)}</strong><span class="bh-gu-note">${h(text)}</span></span></label>`;
 const entry=`<section class="bh-gu-config-section"><h3>Como novos jogadores entram</h3><form class="bh-gu-stack" method="post" action="/guildas/entrada" data-guild-form="refresh">${csrf(session)}${guildId(g.id)}<div class="bh-gu-mode-options" role="radiogroup" aria-label="Modo de entrada">${option("request","Pedir para entrar","Aparece o botão “Desejo entrar”. Você vê o pedido e o perfil de quem pediu e aceita ou recusa.")}${option("invite","Somente com convite","Ninguém consegue pedir. Só entra quem recebe um convite seu.")}${option("open","Pública","Qualquer jogador logado entra na hora, sem pedido e sem convite, enquanto houver vaga.")}</div>${message()}${button("Salvar modo de entrada",{variant:"primary",type:"submit"})}</form><p class="bh-gu-note">Convites funcionam nos três modos. Pedidos que já estavam esperando continuam na sua lista para você responder.</p></section>`;
 const danger=`<section class="bh-gu-config-section bh-gu-danger-zone"><h3>Zona de perigo</h3><p>Encerrar a guilda é definitivo. Remova os outros integrantes e confirme a TAG para continuar.</p><form class="bh-gu-stack" method="post" action="/guildas/excluir" data-guild-form="navigate">${csrf(session)}${guildId(g.id)}<label class="bh-gu-field"><span>Digite a TAG ${h(g.tag)} para confirmar</span><input class="bh-gu-input" name="confirm_tag" required maxlength="6" autocomplete="off"></label>${message()}${button("Encerrar guilda",{variant:"danger",type:"submit"})}</form></section>`;
 return modal("guild-config","Configurar guilda",`<div class="bh-gu-config-nav" role="tablist" aria-label="Seções de configuração"><button type="button" role="tab" aria-selected="true" aria-controls="guild-config-identity" data-guild-tab="identity">Identidade</button><button type="button" role="tab" aria-selected="false" aria-controls="guild-config-members" data-guild-tab="members">Integrantes</button><button type="button" role="tab" aria-selected="false" aria-controls="guild-config-games" data-guild-tab="games">Jogos</button><button type="button" role="tab" aria-selected="false" aria-controls="guild-config-invites" data-guild-tab="invites">Convites</button><button type="button" role="tab" aria-selected="false" aria-controls="guild-config-entry" data-guild-tab="entry">Entrada</button></div><div id="guild-config-identity" role="tabpanel" data-guild-panel="identity">${identity}${danger}</div><div id="guild-config-members" role="tabpanel" data-guild-panel="members" hidden>${management}</div><div id="guild-config-games" role="tabpanel" data-guild-panel="games" hidden>${guildGamesForm(g,session)}${gamesManagement(g,session,members)}</div><div id="guild-config-invites" role="tabpanel" data-guild-panel="invites" hidden>${invites}</div><div id="guild-config-entry" role="tabpanel" data-guild-panel="entry" hidden>${entry}</div>`,true);
}
// Histórico da guilda. Com o ranking guardado, a linha abre o painel do top 10 (o campeonato pode já ter sido apagado).
function historyRanking(t,g){
 const archive=require("../../src/store").archiveFor(t.id);
 if(!archive)return "";
 const rows=archive.teams.slice(0,10).map(r=>`<li${Number(r.guild_id)===Number(g.id)?' data-mine="1"':""} data-place="${Number(r.position)}"><span class="bh-gu-rank-pos">${Number(r.position)}º</span><b>${h(r.team_name)}</b><span>${Number(r.wins)} ${Number(r.wins)===1?"vitória":"vitórias"}</span><strong>${Number(r.kills)}<small> abates</small></strong></li>`).join("");
 return modal("guild-hist-"+Number(t.id),"Ranking do campeonato",`<div class="bh-gu-poster"><img class="bh-gu-poster-trophy${String(t.game_id||"")==="fate-trigger"?" bh-gu-poster-trophy--mono":""}" ${trofeuAttrs("99px")} alt="" loading="lazy">
   <div class="bh-gu-poster-head"><span>BLACK HOLE · Top 10 guildas</span><h3>${h(archive.title)}</h3><p>${date(archive.starts_at)} · ${Number(archive.total_teams)} equipes · ${Number(archive.rounds)} ${Number(archive.rounds)===1?"queda":"quedas"}</p>
     <p class="bh-gu-poster-champ">Campeão: <b>${h(archive.champion_team||"—")}</b>${archive.mvp_name?` · MVP: <b>${h(archive.mvp_name)}</b>`:""}</p></div>
   <ol class="bh-gu-rank">${rows}</ol>
   <p class="bh-gu-note">Abates e vitórias somados de todas as quedas.</p></div>
   <div class="bh-gu-actions">${t.purged?"":`<a class="bh-gu-btn" href="/torneio/${Number(t.id)}">Abrir campeonato</a>`}${button("Fechar",{extra:" data-bh-close"})}</div>`,true);
}
function historySection(g){
 const list=community.guildChampionships(g.id);
 const inner=t=>`${t.banner_url?`<img src="${h(t.banner_url)}" alt="Banner de ${h(t.title)}" loading="lazy" referrerpolicy="no-referrer">`:'<span class="bh-gu-history-placeholder" aria-hidden="true">✧</span>'}<div><h3>${h(t.title)}</h3><p class="bh-gu-note">${h(findGame(t.game_id)?.name||"Jogo")} · ${date(t.starts_at)}${t.placement?` · ${Number(t.placement)}º lugar`:""}</p></div><span class="bh-gu-result bh-gu-result--${["campeao","derrota"].includes(t.result)?t.result:"pendente"}">${t.result==="campeao"?"Campeão":t.result==="derrota"?`${Number(t.placement)}º lugar`:"Em andamento"}</span>`;
 const row=t=>t.archived
  ?`<button type="button" class="bh-gu-history-row bh-gu-glass" aria-haspopup="dialog" data-bh-open="guild-hist-${Number(t.id)}">${inner(t)}</button>`
  :`<a class="bh-gu-history-row bh-gu-glass" href="/torneio/${Number(t.id)}">${inner(t)}</a>`;
 return `<section class="bh-gu-section" id="guild-history">${list.length?`<div class="bh-gu-history">${list.map(row).join("")}</div>`:'<div class="bh-gu-empty bh-gu-glass"><h3>A história ainda está sendo escrita</h3><p>Os campeonatos disputados pela guilda aparecerão aqui.</p></div>'}</section>${list.filter(t=>t.archived).map(t=>historyRanking(t,g)).join("")}`;
}
// ---- "Desejo entrar": formulário do visitante e pedidos para o líder ----
function requestForm(g,session){
 const profile=session?require("../../src/profiles").profilesFor(session.userId).find(p=>p.game_id===g.game_id):null;
 return `<form class="bh-gu-stack bh-guild-application" method="post" action="/guildas/pedido" data-guild-form="navigate">${csrf(session)}${guildId(g.id)}<label class="bh-gu-field"><span>Seu nickname</span><input class="bh-gu-input" name="nickname" required minlength="2" maxlength="32" autocomplete="off" value="${h(profile?.nickname||"")}" placeholder="Nickname competitivo"></label><label class="bh-gu-field"><span>WhatsApp com DDD</span><input class="bh-gu-input" name="whatsapp" type="tel" required inputmode="tel" autocomplete="tel" pattern="[+0-9 ()-]{10,22}" maxlength="22" placeholder="(11) 99999-9999"></label><label class="bh-gu-field"><span>Mensagem</span><textarea class="bh-gu-input" name="message" maxlength="300" rows="5" placeholder="Conte sobre sua experiência e objetivos"></textarea></label><p class="bh-gu-note">Seu número será visto somente pelo líder da guilda.</p>${message()}${button("Enviar candidatura →",{variant:"primary",type:"submit"})}</form>`;
}
function requestDialog(g,session){return modal("guild-request","Mostre seu potencial",requestForm(g,session));}
/** Ação do visitante no topo da página: pedir entrada, ver que já pediu, ou entrar no site. */
function visitorAction(g,session,members){
 const mode=community.joinMode(g);
 if(mode==="invite")return `<div class="bh-gu-owner-actions"><span class="bh-gu-request-sent">Entrada somente com convite</span><a class="bh-gu-btn" href="/guildas">Tenho um convite</a></div>`;
 const cta=mode==="open"?"Entrar na guilda":"Desejo entrar";
 if(!session)return `<div class="bh-gu-owner-actions"><a class="bh-gu-btn bh-gu-btn--primary" href="/entrar?next=${encodeURIComponent("/guilda/"+Number(g.id)+"?aba=recrutamento")}">${cta}</a></div>`;
 if(mode==="open"){
  if(community.guildsFor(session.userId).some(x=>x.game_id===g.game_id))return "";
  if(members.length>=community.guildMemberLimit(g.game_id))return '<div class="bh-gu-owner-actions"><span class="bh-gu-request-sent">Guilda com todas as vagas preenchidas</span></div>';
  return `<div class="bh-gu-owner-actions"><form method="post" action="/guildas/entrar-aberta" data-guild-form="navigate">${csrf(session)}${guildId(g.id)}${button("Entrar na guilda",{variant:"primary",type:"submit"})}${message()}</form></div>`;
 }
 const pending=community.myJoinRequest(g.id,session.userId);
 if(pending)return `<div class="bh-gu-owner-actions"><span class="bh-gu-request-sent" role="status">Pedido enviado · aguardando o líder</span><form method="post" action="/guildas/pedido/cancelar" data-guild-form="navigate">${csrf(session)}${guildId(g.id)}${button("Cancelar pedido",{type:"submit"})}${message()}</form></div>`;
 if(community.guildsFor(session.userId).some(x=>x.game_id===g.game_id))return ""; // já tem guilda neste jogo
 if(members.length>=community.guildMemberLimit(g.game_id))return '<div class="bh-gu-owner-actions"><span class="bh-gu-request-sent">Guilda com todas as vagas preenchidas</span></div>';
 return `<div class="bh-gu-owner-actions">${button("Desejo entrar",{variant:"primary",open:"guild-request"})}</div>`;
}
/** Para o líder: cartões dos pedidos (abaixo dos membros) e a janela de cada um. */
function requestsFor(g,session){
 // Pré-visualizações e guildas recém-removidas não têm pedidos: lista vazia em vez de erro.
 let list=[];try{list=community.pendingJoinRequests(g.id,session.userId);}catch{}
 const info=(label,value)=>`<div><dt>${h(label)}</dt><dd>${value?h(value):'<span class="bh-gu-muted">Não informado</span>'}</dd></div>`;
 const cards=list.map(r=>`<button type="button" class="bh-gu-member bh-gu-glass bh-gu-request" data-bh-open="guild-request-${Number(r.id)}" aria-haspopup="dialog"><img class="bh-gu-avatar" src="${h(avatar(r))}" alt="" loading="lazy" referrerpolicy="no-referrer"><span class="bh-gu-member-info"><strong>${h(r.display_name)}</strong><span class="bh-gu-muted">@${h(r.username)}</span><span class="bh-gu-role bh-gu-role--request">Quer entrar</span></span><span class="bh-gu-request-go" aria-hidden="true">Ver pedido →</span></button>`).join("");
 const decide=(r,decision,label,variant)=>`<form method="post" action="/guildas/pedido/decidir" data-guild-form="navigate">${csrf(session)}${guildId(g.id)}<input type="hidden" name="request_id" value="${Number(r.id)}"><input type="hidden" name="decision" value="${decision}">${button(label,{variant,type:"submit"})}${message()}</form>`;
 const dialogs=list.map(r=>modal("guild-request-"+Number(r.id),"Pedido de entrada",`<div class="bh-gu-request-who"><img class="bh-gu-avatar" src="${h(avatar(r))}" alt="" loading="lazy" referrerpolicy="no-referrer"><div><strong>${h(r.display_name)}</strong><p class="bh-gu-muted">@${h(r.username)} · pedido em ${date(r.created_at)}</p></div></div><dl class="bh-gu-request-form">${info("Apelido no jogo",r.nickname)}${info("Função / posição",r.play_role)}${info("Horário em que joga",r.schedule)}${info("WhatsApp",r.whatsapp)}<div class="bh-gu-request-message"><dt>Mensagem</dt><dd>${r.message?h(r.message):'<span class="bh-gu-muted">Sem mensagem</span>'}</dd></div></dl><div class="bh-gu-actions bh-gu-request-actions">${decide(r,"accept","Aceitar","primary")}${decide(r,"reject","Recusar","danger")}${r.whatsapp?`<a class="bh-gu-btn" href="https://wa.me/${h(r.whatsapp)}" target="_blank" rel="noopener noreferrer">Abrir WhatsApp ↗</a>`:""}</div>`)).join("");
 const section=list.length?`<section class="bh-gu-section" id="pedidos">${heading("Pedidos de entrada",list.length)}<div class="bh-gu-members" data-guild-members="requests">${cards}</div></section>`:"";
 return {section,dialogs,count:list.length};
}
// Menu do cartão do jogador (dono, 15 Dez): perfil profissional, denunciar (Discord) e pedir emprestado.
const DISCORD_BLACK_HOLE="https://discord.gg/9KFCw6AUPw";
function playerMenus(g,session,members,role){
 const loans=require("../../src/guild-loans");
 const myTeams=session&&!role?loans.requesterTeams(session.userId):[];
 const inGuild=session?community.guildsFor(session.userId).length>0:false;
 const money=require("../../src/referrals").money;
 const balance=session&&!role&&inGuild?require("../../src/referrals").balance(session.userId).available:0;
 return members.map(u=>{
  const nick=u.profile_nickname||u.display_name,id=h(u.discord_id),self=session&&session.userId===u.discord_id;
  const loanBtn=self||role?"":!session?`<a class="bh-pm-opt" href="/entrar?next=${encodeURIComponent("/guilda/"+Number(g.id))}"><b>Pedir jogador emprestado</b><small>Entre na sua conta para pedir</small></a>`
   :!inGuild?`<span class="bh-pm-opt is-off"><b>Pedir jogador emprestado</b><small>Você precisa estar numa guilda</small></span>`
   :`<button type="button" class="bh-pm-opt" data-bh-open="pick-${id}"><b>Pedir jogador emprestado</b><small>Emprestado ou alugado, para o seu time</small></button>`;
  const menu=modal(`pm-${id}`,nick,`<div class="bh-pm">
   <a class="bh-pm-opt" href="/perfil/${id}"><b>Abrir perfil profissional</b><small>Carreira, jogos e conquistas</small></a>
   ${self?"":`<a class="bh-pm-opt is-danger" href="${DISCORD_BLACK_HOLE}" target="_blank" rel="noopener noreferrer"><b>Denunciar jogador</b><small>Abre o Discord da BLACK HOLE para falar com a equipe</small></a>`}
   ${loanBtn}</div>`);
  if(!session||role||self||!inGuild)return menu;
  const teamOpts=myTeams.map(t=>`<option value="${Number(t.id)}">${h(t.name)} · [${h(t.tag)}] ${h(t.guildName)}</option>`).join("");
  const common=`<label class="bh-gu-field"><span>Para qual time</span><select class="bh-gu-input" name="team_id">${teamOpts}<option value=""${teamOpts?"":" selected"}>Outro / explico na mensagem</option></select></label>
   <div class="bh-gu-two"><label class="bh-gu-field"><span>Por quanto tempo</span><input class="bh-gu-input" name="duration" type="number" min="1" max="72" value="1" required inputmode="numeric"></label>
   <label class="bh-gu-field"><span>Em</span><select class="bh-gu-input" name="unit"><option value="h">horas (até 72)</option><option value="d" selected>dias (até 30)</option></select></label></div>
   <label class="bh-gu-field"><span>Mensagem</span><textarea class="bh-gu-input" name="message" rows="3" maxlength="300" placeholder="Para qual campeonato ou treino, posição, horário…"></textarea></label>`;
  const head=kind=>`<form class="bh-gu-stack" method="post" action="/guildas/emprestimo" data-guild-form="navigate">${csrf(session)}${guildId(g.id)}<input type="hidden" name="player_id" value="${id}"><input type="hidden" name="kind" value="${kind}">`;
  const foot=label=>`${message()}<div class="bh-gu-actions">${button("Cancelar",{extra:" data-bh-close"})}${button(label,{variant:"primary",type:"submit"})}</div></form>`;
  // Escolha (dono, 15 Dez): PEDIR EMPRESTADO (de graça) ou ALUGAR MEMBRO (paga com o saldo; 90% jogador, 10% líder).
  const pick=modal(`pick-${id}`,`Quero ${nick} no meu time`,`<div class="bh-lp">
   <button type="button" class="bh-lp-card" data-bh-open="loan-${id}"><span class="bh-lp-ico" aria-hidden="true">🤝</span><b>PEDIR EMPRESTADO</b><small>Sem custo. A guilda empresta se quiser.</small></button>
   <button type="button" class="bh-lp-card is-rent" data-bh-open="rent-${id}"><span class="bh-lp-ico" aria-hidden="true">💰</span><b>ALUGAR MEMBRO</b><small>Você oferece um valor do saldo da carteira. ${loans.PLAYER_PCT}% vai para o jogador, ${loans.LEADER_PCT}% para o líder e ${loans.PLATFORM_PCT}% é a taxa da BLACK HOLE.</small></button></div>`);
  const loanForm=modal(`loan-${id}`,`Pedir ${nick} emprestado`,`${head("loan")}
   <p class="bh-gu-muted">O pedido vai para a guilda <b>${h(g.name)}</b>. O líder ou um sublíder aceita ou recusa, e todos da guilda veem.</p>
   ${common}${foot("Enviar pedido")}`);
  const rentForm=modal(`rent-${id}`,`Alugar ${nick}`,`${head("rent")}
   <p class="bh-gu-muted">A proposta vai para a guilda <b>${h(g.name)}</b>. O valor fica <b>reservado</b> no seu saldo até o líder responder. Recusou, você cancelou ou passaram 7 dias sem resposta: volta inteiro para você.</p>
   <div class="bh-rent-wallet"><span>Seu saldo</span><b>${h(money(balance))}</b></div>
   <label class="bh-gu-field"><span>Valor da proposta (R$)</span><input class="bh-gu-input" name="price" required inputmode="decimal" placeholder="Ex.: 50 ou 49,90" maxlength="9" data-rent-price data-pct="${loans.PLAYER_PCT}" data-lpct="${loans.LEADER_PCT}"></label>
   <p class="bh-rent-split" data-rent-split>Aceitando, ${h(nick)} recebe ${loans.PLAYER_PCT}%, o líder ${loans.LEADER_PCT}% e a BLACK HOLE ${loans.PLATFORM_PCT}% de taxa.</p>
   <label class="bh-gu-field"><span>Senha de saque</span><input class="bh-gu-input" name="senha" type="password" inputmode="numeric" maxlength="6" required autocomplete="new-password" placeholder="6 números"></label>
   ${common}${foot("Enviar proposta")}`);
  return menu+pick+loanForm+rentForm;
 }).join("");
}
function loanNotices(g,session){
 const loans=require("../../src/guild-loans"),list=session?loans.forGuild(g.id,session.userId):[];
 if(!list.length)return "";
 const can=require("../../src/guild-teams").canManage(g,session.userId);
 const st={pending:"Esperando resposta",accepted:"Aceito",declined:"Recusado",cancelled:"Cancelado",expired:"Venceu sem resposta"};
 const money=require("../../src/referrals").money;
 return `<section class="bh-gu-section">${heading("Pedidos de empréstimo e aluguel",list.filter(r=>r.status==="pending").length)}<div class="bh-guild-notices">${list.map(r=>{
  const when=new Date(Number(r.created_at)).toISOString();
  return `<article class="bh-guild-notice bh-gu-glass bh-loan is-${h(r.status)}${r.kind==="rent"?" is-rentkind":""}"><img src="${h(community.avatarUrl({discord_id:r.requester_id,avatar_hash:r.requester_avatar}))}" alt="" loading="lazy" referrerpolicy="no-referrer"><div>
   <strong>${h(r.requester_name||"Jogador")}${r.requester_tag?` <span class="bh-loan-tag">[${h(r.requester_tag)}] ${h(r.requester_guild||"")}</span>`:""}</strong>
   ${r.kind==="rent"?`<p class="bh-loan-rent"><span>ALUGUEL</span> <b>${h(money(r.price_cents))}</b> · jogador ${h(money(loans.split(Number(r.price_cents)).player))} · líder ${h(money(loans.split(Number(r.price_cents)).leader))} · taxa BLACK HOLE ${h(money(loans.split(Number(r.price_cents)).platform))}</p>`:""}
   <p>Quer <b>${h(r.player_name||"um jogador")}</b> ${r.kind==="rent"?"alugado":"emprestado"}${r.team_label?` para o time <b>${h(r.team_label)}</b>`:""} por <b>${Number(r.duration)} ${r.unit==="h"?(Number(r.duration)===1?"hora":"horas"):(Number(r.duration)===1?"dia":"dias")}</b>.</p>
   ${r.message?`<p class="bh-loan-msg">“${h(r.message)}”</p>`:""}
   <small>${h(fmtDay(when))} · <span class="bh-loan-st">${st[r.status]||""}</span></small>
   ${can&&r.status==="pending"?`<div class="bh-gu-actions">${["accept","reject"].map(d=>`<form method="post" action="/guildas/emprestimo/decidir" data-guild-form="refresh">${csrf(session)}${guildId(g.id)}<input type="hidden" name="loan_id" value="${Number(r.id)}"><input type="hidden" name="decision" value="${d}">${button(d==="accept"?(r.kind==="rent"?"Aceitar e receber":"Aceitar"):"Recusar",{variant:d==="accept"?"primary":"danger",type:"submit"})}${message()}</form>`).join("")}</div>`:""}
  </div></article>`;}).join("")}</div></section>`;
}
/** Pedidos de quem está vendo a guilda (de fora): status e Cancelar enquanto espera. */
function myLoans(g,session){
 const loans=require("../../src/guild-loans"),money=require("../../src/referrals").money;
 const list=loans.mineFor(g.id,session.userId).filter(r=>r.status==="pending");
 if(!list.length)return "";
 return `<section class="bh-myloans bh-gu-glass"><b>Seus pedidos para esta guilda</b>${list.map(r=>`<div class="bh-myloan"><span>${r.kind==="rent"?`Aluguel de ${h(money(r.price_cents))} (reservado no seu saldo)`:"Empréstimo"} · esperando resposta</span><form method="post" action="/guildas/emprestimo/cancelar" data-guild-form="refresh">${csrf(session)}${guildId(g.id)}<input type="hidden" name="loan_id" value="${Number(r.id)}">${button("Cancelar pedido",{type:"submit"})}${message()}</form></div>`).join("")}</section>`;
}
function guildPage(g,session,{preview=false,invite=null,teamId=null,tab=null,selectedGame=null,loanSent=false}={}){
 const members=community.guildMembers(g.id),role=session?community.member(g.id,session.userId):null,owner=Boolean(session&&session.userId===g.owner_discord_id),game=findGame(g.game_id,{includeLegacy:true});
 const requests=owner?(preview?{section:"",dialogs:"",count:0}:requestsFor(g,session)):null;
 const mode=community.joinMode(g);
 const canRequest=Boolean(mode==="request"&&session&&!role&&!community.guildsFor(session.userId).some(x=>x.game_id===g.game_id)&&!community.myJoinRequest(g.id,session.userId));
 const gtUi=require("./guild-teams"),teamsBlock=gtUi.guildTeamsSection(g,session,members,{preview});
 const intro=`<p class="bh-gl-hero-bio">${h(g.description||"Construindo nossa história, uma partida de cada vez.")}</p>`;
 const manager=Boolean(session&&!preview&&require("../../src/guild-teams").canManage(g,session.userId));
 const actions=owner?`<div class="bh-gu-owner-actions">${button("⚙ Configurar",{open:"guild-config"})}${button("+ Convidar",{variant:"primary",open:"guild-invite"})}</div>`:manager?`<div class="bh-gu-owner-actions">${button("⚙ Organizar jogos",{open:"guild-games-manage"})}</div>`:"";
 const top=gtUi.guildTop(g,session,members,{preview,teamId,actions,intro,parts:true});
 const validTabs=role?["membros","jogos","times","conquistas","historico","notificacoes"]:["membros","jogos","times","conquistas","historico","recrutamento"];
 const active=validTabs.includes(tab)?tab:"membros";
 const navIcons={membros:"◈",jogos:"▦",times:"⚔",conquistas:"♛",historico:"◷",notificacoes:"✦",recrutamento:"✦"};
 const notifyCount=(requests?.count||0)+(role&&session&&!preview?require("../../src/guild-loans").pendingCount(g.id,session.userId):0);
 const nav=validTabs.map(key=>`<a href="/guilda/${Number(g.id)}?aba=${key}"${active===key?' aria-current="page"':""}><span class="bh-guild-nav-icon" aria-hidden="true">${navIcons[key]}</span><span>${{membros:"MEMBROS",jogos:"JOGOS",times:"TIMES",conquistas:"CONQUISTAS",historico:"HISTÓRICO",notificacoes:"Notificação",recrutamento:"RECRUTAMENTO"}[key]}</span>${key==="notificacoes"&&notifyCount?`<b>${notifyCount}</b>`:""}</a>`).join("");
 const online=members.filter(u=>require("../../src/social").isOnline(u.discord_id)||(session&&u.discord_id===session.userId)).length;
 const rosterHead=`<div class="bh-gl-rosterhead"><b>Elenco</b><span>${members.length} ${members.length===1?"membro":"membros"}</span><span class="is-on">● ${online} online</span></div>`; // sem botão de chat aqui: a bolinha do canto já abre (dono, 15 Dez)
 const roster=rosterHead+`<section class="bh-gl-roster" id="elenco"><div class="bh-gu-members" data-guild-members="all">${members.map(u=>memberCard(u,g.tag,true)).join("")}</div></section>`;
 const enabledGames=community.guildGames(g.id).filter(id=>findGame(id));
 const currentGame=enabledGames.includes(selectedGame)?selectedGame:enabledGames[0]||"";
 const gameRoster=currentGame?community.guildMembersByGame(g.id,currentGame):[];
 const gamesPanel=`<section class="bh-gl-roster bh-guild-games">${enabledGames.length?`<nav class="bh-guild-game-tabs" aria-label="Escolher jogo">${enabledGames.map(id=>`<a href="/guilda/${Number(g.id)}?aba=jogos&amp;jogo=${h(id)}"${id===currentGame?' aria-current="page"':""}>${h(findGame(id)?.name||id)}</a>`).join("")}</nav>${gameRoster.length?`<div class="bh-gu-members">${gameRoster.map(u=>memberCard(u,g.tag,true)).join("")}</div>`:'<div class="bh-gu-empty bh-gu-glass"><h3>Nenhum jogador escalado</h3><p>O líder e os sublíderes podem adicionar integrantes a este jogo nas configurações.</p></div>'}`:'<div class="bh-gu-empty bh-gu-glass"><h3>Nenhum jogo definido</h3><p>Organize os jogos da guilda para montar os elencos.</p></div>'}${manager?`<div class="bh-gu-actions">${button("Organizar jogadores por jogo",{open:"guild-games-manage"})}</div>`:""}</section>`;
 const loanBlock=active==="notificacoes"&&role&&!preview?loanNotices(g,session):"";
 const notificationList=active!=="notificacoes"?"":loanBlock+(owner?(requests.section||'<div class="bh-gu-empty bh-gu-glass"><h3>Nenhuma candidatura pendente</h3><p>Novos pedidos aparecerão aqui.</p></div>'):(()=>{const list=preview?[]:community.guildJoinNotifications(g.id,session.userId);return `<section class="bh-gu-section">${list.length?`<div class="bh-guild-notices">${list.map(r=>`<article class="bh-guild-notice bh-gu-glass"><img src="${h(avatar(r))}" alt="" loading="lazy" referrerpolicy="no-referrer"><div><strong>${h(r.nickname||r.display_name)}</strong><p>${h(r.message||"Quer entrar na guilda")}</p><small>${date(r.created_at)}</small></div></article>`).join("")}</div>`:'<div class="bh-gu-empty bh-gu-glass"><h3>Nenhuma candidatura pendente</h3><p>Novos pedidos aparecerão aqui.</p></div>'}</section>`;})());
 const recruit=`<section class="bh-guild-recruit">${canRequest?requestForm(g,session):visitorAction(g,session,members)}</section>`;
 const content={membros:roster,jogos:gamesPanel,times:top.times,conquistas:`<section class="bh-guild-achievements">${top.achievements}</section>`,historico:historySection(g),notificacoes:role?notificationList:"",recrutamento:!role?recruit:""}[active];
 const leave=role&&!owner?`<section class="bh-gu-section bh-gu-leave"><form method="post" action="/guildas/sair" data-guild-form="navigate" data-bh-confirm="Você deixa de fazer parte da guilda. Para voltar, vai precisar entrar de novo." data-bh-confirm-title="Sair da guilda?" data-bh-confirm-ok="Sair da guilda">${csrf(session)}${guildId(g.id)}${button("Sair da guilda",{variant:"danger",type:"submit"})}${message()}</form></section>`:"";
 const body=`<div class="bh-guilds" data-guild-root data-guild-page="guild">${preview?'<p class="bh-gu-preview-flag">Pré-visualização local da guilda</p>':""}<div class="bh-gu-wrap">
   <nav class="bh-gu-crumb" aria-label="Navegação"><a href="/campeonatos">Jogos</a><span aria-hidden="true">/</span>${game&&game.id!=="legacy"?`<a href="/jogo/${h(game.id)}/guildas">${h(game.name)}</a>`:`<a href="/guildas">Guildas</a>`}<span aria-hidden="true">/</span><span>${h(g.name)}</span></nav>
   ${top.header}<div class="bh-guild-layout"><aside class="bh-guild-nav"><span>GUILDA</span><nav aria-label="Áreas da guilda">${nav}</nav></aside><main class="bh-guild-content">${loanSent&&session?`<p class="bh-loan-sent" role="status">Pedido enviado. A guilda ${h(g.name)} vai ver em Notificação e o líder responde.</p>`:""}${session&&!role&&!preview?myLoans(g,session):""}${content}${leave}</main></div></div>
   ${owner?`${configDialog(g,session,members)}${inviteDialog(g,session,invite)}${photoDialog("edit",session,g)}${requests.dialogs}`:""}${manager?modal("guild-games-manage","Organizar jogos",gamesManagement(g,session,members),true):""}${teamsBlock.dialogs}${preview?"":playerMenus(g,session,members,role)}</div>`;
 return c.page({title:g.name,body,styles:["guildas.css","guild-times.css"],scripts:["ui/guildas.js"]});
}

/** Janelas de criar guilda e entrar com convite, para usar fora das páginas de guilda (página do jogo). */
function guildDialogs(session,gameId=""){
 const game=findGame(gameId)?.id||"";
 return `<div class="bh-guilds bh-guilds--dialogs" data-guild-root data-guild-page="embedded">${joinDialog(session)}${createDialog(session,game)}${photoDialog("create",session)}</div>`;
}
// Minhas guildas (dono, 2026-12-08): pôsteres das guildas lado a lado e, no fim, a carta tracejada "Nova guilda" com
// Criar guilda e Entrar com convite (layout 2 dos testes). Com 1 guilda só: o pôster grande e, ao lado, um painel com os
// dados dela e a faixa de nova guilda embaixo.
function myGuildsPage(session){
 const mine=community.guildsFor(session.userId);
 const solo=mine.length===1;
 const info=g=>{
  const game=findGame(g.game_id,{includeLegacy:true})||{id:String(g.game_id||""),name:"Jogo",tag:"BH",type:"",intro:""};
  const n=Number(g.member_count)||0,leader=g.role==="owner"||g.owner_discord_id===session.userId;
  return {game,n,leader,href:"/guilda/"+Number(g.id),src:community.guildLogo(g)};
 };
 const logoOf=(g,src)=>`<span class="bh-myg-logo">${src?`<img src="${h(src)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-bh-img-fallback>`:""}<span aria-hidden="true">${h(String(g.tag||"").slice(0,4))}</span></span>`;
 const item=g=>{
  const {game,n,leader,href,src}=info(g);
  return `<li class="bh-myg-slot" data-game="${h(game.id)}">
   <article class="bh-myg-card">
    ${c.coverCard(game,{href,small:true,intro:"",cta:""})}
    <span class="bh-myg-jogo">${h(game.name)}</span><span class="bh-myg-role bh-myg-role--${leader?"lead":"member"}">${leader?"Líder":"Membro"}</span>
    <div class="bh-myg-info">
     <div class="bh-myg-id">${logoOf(g,src)}<h2${String(g.name).length>13?' class="is-longo"':""}>${h(g.name)}</h2></div>
     <div class="bh-myg-meta"><span><b>${n}</b> ${n===1?"membro":"membros"}</span><span>desde ${h(date(g.joined_at))}</span></div>
     <a class="bh-myg-open" href="${href}">Abrir guilda</a>
    </div>
   </article></li>`;
 };
 const ICO={plus:'<path d="M12 5v14M5 12h14"/>',key:'<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M17 6l3 3M15 8l2 2"/>'};
 const ico=(k,sz=18)=>`<svg viewBox="0 0 24 24" width="${sz}" height="${sz}" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ICO[k]}</svg>`;
 const btnJoin=`<button type="button" class="bh-gu-btn bh-gu-btn--gold bh-myg-act" data-bh-open="guild-join">${ico("key")}<span>Entrar com convite</span></button>`;
 const btnNew=`<button type="button" class="bh-gu-btn bh-gu-btn--primary bh-myg-act" data-bh-open="guild-create">${ico("plus")}<span>Criar guilda</span></button>`;
 const leads=mine.filter(g=>info(g).leader).length;
 const countTxt=`${mine.length} ${solo?"guilda":"guildas"}${leads?` · ${leads} como líder`:""}`;
 const addCard=`<li class="bh-myg-slot bh-myg-add"><div class="bh-myg-addcard"><span class="bh-myg-addico">${ico("plus",30)}</span><b>Nova guilda</b><small>Crie a sua ou entre com o convite do líder.</small>${btnNew}${btnJoin}</div></li>`;
 let stage;
 if(solo){
  const g=mine[0],x=info(g);
  stage=`<div class="bh-myg-stage is-solo">
   <ul class="bh-myg-ring" role="list" aria-label="Sua guilda">${item(g)}</ul>
   <div class="bh-myg-soloside">
    <section class="bh-myg-solo">
     <span class="bh-myg-eyebrow">${x.leader?"Você é o líder":"Você faz parte"}</span>
     <h2>${h(g.name)}</h2>
     <dl class="bh-myg-stats"><div><dt>Jogo</dt><dd>${h(x.game.name)}</dd></div><div><dt>Membros</dt><dd>${x.n}</dd></div><div><dt>Cargo</dt><dd>${x.leader?"Líder":"Integrante"}</dd></div><div><dt>Desde</dt><dd>${h(date(g.joined_at))}</dd></div></dl>
     <a class="bh-myg-open" href="${x.href}">Abrir guilda <span aria-hidden="true">→</span></a>
    </section>
    <section class="bh-myg-addrow"><span class="bh-myg-addico">${ico("plus",26)}</span><div><b>Nova guilda</b><small>1 guilda sua e mais 1 em que você participa, por jogo.</small></div><div class="bh-myg-actions">${btnNew}${btnJoin}</div></section>
   </div>
  </div>`;
 }else{
  stage=`<div class="bh-myg-stage"><ul class="bh-myg-ring" role="list" aria-label="Suas guildas">${mine.map(item).join("")}${addCard}</ul>
   ${mine.length?"":`<p class="bh-myg-more"><a href="/guildas">Ver as guildas de cada jogo →</a></p>`}</div>`;
 }
 const body=`<div class="bh-myg bh-myg--p${solo?" bh-myg--one":""}" data-guild-root data-guild-page="mine"><div class="bh-wrap bh-myg-wrap">
  <header class="bh-myg-head"><div class="bh-myg-titles"><span class="bh-myg-eyebrow">Meu perfil</span><h1>Minhas guildas</h1>${mine.length?"":"<p>Você ainda não está em nenhuma guilda.</p>"}${mine.length?`<span class="bh-myg-count2">${h(countTxt)}</span>`:""}</div></header>
  ${stage}
 </div>${createDialog(session,"")+joinDialog(session)+photoDialog("create",session)}</div>`;
 return c.page({title:"Minhas guildas",description:"As suas guildas na BLACK HOLE ESPORTS: 1 sua e 1 em que você participa, por jogo.",body,styles:["guildas.css"],scripts:["ui/guildas.js"]});
}
module.exports={guildDirectory,guildPage,guildDialogs,myGuildsPage,createDialog,joinDialog,photoDialog};
