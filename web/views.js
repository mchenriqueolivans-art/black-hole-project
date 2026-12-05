"use strict";
const {html, fmtDate, money}=require("../src/security");
const {config}=require("../src/config");
const {assetUrl}=require("../src/static-assets");
const store=require("../src/store");
const games=require("../src/games");
const requestContext=require("../src/request-context");
const {homePage,gamePage}=require("./landing");
const scoreboard=require("./scoreboard");
const h=html;
const statusPT={draft:"Rascunho",open:"Inscrições abertas",closed:"Inscrições fechadas",cancelled:"Cancelado",
  pending:"Aguardando pagamento",confirmed:"Confirmado",expired:"Expirado",review:"Revisão financeira",refunded:"Estornado",cancelledReg:"Cancelado"};
const status=status=>statusPT[status]||status;
function badge(value) {return `<span class="badge ${h(value)}">${h(status(value))}</span>`;}
function gameSelect(selected="",{allowLegacy=false}={}){
  const opts=games.options(selected,{includeLegacy:allowLegacy&&selected==="legacy"});
  return '<select name="game" required>'+(!selected?'<option value="" disabled selected>Escolha o jogo</option>':"")+
    opts.map(g=>'<option value="'+h(g.id)+'" '+(g.selected?"selected":"")+'>'+h(g.name)+'</option>').join("")+'</select>';
}
// O menu acompanha quem está vendo a página. Visitante não vê "Sair" nem o
// painel, e não há botão "Entrar": o login acontece ao abrir uma área que exige conta.
function navItems(admin) {
  const viewer=requestContext.current();
  const common=[["Início","/"],["Campeonatos","/campeonatos"],["Guildas","/guildas"]];
  // Sem requisição em andamento (página renderizada direto): menu completo, como antes.
  if(!viewer) return [...common,["Meu perfil","/minha-conta"],[admin?"Painel":"Organização","/admin"],["Sair","/sair"]];
  if(!viewer.session) return [...common,["Minha conta","/minha-conta"]];
  return [...common,["Meu perfil","/minha-conta"],...(viewer.session.isAdmin?[["Painel","/admin"]]:[]),["Sair","/sair"]];
}
function nav(admin=false) {
  const links=navItems(admin).map(([label,url])=>`<a href="${url}">${label}</a>`).join("");
  return `<header class="topbar"><a class="brand" href="/"><span class="mark">◉</span><strong>${h(config.brand)}</strong><span class="subbrand">${h(config.subtitle)}</span></a>
    <nav class="desktop-nav">${links}</nav><details class="bh-mobile-nav"><summary aria-label="Abrir menu de navegação">☰ <span>Menu</span></summary><nav>${links}</nav></details></header>`;
}
function layout(title,body,admin=false,options={}) {return `<!doctype html><html lang="pt-BR"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#0c0e14"><meta name="description" content="Campeonatos, escalações e classificação">
<title>BLACK HOLE</title><link rel="icon" type="image/png" sizes="64x64" href="${assetUrl("images/icone-blackhole-64.png")}"><link rel="icon" type="image/png" sizes="192x192" href="${assetUrl("images/icone-blackhole-192.png")}"><link rel="apple-touch-icon" href="${assetUrl("images/icone-blackhole-192.png")}"><link rel="stylesheet" href="${assetUrl("style.css")}">${(options.home||options.game)?`<link rel="stylesheet" href="${assetUrl("landing.css")}">`:""}</head>
<body>${nav(admin)}<main class="container ${options.home?"bh-home-container":""}">${body}</main><footer>© ${new Date().getFullYear()} ${h(config.brand)} · Plataforma de campeonatos</footer>${options.home?`<script defer src="${assetUrl("home-motion.js")}"></script>`:""}</body></html>`;}
function eventCard(t) {
  const c=store.counts(t.id);
  const image=t.banner_url&&/^https:\/\//i.test(t.banner_url)?`<div class="card-image"><img src="${h(t.banner_url)}" alt="Banner do campeonato" loading="lazy"></div>`:`<div class="card-image default-image">◉</div>`;
  return `<a class="event" href="/torneio/${t.id}">${image}<div class="event-body"><div class="between">${badge(t.status)}<span class="muted">#${t.id}</span></div>
  <h3>${h(t.title)}</h3><p class="muted"><span class="game-name-badge">${h(games.findGame(t.game_id,{includeLegacy:true})?.name||"Jogo não definido")}</span> · ${h(fmtDate(t.starts_at))} · ${h(t.mode.toUpperCase())}</p>
  <div class="event-metrics"><span>💳 ${h(money(t.fee_cents))}</span><span>👥 ${c.confirmed}/${t.capacity} confirmados</span></div></div></a>`;
}
function home() {
  return layout("BLACK HOLE ESPORTS · Bem-vindo ao VOID",homePage(),false,{home:true});
}
function gameHub(gameId) {
  return layout("Campeonatos · "+(games.findGame(gameId,{includeLegacy:true})?.name||"Jogo"),gamePage(gameId),false,{game:true});
}
function podium(t) {
  const board=store.standings(t.id).slice(0,3);
  return `<div class="podium">${[0,1,2].map((i)=>{
    const item=board[i];return `<div class="podium-item"><div class="medal">${["🥇","🥈","🥉"][i]}</div><strong>${item?h(item.team_name):"—"}</strong><small>${item?item.points+" pts":"Aguardando"}</small></div>`;
  }).join("")}</div>`;
}
function eventDetails(t) {
  const c=store.counts(t.id),board=store.standings(t.id),registered=store.registrations(t.id,true),occupied=c.confirmed+c.pending;
  const bar=Math.min(100,100*occupied/t.capacity).toFixed(1);
  const pointsRows=board.map((r,i)=>`<tr><td><b>${i+1}º</b></td><td>${h(r.team_name)}</td><td>${r.rounds_played}</td><td>${r.kills}</td><td><strong class="accent">${r.points}</strong></td></tr>`).join("");
  const teams=registered.map(r=>`<div class="team"><div class="team-head"><b>${h(r.team_name)}</b><span class="muted">Inscrição #${r.id}</span></div>
    <span class="muted">Capitão: ${h(r.captain_name)}</span><div class="player-list">${r.players.map((p,i)=>`<span class="chip">${i===0?"★ ":""}${h(p.game_name)}</span>`).join("")}</div></div>`).join("");
  return layout(t.title,`<div class="breadcrumb"><a href="/">Campeonatos</a> / ${h(t.title)}</div>
  <div class="titlebar"><div><span class="eyebrow">CAMPEONATO #${t.id}</span><h1>${h(t.title)}</h1></div>${badge(t.status)}</div>
  <div class="stat-grid"><div class="stat"><span>INSCRIÇÃO</span><b>${h(money(t.fee_cents))}</b></div><div class="stat"><span>INÍCIO • BAHIA</span><b>${h(fmtDate(t.starts_at))}</b></div>
  <div class="stat"><span>FORMATO</span><b>${h(t.mode.toUpperCase())} · ${t.players_per_team} jogadores</b></div><div class="stat"><span>RODADAS</span><b>${t.rounds}</b></div></div>
  <div class="cols"><section class="panel"><div class="between"><h2>Vagas</h2><strong>${occupied}/${t.capacity}</strong></div>
    <progress value="${occupied}" max="${t.capacity}">${bar}%</progress><div class="muted">${c.confirmed} confirmadas · ${c.pending} aguardando pagamento</div>
    <hr><h3>Premiação</h3><div class="prize">🥇 <span>1º lugar</span> <strong>${h(t.prize_first)}</strong></div>
    <div class="prize">🥈 <span>2º lugar</span> <strong>${h(t.prize_second)}</strong></div>
    <div class="prize">👑 <span>MVP</span> <strong>${h(t.prize_mvp)}</strong></div>
    ${t.fee_cents===0?'<p class="info">Campeonato gratuito: inscreva sua equipe pelo site usando sua conta Discord. A vaga será confirmada automaticamente se houver disponibilidade.</p>':'<p class="info">Inscrições pagas ainda não estão disponíveis pelo site; a confirmação depende da verificação financeira oficial.</p>'}</section>
    <section class="panel"><h2>Top 3</h2>${podium(t)}<p class="muted">Pontuação por colocação + abates; a tabela será atualizada conforme a organização lança resultados.</p></section></div>
  <div class="score-preview-link">${t.fee_cents===0&&t.status==="open"&&Date.parse(t.starts_at)>Date.now()?`<a class="btn" href="/inscricao/${t.id}">✦ Inscrever equipe grátis pelo site</a>`:""}<a class="btn" href="/torneio/${t.id}/pontuacao">🏆 Abrir painel completo de pontos, kills, mortes e quedas</a>
  ${store.officialState(t.id).published?`<a class="btn" href="/torneio/${t.id}/resultado-final">✦ Ver campeões oficiais · BLACK HOLE</a>`:'<span class="muted">Pódio provisório até a homologação.</span>'}</div>
  <section class="panel spaced"><div class="between"><h2>Classificação geral</h2><span class="muted">${board.length} equipes</span></div><div class="table-scroll"><table><thead><tr><th>#</th><th>Equipe</th><th>Quedas</th><th>Abates</th><th>Pontos</th></tr></thead><tbody>${pointsRows||'<tr><td colspan="5">Nenhum resultado ainda.</td></tr>'}</tbody></table></div></section>
  <section class="spaced"><div class="section-heading"><h2>Equipes e jogadores confirmados</h2><span class="muted">${registered.length} equipes</span></div><div class="teams-grid">${teams||'<div class="empty">Nenhuma escalação confirmada.</div>'}</div></section>`);
}
function csrfInput(session) {return `<input type="hidden" name="csrf" value="${h(session.csrf)}">`;}
function createForm(session) {
  return `<section class="panel form-panel"><h2>Novo campeonato</h2><p class="muted">Crie o evento por aqui e publique o anúncio com <code>/campeonato publicar</code> no canal do Discord.</p>
  <form method="post" action="/admin/criar">${csrfInput(session)}<div class="create-grid">
    <div class="full"><label>Nome do campeonato</label><input name="title" required minlength="2" maxlength="80" placeholder="Ex.: Torneio de Domingo"></div>
    <div><label>Jogo</label>${gameSelect()}</div>
    <div><label>Início (Bahia)</label><input name="starts_at" required placeholder="10/12/2027 16:30"></div>
    <div><label>Modo</label><select name="mode"><option value="solo">Solo</option><option value="duo">Dupla</option><option value="squad" selected>Equipe</option></select></div>
    <div><label>Jogadores por equipe</label><input name="team_size" type="number" min="1" max="10" value="4" required></div>
    <div><label>Vagas/equipes</label><input name="capacity" type="number" min="2" max="512" value="16" required></div>
    <div><label>Inscrição (R$)</label><input name="fee" type="number" min="0" max="100000" step="0.01" value="0" required><small class="muted">R$ 0,00: inscrições gratuitas. Valor maior que zero: rascunho pago, sem cobranças; abertura indisponível até homologação do Mercado Pago.</small></div>
    <div><label>Quedas</label><input name="rounds" type="number" min="1" max="50" value="3" required></div>
    <div><label>Regras sobre veículos (opcional)</label><input name="vehicle" value="Não se aplica" placeholder="Ex.: Livre"></div>
    <div><label>Prêmio primeiro lugar</label><input name="first" value="R$ 40,00"></div>
    <div><label>Prêmio segundo lugar</label><input name="second" value="A definir"></div>
    <div><label>Prêmio MVP</label><input name="mvp" value="A definir"></div>
    <div class="full"><label>Banner HTTPS (opcional)</label><input name="banner" placeholder="https://..."></div>
  </div><button class="btn" type="submit">+ Criar campeonato</button></form></section>`;
}
function admin(session) {
  const events=store.tournaments();
  const totalConfirmed=events.reduce((n,t)=>n+store.counts(t.id).confirmed,0);
  const revenue=events.reduce((n,t)=>n+store.sales(t.id).revenue,0);
  const review=events.reduce((n,t)=>n+store.counts(t.id).review,0);
  const rows=events.map(t=>{
    const c=store.counts(t.id),s=store.sales(t.id);
    return `<tr><td><a href="/torneio/${t.id}">#${t.id} ${h(t.title)}</a><div class="tiny muted">${h(games.findGame(t.game_id,{includeLegacy:true})?.name||"Jogo não definido")} · ${h(fmtDate(t.starts_at))}</div></td>
      <td>${badge(t.status)}</td><td>${c.confirmed}/${t.capacity}</td><td>${c.pending}</td><td>${c.review}</td><td>${h(money(s.revenue))}</td>
      <td><a class="mini" href="/admin/torneio/${t.id}">Gerenciar</a> <a class="mini" href="/admin/export/${t.id}">CSV</a></td></tr>`;
  }).join("");
  return layout("Painel de gestão",`<div class="titlebar"><div><span class="eyebrow">ADMINISTRADOR VERIFICADO PELO DISCORD</span><h1>Central de operações</h1><p class="muted">Olá, ${h(session.username)}. Eventos, finanças e operações em um só lugar.</p></div><div class="user-avatar">${h((session.username||"A").slice(0,1).toUpperCase())}</div></div>
    <div class="stat-grid"><div class="stat"><span>CAMPEONATOS</span><b>${events.length}</b></div><div class="stat"><span>INSCRIÇÕES CONFIRMADAS</span><b>${totalConfirmed}</b></div>
    <div class="stat"><span>RECEITA BRUTA REGISTRADA</span><b>${h(money(revenue))}</b></div><div class="stat"><span>PAGAMENTOS EM REVISÃO</span><b>${review}</b></div></div>
    ${createForm(session)}<section class="panel spaced"><div class="between"><h2>Eventos gerenciados</h2><span class="muted">Receita bruta, sem descontos de taxas</span></div>
    <div class="table-scroll"><table><thead><tr><th>Evento</th><th>Status</th><th>Vagas</th><th>Pendentes</th><th>Revisão</th><th>Bruto</th><th>Ações</th></tr></thead>
    <tbody>${rows||'<tr><td colspan="7">Sem campeonatos.</td></tr>'}</tbody></table></div></section>
    <section class="panel"><h3>Comandos de criação</h3><p>Para criar campeonatos com formulário completo de premiação, use <code>/campeonato criar</code> no Discord, seguido de <code>/campeonato publicar</code>. A área de gestão permite fechar/reabrir, registrar resultados e exportar equipes.</p></section>`,true);
}
function manageEvent(t,session) {
  const regs=store.registrations(t.id),ranking=store.standings(t.id),finance=store.financialSummary(t.id),financialEvents=store.financialEvents(t.id);
  const lines=regs.map(r=>`<tr><td>#${r.id}</td><td><b>${h(r.team_name)}</b><div class="tiny muted">${r.players.map(p=>h(p.game_name)).join(", ")}</div></td>
    <td>${h(r.captain_name)}</td><td>${badge(r.status)}</td><td>${h(r.payment_id||"—")}</td><td>${r.status==="pending"?`<form method="post" action="/admin/cancelar-inscricao">${csrfInput(session)}<input type="hidden" name="id" value="${r.id}"><button class="btn small warn" type="submit">Liberar reserva</button></form>`:"—"}</td></tr>`).join("");
  const points=ranking.map((r,i)=>`<option value="${r.registration_id}">#${r.registration_id} ${h(r.team_name)} (${r.points} pts)</option>`).join("");
  const financialRows=financialEvents.map(event=>`<tr><td>${h(event.payment_id)}</td><td>${h(event.resource_type)}</td><td>${badge(event.status)}</td>
    <td>${h(money(event.gross_cents||0))}</td><td>${h(money(event.fee_cents||0))}</td><td>${h(money(event.status==="approved"?(event.net_cents??event.gross_cents-event.fee_cents):0))}</td>
    <td>${h(event.reconciliation_status)}</td><td>${h(event.last_seen_at)}</td></tr>`).join("");
  return layout(`Gestão ${t.title}`,`<div class="score-preview-link"><a class="btn" href="/admin/torneio/${t.id}/pontuacao">🎯 Gerenciar placar avançado · quedas, kills e mortes</a><a class="btn btn-outline" href="/admin/torneio/${t.id}/resultado-final">✦ Prévia do pódio BLACK HOLE</a></div><div class="breadcrumb"><a href="/admin">Painel</a> / ${h(t.title)}</div><div class="titlebar"><div><span class="eyebrow">EVENTO #${t.id}</span><h1>${h(t.title)}</h1></div>${badge(t.status)}</div>
    <div class="cols"><section class="panel"><h2>Controle de inscrições</h2><p class="muted">Ações ficam registradas na trilha de auditoria.</p>
    ${t.fee_cents>0&&t.status!=="open"?'<p class="info">Campeonato pago: o rascunho pode ser preparado, mas não publicado até o Mercado Pago ser homologado e ativado.</p>':""}<form method="post" action="/admin/status">${csrfInput(session)}<input type="hidden" name="id" value="${t.id}"><label>Novo status</label><select name="status">
      <option value="open">Abrir inscrições</option><option value="closed">Fechar inscrições</option></select><button class="btn" type="submit">Salvar status</button></form>
    <p><a href="/admin/export/${t.id}">⬇️ Exportar inscritos (CSV)</a></p>
    <p class="info">Reembolsos, estornos e pagamentos duplicados devem ser tratados no Mercado Pago; o painel não movimenta dinheiro nem concede vagas manualmente.</p></section>
    <section class="panel"><h2>Registrar resultado</h2><p class="muted">Uma classificação por equipe e rodada. Reenviar o mesmo resultado substitui o anterior e registra auditoria.</p>
    <form method="post" action="/admin/resultado">${csrfInput(session)}<input type="hidden" name="id" value="${t.id}"><label>Equipe confirmada</label>
      <select name="registration_id" required>${points}</select><div class="form-grid"><div><label>Rodada (1–${t.rounds})</label><input name="round" type="number" min="1" max="${t.rounds}" value="1" required></div>
      <div><label>Colocação</label><input name="placement" type="number" min="1" max="${t.capacity}" value="1" required></div><div><label>Abates</label><input name="kills" type="number" min="0" max="999" value="0" required></div></div>
      <button class="btn" type="submit" ${ranking.length?"":"disabled"}>Registrar pontuação</button></form></section></div>
    <section class="panel spaced"><h2>Editar configuração</h2><p class="muted">Após receber inscrições, não é possível alterar preço, formato ou quantidade de vagas.</p>
      <form method="post" action="/admin/editar">${csrfInput(session)}<input type="hidden" name="id" value="${t.id}"><div class="create-grid">
      <div class="full"><label>Nome do campeonato</label><input name="title" required value="${h(t.title)}"></div>
      <div><label>Jogo do campeonato</label>${gameSelect(t.game_id||"legacy",{allowLegacy:true})}</div>
      <div><label>Data e horário (Bahia)</label><input name="starts_at" required value="${h(fmtDate(t.starts_at).replace(',', ''))}"></div>
      <div><label>Modo</label><select name="mode">${["solo","duo","squad"].map(m=>`<option value="${m}" ${t.mode===m?"selected":""}>${m}</option>`).join("")}</select></div>
      <div><label>Jogadores por equipe</label><input name="team_size" type="number" min="1" max="10" required value="${t.players_per_team}"></div>
      <div><label>Vagas</label><input name="capacity" type="number" min="2" max="512" required value="${t.capacity}"></div>
      <div><label>Inscrição (R$)</label><input name="fee" type="number" min="0" step="0.01" required value="${(t.fee_cents/100).toFixed(2)}"><small class="muted">Eventos pagos não podem abrir inscrições enquanto o Mercado Pago estiver desativado.</small></div>
      <div><label>Quedas</label><input name="rounds" type="number" min="1" max="50" required value="${t.rounds}"></div>
      <div><label>Regras sobre veículos (opcional)</label><input name="vehicle" value="${h(t.vehicle)}"></div>
      <div><label>Prêmio 1º</label><input name="first" value="${h(t.prize_first)}"></div>
      <div><label>Prêmio 2º</label><input name="second" value="${h(t.prize_second)}"></div>
      <div><label>Prêmio MVP</label><input name="mvp" value="${h(t.prize_mvp)}"></div>
      <div class="full"><label>Banner HTTPS</label><input name="banner" value="${h(t.banner_url||"")}"></div>
      </div><button class="btn" type="submit">Salvar alterações</button></form></section>
    <section class="panel spaced"><h2>Editar jogadores de uma equipe</h2><p class="muted">Substituições são registradas em auditoria.</p>
      <form method="post" action="/admin/escalacao">${csrfInput(session)}<input type="hidden" name="id" value="${t.id}">
      <label>ID da inscrição</label><input name="registration_id" type="number" min="1" required placeholder="Ex.: 23">
      <label>Jogadores (um por linha)</label><textarea name="players" required placeholder="Capitão\nJogador 2\nJogador 3"></textarea>
      <button class="btn" type="submit">Atualizar escalação</button></form></section>
    <section class="panel spaced"><div class="between"><div><span class="eyebrow">ACESSO RESTRITO</span><h2>Área financeira</h2></div><a class="mini" href="/admin/export-financeiro/${t.id}">Exportar financeiro (CSV)</a></div>
      <div class="stat-grid"><div class="stat"><span>INSCRIÇÕES</span><b>${finance.registrations}</b></div><div class="stat"><span>CONFIRMADAS</span><b>${finance.confirmed}</b></div>
      <div class="stat"><span>PENDENTES / REVISÃO</span><b>${finance.pending} / ${finance.review}</b></div><div class="stat"><span>RECEITA BRUTA</span><b>${h(money(finance.grossCents))}</b></div>
      <div class="stat"><span>ESTORNOS</span><b>${h(money(finance.refundCents))}</b></div><div class="stat"><span>TAXAS IDENTIFICADAS</span><b>${h(money(finance.feeCents))}</b></div>
      <div class="stat"><span>LÍQUIDO CONCILIADO</span><b>${h(money(finance.netCents))}</b></div></div>
      <p class="info">Valores refletem recursos consultados na API. Reembolsos e contestações continuam sujeitos a revisão humana no Mercado Pago.</p>
      <div class="table-scroll"><table><thead><tr><th>Pagamento</th><th>Recurso</th><th>Status</th><th>Bruto</th><th>Taxas</th><th>Líquido</th><th>Conciliação</th><th>Atualizado</th></tr></thead>
      <tbody>${financialRows||'<tr><td colspan="8">Nenhuma transação registrada.</td></tr>'}</tbody></table></div></section>
    <section class="panel spaced"><div class="between"><h2>Inscrições e escalações</h2><span class="muted">${regs.length} registros totais</span></div><div class="table-scroll"><table>
    <thead><tr><th>ID</th><th>Time / jogadores</th><th>Capitão</th><th>Status</th><th>Pagamento</th><th>Ação</th></tr></thead><tbody>${lines||'<tr><td colspan="6">Sem inscrições.</td></tr>'}</tbody></table></div></section>`,true);
}
function message(title,msg) {return layout(title,`<section class="panel centered"><h1>${h(title)}</h1><p>${h(msg)}</p><p><a href="/">Voltar para campeonatos</a></p></section>`);}
function withScoreScript(document) {return document.replace('</body>',`<script src="${assetUrl("scoreboard-client.js")}" defer></script></body>`);}
function scorePublic(t) {return withScoreScript(layout(`Pontuação • ${t.title}`,scoreboard.publicContent(t)));}
function scoreAdmin(t,session,round) {return withScoreScript(layout(`Controle de quedas • ${t.title}`,scoreboard.adminContent(t,session,round),true));}
module.exports={home,gameHub,eventDetails,admin,manageEvent,message,layout,scorePublic,scoreAdmin};
