"use strict";
/*
 * Página de INSCRIÇÃO pelo site (/inscricao/:id) no visual novo (preto e luz),
 * em linha com a página de campeonato. Antes vivia em web/community.js
 * (freeRegistrationPage) no shell antigo (pages.layout); aqui usa page() +
 * componentes de index.js. SÓ muda a aparência: a lógica (estados, cobrança
 * desligada, CSRF) é a mesma de antes.
 *   - Campeonato gratuito aberto: formulário de inscrição (sem cobrança).
 *   - Já inscrito: cartão da vaga registrada (+ cancelar, quando permitido).
 *   - Indisponível (inclui inscrição paga ainda não liberada): aviso + voltar.
 */
const c=require("./index");
const {findGame}=require("../../src/games");
const store=require("../../src/store");
const community=require("../../src/community");
const siteRegistration=require("../../src/site-registration");
const {html:h,money}=require("../../src/security");
const {assetUrl}=require("../../src/static-assets");

const csrf=s=>`<input type="hidden" name="csrf" value="${h(s.csrf)}">`;
const REG_STATES={confirmed:"Confirmada",pending:"Pagamento pendente",expired:"Expirada",review:"Em análise",refunded:"Estornada",cancelled:"Cancelada"};

function registrationPage(event,session){
  const u=community.account(session.userId);
  const active=store.activeRegistration(event.id,session.userId);
  const readiness=siteRegistration.availableForFreeRegistration(event);
  const count=store.counts(event.id);
  const available=Math.max(0,event.capacity-count.confirmed-count.pending);
  const joined=community.guildsFor(session.userId).filter(g=>g.game_id===event.game_id);
  const captain=siteRegistration.captainName(u);
  const game=findGame(event.game_id,{includeLegacy:true});
  const free=Number(event.fee_cents)===0;

  let panel;
  if(active){
    const roster=store.all("SELECT game_name,role FROM players WHERE registration_id=? ORDER BY id",active.id);
    const canCancel=free&&active.status==="confirmed"&&event.status==="open"&&
      Date.parse(event.starts_at)>Date.now()&&
      !store.row("SELECT 1 FROM matches WHERE registration_id=? LIMIT 1",active.id)&&
      !store.row("SELECT 1 FROM official_rounds WHERE tournament_id=? LIMIT 1",event.id);
    panel=c.glassCard(`<div class="bh-stack" data-reveal>
      <span class="bh-label">Vaga registrada</span>
      <h2>${h(active.team_name)}</h2>
      <p class="bh-muted">Inscrição #${active.id} · ${h(REG_STATES[active.status]||active.status)}</p>
      <div class="bh-row">${roster.map(p=>`<span class="bh-tag">${p.role==="capitão"?"★ ":""}${h(p.game_name)}</span>`).join("")}</div>
      <div class="bh-row">${c.button({label:"Meu histórico e inscrições",variant:"ghost",href:"/minha-conta"})}
        ${c.button({label:"Ver campeonato",variant:"gold",href:"/torneio/"+event.id})}</div>
      ${canCancel?`<form class="bh-stack" method="post" action="/inscricao/cancelar">${csrf(session)}
        <input type="hidden" name="registration_id" value="${active.id}">
        <p class="bh-muted">Você poderá cancelar enquanto as inscrições estiverem abertas e não houver resultados.</p>
        ${c.button({label:"Cancelar minha inscrição gratuita",variant:"danger",type:"submit"})}</form>`:""}
    </div>`,{tone:"solid"});
  } else if(readiness.allowed){
    const solo=Number(event.players_per_team)===1;
    panel=c.glassCard(`<form class="bh-stack" method="post" action="/inscricao/confirmar" data-reveal>${csrf(session)}
      <input type="hidden" name="tournament_id" value="${event.id}">
      <h2>Inscrever minha equipe</h2>
      <p class="bh-muted">Você será registrado como capitão, usando seu Discord. Informe o nome do time e os demais jogadores. Não existe cobrança nesta etapa.</p>
      <div class="bh-field"><label for="reg-team">Nome da equipe</label>
        <input class="bh-input" id="reg-team" name="team_name" required minlength="2" maxlength="48" placeholder="Ex.: VOID ELITE"></div>
      <div class="bh-row">
        <div class="bh-field"><label for="reg-captain">Capitão autenticado</label>
          <input class="bh-input" id="reg-captain" readonly value="${h(captain)}">
          <small class="bh-muted">Seu Discord: @${h(u.username)} · não pode ser alterado pelo formulário</small></div>
        <div class="bh-field"><label for="reg-guild">Guilda (opcional)</label>
          <select class="bh-input" id="reg-guild" name="guild_id">
            <option value="">Equipe independente</option>
            ${joined.map(g=>`<option value="${g.id}">[${h(g.tag)}] ${h(g.name)}</option>`).join("")}
          </select></div>
      </div>
      <div class="bh-field"><label for="reg-mates">Outros jogadores — até ${Math.max(0,event.players_per_team-1)} (um nome por linha)</label>
        <textarea class="bh-input" id="reg-mates" name="teammates" rows="5" maxlength="1500" placeholder="${solo?"Formato solo: deixe vazio":"Jogador 2&#10;Jogador 3&#10;Jogador 4"}"${solo?" disabled":""}></textarea>
        <small class="bh-muted">A escalação começa com o seu nome; outros jogadores podem associar suas contas Discord depois, mediante sua aprovação.</small></div>
      ${c.button({label:"Confirmar inscrição gratuita",variant:"gold",size:"lg",type:"submit"})}
    </form>`,{tone:"solid"});
  } else {
    panel=`<div data-reveal>${c.emptyState({title:"Inscrição indisponível",text:readiness.reason,
      action:c.button({label:"Voltar ao campeonato",variant:"gold",href:"/torneio/"+event.id})})}</div>`;
  }

  const body=`<section class="bh-section bh-profile-hero"><div class="bh-wrap">
    <nav class="bh-breadcrumb"><a href="/">BLACK HOLE</a> <span aria-hidden="true">/</span> <a href="/torneio/${event.id}">${h(event.title)}</a> <span aria-hidden="true">/</span> Inscrição</nav>
    <div class="bh-tn-hero">
      <div class="bh-tn-glass"><div class="bh-stack" data-reveal>${c.status(event.status)}
        <h1 class="bh-tn-title">Inscrição</h1>
        <p class="bh-lead">${h(event.title)}</p>
        <p class="bh-muted">Identidade validada pelo Discord. Sua equipe entra direto na lista de confirmados quando o campeonato é gratuito.</p>
      </div></div>
      <div class="bh-tn-art" aria-hidden="true"><img src="${assetUrl("media/blackhole-campeonato.gif")}" alt="" width="420" height="420" loading="eager" decoding="async"></div>
    </div>
    <div class="bh-stats" data-reveal-group>
      <div class="bh-stat"><b class="bh-num">${h(String(event.mode).toUpperCase())} · ${event.players_per_team}</b><span>formato</span></div>
      <div class="bh-stat"><b class="bh-num">${available}/${event.capacity}</b><span>vagas livres</span></div>
      <div class="bh-stat"><b class="bh-num">${free?"Grátis":h(money(event.fee_cents))}</b><span>inscrição</span></div>
    </div>
  </div></section>
  <section class="bh-section"><div class="bh-wrap">${panel}</div></section>`;

  return c.page({title:"Inscrição · "+event.title,description:`Inscrição no campeonato ${event.title} da BLACK HOLE.`,body});
}
module.exports={registrationPage};
