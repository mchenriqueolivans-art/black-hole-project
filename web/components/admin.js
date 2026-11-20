"use strict";
/*
 * Painel administrativo — visual novo (Plano Mestre, Fase 8).
 * Reaproveita TODOS os endpoints e regras atuais (store/community); muda só a
 * camada visual. O painel NÃO movimenta dinheiro nem concede vagas: pagamento
 * depende dos eventos autênticos do Mercado Pago. Ações críticas vão para a
 * trilha de auditoria (no backend, store.audit).
 */
const c=require("./index");
const {GAMES,findGame}=require("../../src/games");
const store=require("../../src/store");
const {html:h,money,fmtDate}=require("../../src/security");

const csrf=s=>`<input type="hidden" name="csrf" value="${h(s.csrf)}">`;
const opt=(v,l,sel)=>`<option value="${h(v)}"${sel===v?" selected":""}>${h(l)}</option>`;
const field=(label,input,hint)=>`<div class="bh-field"><label>${h(label)}</label>${input}${hint?`<p class="bh-hint">${h(hint)}</p>`:""}</div>`;
const gameSelect=(selected="",{allowLegacy=false}={})=>`<select class="bh-input" name="game" required>${!selected?'<option value="" disabled selected>Escolha o jogo</option>':""}${(allowLegacy&&selected==="legacy"?[{id:"legacy",name:"Jogo não definido"}]:[]).concat(GAMES).map(g=>opt(g.id,g.name,selected)).join("")}</select>`;

function createForm(session){
  return c.glassCard(`<div class="bh-stack"><h3>Novo campeonato</h3>
    <p class="bh-muted">Crie o evento aqui e publique o anúncio com <code>/campeonato publicar</code> no Discord.</p>
    <form class="bh-admin-form" method="post" action="/admin/criar">${csrf(session)}
      ${field("Nome do campeonato",'<input class="bh-input" name="title" required minlength="2" maxlength="80" placeholder="Ex.: VOID CUP · Abertura">')}
      ${field("Jogo",gameSelect())}
      ${field("Início (horário da Bahia)",'<input class="bh-input" name="starts_at" required placeholder="10/12/2027 16:30">')}
      ${field("Modo",`<select class="bh-input" name="mode">${opt("solo","Solo")}${opt("duo","Dupla")}<option value="squad" selected>Equipe</option></select>`)}
      ${field("Jogadores por equipe",'<input class="bh-input" name="team_size" type="number" min="1" max="10" value="4" required>')}
      ${field("Vagas",'<input class="bh-input" name="capacity" type="number" min="2" max="512" value="16" required>')}
      ${field("Inscrição (R$)",'<input class="bh-input" name="fee" type="number" min="0" max="100000" step="0.01" value="0" required>',"R$ 0,00: gratuito. Acima de zero: fica como rascunho pago, sem cobrança, até o Mercado Pago ser homologado.")}
      ${field("Quedas",'<input class="bh-input" name="rounds" type="number" min="1" max="50" value="3" required>')}
      ${field("Regras de veículos (opcional)",'<input class="bh-input" name="vehicle" value="Não se aplica">')}
      ${field("Prêmio 1º",'<input class="bh-input" name="first" value="A definir">')}
      ${field("Prêmio 2º",'<input class="bh-input" name="second" value="A definir">')}
      ${field("Prêmio MVP",'<input class="bh-input" name="mvp" value="A definir">')}
      ${field("Banner HTTPS (opcional)",'<input class="bh-input" name="banner" placeholder="https://...">')}
      ${c.button({label:"Criar campeonato",variant:"gold",type:"submit"})}</form></div>`,{tone:"solid"});
}

