"use strict";
/*
 * Página de INSCRIÇÃO pelo site (/inscricao/:id) — tema VOID (roxo e preto),
 * no mesmo desenho da página do campeonato (score.css).
 *   - Líder de guilda do jogo: escolhe na lista os membros da guilda que vão jogar.
 *   - Quem não lidera guilda: informa o nome do time e os jogadores à mão.
 *   - Já inscrito: cartão da vaga registrada (+ cancelar, quando permitido).
 *   - Indisponível (inclui inscrição paga ainda não liberada): aviso + voltar.
 * A lógica (estados, cobrança desligada, CSRF) fica em src/site-registration.js.
 */
const c=require("./index");
const {findGame}=require("../../src/games");
const store=require("../../src/store");
const community=require("../../src/community");
const siteRegistration=require("../../src/site-registration");
const {html:h,money}=require("../../src/security");

const csrf=s=>`<input type="hidden" name="csrf" value="${h(s.csrf)}">`;
const REG_STATES={confirmed:"Confirmada",pending:"Pagamento pendente",expired:"Expirada",review:"Em análise",refunded:"Estornada",cancelled:"Cancelada"};

function registrationPage(event,session){
  const u=community.account(session.userId);
  const active=store.activeRegistration(event.id,session.userId);
  const readiness=siteRegistration.availableForFreeRegistration(event);
  const count=store.counts(event.id);
  const available=Math.max(0,event.capacity-count.confirmed-count.pending);
  const joined=community.guildsFor(session.userId).filter(g=>g.game_id===event.game_id);
  const owned=joined.find(g=>g.owner_discord_id===session.userId)||null;
  const captain=siteRegistration.captainName(u);
  const game=findGame(event.game_id,{includeLegacy:true});
  const free=Number(event.fee_cents)===0;
  const size=Number(event.players_per_team);
  const extra=Math.max(0,size-1);

  let panel;
  if(active){
    const roster=store.all("SELECT game_name,role FROM players WHERE registration_id=? ORDER BY id",active.id);
    const canCancel=free&&active.status==="confirmed"&&event.status==="open"&&
      Date.parse(event.starts_at)>Date.now()&&
      !store.row("SELECT 1 FROM matches WHERE registration_id=? LIMIT 1",active.id)&&
      !store.row("SELECT 1 FROM official_rounds WHERE tournament_id=? LIMIT 1",event.id);
    panel=`<div class="bh-rg-panel">
      <span class="bh-sc-eyebrow">Vaga registrada</span>
      <h2>${h(active.team_name)}</h2>
      <p class="bh-rg-muted">Inscrição #${active.id} · ${h(REG_STATES[active.status]||active.status)}</p>
      <ul class="bh-rg-roster">${roster.map(p=>`<li${p.role==="capitão"?' data-captain="1"':""}>${h(p.game_name)}</li>`).join("")}</ul>
      <div class="bh-rg-actions">${c.button({label:"Ver campeonato",href:"/torneio/"+event.id})}${c.button({label:"Meu histórico e inscrições",variant:"ghost",href:"/minha-conta"})}</div>
      ${canCancel?`<form class="bh-rg-cancel" method="post" action="/inscricao/cancelar">${csrf(session)}
        <input type="hidden" name="registration_id" value="${active.id}">
        <p class="bh-rg-muted">Você pode cancelar enquanto as inscrições estiverem abertas e não houver resultados.</p>
        ${c.button({label:"Cancelar minha inscrição gratuita",variant:"danger",type:"submit"})}</form>`:""}
    </div>`;
  } else if(readiness.allowed&&owned){
    // Líder de guilda: escolhe os membros que vão jogar.
    const members=community.guildMembers(owned.id).filter(m=>m.discord_id!==session.userId);
    const cards=members.map(m=>`<label class="bh-rg-member"><input type="checkbox" name="members" value="${h(m.discord_id)}" data-reg-member>
        <img src="${h(community.avatarUrl({discord_id:m.discord_id,avatar_hash:m.avatar_hash}))}" alt="" width="44" height="44" loading="lazy" referrerpolicy="no-referrer">
        <span class="bh-rg-member-text"><b>${h(siteRegistration.memberName(m.discord_id,event.game_id))}</b><small>@${h(m.username)}${m.custom_role?" · "+h(m.custom_role):""}</small></span>
        <span class="bh-rg-check" aria-hidden="true"></span></label>`).join("");
    panel=`<form class="bh-rg-panel" method="post" action="/inscricao/confirmar" data-reg-form data-reg-max="${extra}">${csrf(session)}
      <input type="hidden" name="tournament_id" value="${event.id}"><input type="hidden" name="guild_id" value="${Number(owned.id)}">
      <div class="bh-rg-head"><div><span class="bh-sc-eyebrow">Escalação · [${h(owned.tag)}] ${h(owned.name)}</span><h2>Escolha quem vai jogar</h2>
        <p class="bh-rg-muted">Só você, líder, inscreve a guilda. Você entra como capitão. Selecione ${extra===1?"mais 1 membro":`até mais ${extra} membros`} da sua guilda.</p></div>
        <p class="bh-rg-counter" role="status" aria-live="polite"><b data-reg-count>1</b><span>de ${size} jogadores</span></p></div>
      <div class="bh-field"><label for="reg-team">Nome da equipe</label>
        <input class="bh-input" id="reg-team" name="team_name" required minlength="2" maxlength="48" value="${h(owned.name)}"></div>
      <div class="bh-rg-members">
        <div class="bh-rg-member is-captain"><img src="${h(community.avatarUrl(u))}" alt="" width="44" height="44" referrerpolicy="no-referrer">
          <span class="bh-rg-member-text"><b>${h(captain)}</b><small>@${h(u.username)} · você</small></span><span class="bh-rg-tag">Capitão</span></div>
        ${extra>0?cards:""}
      </div>
      ${extra>0&&!members.length?`<p class="bh-sc-notice">Sua guilda ainda não tem outros membros. Convide jogadores pela página da guilda ou informe os nomes abaixo.</p>`:""}
      ${extra>0?`<details class="bh-rg-outside"${members.length?"":" open"}><summary>Adicionar jogador de fora da guilda</summary>
        <div class="bh-field"><label for="reg-mates">Um nome por linha</label>
          <textarea class="bh-input" id="reg-mates" name="teammates" rows="3" maxlength="1500" placeholder="Jogador convidado" data-reg-outside></textarea>
          <p class="bh-hint">Conta no total de ${size} jogadores da equipe.</p></div></details>`:""}
      <p class="bh-rg-error" data-reg-error role="alert" hidden></p>
      <div class="bh-rg-actions">${c.button({label:free?"Confirmar inscrição gratuita":"Confirmar inscrição",size:"lg",type:"submit"})}${c.button({label:"Voltar",variant:"ghost",href:"/torneio/"+event.id})}</div>
      <p class="bh-hint">Não existe cobrança nesta etapa. A escalação pode ser ajustada pela organização depois.</p>
    </form>`;
  } else if(readiness.allowed){
    // Só o líder inscreve: membro comum e quem não tem guilda recebem a orientação.
    const memberOf=joined.find(g=>g.owner_discord_id!==session.userId)||null;
    panel=memberOf
      ?`<div class="bh-rg-panel"><span class="bh-sc-eyebrow">Inscrição pelo líder</span><h2>Só o líder inscreve a guilda</h2>
        <p class="bh-rg-muted">Você faz parte de [${h(memberOf.tag)}] ${h(memberOf.name)}. Quem inscreve a equipe e escolhe os jogadores é o líder, ${h(memberOf.owner_name||"da guilda")}. Quando a guilda estiver inscrita, o campeonato abre para você.</p>
        <div class="bh-rg-actions">${c.button({label:"Ver minha guilda",href:"/guilda/"+Number(memberOf.id)})}${c.button({label:"Voltar ao campeonato",variant:"ghost",href:"/torneio/"+event.id})}</div></div>`
      :`<div class="bh-rg-panel"><span class="bh-sc-eyebrow">Inscrição por guilda</span><h2>Você precisa de uma guilda de ${h(game?.name||"este jogo")}</h2>
        <p class="bh-rg-muted">As equipes entram no campeonato pela guilda, e quem inscreve é o líder. Crie a sua guilda para inscrever a equipe, ou entre em uma e peça ao líder para inscrever.</p>
        <div class="bh-rg-actions">${c.button({label:"Criar ou entrar em uma guilda",href:"/jogo/"+h(game?.id||"")+"#guildas"})}${c.button({label:"Voltar ao campeonato",variant:"ghost",href:"/torneio/"+event.id})}</div></div>`;
  } else {
    panel=`<div class="bh-rg-panel"><span class="bh-sc-eyebrow">Inscrição indisponível</span><h2>Não dá para se inscrever agora</h2>
      <p class="bh-rg-muted">${h(readiness.reason)}</p>
      <div class="bh-rg-actions">${c.button({label:"Voltar ao campeonato",href:"/torneio/"+event.id})}</div></div>`;
  }

  const body=`<div class="bh-sc bh-tn bh-rg">
  <section class="bh-sc-hero"><div class="bh-wrap">
    <nav class="bh-breadcrumb"><a href="/">BLACK HOLE</a> <span aria-hidden="true">/</span> <a href="/torneio/${event.id}">${h(event.title)}</a> <span aria-hidden="true">/</span> Inscrição</nav>
    <div class="bh-sc-head"><div><span class="bh-sc-eyebrow">Inscrição</span><h1>${h(event.title)}</h1>
      <p class="bh-sc-lead">${h(game?.name||"Jogo")} · identidade validada pelo Discord. ${free?"Equipe confirmada na hora: o campeonato é gratuito.":"A vaga confirma depois do pagamento."}</p></div>${c.status(event.status)}</div>
    <div class="bh-sc-stats bh-rg-stats">
      <div class="bh-sc-stat"><b class="bh-num">${h(String(event.mode).toUpperCase())} · ${size}</b><span>formato</span></div>
      <div class="bh-sc-stat"><b class="bh-num">${available}<small>/${event.capacity}</small></b><span>vagas livres</span></div>
      <div class="bh-sc-stat"><b class="bh-num">${free?"Grátis":h(money(event.fee_cents))}</b><span>inscrição</span></div>
    </div></div></section>
  <section class="bh-sc-section"><div class="bh-wrap">${panel}</div></section></div>`;

  return c.page({title:"Inscrição · "+event.title,description:`Inscrição no campeonato ${event.title} da BLACK HOLE.`,body,motion:false,styles:["score.css"],scripts:["ui/registration.js"]});
}
module.exports={registrationPage};
