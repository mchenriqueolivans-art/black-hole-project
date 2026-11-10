"use strict";
const {html:h,fmtDate}=require("../src/security");
const pages=require("./views");
const community=require("../src/community");
const games=require("../src/games");
const gameSelect=(selected="")=>'<select name="game" required>'+(selected?"":'<option value="" disabled selected>Escolha seu jogo</option>')+games.options(selected,{includeLegacy:selected==="legacy"}).map(x=>'<option value="'+h(x.id)+'" '+(x.selected?"selected":"")+'>'+h(x.name)+'</option>').join("")+"</select>";
const icon=(u,cls="social-avatar")=>`<img class="${cls}" src="${h(community.avatarUrl(u))}" alt="Avatar do Discord" loading="lazy" referrerpolicy="no-referrer">`;
const csrf=s=>`<input type="hidden" name="csrf" value="${h(s.csrf)}">`;
const timestamp=x=>x?new Date(x).toLocaleDateString("pt-BR"):"—";
const link=u=>`/perfil/${encodeURIComponent(u.discord_id)}`;
const hero=(title,desc,extra="")=>`<div class="social-hero"><div class="eyebrow">BLACK HOLE ESPORTS · IDENTIDADE</div><h1>${h(title)}</h1><p>${h(desc)}</p>${extra}</div>`;
const login=()=>pages.layout("Entrar com Discord",hero("Sua identidade no VOID","Acesse com Discord. Sem criar senha, sem e-mail e sem cadastro separado.",`<a class="btn" href="/entrar">Entrar ou criar conta com Discord</a>`));
const recovery=()=>pages.layout("Recuperar acesso",hero("Recupere sua conta pelo Discord",
  "Seu perfil fica vinculado à sua identidade do Discord. Para recuperar o acesso, entre novamente usando a mesma conta. Se perdeu o acesso ao próprio Discord, recupere-o pelo suporte oficial deles.",
  '<a class="btn" href="/entrar">Recuperar acesso com Discord</a>'));
