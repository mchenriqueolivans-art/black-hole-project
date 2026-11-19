"use strict";
/*
 * Página pública de torneio — PROTÓTIPO (Plano Mestre, Fase 7).
 * /admin/preview/torneio/:id. Leitura: vagas, premiação, classificação e
 * equipes. Inscricao e resultados seguem o backend atual; rascunho nunca abre.
 */
const c=require("./index");
const {findGame}=require("../../src/games");
const store=require("../../src/store");
const {config}=require("../../src/config");
const {html:h,fmtDate,money}=require("../../src/security");
const {assetUrl}=require("../../src/static-assets");

function tournamentPage(id,{preview=false}={}){
  const t=store.tournament(Number(id));
  if(!t||t.status==="draft")return c.page({title:"Campeonato",body:`<section class="bh-section"><div class="bh-wrap">${
    c.emptyState({title:"Campeonato indisponível",text:"Este campeonato não está publicado.",action:c.button({label:"Ver jogos",variant:"gold",href:"/jogos"})})}</div></section>`});

  const game=findGame(t.game_id,{includeLegacy:true});
  const counts=store.counts(t.id);
  const taken=counts.confirmed+counts.pending;
  const standings=store.standings(t.id).map(r=>({team_name:r.team_name,rounds_played:r.rounds_played,wins:r.wins,kills:r.kills,deaths:r.deaths,points:r.points}));
  const teams=store.registrations(t.id,true);
  const official=store.officialState(t.id).published;
  const free=Number(t.fee_cents)===0;
  const upcomingOpen=t.status==="open"&&Date.parse(t.starts_at)>Date.now();
  const canEnroll=free&&upcomingOpen;
  const paidOpen=!free&&upcomingOpen;
  // Botão de pagar "inteligente": só vira CTA de pagamento quando o Mercado Pago
  // está ligado (config.paymentsEnabled). Desligado, mostra "em breve" com o valor
  // e NÃO manda a pessoa para a inscrição (que hoje recusa pago): sem beco sem saída.
  const paymentsOn=config.paymentsEnabled;
  const canPay=paidOpen&&paymentsOn;
  const paySoon=paidOpen&&!paymentsOn;

  const teamCards=teams.length?`<div class="bh-grid" data-reveal-group>${teams.map(r=>c.glassCard(
    `<div class="bh-stack"><div class="bh-row"><h4>${h(r.team_name)}</h4></div>
     <p class="bh-muted">Capitão: ${h(r.captain_name)}</p>
     <div class="bh-row">${r.players.map((p,i)=>`<span class="bh-tag">${i===0?"★ ":""}${h(p.game_name)}</span>`).join("")}</div></div>`,{tone:"solid"})).join("")}</div>`
    : c.emptyState({title:"Nenhuma equipe confirmada",text:"As equipes aparecem aqui conforme confirmam a inscrição."});

  // Contagem regressiva até starts_at (script local tournament-countdown.js). Sem data válida, não aparece.
  const startMs=Date.parse(t.starts_at);
  const started=Number.isFinite(startMs)&&startMs<=Date.now();
  const countdown=Number.isFinite(startMs)?`<div class="bh-cd" data-countdown="${h(new Date(startMs).toISOString())}" data-state="${started?"live":"upcoming"}">
      <span class="bh-label" data-countdown-label>${started?"Começou":"Começa em"}</span>
      <div class="bh-cd-units">${[["d","dias"],["h","horas"],["m","min"],["s","seg"]].map(([u,name])=>`<div class="bh-cd-unit"><b data-unit="${u}">--</b><span>${name}</span></div>`).join("")}</div>
      <p class="bh-cd-date">${h(fmtDate(t.starts_at))}</p>
    </div>`:"";

  const body=`${preview?'<div class="bh-preview-flag">Pré-visualização do campeonato — ainda não publicada</div>':""}
  <section class="bh-section bh-profile-hero"><div class="bh-wrap">
    <nav class="bh-breadcrumb"><a href="/">BLACK HOLE</a> <span aria-hidden="true">/</span> <a href="/jogo/${h(game?.id||"")}">${h(game?.name||"Jogo")}</a> <span aria-hidden="true">/</span> Campeonato</nav>
    <div class="bh-tn-hero"><div class="bh-tn-glass"><div class="bh-stack" data-reveal>${c.status(t.status)}<h1 class="bh-tn-title">${h(t.title)}</h1>
      <p class="bh-lead">${h(game?.name||"Jogo")} · ${h(fmtDate(t.starts_at))} · ${h(String(t.mode).toUpperCase())} · ${t.players_per_team} ${Number(t.players_per_team)===1?"jogador":"jogadores"}</p>
      ${countdown}
      ${canEnroll?`<div class="bh-row">${c.button({label:"Inscrever equipe grátis",variant:"gold",size:"lg",href:"/inscricao/"+t.id})}</div>`
        :canPay?`<div class="bh-pay"><div class="bh-row">${c.button({label:"Inscrever e pagar",variant:"gold",size:"lg",href:"/inscricao/"+t.id})}</div>
          <p class="bh-pay-note" role="note"><span class="bh-pay-mark" aria-hidden="true"></span><span>Vaga reservada por até 25 minutos. Pague ${h(money(t.fee_cents))} pelo Mercado Pago; a confirmação é automática.</span></p></div>`
        :paySoon?`<div class="bh-pay"><div class="bh-row">${c.button({label:"Inscrições pagas em breve",variant:"gold",size:"lg",disabled:true})}</div>
          <p class="bh-pay-note" role="note"><span class="bh-pay-mark" aria-hidden="true"></span><span>As inscrições pagas abrem quando o Mercado Pago for ativado. Valor: ${h(money(t.fee_cents))}. Nenhuma cobrança é feita agora.</span></p></div>`
        :free?"":`<p class="bh-muted">Inscrições pagas dependem da verificação financeira oficial.</p>`}</div></div><div class="bh-tn-art" aria-hidden="true"><img src="${assetUrl("media/blackhole-campeonato.gif")}" alt="" width="420" height="420" loading="eager" decoding="async"></div></div>
    <div class="bh-stats" data-reveal-group>
      <div class="bh-stat"><b class="bh-num">${taken}/${t.capacity}</b><span>vagas</span></div>
      <div class="bh-stat"><b class="bh-num">${counts.confirmed}</b><span>confirmadas</span></div>
      <div class="bh-stat"><b class="bh-num">${free?"Grátis":h(money(t.fee_cents))}</b><span>inscrição</span></div>
      <div class="bh-stat"><b class="bh-num">${t.rounds}</b><span>quedas</span></div>
    </div></div></section>
  <section class="bh-section"><div class="bh-wrap">
    <div class="bh-stack" data-reveal><span class="bh-label">Premiação</span><h2>O que está em jogo</h2></div>
    <div class="bh-grid" data-reveal-group>
      ${c.glassCard(`<span class="bh-label">1º lugar</span><h3>${h(t.prize_first)}</h3>`,{tone:"solid"})}
      ${c.glassCard(`<span class="bh-label">2º lugar</span><h3>${h(t.prize_second)}</h3>`,{tone:"solid"})}
      ${c.glassCard(`<span class="bh-label">MVP</span><h3>${h(t.prize_mvp)}</h3>`,{tone:"solid"})}</div>
  </div></section>
  <section class="bh-section"><div class="bh-wrap">
    <div class="bh-stack" data-reveal><span class="bh-label">${official?"Resultado oficial":"Parcial"}</span><h2>Classificação</h2>
      ${official?"":'<p class="bh-muted">Pódio provisório até a homologação oficial.</p>'}</div>
    <div data-reveal>${c.rankingTable(standings,{caption:t.title})}</div>
  </div></section>
  <section class="bh-section"><div class="bh-wrap">
    <div class="bh-stack" data-reveal><span class="bh-label">Equipes</span><h2>Quem está confirmado</h2></div>
    <div>${teamCards}</div></div></section>`;
  return c.page({title:t.title,description:`${t.title} — campeonato de ${game?.name||"esports"} na BLACK HOLE.`,body,modules:["tournament-countdown.js"]});
}
module.exports={tournamentPage};
