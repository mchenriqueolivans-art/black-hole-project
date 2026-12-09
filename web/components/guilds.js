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
 const filters=`<nav class="bh-gu-filters" aria-label="Filtrar guildas por jogo"><a href="/guildas"${!game?' aria-current="page"':""}>Todos os jogos</a>${GAMES.map(g=>`<a href="/guildas?game=${h(g.id)}"${game===g.id?' aria-current="page"':""}>${h(g.name)}</a>`).join("")}</nav>`;
 const section=(title,list,id="")=>`<section class="bh-gu-section"${id?` id="${h(id)}"`:""}>${heading(title,list.length)}${list.length?`<div class="bh-gu-grid">${list.map(guildCard).join("")}</div>`:`<div class="bh-gu-empty bh-gu-glass"><span class="bh-gu-empty-orbit" aria-hidden="true">✧</span><h3>A próxima equipe pode ser a sua</h3><p>Ainda não há guildas em ${h(title)}. Reúna seus jogadores e comece sua história.</p>${act("Criar a primeira guilda","guild-create")}</div>`}</section>`;
 const body=`<div class="bh-guilds" data-guild-root data-guild-page="directory">${preview?'<p class="bh-gu-preview-flag">Pré-visualização local de guildas</p>':""}<div class="bh-gu-wrap"><section class="bh-gu-directory-hero bh-gu-glass"><span class="bh-gu-eyebrow">BLACK HOLE ESPORTS · CONEXÕES QUE COMPETEM</span><h1>Sua equipe.<br><span>Seu universo.</span></h1><p>Encontre sua guilda, reúna seus jogadores e construa uma história dentro e fora da arena.</p><div class="bh-gu-actions">${act("Entrar com convite","guild-join")}${act("Criar guilda","guild-create","primary")}</div></section><div class="bh-gu-directory-bar"><h2>Organizações</h2>${filters}</div>${mine.length?section("Minhas guildas",mine):""}${(game?[findGame(game)]:GAMES).map(g=>section(g.name,grouped[g.id]||[],"jogo-"+g.id)).join("")}</div>${session?createDialog(session,game)+joinDialog(session)+photoDialog("create",session):""}</div>`;
 return c.page({title:"Guildas",description:"Encontre sua equipe no universo BLACK HOLE Esports.",body,styles:["guildas.css"],scripts:["ui/guildas.js"]});
}
function memberCard(u){return `<article class="bh-gu-member bh-gu-glass"><img class="bh-gu-avatar" src="${h(avatar(u))}" alt="Foto de ${h(u.display_name)}" loading="lazy" referrerpolicy="no-referrer"><div class="bh-gu-member-info"><a href="/perfil/${h(u.discord_id)}" aria-label="Ver perfil de ${h(u.display_name)}">${h(u.display_name)}</a><span class="bh-gu-muted">@${h(u.username)}</span><span class="bh-gu-role${u.role==="owner"?" bh-gu-role--owner":""}">${h(u.custom_role||(u.role==="owner"?"Líder":Number(u.is_staff)===1?"Staff":u.member_group==="code_vibe"?"Code Vibe":u.member_group==="streamer"?"Streamer":"Integrante"))}</span></div>${u.role==="owner"?'<span class="bh-gu-crown" aria-label="Líder da guilda">♛</span>':""}</article>`;}
// Só convites que ainda funcionam: revogados, vencidos e esgotados somem da lista (ficam no banco para auditoria).
function inviteList(g,session){const list=community.listInvites(g.id,session.userId).filter(i=>!Number(i.revoked)&&i.active!==0);return `<div class="bh-gu-stack" data-guild-invite-list>${list.length?list.map(i=>`<div class="bh-gu-invite-row"><div><strong>Convite #${Number(i.id)}</strong><p class="bh-gu-note">${i.revoked?"Revogado":i.expires_at?"Vence em "+date(i.expires_at):"Sem expiração"} · ${i.max_uses===1?"Uso único":Number(i.uses||0)+" usos"}</p></div>${!i.revoked?`<form method="post" action="/guildas/convite/revogar" data-guild-form="refresh">${csrf(session)}${guildId(g.id)}<input type="hidden" name="invite_id" value="${Number(i.id)}">${button("Revogar",{variant:"danger",type:"submit"})}${message()}</form>`:""}</div>`).join(""):'<p class="bh-gu-muted">Nenhum convite ativo.</p>'}</div>`;}
function inviteDialog(g,session,invite){return modal("guild-invite","Convidar Membro",`<p class="bh-gu-muted">Gere um convite e compartilhe apenas com quem você deseja na equipe. Até 5 convites ativos.</p><form class="bh-gu-stack" method="post" action="/guildas/convite/criar" data-guild-form="invite">${csrf(session)}${guildId(g.id)}<label class="bh-gu-field"><span>Validade do link</span><select class="bh-gu-input" name="expires_in"><option value="5m">5 minutos</option><option value="10m">10 minutos</option><option value="30m" selected>30 minutos</option><option value="1h">1 hora</option><option value="24h">24 horas</option><option value="">Link indeterminado</option></select></label><label class="bh-gu-check"><input type="checkbox" name="single_use" value="1"><span>Uso único — só 1 jogador pode entrar</span></label><p class="bh-gu-note">Depois do prazo, o link deixa de funcionar. Um convite de uso único vence assim que um jogador entra.</p>${message()}${button("Gerar convite",{type:"submit",variant:"primary"})}</form><section class="bh-gu-invite-output bh-gu-glass" data-guild-invite-output${invite?"":" hidden"}><h3>Convite pronto — copie agora</h3><p class="bh-gu-note" data-guild-invite-expiry>O código é exibido apenas agora. Copie antes de fechar.</p><label class="bh-gu-field"><span>Link / código do convite</span><input class="bh-gu-input" readonly value="${h(invite||"")}" data-guild-invite-link></label>${button("Copiar convite",{extra:" data-guild-copy"})}</section>`);}
// Em qual grupo da página o integrante aparece. O líder está sempre em STAFF.
const SECTIONS=[["membros","Membros"],["staff","STAFF"],["code_vibe","VIBE CODING"],["streamer","Streamers (criadores de conteúdo)"]];
function sectionOf(u){return u.role==="owner"||Number(u.is_staff)===1?"staff":u.member_group==="code_vibe"?"code_vibe":u.member_group==="streamer"?"streamer":"membros";}
// Sugestões de cargo (o líder também pode digitar outro, até 24 caracteres).
const ROLE_OPTIONS=["Vice-líder","Capitão","Coringa","Suporte","Rushador","Sniper","Treinador","Reserva"];
function configDialog(g,session,members){
 const identity=`<section class="bh-gu-config-section"><h3>Identidade da guilda</h3><form id="guild-identity-form" class="bh-gu-stack" method="post" action="/guildas/editar" data-guild-form="refresh">${csrf(session)}${guildId(g.id)}<div class="bh-gu-photo-select">${logo(g)}${button("Alterar foto / logo",{open:"guild-photo-edit"})}</div><label class="bh-gu-field"><span>Nome</span><input class="bh-gu-input" name="name" required minlength="3" maxlength="48" value="${h(g.name)}"></label><div class="bh-gu-two"><label class="bh-gu-field"><span>TAG</span><input class="bh-gu-input" name="tag" required minlength="2" maxlength="6" pattern="[A-Za-z0-9]{2,6}" value="${h(g.tag)}"></label><label class="bh-gu-field"><span>Jogo</span><select class="bh-gu-input" name="game" required>${g.game_id==="legacy"?'<option value="legacy" selected>Jogo não definido</option>':""}${options(g.game_id)}</select></label></div><label class="bh-gu-field"><span>Descrição</span><textarea class="bh-gu-input" name="description" rows="3" maxlength="300">${h(g.description||"")}</textarea></label>${message()}${button("Salvar identidade",{variant:"primary",type:"submit"})}</form></section>`;
 const roleForms=members.map(u=>`<article class="bh-gu-management-member"><div class="bh-gu-management-name"><img class="bh-gu-avatar" src="${h(avatar(u))}" alt="" loading="lazy" referrerpolicy="no-referrer"><strong>${h(u.display_name)}${u.role==="owner"?" · Líder":""}</strong></div><form class="bh-gu-stack" method="post" action="/guildas/membro/cargo" data-guild-form="refresh">${csrf(session)}${guildId(g.id)}<input type="hidden" name="target_id" value="${h(u.discord_id)}"><label class="bh-gu-field"><span>Cargo de ${h(u.display_name)}</span><input class="bh-gu-input" name="custom_role" maxlength="24" list="guild-role-options" value="${h(u.custom_role||"")}" placeholder="Ex.: Vice-líder, Coringa, Suporte, Rushador"></label>${u.role!=="owner"?`<label class="bh-gu-field"><span>Aparece em</span><select class="bh-gu-input" name="section">${SECTIONS.map(([value,label])=>`<option value="${value}"${sectionOf(u)===value?" selected":""}>${h(label)}</option>`).join("")}</select></label>`:'<p class="bh-gu-note">O líder sempre aparece na liderança.</p>'}${message()}${button("Salvar cargo",{type:"submit"})}</form>${u.role!=="owner"?`<form method="post" action="/guildas/remover" data-guild-form="refresh" data-bh-confirm="Remover ${h(u.display_name)} da guilda?" data-bh-confirm-ok="Remover">${csrf(session)}${guildId(g.id)}<input type="hidden" name="user" value="${h(u.discord_id)}">${button("Remover integrante",{variant:"danger",type:"submit"})}${message()}</form><details class="bh-gu-transfer" data-bh-center="Passar a liderança"><summary>Passar a liderança para ${h(u.display_name)}</summary><form class="bh-gu-stack" method="post" action="/guildas/transferir" data-guild-form="refresh">${csrf(session)}${guildId(g.id)}<input type="hidden" name="target" value="${h(u.discord_id)}"><p class="bh-gu-note">Você deixa de ser o líder e vira integrante. Só o novo líder pode desfazer.</p>${message()}${button("Confirmar: tornar líder",{variant:"danger",type:"submit"})}</form></details>`:""}</article>`).join("");
 const management=`<section class="bh-gu-config-section"><h3>Integrantes e cargos</h3><p class="bh-gu-note">Os cargos e a marcação de staff são visuais. Apenas o líder gerencia a guilda.</p><datalist id="guild-role-options">${ROLE_OPTIONS.map(r=>`<option value="${h(r)}"></option>`).join("")}</datalist><div class="bh-gu-management-list">${roleForms}</div></section>`;
 const invites=`<section class="bh-gu-config-section"><div class="bh-gu-section-head"><h3>Convites</h3>${button("Criar convite",{open:"guild-invite"})}</div><p class="bh-gu-note">O link de cada convite é exibido apenas ao criá-lo. Você pode revogar um convite a qualquer momento.</p>${inviteList(g,session)}</section>`;
 const mode=community.joinMode(g);
 const option=(value,title,text)=>`<label class="bh-gu-mode"><input type="radio" name="join_mode" value="${value}"${mode===value?" checked":""}><span><strong>${h(title)}</strong><span class="bh-gu-note">${h(text)}</span></span></label>`;
 const entry=`<section class="bh-gu-config-section"><h3>Como novos jogadores entram</h3><form class="bh-gu-stack" method="post" action="/guildas/entrada" data-guild-form="refresh">${csrf(session)}${guildId(g.id)}<div class="bh-gu-mode-options" role="radiogroup" aria-label="Modo de entrada">${option("request","Pedir para entrar","Aparece o botão “Desejo entrar”. Você vê o pedido e o perfil de quem pediu e aceita ou recusa.")}${option("invite","Somente com convite","Ninguém consegue pedir. Só entra quem recebe um convite seu.")}${option("open","Pública","Qualquer jogador logado entra na hora, sem pedido e sem convite, enquanto houver vaga.")}</div>${message()}${button("Salvar modo de entrada",{variant:"primary",type:"submit"})}</form><p class="bh-gu-note">Convites funcionam nos três modos. Pedidos que já estavam esperando continuam na sua lista para você responder.</p></section>`;
 const danger=`<section class="bh-gu-config-section bh-gu-danger-zone"><h3>Zona de perigo</h3><p>Encerrar a guilda é definitivo. Remova os outros integrantes e confirme a TAG para continuar.</p><form class="bh-gu-stack" method="post" action="/guildas/excluir" data-guild-form="navigate">${csrf(session)}${guildId(g.id)}<label class="bh-gu-field"><span>Digite a TAG ${h(g.tag)} para confirmar</span><input class="bh-gu-input" name="confirm_tag" required maxlength="6" autocomplete="off"></label>${message()}${button("Encerrar guilda",{variant:"danger",type:"submit"})}</form></section>`;
 return modal("guild-config","Configurar guilda",`<div class="bh-gu-config-nav" role="tablist" aria-label="Seções de configuração"><button type="button" role="tab" aria-selected="true" aria-controls="guild-config-identity" data-guild-tab="identity">Identidade</button><button type="button" role="tab" aria-selected="false" aria-controls="guild-config-members" data-guild-tab="members">Integrantes</button><button type="button" role="tab" aria-selected="false" aria-controls="guild-config-invites" data-guild-tab="invites">Convites</button><button type="button" role="tab" aria-selected="false" aria-controls="guild-config-entry" data-guild-tab="entry">Entrada</button></div><div id="guild-config-identity" role="tabpanel" data-guild-panel="identity">${identity}${danger}</div><div id="guild-config-members" role="tabpanel" data-guild-panel="members" hidden>${management}</div><div id="guild-config-invites" role="tabpanel" data-guild-panel="invites" hidden>${invites}</div><div id="guild-config-entry" role="tabpanel" data-guild-panel="entry" hidden>${entry}</div>`,true);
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
 const inner=t=>`${t.banner_url?`<img src="${h(t.banner_url)}" alt="Banner de ${h(t.title)}" loading="lazy" referrerpolicy="no-referrer">`:'<span class="bh-gu-history-placeholder" aria-hidden="true">✧</span>'}<div><h3>${h(t.title)}</h3><p class="bh-gu-note">${date(t.starts_at)}${t.placement?` · ${Number(t.placement)}º lugar`:""}</p></div><span class="bh-gu-result bh-gu-result--${["campeao","derrota"].includes(t.result)?t.result:"pendente"}">${t.result==="campeao"?"Campeão":t.result==="derrota"?`${Number(t.placement)}º lugar`:"Em andamento"}</span>`;
 const row=t=>t.archived
  ?`<button type="button" class="bh-gu-history-row bh-gu-glass" aria-haspopup="dialog" data-bh-open="guild-hist-${Number(t.id)}">${inner(t)}</button>`
  :`<a class="bh-gu-history-row bh-gu-glass" href="/torneio/${Number(t.id)}">${inner(t)}</a>`;
 return `<section class="bh-gu-section" id="guild-history">${heading("Histórico de campeonatos",list.length)}${list.length?`<div class="bh-gu-history">${list.map(row).join("")}</div>`:'<div class="bh-gu-empty bh-gu-glass"><h3>A história ainda está sendo escrita</h3><p>Os campeonatos disputados pela guilda aparecerão aqui.</p></div>'}</section>${list.filter(t=>t.archived).map(t=>historyRanking(t,g)).join("")}`;
}
// ---- "Desejo entrar": formulário do visitante e pedidos para o líder ----
function requestDialog(g,session){
 const profile=session?require("../../src/profiles").profilesFor(session.userId).find(p=>p.game_id===g.game_id):null;
 return modal("guild-request","Desejo entrar",`<p class="bh-gu-muted">Conte ao líder quem você é. Ele vê seu pedido e o seu perfil antes de decidir.</p><form class="bh-gu-stack" method="post" action="/guildas/pedido" data-guild-form="navigate">${csrf(session)}${guildId(g.id)}<label class="bh-gu-field"><span>Apelido no jogo</span><input class="bh-gu-input" name="nickname" required minlength="2" maxlength="32" autocomplete="off" value="${h(profile?.nickname||"")}" placeholder="Seu nome competitivo"></label><div class="bh-gu-two"><label class="bh-gu-field"><span>Função / posição (opcional)</span><input class="bh-gu-input" name="play_role" maxlength="32" autocomplete="off" placeholder="Ex.: Suporte, Sniper"></label><label class="bh-gu-field"><span>Horário em que joga (opcional)</span><input class="bh-gu-input" name="schedule" maxlength="60" autocomplete="off" placeholder="Ex.: noites e fins de semana"></label></div><label class="bh-gu-field"><span>Mensagem para o líder (opcional)</span><textarea class="bh-gu-input" name="message" maxlength="300" rows="4" placeholder="Por que você quer entrar nesta guilda?"></textarea></label>${message()}<div class="bh-gu-actions">${button("Enviar pedido",{variant:"primary",type:"submit"})}${button("Cancelar",{extra:" data-bh-close"})}</div></form>`);
}
/** Ação do visitante no topo da página: pedir entrada, ver que já pediu, ou entrar no site. */
function visitorAction(g,session,members){
 const mode=community.joinMode(g);
 if(mode==="invite")return `<div class="bh-gu-owner-actions"><span class="bh-gu-request-sent">Entrada somente com convite</span><a class="bh-gu-btn" href="/guildas">Tenho um convite</a></div>`;
 const cta=mode==="open"?"Entrar na guilda":"Desejo entrar";
 if(!session)return `<div class="bh-gu-owner-actions"><a class="bh-gu-btn bh-gu-btn--primary" href="/entrar?next=${encodeURIComponent("/guilda/"+Number(g.id))}">${cta}</a></div>`;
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
 const dialogs=list.map(r=>modal("guild-request-"+Number(r.id),"Pedido de entrada",`<div class="bh-gu-request-who"><img class="bh-gu-avatar" src="${h(avatar(r))}" alt="" loading="lazy" referrerpolicy="no-referrer"><div><strong>${h(r.display_name)}</strong><p class="bh-gu-muted">@${h(r.username)} · pedido em ${date(r.created_at)}</p></div></div><dl class="bh-gu-request-form">${info("Apelido no jogo",r.nickname)}${info("Função / posição",r.play_role)}${info("Horário em que joga",r.schedule)}<div class="bh-gu-request-message"><dt>Mensagem</dt><dd>${r.message?h(r.message):'<span class="bh-gu-muted">Sem mensagem</span>'}</dd></div></dl><div class="bh-gu-actions bh-gu-request-actions">${decide(r,"accept","Aceitar","primary")}${decide(r,"reject","Recusar","danger")}<a class="bh-gu-btn" href="/perfil/${h(r.discord_id)}" target="_blank" rel="noopener">Conhecer perfil ↗</a></div><p class="bh-gu-note">O perfil abre em outra aba. O pedido continua aqui até você aceitar ou recusar.</p>`)).join("");
 const section=`<section class="bh-gu-section" id="pedidos">${heading("Pedidos de entrada",list.length)}<div class="bh-gu-members" data-guild-members="requests">${cards||'<p class="bh-gu-muted">Nenhum pedido aguardando resposta.</p>'}</div></section>`;
 return {section,dialogs};
}
function guildPage(g,session,{preview=false,invite=null,teamId=null}={}){
 const members=community.guildMembers(g.id),role=session?community.member(g.id,session.userId):null,owner=Boolean(session&&session.userId===g.owner_discord_id),game=findGame(g.game_id,{includeLegacy:true});
 const inSection=name=>members.filter(u=>sectionOf(u)===name);
 const requests=owner?(preview?{section:"",dialogs:""}:requestsFor(g,session)):null;
 const mode=community.joinMode(g),modeLabel={request:"Pedir para entrar",invite:"Somente com convite",open:"Pública"}[mode];
 const canRequest=Boolean(mode==="request"&&session&&!role&&!community.guildsFor(session.userId).some(x=>x.game_id===g.game_id)&&!community.myJoinRequest(g.id,session.userId));
 const staff=inSection("staff"),codeVibe=inSection("code_vibe"),streamers=inSection("streamer"),players=inSection("membros");
 // Times, taxa e plano (dono, 2026-12-05): web/components/guild-teams.js.
 const gtUi=require("./guild-teams"),teamsBlock=gtUi.guildTeamsSection(g,session,members,{preview});
 const group=(title,list,kind,empty="Os próximos integrantes aparecerão aqui.")=>`<section class="bh-gu-section">${heading(title,list.length)}<div class="bh-gu-members" data-guild-members="${kind}">${list.length?list.map(memberCard).join(""):`<p class="bh-gu-muted">${h(empty)}</p>`}</div></section>`;
 const body=`<div class="bh-guilds" data-guild-root data-guild-page="guild">${preview?'<p class="bh-gu-preview-flag">Pré-visualização local da guilda</p>':""}<div class="bh-gu-wrap"><nav class="bh-gu-crumb" aria-label="Navegação"><a href="/guildas">Guildas</a><span aria-hidden="true">/</span><span>${h(game?.name||"Jogo não definido")}</span></nav>${gtUi.guildTop(g,session,members,{preview,teamId,actions:owner?`<div class="bh-gu-owner-actions">${button("⚙ Configurar",{open:"guild-config"})}${button("+ Convidar",{variant:"primary",open:"guild-invite"})}</div>`:!role?visitorAction(g,session,members):""})}<p class="bh-gl-bio">${h(g.description||"Construindo nossa história, uma partida de cada vez.")} <span>· Criada em ${date(g.created_at)} · Entrada: <span class="bh-gu-mode-badge bh-gu-mode-badge--${mode}">${h(modeLabel)}</span></span></p><div id="elenco">${group("STAFF",staff,"staff")}${group("VIBE CODING",codeVibe,"code-vibe","Ninguém em VIBE CODING ainda.")}${group("Streamers",streamers,"streamers","Nenhum criador de conteúdo ainda.")}${group("Membros",players,"members")}</div>${requests?requests.section:""}${historySection(g)}${role&&!owner?`<section class="bh-gu-section bh-gu-leave"><form method="post" action="/guildas/sair" data-guild-form="navigate" data-bh-confirm="Você deixa de fazer parte da guilda. Para voltar, vai precisar entrar de novo." data-bh-confirm-title="Sair da guilda?" data-bh-confirm-ok="Sair da guilda">${csrf(session)}${guildId(g.id)}${button("Sair da guilda",{variant:"danger",type:"submit"})}${message()}</form></section>`:""}${!role?`<section class="bh-gu-empty"><h3>Sua próxima equipe está aqui?</h3><p>${{request:"Clique em “Desejo entrar” no topo da página para enviar um pedido ao líder, ou use um convite se já tiver um.",invite:"Esta guilda aceita novos membros somente por convite. Peça um convite ao líder.",open:"Esta guilda é pública: clique em “Entrar na guilda” no topo da página e você entra na hora."}[mode]}</p><a class="bh-gu-btn" href="/guildas">Entrar com convite</a></section>`:""}</div>${owner?`${configDialog(g,session,members)}${inviteDialog(g,session,invite)}${photoDialog("edit",session,g)}${requests.dialogs}`:""}${canRequest?requestDialog(g,session):""}${teamsBlock.dialogs}</div>`;
 return c.page({title:g.name,body,styles:["guildas.css","guild-times.css"],scripts:["ui/guildas.js"]});
}
/** Janelas de criar guilda e entrar com convite, para usar fora das páginas de guilda (página do jogo). */
function guildDialogs(session,gameId=""){
 const game=findGame(gameId)?.id||"";
 return `<div class="bh-guilds bh-guilds--dialogs" data-guild-root data-guild-page="embedded">${joinDialog(session)}${createDialog(session,game)}${photoDialog("create",session)}</div>`;
}
/**
 * "Minhas guildas" (/minhas-guildas). Layout "Roda de guildas" (dono, 2026-12-06): as guildas
 * numa roda em 3D, igual à roda de jogos do /ranking. A da frente brilha na cor do jogo e
 * mostra o botão Abrir; setas, teclado, arrastar e clicar numa carta do lado giram a roda
 * (ui/guild-ring.js). Sem o script, as cartas ficam numa faixa que rola para o lado.
 * Cada carta: a arte do jogo (a mesma carta da aba Jogos) e, embaixo, logo, TAG, nome,
 * jogo, membros e o seu cargo.
 */
// Layouts em teste (dono, 2026-12-08): escolheu o Pôster ("layout 5") e pediu mais 10 só mudando onde ficam o título,
// "Todas as suas guildas num lugar só." e os botões Entrar com convite / + Criar guilda, e um jeito bacana com 1 guilda só.
// /minhas-guildas?layout=1..10 (e &qtd=1 para ver como fica com uma guilda). Sem ?layout fica a roda de sempre.
const MYG_LAYOUTS=["Barra no topo","Carta de nova guilda","Coluna ao lado","Faixa de ações","Chamada embaixo","Botão Adicionar","Banner","Por jogo","Guilda principal","Vagas"];
function myGuildsPage(session,{layout=null,qtd=null}={}){
 let mine=community.guildsFor(session.userId);
 const L=/^(10|[1-9])$/.test(String(layout))?Number(layout):0;
 if(L&&String(qtd)==="1")mine=mine.slice(0,1);
 const solo=mine.length===1,none=!mine.length;
 const info=g=>{
  const game=findGame(g.game_id,{includeLegacy:true})||{id:String(g.game_id||""),name:"Jogo",tag:"BH",type:"",intro:""};
  const n=Number(g.member_count)||0,leader=g.role==="owner"||g.owner_discord_id===session.userId;
  return {game,n,leader,href:"/guilda/"+Number(g.id),src:community.guildLogo(g)};
 };
 const logoOf=(g,src)=>`<span class="bh-myg-logo">${src?`<img src="${h(src)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-bh-img-fallback>`:""}<span aria-hidden="true">${h(String(g.tag||"").slice(0,4))}</span></span>`;
 const stats=(g,x)=>`<dl class="bh-myg-stats"><div><dt>Jogo</dt><dd>${h(x.game.name)}</dd></div><div><dt>Membros</dt><dd>${x.n}</dd></div><div><dt>Cargo</dt><dd>${x.leader?"Líder":"Integrante"}</dd></div><div><dt>Desde</dt><dd>${h(date(g.joined_at))}</dd></div></dl>`;
 const item=(g,i)=>{
  const x=info(g),{game,n,leader,href,src}=x;
  return `<li class="bh-myg-slot${i===0?" is-front":""}" data-game="${h(game.id)}" data-name="${h(g.name)}">
   <article class="bh-myg-card">
    ${c.coverCard(game,{href,small:!(L&&solo),intro:"",cta:""})}
    <div class="bh-myg-info">
     <div class="bh-myg-id">${logoOf(g,src)}
      <div><span class="bh-myg-tag">${h(g.tag)}</span><h2>${h(g.name)}</h2><span class="bh-myg-game">${h(game.name)} · ${n} ${n===1?"membro":"membros"}</span></div></div>
     <div class="bh-myg-meta"><span class="bh-myg-role bh-myg-role--${leader?"lead":"member"}">${leader?"♛ Líder":"Participo"}</span><span>desde ${h(date(g.joined_at))}</span></div>
     <a class="bh-myg-open" href="${href}">Abrir guilda</a>
    </div>
   </article></li>`;
 };
 const ICO={plus:'<path d="M12 5v14M5 12h14"/>',key:'<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M17 6l3 3M15 8l2 2"/>'};
 const ico=(k,sz=18)=>`<svg viewBox="0 0 24 24" width="${sz}" height="${sz}" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICO[k]}</svg>`;
 const btnJoin=`<button type="button" class="bh-gu-btn bh-gu-btn--gold bh-myg-act" data-bh-open="guild-join">${ico("key")}<span>Entrar com convite</span></button>`;
 const btnNew=`<button type="button" class="bh-gu-btn bh-gu-btn--primary bh-myg-act" data-bh-open="guild-create">${ico("plus")}<span>Criar guilda</span></button>`;
 const acts=`<div class="bh-myg-actions">${btnJoin}${btnNew}</div>`;
 const leads=mine.filter(g=>info(g).leader).length;
 const countTxt=none?"Nenhuma guilda ainda":`${mine.length} ${solo?"guilda":"guildas"}${leads?` · ${leads} como líder`:""}`;
 const sub="Todas as suas guildas num lugar só.";
 const titleBlock=(extra="")=>`<div class="bh-myg-titles"><span class="bh-myg-eyebrow">Meu perfil</span><h1>Minhas guildas</h1><p>${h(sub)}</p>${extra}</div>`;
 const count=`<span class="bh-myg-count2">${h(countTxt)}</span>`;
 // Peças que cada layout usa
 const addCard=`<li class="bh-myg-slot bh-myg-add"><div class="bh-myg-addcard"><span class="bh-myg-addico">${ico("plus",30)}</span><b>Nova guilda</b><small>Crie a sua ou entre numa com o convite do líder.</small>${btnNew}${btnJoin}</div></li>`;
 const ghosts=`<li class="bh-myg-slot bh-myg-add"><button type="button" class="bh-myg-ghost" data-bh-open="guild-create"><span class="bh-myg-addico">${ico("plus",30)}</span><b>Criar guilda</b><small>Você vira o líder</small></button></li><li class="bh-myg-slot bh-myg-add"><button type="button" class="bh-myg-ghost is-gold" data-bh-open="guild-join"><span class="bh-myg-addico">${ico("key",28)}</span><b>Entrar com convite</b><small>Cole o código do líder</small></button></li>`;
 const menu=`<details class="bh-myg-menu"><summary>${ico("plus")}<span>Adicionar guilda</span></summary><div class="bh-myg-menu-pop">${btnNew}${btnJoin}</div></details>`;
 const chips=mine.length?`<div class="bh-myg-chips">${mine.map(g=>{const x=info(g);return `<span class="bh-myg-chip" data-game="${h(x.game.id)}"><i></i>${h(x.game.name)}</span>`;}).join("")}</div>`:"";
 const art=mine.length&&c.GAME_ART[info(mine[0]).game.id];
 const soloPanel=L&&solo?(()=>{const g=mine[0],x=info(g);return `<aside class="bh-myg-solo"><span class="bh-myg-eyebrow">${x.leader?"Sua guilda":"Sua equipe"}</span><h2>${h(g.name)}</h2>${stats(g,x)}<p>Você pode ter 1 guilda sua e participar de mais 1 em cada jogo.</p><a class="bh-myg-open" href="${x.href}">Abrir guilda</a></aside>`;})():"";
 const withAdd=L===2?addCard:L===10?ghosts:"";
 const grid=mine.length?`<ul class="bh-myg-ring${L===9&&!solo?" has-feature":""}" id="myg-roda" role="list" aria-label="Suas guildas">${mine.map(item).join("")}${withAdd}</ul>`:"";
 let page;
 if(!L){
  const arrow=(dir,label,d)=>`<button type="button" class="bh-myg-arrow" data-myg-${dir} aria-label="${label}" aria-controls="myg-roda"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="${d}"/></svg></button>`;
  const roda=mine.length?`<div class="bh-myg-stage" data-myg-ring>
   <span class="bh-myg-stage-glow" aria-hidden="true"></span>
   <ul class="bh-myg-ring" id="myg-roda" role="list" aria-label="Suas guildas">${mine.map(item).join("")}</ul>
   ${mine.length>1?`<div class="bh-myg-foot">${arrow("prev","Guilda anterior","M15 5l-7 7 7 7")}
    <span class="bh-myg-count" data-myg-count aria-hidden="true">01 / ${String(mine.length).padStart(2,"0")}</span>
    <span class="bh-myg-title" data-myg-title aria-live="polite">${h(mine[0].name)}</span>
    ${arrow("next","Próxima guilda","M9 5l7 7-7 7")}</div>`:""}
  </div>`:`<p class="bh-myg-more"><a href="/guildas">Ver as guildas de cada jogo →</a></p>`;
  page=`<header class="bh-myg-head bh-myg-head--actions"><div><span class="bh-myg-eyebrow">Meu perfil</span><h1>Minhas guildas</h1>
   <p>${mine.length?(mine.length>1?"Gire a roda e abra a guilda da frente.":"Toque na guilda para abrir."):"Você ainda não está em nenhuma guilda."}</p></div>
   <div class="bh-myg-actions">${button("Entrar com convite",{variant:"gold",open:"guild-join"})}${button("+ Criar guilda",{variant:"primary",open:"guild-create"})}</div></header>
  ${roda}`;
 }else{
  const stage=`<div class="bh-myg-stage${solo?" is-solo":""}">${grid}${soloPanel}${none?`<p class="bh-myg-more">Você ainda não está em nenhuma guilda. <a href="/guildas">Ver as guildas de cada jogo →</a></p>`:""}</div>`;
  const heads={
   1:`<header class="bh-myg-bar">${titleBlock(count)}${acts}</header>${stage}`,
   2:`<header class="bh-myg-head">${titleBlock(count)}</header>${none?`<ul class="bh-myg-ring">${addCard}</ul>`:stage}`,
   3:`<div class="bh-myg-split"><aside class="bh-myg-side">${titleBlock(count)}${acts}</aside>${stage}</div>`,
   4:`<header class="bh-myg-head">${titleBlock()}</header><div class="bh-myg-tool">${count}${acts}</div>${stage}`,
   5:`<header class="bh-myg-head">${titleBlock(count)}</header>${stage}<section class="bh-myg-cta"><div><b>${solo||none?"Monte mais uma equipe":"Quer mais um time?"}</b><small>1 guilda sua e mais 1 em que você participa, por jogo.</small></div>${acts}</section>`,
   6:`<header class="bh-myg-bar">${titleBlock(count)}${menu}</header>${stage}`,
   7:`<header class="bh-myg-hero">${art?`<img class="bh-myg-hero-art" src="${assetUrl(art.src)}" alt="" width="${art.w}" height="${art.h}" decoding="async">`:""}${titleBlock(count)}${acts}</header>${stage}`,
   8:`<header class="bh-myg-head">${titleBlock()}${chips}<p class="bh-myg-links"><button type="button" data-bh-open="guild-create">${ico("plus",16)} Criar guilda</button><span>·</span><button type="button" data-bh-open="guild-join">${ico("key",16)} Entrar com convite</button></p></header>${stage}`,
   9:`<header class="bh-myg-bar">${titleBlock(count)}${acts}</header>${stage}`,
   10:`<header class="bh-myg-head">${titleBlock(count)}</header>${none?`<ul class="bh-myg-ring">${ghosts}</ul>`:stage}`
  };
  page=heads[L];
 }
 const tester=layout!=null?`<nav class="bh-myg-tester" aria-label="Layouts em teste"><span>Layout</span>${MYG_LAYOUTS.map((name,i)=>`<a href="/minhas-guildas?layout=${i+1}${String(qtd)==="1"?"&amp;qtd=1":""}" title="${h(name)}"${L===i+1?' aria-current="page"':""}>${i+1}</a>`).join("")}<a class="is-qtd" href="/minhas-guildas?layout=${L||1}${String(qtd)==="1"?"":"&amp;qtd=1"}">${String(qtd)==="1"?"Ver várias":"Ver com 1"}</a><b>${L?h(MYG_LAYOUTS[L-1]):"Atual"}</b></nav>`:"";
 const body=`<div class="bh-myg${L?` bh-myg--p bh-myg--l${L}${solo?" bh-myg--one":""}`:""}" data-guild-root data-guild-page="mine"><div class="bh-myg-glow" aria-hidden="true"></div><div class="bh-wrap bh-myg-wrap">
  ${page}
 </div>${tester}${createDialog(session,"")+joinDialog(session)+photoDialog("create",session)}</div>`;
 return c.page({title:"Minhas guildas",description:"As suas guildas na BLACK HOLE ESPORTS: 1 sua e 1 em que você participa, por jogo.",body,styles:["guildas.css"],scripts:["ui/guildas.js","ui/guild-ring.js"]});
}
module.exports={guildDirectory,guildPage,guildDialogs,myGuildsPage};