function adminDashboard(session){
  const events=store.tournaments();
  const confirmed=events.reduce((n,t)=>n+store.counts(t.id).confirmed,0);
  const revenue=events.reduce((n,t)=>n+store.sales(t.id).revenue,0);
  const review=events.reduce((n,t)=>n+store.counts(t.id).review,0);
  const rows=events.map(t=>{
    const ct=store.counts(t.id),s=store.sales(t.id);
    return `<tr><td><a href="/admin/torneio/${t.id}">#${t.id} ${h(t.title)}</a>
      <div class="bh-hint">${h(findGame(t.game_id,{includeLegacy:true})?.name||"Jogo não definido")} · ${h(fmtDate(t.starts_at))}</div></td>
      <td>${c.status(t.status==="draft"?"closed":t.status)}</td><td class="is-num">${ct.confirmed}/${t.capacity}</td>
      <td class="is-num">${ct.pending}</td><td class="is-num">${ct.review}</td><td class="is-num">${h(money(s.revenue))}</td>
      <td><a href="/admin/torneio/${t.id}">Gerir</a> · <a href="/admin/export/${t.id}">CSV</a></td></tr>`;
  }).join("");
  const table=events.length?`<div class="bh-table-scroll" tabindex="0" role="region" aria-label="Campeonatos">
    <table class="bh-table"><caption>Campeonatos gerenciados</caption>
    <thead><tr><th>Evento</th><th>Situação</th><th class="is-num">Vagas</th><th class="is-num">Pendentes</th><th class="is-num">Revisão</th><th class="is-num">Bruto</th><th>Ações</th></tr></thead>
    <tbody>${rows}</tbody></table></div>`
    : c.emptyState({title:"Sem campeonatos",text:"Crie o primeiro campeonato no formulário acima."});

  const body=`<section class="bh-section bh-profile-hero"><div class="bh-wrap">
    <div class="bh-stack" data-reveal><span class="bh-label">Organização · verificado pelo Discord</span>
      <h1>Central de operações</h1><p class="bh-muted">Olá, ${h(session.username||"organização")}. Campeonatos, inscrições e finanças em um só lugar.</p></div>
    <div class="bh-stats" data-reveal-group>
      <div class="bh-stat"><b class="bh-num">${events.length}</b><span>campeonatos</span></div>
      <div class="bh-stat"><b class="bh-num">${confirmed}</b><span>inscrições confirmadas</span></div>
      <div class="bh-stat"><b class="bh-num">${h(money(revenue))}</b><span>receita bruta registrada</span></div>
      <div class="bh-stat"><b class="bh-num">${review}</b><span>pagamentos em revisão</span></div>
    </div>
    <div class="bh-row" data-reveal>${c.button({label:"Gerir Otimizador",variant:"ghost",href:"/admin/loja"})}${c.button({label:"Perfis verificados",variant:"ghost",href:"/admin/verificados"})}</div></div></section>
  <section class="bh-section"><div class="bh-wrap">
    <div class="bh-stack" data-reveal><span class="bh-label">Criar</span><h2>Novo campeonato</h2></div>
    <div>${createForm(session)}</div></div></section>
  <section class="bh-section"><div class="bh-wrap">
    <div class="bh-stack" data-reveal><span class="bh-label">Operações</span><h2>Campeonatos</h2>
      <p class="bh-muted">Receita bruta, sem descontos de taxas. Pagamentos reais seguem desligados.</p></div>
    <div>${table}</div></div></section>`;
  return c.page({title:"Painel",body,motion:true});
}