function listing(rows,empty) {
  return rows.length?rows.map(r=>`<a class="social-guild-link" href="/guilda/${r.id}">
    <span class="social-guild-mark">${h(r.tag)}</span><span><b>${h(r.name)}</b><small>${h(games.findGame(r.game_id,{includeLegacy:true})?.name||"Jogo não definido")} · ${h(r.description||"Guilda competitiva")} · ${r.member_count} integrante(s)</small></span>
    <span class="muted">Ver guilda</span></a>`).join(""):`<div class="empty">${h(empty)}</div>`;
}
function historyTable(rows) {
  if(!rows.length)return '<div class="empty">Nenhuma partida vinculada a esta conta ainda. Partidas aparecerão quando a equipe confirmar inscrição e tiver resultados registrados.</div>';
  return `<div class="table-scroll"><table><thead><tr><th>Jogo</th><th>Campeonato</th><th>Equipe</th><th>Queda</th><th>Posição</th><th>Meus abates</th><th>Abates da equipe</th><th>Pontos</th><th>Situação</th></tr></thead>
    <tbody>${rows.map(m=>`<tr><td>${h(games.findGame(m.game_id,{includeLegacy:true})?.name||"Jogo não definido")}</td><td><a href="/torneio/${m.tournament_id}">${h(m.title)}</a></td>
    <td>${h(m.team_name)}</td><td>#${m.round_no} · ${h(m.map_name||"Livre")}</td>
    <td>${m.placement}º</td><td>${m.player_kills===null?"—":m.player_kills}</td><td>${m.team_kills}</td><td><b>${m.team_points}</b></td>
    <td>${m.official?'<span class="badge confirmed">Oficial</span>':'<span class="badge pending">Provisório</span>'}</td></tr>`).join("")}</tbody></table></div>`;
}
function profileCard(u,own=false) {
  return `<div class="social-profile-head">${icon(u)}
    <div><div class="eyebrow">${own?"MINHA CONTA":"PERFIL DE JOGADOR"}</div>
    <h1>${h(u.display_name)}</h1><p class="muted">@${h(u.username)}${u.game_name?" · "+h(u.game_name):""}</p>
    <div class="muted">Conta vinculada ao Discord · membro desde ${h(timestamp(u.created_at))}</div></div></div>`;
}
function myAccount(session) {
  const u=community.account(session.userId),guilds=community.guildsFor(session.userId);
  if(!u)return pages.message("Conta indisponível","Entre novamente com Discord.");
  const rounds=community.history(u.discord_id),regs=community.registrationsFor(u.discord_id);
  const claims=community.myPlayerClaims(u.discord_id),captainClaims=community.captainPendingClaims(u.discord_id);
  const wins=rounds.filter(m=>m.placement===1).length;
  const available=require("../src/store").tournaments()
    .filter(t=>t.status==="open"&&t.fee_cents===0&&Date.parse(t.starts_at)>Date.now())
    .slice(0,6);
  return pages.layout("Minha conta",`${profileCard(u,true)}
    <div class="social-actions"><a class="btn" href="/guildas">Minhas guildas</a><a class="btn btn-outline" href="${link(u)}">Ver perfil público</a>
    ${session.isAdmin?'<a class="btn btn-outline" href="/admin">Organização</a>':""}<a class="mini" href="/sair">Sair</a></div>
    <div class="stat-grid social-metrics">
      <div class="stat"><span>QUEDAS REGISTRADAS</span><b>${rounds.length}</b></div>
      <div class="stat"><span>VITÓRIAS DE EQUIPE</span><b>${wins}</b></div>
      <div class="stat"><span>GUILDAS</span><b>${guilds.length}</b></div>
      <div class="stat"><span>INSCRIÇÕES</span><b>${regs.length}</b></div>
    </div>
    <section class="panel spaced"><h2>Personalizar perfil</h2><p class="muted">Sua foto e nome vêm do Discord e são sincronizados a cada login. Você pode escolher seu nick de jogo e biografia aqui.</p>
      <form method="post" action="/perfil/editar">${csrf(session)}<div class="create-grid">
        <div><label>Nome no jogo</label><input name="game_name" maxlength="40" value="${h(u.game_name)}" placeholder="Seu nick competitivo"></div>
        <div class="full"><label>Sobre mim (até 240 caracteres)</label><textarea name="bio" maxlength="240" rows="3" placeholder="Conte sobre sua trajetória...">${h(u.bio)}</textarea></div>
      </div><button type="submit" class="btn">Salvar perfil</button></form>
    </section>
    <section class="panel spaced"><h2>Guildas que participo</h2>${listing(guilds,"Você ainda não entrou em uma guilda.")}</section>
    <section class="panel spaced"><div class="between"><h2>Campeonatos gratuitos abertos</h2><span class="muted">Inscreva sua equipe pelo site</span></div>
      ${available.length?available.map(t=>`<div class="social-enroll-row"><span><b>${h(t.title)}</b><small>${h(games.findGame(t.game_id,{includeLegacy:true})?.name||"Jogo não definido")} · ${h(fmtDate(t.starts_at))} · ${h(t.mode.toUpperCase())}</small></span><a class="btn" href="/inscricao/${t.id}">Inscrever equipe</a></div>`).join(""):'<div class="empty">Nenhum campeonato gratuito disponível no momento.</div>'}
    </section>
    <section class="panel spaced"><h2>Minhas inscrições</h2>
      ${regs.length?'<div class="social-registration-list">'+regs.map(r=>`<div><b>${h(r.team_name)}</b> em <a href="/torneio/${r.tournament_id}">${h(r.title)}</a> <span class="muted">· ${h(games.findGame(r.game_id,{includeLegacy:true})?.name||"Jogo não definido")} · ${h(r.status)}</span> <a class="mini" href="/inscricao/${r.tournament_id}">Ver inscrição</a></div>`).join("")+'</div>':'<div class="empty">Você ainda não é capitão de uma equipe inscrita.</div>'}
    </section>
    <section class="panel spaced"><h2>Vincular minhas partidas ao perfil</h2>
      <p class="muted">Se você participa de uma escalação sem ser capitão, solicite a vinculação ao seu Discord. O capitão confirma antes de liberar o histórico no perfil.</p>
      <form method="post" action="/jogador/solicitar">${csrf(session)}
        <div class="create-grid">
          <div><label>ID da inscrição (informado pelo capitão)</label><input name="registration_id" type="number" min="1" required placeholder="Ex.: 12"></div>
          <div><label>Seu nome exato na escalação</label><input name="game_name" maxlength="40" required placeholder="Ex.: Derrota"></div>
        </div><button type="submit" class="btn">Solicitar vínculo ao capitão</button>
      </form>
      ${claims.length?`<h3>Minhas solicitações</h3><div class="social-registration-list">${claims.map(c=>`<div>
        <b>${h(c.game_name)}</b> · ${h(c.team_name)} · ${h(c.tournament_title)} <span class="muted">— ${h(c.status)}</span>
        ${c.status==="pending"?`<form method="post" action="/jogador/cancelar">${csrf(session)}<input type="hidden" name="id" value="${c.id}"><button type="submit" class="mini">Cancelar</button></form>`:""}
      </div>`).join("")}</div>`:""}
    </section>
    ${captainClaims.length?`<section class="panel spaced"><h2>Vinculações aguardando sua aprovação</h2>
      <p class="muted">Como capitão, confirme apenas quem realmente integra a escalação.</p>
      ${captainClaims.map(c=>`<div class="social-member"><div style="flex:1"><b>${h(c.display_name)}</b><small>${h(c.game_name)} em ${h(c.team_name)} · ${h(c.tournament_title)}</small></div>
        <form method="post" action="/jogador/aprovar">${csrf(session)}<input type="hidden" name="id" value="${c.id}"><button class="mini" type="submit">Aprovar</button></form>
        <form method="post" action="/jogador/rejeitar">${csrf(session)}<input type="hidden" name="id" value="${c.id}"><button class="mini" type="submit">Recusar</button></form>
      </div>`).join("")}</section>`:""}
    <section class="panel spaced"><h2>Meu histórico de partidas</h2><p class="muted">Histórico vinculado ao seu Discord como capitão ou jogador associado. Mostramos estatísticas individuais quando disponíveis; pontos e abates do time estão identificados separadamente. Resultados provisórios ainda podem mudar.</p>
      ${historyTable(rounds)}</section>`,false);
}
function publicProfile(discordId) {
  const u=community.account(discordId);
  if(!u)return pages.message("Jogador não encontrado","Ainda não existe um perfil vinculado a esta conta Discord.");
  const rows=community.history(discordId,{publicOnly:true});
  const guilds=community.guildsFor(discordId);
  return pages.layout("Perfil de "+u.display_name,`${profileCard(u)}
    ${u.bio?`<section class="panel spaced"><h2>Sobre</h2><p>${h(u.bio)}</p></section>`:""}
    <section class="panel spaced"><h2>Guildas</h2>${listing(guilds,"Este jogador ainda não está em uma guilda.")}</section>
    <section class="panel spaced"><h2>Histórico oficial de partidas</h2><p class="muted">Apenas quedas oficialmente homologadas aparecem para outros visitantes.</p>${historyTable(rows)}</section>`,false);
}
function guildDirectory(session,selectedGame="") {
  if(!games.findGame(selectedGame))selectedGame="";
  const guilds=community.guildsFor(session.userId);
  return pages.layout("Minhas guildas",`${hero("Guildas do VOID","Crie seu clã, escolha seu jogo, convide jogadores pelo Discord e represente sua comunidade.")}
    <div class="social-actions"><a href="/minha-conta" class="btn btn-outline">Meu perfil</a><a href="/recuperar-conta" class="mini">Recuperar acesso</a></div>
    <section class="panel spaced"><h2>Minhas guildas</h2>${listing(guilds,"Nenhuma guilda ainda. Crie a primeira ou use um convite.")}</section>
    <div class="cols spaced">
      <section class="panel"><h2>Criar guilda</h2><p class="muted">Sua conta Discord será a líder. Até 3 guildas por líder.</p>
        <form method="post" action="/guildas/criar">${csrf(session)}
          <label>Nome da guilda</label><input name="name" required minlength="3" maxlength="48" placeholder="Ex.: BLACK HOLE">
          <label>TAG (2–6 letras ou números)</label><input name="tag" required minlength="2" maxlength="6" placeholder="BHL">
          <label>Jogo da guilda</label>${gameSelect(selectedGame)}
          <label>Descrição</label><textarea name="description" rows="3" maxlength="300" placeholder="Apresente seu clã..."></textarea>
          <button type="submit" class="btn">Criar minha guilda</button>
        </form></section>
      <section class="panel"><h2>Entrar em uma guilda</h2><p class="muted">Peça ao líder um código de convite privado. Sua conta Discord será registrada como integrante.</p>
        <form method="post" action="/guildas/entrar">${csrf(session)}
          <label>Código de convite</label><input name="invite" required minlength="32" maxlength="32" autocomplete="off" placeholder="Cole o convite aqui">
          <button type="submit" class="btn">Entrar na guilda</button>
        </form></section>
    </div>`,false);
}
function guildPage(g,session=null,invite=null) {
  const people=community.guildMembers(g.id);
  const role=session?community.member(g.id,session.userId):null;
  const owner=session?.userId===g.owner_discord_id;
  const memberRows=people.map(u=>`<div class="social-member">${icon(u,"social-avatar small")}
    <span><a href="${link(u)}"><b>${h(u.display_name)}</b></a>
      <small>@${h(u.username)} · ${u.role==="owner"?"Líder":"Integrante"}${u.game_name?" · "+h(u.game_name):""}</small></span>
    ${owner&&u.role!=="owner"?`<form action="/guildas/remover" method="post">${csrf(session)}
      <input type="hidden" name="id" value="${g.id}"><input type="hidden" name="user" value="${h(u.discord_id)}">
      <button type="submit" class="mini">Remover</button></form>`:""}
  </div>`).join("");
  return pages.layout(g.name,`${hero("["+g.tag+"] "+g.name,(games.findGame(g.game_id,{includeLegacy:true})?.name||"Jogo não definido")+" · "+(g.description||"Guilda competitiva do BLACK HOLE CUP"))}
    <div class="social-actions"><a class="btn btn-outline" href="/guildas">Ver minhas guildas</a>
      <span class="muted">Líder: <a href="/perfil/${g.owner_discord_id}">${h(g.owner_name)}</a> · ${people.length} membro(s)</span></div>
    ${invite?`<section class="panel spaced social-invite"><h2>Convite criado — copie agora</h2>
       <p>Este código aparece apenas nesta tela. Compartilhe somente com quem deseja convidar.</p>
       <input aria-label="Código privado de convite" readonly value="${h(invite)}" onclick="this.select()">
       <p class="muted">O líder pode gerar outro código a qualquer momento para invalidar o anterior.</p></section>`:""}
    <section class="panel spaced"><div class="between"><h2>Integrantes</h2><span class="muted">${people.length}/100</span></div>
      <div class="social-members">${memberRows}</div></section>
    ${owner?`<section class="panel spaced"><h2>Convites e segurança</h2>
      <form method="post" action="/guildas/convite">${csrf(session)}<input type="hidden" name="id" value="${g.id}">
      <button type="submit" class="btn">Gerar novo convite</button></form>
      <p class="muted">Gerar um novo convite revoga o anterior. Apenas o líder pode remover integrantes.</p></section>
    <section class="panel spaced"><h2>Editar identidade da guilda</h2>
      <form method="post" action="/guildas/editar">${csrf(session)}
        <input type="hidden" name="id" value="${g.id}">
        <div class="create-grid"><div><label>Nome</label><input name="name" maxlength="48" required value="${h(g.name)}"></div>
        <div><label>TAG</label><input name="tag" maxlength="6" required value="${h(g.tag)}"></div>
        <div><label>Jogo da guilda</label>${gameSelect(g.game_id||"legacy")}</div>
        <div class="full"><label>Descrição</label><textarea name="description" maxlength="300" rows="3">${h(g.description)}</textarea></div></div>
        <button type="submit" class="btn">Salvar guilda</button>
      </form></section>
    <section class="panel spaced"><h2>Transferir liderança</h2>
      <p class="muted">Somente integrantes existentes podem receber a liderança. Você permanece na guilda como membro.</p>
      <form method="post" action="/guildas/transferir">${csrf(session)}
        <input type="hidden" name="id" value="${g.id}">
        <label>Novo líder</label><select name="target" required>
          <option value="">Selecione um integrante</option>
          ${people.filter(u=>u.role!=="owner").map(u=>`<option value="${h(u.discord_id)}">${h(u.display_name)} (@${h(u.username)})</option>`).join("")}
        </select>
        <button type="submit" class="btn btn-outline" ${people.length<=1?"disabled":""}>Transferir liderança</button>
      </form></section>
    <section class="panel spaced"><h2>Encerrar guilda</h2>
      <p class="muted">Remova todos os outros integrantes antes de excluir. A exclusão exige digitar a TAG atual.</p>
      <form method="post" action="/guildas/excluir">${csrf(session)}
        <input type="hidden" name="id" value="${g.id}">
        <label>Digite a TAG ${h(g.tag)} para confirmar</label><input name="confirm_tag" maxlength="6" required autocomplete="off">
        <button type="submit" class="btn warn" ${people.length>1?"disabled":""}>Excluir guilda definitivamente</button>
      </form></section>`:""}
    ${role&&!owner?`<section class="panel spaced"><h2>Participação</h2>
      <form method="post" action="/guildas/sair">${csrf(session)}<input type="hidden" name="id" value="${g.id}">
      <button type="submit" class="btn btn-outline">Sair da guilda</button></form></section>`:""}
    ${!role?'<p class="info">Entre com Discord e peça ao líder um convite para participar desta guilda.</p>':""}`,false);
}
function freeRegistrationPage(event,session) {
  const u=community.account(session.userId);
  const siteRegistration=require("../src/site-registration");
  const active=require("../src/store").activeRegistration(event.id,session.userId);
  const readiness=siteRegistration.availableForFreeRegistration(event);
  const count=require("../src/store").counts(event.id);
  const available=Math.max(0,event.capacity-count.confirmed-count.pending);
  const joined=community.guildsFor(session.userId).filter(g=>g.game_id===event.game_id);
  const captain=siteRegistration.captainName(u);
  let content=`<div class="breadcrumb"><a href="/">Campeonatos</a> / <a href="/torneio/${event.id}">${h(event.title)}</a> / Inscrição</div>
    ${hero("Inscrição · "+event.title,"Identidade validada pelo Discord. Sua equipe entra diretamente na lista de participantes confirmados quando o campeonato é gratuito.")}
    <div class="stat-grid social-metrics">
      <div class="stat"><span>FORMATO</span><b>${h(event.mode.toUpperCase())} · ${event.players_per_team} jogadores</b></div>
      <div class="stat"><span>VAGAS LIVRES</span><b>${available} de ${event.capacity}</b></div>
      <div class="stat"><span>INSCRIÇÃO</span><b>${event.fee_cents===0?"GRÁTIS":"PAGA"}</b></div>
    </div>`;
  if(active) {
    const roster=require("../src/store").all("SELECT game_name,role FROM players WHERE registration_id=? ORDER BY id",active.id);
    const canCancel=event.fee_cents===0&&active.status==="confirmed"&&event.status==="open"&&
      Date.parse(event.starts_at)>Date.now()&&
      !require("../src/store").row("SELECT 1 FROM matches WHERE registration_id=? LIMIT 1",active.id)&&
      !require("../src/store").row("SELECT 1 FROM official_rounds WHERE tournament_id=? LIMIT 1",event.id);
    content+=`<section class="panel spaced social-confirmed">
      <div class="eyebrow">VAGA REGISTRADA</div><h2>${h(active.team_name)}</h2>
      <p class="muted">Inscrição #${active.id} · Situação: ${h(active.status==="confirmed"?"Confirmada":active.status)}</p>
      <h3>Escalação</h3><div class="player-list">${roster.map(player=>`<span class="chip">${h(player.game_name)}${player.role==="capitão"?" ★":""}</span>`).join("")}</div>
      <div class="social-actions"><a class="btn btn-outline" href="/minha-conta">Meu histórico e inscrições</a>
        <a class="btn" href="/torneio/${event.id}">Ver campeonato</a></div>
      ${canCancel?`<form method="post" action="/inscricao/cancelar">${csrf(session)}
        <input type="hidden" name="registration_id" value="${active.id}">
        <p class="muted">Você poderá cancelar enquanto as inscrições estiverem abertas e não houver resultados.</p>
        <button type="submit" class="btn warn">Cancelar minha inscrição gratuita</button></form>`:""}
    </section>`;
  } else if(readiness.allowed) {
    content+=`<section class="panel spaced social-enroll-form">
      <h2>Inscrever minha equipe</h2>
      <p class="muted">Você será registrado como capitão, usando seu Discord. Informe o nome do time e os demais jogadores. Não existe cobrança nesta etapa.</p>
      <form method="post" action="/inscricao/confirmar">${csrf(session)}
        <input type="hidden" name="tournament_id" value="${event.id}">
        <div class="create-grid">
          <div class="full"><label>Nome da equipe</label>
            <input name="team_name" required minlength="2" maxlength="48" placeholder="Ex.: VOID ELITE">
          </div>
          <div><label>Capitão autenticado</label><input readonly value="${h(captain)}">
            <small class="muted">Seu Discord: @${h(u.username)} · não pode ser alterado pelo formulário</small></div>
          <div><label>Guilda (opcional)</label><select name="guild_id">
            <option value="">Equipe independente</option>
            ${joined.map(g=>`<option value="${g.id}">[${h(g.tag)}] ${h(g.name)}</option>`).join("")}
          </select></div>
          <div class="full"><label>Outros jogadores — até ${Math.max(0,event.players_per_team-1)} (um nome por linha)</label>
            <textarea name="teammates" rows="5" maxlength="1500" placeholder="${event.players_per_team===1?"Formato solo: deixe vazio":"Jogador 2\nJogador 3\nJogador 4"}" ${event.players_per_team===1?"disabled":""}></textarea>
            <small class="muted">A escalação começa com o seu nome; outros jogadores podem associar suas contas Discord depois, mediante sua aprovação.</small>
          </div>
        </div>
        <button class="btn" type="submit">Confirmar inscrição gratuita</button>
      </form>
    </section>`;
  } else {
    content+=`<section class="panel spaced"><h2>Inscrição indisponível</h2>
      <p>${h(readiness.reason)}</p><a href="/torneio/${event.id}" class="btn btn-outline">Voltar ao campeonato</a></section>`;
  }
  return pages.layout("Inscrição • "+event.title,content);
}
module.exports={login,recovery,myAccount,publicProfile,guildDirectory,guildPage,freeRegistrationPage};