function adminTournament(t,session){
  const regs=store.registrations(t.id);
  const ranking=store.standings(t.id);
  const financialEvents=store.financialEvents(t.id);
  const paidNotOpen=t.fee_cents>0&&t.status!=="open";

  const regRows=regs.map(r=>`<tr><td>#${r.id}</td><td><b>${h(r.team_name)}</b>
      <div class="bh-hint">${r.players.map(p=>h(p.game_name)).join(", ")}</div></td>
      <td>${h(r.captain_name)}</td><td>${c.status(r.status==="confirmed"?"open":"closed")} ${h(r.status)}</td><td>${h(r.payment_id||"—")}</td>
      <td>${r.status==="pending"?`<form method="post" action="/admin/cancelar-inscricao">${csrf(session)}<input type="hidden" name="id" value="${r.id}">${c.button({label:"Liberar reserva",variant:"ghost",type:"submit"})}</form>`:"—"}</td></tr>`).join("");
  const teamOptions=ranking.map(r=>`<option value="${r.registration_id}">#${r.registration_id} ${h(r.team_name)} (${r.points} pts)</option>`).join("");
  const finRows=financialEvents.map(e=>`<tr><td>${h(e.payment_id)}</td><td>${h(e.resource_type)}</td><td>${h(e.status)}</td>
      <td class="is-num">${h(money(e.gross_cents||0))}</td><td class="is-num">${h(money(e.fee_cents||0))}</td>
      <td>${h(e.reconciliation_status)}</td><td>${h(e.last_seen_at)}</td></tr>`).join("");

  const body=`<section class="bh-section bh-profile-hero"><div class="bh-wrap">
    <nav class="bh-breadcrumb"><a href="/admin">Painel</a> <span aria-hidden="true">/</span> ${h(t.title)}</nav>
    <div class="bh-stack" data-reveal>${c.status(t.status==="draft"?"closed":t.status)}<h1>${h(t.title)}</h1>
      <p class="bh-muted">Evento #${t.id} · ${h(findGame(t.game_id,{includeLegacy:true})?.name||"Jogo")} · ${h(fmtDate(t.starts_at))}</p>
      <div class="bh-row">${c.button({label:"Placar avançado (quedas/kills)",variant:"gold",href:"/admin/torneio/"+t.id+"/pontuacao"})}
        ${c.button({label:"Prévia do pódio",variant:"ghost",href:"/admin/torneio/"+t.id+"/resultado-final"})}
        ${c.button({label:"Exportar inscritos (CSV)",variant:"ghost",href:"/admin/export/"+t.id})}</div></div></div></section>

  <section class="bh-section"><div class="bh-wrap"><div class="bh-grid">
    ${c.glassCard(`<div class="bh-stack"><h3>Inscrições</h3>
      ${paidNotOpen?'<p class="bh-muted">Campeonato pago: só abre após o Mercado Pago ser homologado.</p>':""}
      <form class="bh-stack" method="post" action="/admin/status">${csrf(session)}<input type="hidden" name="id" value="${t.id}">
        ${field("Situação",`<select class="bh-input" name="status">${opt("open","Abrir inscrições")}${opt("closed","Fechar inscrições")}</select>`)}
        ${c.button({label:"Salvar situação",type:"submit"})}</form>
      <p class="bh-hint">Reembolsos e estornos são tratados no Mercado Pago; o painel não movimenta dinheiro.</p></div>`,{tone:"solid"})}
    ${c.glassCard(`<div class="bh-stack"><h3>Registrar resultado</h3>
      <p class="bh-muted">Reenviar o mesmo resultado substitui o anterior (com auditoria).</p>
      <form class="bh-stack" method="post" action="/admin/resultado">${csrf(session)}<input type="hidden" name="id" value="${t.id}">
        ${field("Equipe",`<select class="bh-input" name="registration_id" required>${teamOptions||'<option value="">Nenhuma equipe confirmada</option>'}</select>`)}
        <div class="bh-row">${field("Queda (1–"+t.rounds+")",'<input class="bh-input" name="round" type="number" min="1" max="'+t.rounds+'" value="1" required>')}
          ${field("Colocação",'<input class="bh-input" name="placement" type="number" min="1" max="'+t.capacity+'" value="1" required>')}
          ${field("Abates",'<input class="bh-input" name="kills" type="number" min="0" max="999" value="0" required>')}</div>
        ${c.button({label:"Registrar pontuação",variant:"gold",type:"submit",disabled:!ranking.length})}</form></div>`,{tone:"solid"})}
  </div></div></section>

  <section class="bh-section"><div class="bh-wrap">
    <div class="bh-stack" data-reveal><span class="bh-label">Inscritos</span><h2>Equipes</h2></div>
    <div class="bh-table-scroll" tabindex="0" role="region" aria-label="Inscritos"><table class="bh-table">
      <thead><tr><th>#</th><th>Equipe</th><th>Capitão</th><th>Situação</th><th>Pagamento</th><th>Ação</th></tr></thead>
      <tbody>${regRows||'<tr><td colspan="6">Nenhuma inscrição ainda.</td></tr>'}</tbody></table></div></div></section>

  <section class="bh-section"><div class="bh-wrap">
    <div class="bh-stack" data-reveal><span class="bh-label">Configuração</span><h2>Editar campeonato</h2>
      <p class="bh-muted">Após a primeira inscrição, não dá para mudar preço, formato ou vagas.</p></div>
    ${c.glassCard(`<form class="bh-admin-form" method="post" action="/admin/editar">${csrf(session)}<input type="hidden" name="id" value="${t.id}">
      ${field("Nome",'<input class="bh-input" name="title" required value="'+h(t.title)+'">')}
      ${field("Jogo",gameSelect(t.game_id||"legacy",{allowLegacy:true}))}
      ${field("Data e horário (Bahia)",'<input class="bh-input" name="starts_at" required value="'+h(fmtDate(t.starts_at).replace(",",""))+'">')}
      ${field("Modo",`<select class="bh-input" name="mode">${["solo","duo","squad"].map(m=>opt(m,m,t.mode)).join("")}</select>`)}
      ${field("Jogadores por equipe",'<input class="bh-input" name="team_size" type="number" min="1" max="10" required value="'+t.players_per_team+'">')}
      ${field("Vagas",'<input class="bh-input" name="capacity" type="number" min="2" max="512" required value="'+t.capacity+'">')}
      ${field("Inscrição (R$)",'<input class="bh-input" name="fee" type="number" min="0" step="0.01" required value="'+(t.fee_cents/100).toFixed(2)+'">',"Eventos pagos não abrem enquanto o Mercado Pago estiver desligado.")}
      ${field("Quedas",'<input class="bh-input" name="rounds" type="number" min="1" max="50" required value="'+t.rounds+'">')}
      ${field("Veículos",'<input class="bh-input" name="vehicle" value="'+h(t.vehicle)+'">')}
      ${field("Prêmio 1º",'<input class="bh-input" name="first" value="'+h(t.prize_first)+'">')}
      ${field("Prêmio 2º",'<input class="bh-input" name="second" value="'+h(t.prize_second)+'">')}
      ${field("Prêmio MVP",'<input class="bh-input" name="mvp" value="'+h(t.prize_mvp)+'">')}
      ${field("Banner HTTPS",'<input class="bh-input" name="banner" value="'+h(t.banner_url||"")+'">')}
      ${c.button({label:"Salvar alterações",variant:"gold",type:"submit"})}</form>`,{tone:"solid"})}
  </div></section>

  <section class="bh-section"><div class="bh-wrap">
    <div class="bh-stack" data-reveal><span class="bh-label">Elenco</span><h2>Editar jogadores de uma equipe</h2></div>
    ${c.glassCard(`<form class="bh-stack" method="post" action="/admin/escalacao">${csrf(session)}<input type="hidden" name="id" value="${t.id}">
      ${field("ID da inscrição",'<input class="bh-input" name="registration_id" type="number" min="1" required placeholder="Ex.: 23">')}
      ${field("Jogadores (um por linha)",'<textarea class="bh-input" name="players" rows="4" required placeholder="Capitão&#10;Jogador 2"></textarea>')}
      ${c.button({label:"Atualizar escalação",type:"submit"})}</form>`,{tone:"solid"})}
  </div></section>

  <section class="bh-section"><div class="bh-wrap">
    <div class="bh-stack" data-reveal><span class="bh-label">Acesso restrito · somente leitura</span><h2>Financeiro</h2>
      <p class="bh-muted">O painel não aprova pagamentos: a confirmação vem dos eventos autênticos do Mercado Pago.</p>
      <div class="bh-row">${c.button({label:"Exportar financeiro (CSV)",variant:"ghost",href:"/admin/export-financeiro/"+t.id})}</div></div>
    <div class="bh-table-scroll" tabindex="0" role="region" aria-label="Financeiro"><table class="bh-table">
      <thead><tr><th>Pagamento</th><th>Tipo</th><th>Status</th><th class="is-num">Bruto</th><th class="is-num">Taxa</th><th>Conciliação</th><th>Visto em</th></tr></thead>
      <tbody>${finRows||'<tr><td colspan="7">Nenhum evento financeiro.</td></tr>'}</tbody></table></div></div></section>`;
  return c.page({title:"Gestão · "+t.title,body,motion:true});
}
function adminShop(session){
  const licensing=require("../../src/licensing");
  const products=licensing.products();
  const codes=licensing.issuedCodes({limit:100});
  const catLabel={otimizador:"Otimizador",item:"Item de jogo",moeda:"Moeda gamer"};
  const prodRows=products.map(p=>`<tr><td>#${p.id} ${h(p.name)}<div class="bh-hint">${h(p.slug)}</div></td>
    <td>${h(catLabel[p.category]||p.category||"Otimizador")}</td>
    <td class="is-num">${h(money(p.price_cents))}</td><td>${p.active?"Ativo":"Inativo"}</td>
    <td><form method="post" action="/admin/produto/ativar">${csrf(session)}<input type="hidden" name="id" value="${p.id}">
      <input type="hidden" name="active" value="${p.active?"0":"1"}">${c.button({label:p.active?"Desativar":"Ativar",variant:"ghost",type:"submit"})}</form></td></tr>`).join("");
  const codeRows=codes.map(x=>`<tr><td>#${x.id}</td><td>${h(x.product_name)}</td><td>${h(x.buyer||x.discord_id)}</td>
    <td>${h({active:"ativo",used:"resgatado",revoked:"revogado"}[x.status]||x.status)}</td>
    <td>${h(x.redeemed_at||"—")}</td>
    <td>${x.status!=="revoked"?`<form method="post" action="/admin/codigo/revogar">${csrf(session)}<input type="hidden" name="id" value="${x.order_id}">${c.button({label:"Revogar",variant:"danger",type:"submit"})}</form>`:"—"}</td></tr>`).join("");

  const body=`<section class="bh-section bh-profile-hero"><div class="bh-wrap">
    <nav class="bh-breadcrumb"><a href="/admin">Painel</a> <span aria-hidden="true">/</span> Otimizador</nav>
    <div class="bh-stack" data-reveal><span class="bh-label">Loja</span><h1>Otimizador</h1>
      <p class="bh-muted">Códigos são gerados só na confirmação do pagamento. O painel não gera código manualmente.</p></div></div></section>
  <section class="bh-section"><div class="bh-wrap">
    <div class="bh-stack" data-reveal><span class="bh-label">Produtos</span><h2>Catálogo</h2></div>
    ${c.glassCard(`<form class="bh-admin-form" method="post" action="/admin/produto">${csrf(session)}
      ${field("Nome",'<input class="bh-input" name="name" required minlength="2" maxlength="80" placeholder="Otimizador PRO">')}
      ${field("Slug (a–z, 0–9, hífen)",'<input class="bh-input" name="slug" required placeholder="otimizador-pro">')}
      ${field("Categoria",`<select class="bh-input" name="category">${opt("otimizador","Otimizador")}${opt("item","Item de jogo")}${opt("moeda","Moeda gamer")}</select>`,"Itens e moedas aparecem como vitrine “Em breve” até a entrega ser definida.")}
      ${field("Preço (R$)",'<input class="bh-input" name="price" type="number" min="0" step="0.01" value="0" required>')}
      ${field("Descrição",'<input class="bh-input" name="description" maxlength="300">')}
      ${c.button({label:"Criar produto",variant:"gold",type:"submit"})}</form>`,{tone:"solid"})}
    <div class="bh-table-scroll" tabindex="0" role="region" aria-label="Produtos"><table class="bh-table">
      <thead><tr><th>Produto</th><th>Categoria</th><th class="is-num">Preço</th><th>Situação</th><th>Ação</th></tr></thead>
      <tbody>${prodRows||'<tr><td colspan="5">Nenhum produto ainda.</td></tr>'}</tbody></table></div></div></section>
  <section class="bh-section"><div class="bh-wrap">
    <div class="bh-stack" data-reveal><span class="bh-label">Emitidos</span><h2>Códigos</h2>
      <p class="bh-muted">O texto do código nunca é guardado — só o hash. Aqui ficam situação e comprador.</p></div>
    <div class="bh-table-scroll" tabindex="0" role="region" aria-label="Códigos"><table class="bh-table">
      <thead><tr><th>#</th><th>Produto</th><th>Comprador</th><th>Situação</th><th>Resgatado em</th><th>Ação</th></tr></thead>
      <tbody>${codeRows||'<tr><td colspan="6">Nenhum código emitido ainda.</td></tr>'}</tbody></table></div></div></section>`;
  return c.page({title:"Otimizador · Painel",body});
}
/** Selo de verificado: busca uma conta e concede/retira o selo. */
function adminVerified(session,query=""){
  const community=require("../../src/community");
  const q=String(query||"").trim().slice(0,80);
  const found=q?community.searchAccounts(q):[];
  const verified=community.verifiedAccounts();
  const toggle=(u,on)=>`<form method="post" action="/admin/verificado">${csrf(session)}<input type="hidden" name="discord_id" value="${h(u.discord_id)}">
    <input type="hidden" name="on" value="${on?"1":"0"}"><input type="hidden" name="q" value="${h(q)}">${c.button({label:on?"Verificar":"Remover selo",variant:on?"gold":"danger",type:"submit"})}</form>`;
  const who=u=>`<td><a href="/perfil/${h(u.discord_id)}">${h(u.display_name)}</a><div class="bh-hint">@${h(u.username)} · ${h(u.discord_id)}</div></td>`;
  const foundRows=found.map(u=>`<tr>${who(u)}<td>${u.verified?"Verificado":"Sem selo"}</td><td>${toggle(u,!u.verified)}</td></tr>`).join("");
  const verifiedRows=verified.map(u=>`<tr>${who(u)}<td>${toggle(u,false)}</td></tr>`).join("");
  const body=`<section class="bh-section bh-profile-hero"><div class="bh-wrap">
    <nav class="bh-breadcrumb"><a href="/admin">Painel</a> <span aria-hidden="true">/</span> Perfis verificados</nav>
    <div class="bh-stack" data-reveal><span class="bh-label">Jogadores</span><h1>Perfis verificados</h1>
      <p class="bh-muted">O selo aparece ao lado do nome no perfil. Só a organização concede ou retira, por aqui.</p></div></div></section>
  <section class="bh-section"><div class="bh-wrap">
    <div class="bh-stack" data-reveal><span class="bh-label">Buscar</span><h2>Encontrar jogador</h2></div>
    ${c.glassCard(`<form class="bh-admin-form" method="get" action="/admin/verificados">
      ${field("Nome, @usuário ou ID do Discord",`<input class="bh-input" name="q" required minlength="2" maxlength="80" value="${h(q)}" placeholder="Ex.: henrique">`,"A pessoa precisa ter entrado no site ao menos uma vez.")}
      ${c.button({label:"Buscar",variant:"gold",type:"submit"})}</form>`,{tone:"solid"})}
    ${q?`<div class="bh-table-scroll" tabindex="0" role="region" aria-label="Resultado da busca"><table class="bh-table">
      <thead><tr><th>Jogador</th><th>Situação</th><th>Ação</th></tr></thead>
      <tbody>${foundRows||'<tr><td colspan="3">Ninguém encontrado com esse nome.</td></tr>'}</tbody></table></div>`:""}</div></section>
  <section class="bh-section"><div class="bh-wrap">
    <div class="bh-stack" data-reveal><span class="bh-label">Com selo</span><h2>Verificados (${verified.length})</h2></div>
    <div class="bh-table-scroll" tabindex="0" role="region" aria-label="Perfis verificados"><table class="bh-table">
      <thead><tr><th>Jogador</th><th>Ação</th></tr></thead>
      <tbody>${verifiedRows||'<tr><td colspan="2">Nenhum perfil verificado ainda.</td></tr>'}</tbody></table></div></div></section>`;
  return c.page({title:"Perfis verificados · Painel",body});
}
module.exports={adminDashboard,adminTournament,adminShop,adminVerified};
