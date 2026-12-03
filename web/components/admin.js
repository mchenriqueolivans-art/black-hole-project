"use strict";
/*
 * Painel administrativo — tema VOID (roxo e preto), refeito em 2026-11-20.
 * Um menu lateral fixo e UMA tarefa por tela: visão geral, lista de campeonatos,
 * criar campeonato, gestão de um campeonato (em abas), loja e perfis verificados.
 * Reaproveita TODOS os endpoints e regras atuais (store/community/licensing); muda
 * só a camada visual. O painel NÃO movimenta dinheiro nem concede vagas: pagamento
 * depende dos eventos autênticos do Mercado Pago. Ações críticas vão para a
 * trilha de auditoria (no backend, store.audit).
 */
const c=require("./index");
const {GAMES,findGame}=require("../../src/games");
const store=require("../../src/store");
const {html:h,money,fmtDate,fmtDayTime}=require("../../src/security");

const csrf=s=>`<input type="hidden" name="csrf" value="${h(s.csrf)}">`;
const opt=(v,l,sel)=>`<option value="${h(v)}"${sel===v?" selected":""}>${h(l)}</option>`;
const field=(label,input,hint)=>`<div class="bh-field"><label>${h(label)}</label>${input}${hint?`<p class="bh-hint">${h(hint)}</p>`:""}</div>`;
/** Tipo de campeonato: com o jogo definido, só os tipos dele; sem jogo, um grupo por estilo de jogo. */
function typeSelect(selected,gameId){
  const tt=require("../../src/tournament-types");
  const row=(x)=>opt(x.id,x.name+" — "+x.text,selected);
  if(gameId&&gameId!=="legacy")return `<select class="bh-input" name="category">${tt.typesFor(gameId).map(row).join("")}</select>`;
  const groups={};
  for(const g of GAMES)(groups[tt.genreOf(g.id)]||(groups[tt.genreOf(g.id)]=[])).push(g.name);
  return `<select class="bh-input" name="category">${Object.entries(groups).map(([genre,names])=>
    `<optgroup label="${h(names.join(", "))}">${tt.typesFor(genre==="fps"?"valorant":"free-fire").map(row).join("")}</optgroup>`).join("")}</select>`;
}
const gameSelect=(selected="",{allowLegacy=false}={})=>`<select class="bh-input" name="game" required>${!selected?'<option value="" disabled selected>Escolha o jogo</option>':""}${(allowLegacy&&selected==="legacy"?[{id:"legacy",name:"Jogo não definido"}]:[]).concat(GAMES).map(g=>opt(g.id,g.name,selected)).join("")}</select>`;
const gameName=t=>findGame(t.game_id,{includeLegacy:true})?.name||"Jogo não definido";
const icon=paths=>`<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${paths}</svg>`;

// Menu lateral: [chave, rótulo, endereço, ícone].
// Duas áreas da organização (dono, 2026-12-01), com o mesmo acesso de admin:
//  - Painel: só administração (visão geral), loja, verificados e afiliados;
//  - Campeonatos: TUDO de campeonato (lista, criar, gerir, quedas e placar).
const ICONS={
  home:'<path d="M4 11.5 12 4l8 7.5"/><path d="M6.5 10v9.5h11V10"/>',
  events:'<path d="M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M7 6H4.5a2.5 2.5 0 0 0 2.6 3.4M17 6h2.5a2.5 2.5 0 0 1-2.6 3.4M12 14v4M8.5 20h7"/>',
  new:'<circle cx="12" cy="12" r="8.5"/><path d="M12 8v8M8 12h8"/>',
  shop:'<path d="M4.5 8h15l-1 11.5h-13z"/><path d="M9 8V6.5a3 3 0 0 1 6 0V8"/>',
  referrals:'<circle cx="9" cy="8" r="3.2"/><path d="M3.5 19c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5"/><path d="M16 11h5M18.5 8.5v5"/>',
  hidra:'<path d="M12 3.2 19 6v5.4c0 4.3-2.9 7.9-7 9.4-4.1-1.5-7-5.1-7-9.4V6z"/><path d="M8.6 12.2l2.3 2.3 4.5-4.8"/>',
  verified:'<path d="M12 3.5l2.2 1.6 2.7-.1.8 2.6 2.2 1.6-.9 2.6.9 2.6-2.2 1.6-.8 2.6-2.7-.1L12 20.5l-2.2-1.6-2.7.1-.8-2.6-2.2-1.6.9-2.6-.9-2.6 2.2-1.6.8-2.6 2.7.1z"/><path d="M8.8 12.2l2.2 2.2 4.2-4.6"/>',
};
const NAV_PAINEL=[
  ["home","Administração","/admin",ICONS.home],
  ["shop","Loja","/admin/loja",ICONS.shop],
  ["verified","Verificados","/admin/verificados",ICONS.verified],
  ["referrals","Afiliados","/admin/afiliados",ICONS.referrals],
];
const NAV_CAMP=[
  ["events","Campeonatos","/admin/campeonatos",ICONS.events],
  ["new","Novo campeonato","/admin/campeonatos/novo",ICONS.new],
];
const isCampArea=active=>active==="events"||active==="new";
// Hidra AC é uma área própria, igual a Campeonatos (dono, 2026-12-02): menu lateral só dele.
// Dono, 2026-12-03: o dia a dia (telas, alertas...) em destaque no topo; o que é configuração fica separado embaixo.
const NAV_HIDRA=[
  ["hidra-ao-vivo","Ao vivo","/admin/hidra",'<circle cx="12" cy="12" r="3"/><path d="M5.6 5.6a9 9 0 0 0 0 12.8M18.4 5.6a9 9 0 0 1 0 12.8M8.5 8.5a5 5 0 0 0 0 7M15.5 8.5a5 5 0 0 1 0 7"/>'],
  ["hidra-telas","Telas","/admin/hidra?aba=telas",'<rect x="3.5" y="5" width="7.5" height="6" rx="1"/><rect x="13" y="5" width="7.5" height="6" rx="1"/><rect x="3.5" y="13" width="7.5" height="6" rx="1"/><rect x="13" y="13" width="7.5" height="6" rx="1"/>'],
  ["hidra-alertas","Alertas","/admin/hidra?aba=alertas",'<path d="M12 4 21 19H3z"/><path d="M12 10v4M12 16.5v.5"/>'],
  ["hidra-fila","Fila de revisão","/admin/hidra?aba=fila",'<path d="M4 6h11M4 12h11M4 18h7"/><path d="m15.5 17 2 2 3.5-4"/>'],
  ["hidra-jogadores","Jogadores","/admin/hidra?aba=jogadores",'<circle cx="9" cy="8" r="3.2"/><path d="M3.5 19c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5"/><circle cx="17" cy="9" r="2.4"/><path d="M15.5 14.2c2.6.2 4.4 1.8 5 4.8"/>'],
  ["hidra-banidos","Banidos","/admin/hidra?aba=banidos",'<circle cx="12" cy="12" r="8.5"/><path d="M6 6l12 12"/>'],
  ["--","Configurações"],
  ["hidra-acoes","Ações","/admin/hidra?aba=acoes",'<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3.5"/><path d="M12 3.5v2M12 18.5v2M3.5 12h2M18.5 12h2"/>'],
  ["hidra-regras","Regras","/admin/hidra?aba=regras",'<path d="M8 6 3 12l5 6M16 6l5 6-5 6M13.5 4l-3 16"/>'],
  ["hidra-assinaturas","Assinaturas","/admin/hidra?aba=assinaturas",'<path d="M4 7h16M4 12h10M4 17h7"/><circle cx="17.5" cy="16.5" r="3"/><path d="M19.6 18.6 21 20"/>'],
  ["hidra-auditoria","Auditoria","/admin/hidra?aba=auditoria",'<path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.2 7.5 9.5 4.3-1.3 7.5-4.9 7.5-9.5V6z"/><path d="m8.8 12 2.2 2.2 4.2-4.4"/>'],
  ["hidra-conectar","Conectar PC (código)","/hidra",'<rect x="3.5" y="5" width="17" height="11" rx="1.5"/><path d="M9 20h6M12 16v4"/><path d="M9.5 10.5h5"/>'],
];
function hidraBadges(){
  try{return {"hidra-alertas":require("../../src/hidra-ac").countOpenAlerts(),"hidra-fila":require("../../src/hidra-veredito").summary().suspeito};}catch{return {};}
}
const isHidraArea=active=>String(active).startsWith("hidra");

/**
 * Moldura de todas as telas do painel: menu lateral + cabeçalho + conteúdo.
 * crumbs: [[rótulo, endereço?]]; actions: HTML de botões no cabeçalho; tabs: HTML de abas.
 */
/** side:false = página de detalhe em tela cheia, sem o menu lateral (ex.: jogador do Hidra; dono, 2026-12-02). */
function shell(session,active,{title,lead="",eyebrow,crumbs=[],actions="",tabs="",content,pageTitle,scripts=[],styles=[],side=true}){
  const camp=isCampArea(active),hidraArea=isHidraArea(active);
  if(eyebrow==null)eyebrow=camp?"Campeonatos · organização":hidraArea?"Hidra AC · anti-cheat":"Painel da organização";
  // Contadores no menu do Hidra (alertas abertos e fila de suspeitos) para a staff ver de longe.
  const badge=hidraArea?hidraBadges():{};
  const nav=(camp?NAV_CAMP:hidraArea?NAV_HIDRA:NAV_PAINEL).map(([key,label,url,paths])=>key==="--"?`<span class="bh-adm-nav-group">${h(label)}</span>`
    :`<a href="${url}"${key===active?' aria-current="page"':""}>${icon(paths)}<span>${h(label)}</span>${badge[key]?`<em class="bh-adm-nav-badge">${Number(badge[key])>99?"99+":Number(badge[key])}</em>`:""}</a>`).join("");
  const trail=crumbs.length?`<nav class="bh-adm-crumbs" aria-label="Você está em">${crumbs.map(([label,url])=>url?`<a href="${h(url)}">${h(label)}</a>`:`<span aria-current="page">${h(label)}</span>`).join('<span aria-hidden="true">/</span>')}</nav>`:"";
  const body=`<div class="bh-adm"><div class="bh-adm-shell${side?"":" bh-adm-shell--full"}">
    ${side?`<aside class="bh-adm-side">
      <div class="bh-adm-brand"><span>BLACK HOLE</span><strong>${camp?"Campeonatos":hidraArea?"Hidra AC":"Painel"}</strong></div>
      <nav class="bh-adm-nav" aria-label="${camp?"Seções de campeonatos":hidraArea?"Seções do Hidra AC":"Seções do painel"}">${nav}</nav>
      <p class="bh-adm-who">Organização<b>${h(session.username||"conta verificada")}</b></p>
    </aside>`:""}
    <div class="bh-adm-main">
      <header class="bh-adm-head">${trail}
        <div class="bh-adm-head-row"><div class="bh-adm-title"><span class="bh-adm-eyebrow">${h(eyebrow)}</span><h1>${h(title)}</h1>${lead?`<p>${h(lead)}</p>`:""}</div>
          ${actions?`<div class="bh-adm-actions">${actions}</div>`:""}</div>
        ${tabs}
      </header>
      ${content}
    </div></div></div>`;
  return c.page({title:pageTitle||title,body,motion:false,styles:["admin.css",...styles],scripts});
}
const panel=(title,inner,{hint="",actions="",flush=false}={})=>`<section class="bh-adm-panel${flush?" bh-adm-panel--flush":""}"><div class="bh-adm-panel-head"><div><h2>${h(title)}</h2>${hint?`<p>${h(hint)}</p>`:""}</div>${actions?`<div class="bh-adm-actions">${actions}</div>`:""}</div>${inner}</section>`;
const stat=(value,label,tone="")=>`<div class="bh-adm-stat"${tone?` data-tone="${tone}"`:""}><b class="bh-num">${h(String(value))}</b><span>${h(label)}</span></div>`;
const table=(label,head,rows,empty,cols)=>`<div class="bh-table-scroll" tabindex="0" role="region" aria-label="${h(label)}"><table class="bh-table"><thead><tr>${head}</tr></thead><tbody>${rows||`<tr><td colspan="${cols}" class="bh-adm-empty-row">${h(empty)}</td></tr>`}</tbody></table></div>`;
const tabsNav=(base,list,current,label)=>`<nav class="bh-adm-tabs" aria-label="${h(label)}">${list.map(([key,text,count])=>`<a href="${base}${key===list[0][0]?"":"?aba="+key}"${key===current?' aria-current="page"':""}>${h(text)}${count!=null?`<span>${Number(count)}</span>`:""}</a>`).join("")}</nav>`;
const pickTab=(list,wanted)=>list.some(([key])=>key===wanted)?wanted:list[0][0];
const statusOf=t=>c.status(t.status);

/** Totais usados na visão geral e na lista. */
function totals(events){
  let confirmed=0,revenue=0,review=0,pending=0;
  const rows=events.map(t=>{
    const ct=store.counts(t.id),s=store.sales(t.id);
    confirmed+=ct.confirmed;revenue+=s.revenue;review+=ct.review;pending+=ct.pending;
    return {t,ct,s};
  });
  return {rows,confirmed,revenue,review,pending};
}

/** /admin — Administração: loja, verificados e afiliados. Campeonatos têm a área própria. */
function adminDashboard(session){
  const licensing=require("../../src/licensing");
  const community=require("../../src/community");
  const referrals=require("../../src/referrals");
  let products=[],verified=[],queue=[];
  try{products=licensing.products();}catch{products=[];}
  try{verified=community.verifiedAccounts();}catch{verified=[];}
  try{queue=referrals.withdrawalQueue();}catch{queue=[];}
  let reports=0;try{reports=require("../../src/social").countOpenReports();}catch{reports=0;}
  const active=products.filter(p=>Number(p.active)===1).length;
  const openPayouts=queue.filter(w=>w.status==="requested");
  const owed=openPayouts.reduce((sum,w)=>sum+Number(w.amount_cents||0),0);
  const alerts=[
    reports?`<li data-tone="warn"><a class="bh-adm-link" href="/admin/denuncias"><b>${reports}</b> denúncia(s) do chat para analisar</a></li>`:"",
    openPayouts.length?`<li data-tone="warn"><b>${openPayouts.length}</b> saque(s) de afiliado aguardando: ${h(referrals.money(owed))}</li>`:"",
  ].filter(Boolean).join("");
  const attention=alerts?`<ul class="bh-adm-alerts">${alerts}</ul>`:'<p class="bh-adm-empty">Nada pendente agora.</p>';
  const shortcut=(url,title,text,paths)=>`<a class="bh-adm-shortcut" href="${url}">${icon(paths)}<span><b>${h(title)}</b><small>${h(text)}</small></span></a>`;
  const content=`<div class="bh-adm-stats">
      ${stat(active,"produtos ativos na loja")}${stat(verified.length,"perfis verificados")}${stat(openPayouts.length,"saques pendentes",openPayouts.length?"warn":"")}
    </div>
    <div class="bh-adm-cols">
      ${panel("Pede atenção",attention,{actions:openPayouts.length?c.button({label:"Ver saques",variant:"ghost",href:"/admin/afiliados"}):""})}
      ${panel("Atalhos",`<div class="bh-adm-shortcuts">
        ${shortcut("/admin/loja","Loja","Produtos da vitrine",ICONS.shop)}
        ${shortcut("/admin/verificados","Verificados","Dar ou tirar o selo",ICONS.verified)}
        ${shortcut("/admin/afiliados","Afiliados","Saques do programa",ICONS.referrals)}
        ${shortcut("/admin/denuncias","Denúncias do chat","Mensagens denunciadas"+(reports?" · "+reports:""),ICONS.verified)}</div>`)}
    </div>`;
  return shell(session,"home",{title:"Central de operações",pageTitle:"Painel",
    lead:`Olá, ${session.username||"organização"}. Administração do site: loja, verificados e afiliados. Campeonatos ficam na aba Campeonatos.`,content});
}

/** /admin/campeonatos — área de campeonatos: números, o que pede atenção e a lista. */
function adminTournaments(session){
  const events=store.tournaments();
  const data=totals(events);
  const open=data.rows.filter(r=>r.t.status==="open").length;
  const attention=[
    data.review?`<li data-tone="warn"><b>${data.review}</b> pagamento(s) em revisão</li>`:"",
    data.pending?`<li><b>${data.pending}</b> inscrição(ões) com reserva pendente</li>`:"",
  ].filter(Boolean).join("");
  const rows=data.rows.map(({t,ct,s})=>`<tr><td><a class="bh-adm-link" href="/admin/torneio/${t.id}">${h(t.title)}</a>
      <div class="bh-hint">#${t.id} · ${h(gameName(t))} · ${h(fmtDayTime(t.starts_at))}</div></td>
      <td>${statusOf(t)}</td><td class="is-num">${ct.confirmed}/${t.capacity}</td>
      <td class="is-num">${ct.pending}</td><td class="is-num">${ct.review}</td><td class="is-num">${h(money(s.revenue))}</td>
      <td class="bh-adm-row-actions"><a href="/admin/torneio/${t.id}">Gerir</a><a href="/admin/export/${t.id}">CSV</a>
        <details class="bh-adm-del" data-bh-center="Excluir campeonato"><summary>Excluir</summary><form method="post" action="/admin/excluir">${csrf(session)}<input type="hidden" name="id" value="${t.id}">
          <p>Apagar <b>${h(t.title)}</b> e tudo dele (times, quedas, salas)? <b>Não dá para desfazer.</b></p>${c.button({label:"Sim, excluir",type:"submit",size:"sm",variant:"danger"})}</form></details></td></tr>`).join("");
  const content=`<div class="bh-adm-stats">
      ${stat(events.length,"campeonatos")}${stat(open,"com inscrições abertas")}${stat(data.confirmed,"inscrições confirmadas")}${stat(money(data.revenue),"receita bruta registrada")}
    </div>
    ${attention?panel("Pede atenção",`<ul class="bh-adm-alerts">${attention}</ul>`):""}
    ${panel("Todos os campeonatos",table("Campeonatos",
    '<th>Evento</th><th>Situação</th><th class="is-num">Vagas</th><th class="is-num">Pendentes</th><th class="is-num">Revisão</th><th class="is-num">Bruto</th><th>Ações</th>',
    rows,"Nenhum campeonato ainda. Crie o primeiro em “Novo campeonato”.",7),{hint:"Receita bruta, sem descontos de taxas. Pagamentos reais seguem desligados.",flush:true})}`;
  return shell(session,"events",{title:"Campeonatos",lead:"Criar, gerir inscrições, lançar resultados e publicar: tudo de campeonato fica aqui.",
    actions:c.button({label:"Novo campeonato",href:"/admin/campeonatos/novo"}),content});
}

// ---- Quedas e placar: lançar resultados, classificação, publicação oficial, regras e auditoria ----
const SCORE_SECTIONS=[["quedas","Lançar resultados"],["classificacao","Classificação"],["publicacao","Publicação oficial"],["regras","Regras"],["auditoria","Auditoria"]];
const num=(name,label,value,min,max)=>field(label,'<input class="bh-input" name="'+name+'" type="number" min="'+min+'" max="'+max+'" value="'+h(String(value))+'" required>');
/** /admin/torneio/:id/pontuacao — ?secao= escolhe o assunto, ?queda= escolhe a partida. */
function adminScore(t,session,wantedRound=1,wantedSection=""){
  const {scoringRules,formatPlacement}=require("../../src/scoring");
  const section=pickTab(SCORE_SECTIONS,wantedSection);
  const round=Math.max(1,Math.min(t.rounds,Number(wantedRound)||1));
  const base="/admin/torneio/"+t.id,here=base+"/pontuacao";
  const hidden=csrf(session)+'<input type="hidden" name="id" value="'+t.id+'">';
  const rules=scoringRules(t);
  const scoreAttrs='data-score-form data-rules="'+h(JSON.stringify(rules.placements))+'" data-kill-points="'+rules.killPoints+'" data-death-penalty="'+rules.deathPenalty+'"';
  const roundSettings=store.roundsForTournament(t.id);
  const official=store.officialState(t.id);
  const isOfficial=n=>official.rounds.some(r=>r.round_no===n);
  const roundPills=sec=>'<nav class="bh-adm-rounds" aria-label="Escolher a queda">'+roundSettings.map(item=>'<a href="'+here+'?secao='+sec+'&amp;queda='+item.round_no+'"'+(round===item.round_no?' aria-current="page"':"")+'>'+h(item.label)+(isOfficial(item.round_no)?'<span title="Queda homologada">✓</span>':"")+'</a>').join("")+'</nav>';
  let content="";

  if(section==="quedas"){
    // Lançamento em cartões de vidro (dono, 2026-12-03: "bonito e profissional, prático"): só a queda da vez,
    // um cartão por time (colocação, abates e kills de cada jogador) e a prévia dos pontos ao vivo.
    const regs=store.registrations(t.id,true);
    const done=new Set(official.rounds.map(r=>r.round_no));
    let next=1;while(done.has(next)&&next<=t.rounds)next++;
    const allDone=next>t.rounds;
    // Barra de progresso: quedas feitas (com nome), a da vez (com nome) e as próximas só como traço.
    const bar='<div class="bh-q-bar" aria-hidden="true">'+Array.from({length:t.rounds},(_,i)=>'<i data-state="'+(done.has(i+1)?"done":i+1===next?"now":"next")+'"></i>').join("")+'</div>';
    const chips='<div class="bh-q-head"><nav class="bh-adm-rounds" aria-label="Quedas">'+roundSettings.filter(r=>done.has(r.round_no)).map(r=>'<span class="bh-adm-round-done">'+h(r.label)+' <span aria-hidden="true">✓</span></span>').join("")
      +(allDone?"":'<span class="bh-adm-round-now" aria-current="step">'+h(roundSettings[next-1].label)+'</span>')+'</nav>'
      +'<span class="bh-q-count">'+done.size+' de '+t.rounds+' confirmadas</span>'+bar+'</div>';
    let main="";
    if(t.status==="open"){
      main=panel("Feche as inscrições para começar",'<p class="bh-adm-empty">As quedas são lançadas com as inscrições fechadas, para nenhum time entrar no meio.</p>'
        +'<form method="post" action="/admin/status">'+hidden+'<input type="hidden" name="status" value="closed"><input type="hidden" name="voltar" value="pontuacao">'+c.button({label:"Fechar inscrições",type:"submit"})+'</form>');
    }else if(regs.length<1){
      main=panel("Quedas",Number(t.test_mode)===1
        ?'<p class="bh-adm-empty">Modo teste: é preciso ter ao menos uma equipe confirmada para lançar as quedas. Inscreva um time de teste e volte aqui.</p>'
        :'<p class="bh-adm-empty">Nenhuma equipe confirmada ainda. Quando um time entrar, as quedas já podem ser lançadas — mesmo com um time só.</p>');
    }else if(!allDone){
      const prev=new Map(store.matchResults(t.id).filter(m=>m.round_no===next).map(m=>[m.registration_id,m]));
      // Kills de cada jogador (dono, 2026-12-02): preenchidos, o total do time vira a soma deles
      // e a Central do campeonato mostra o histórico de cada jogador.
      const cards=regs.map(r=>{const m=prev.get(r.id);const ps=store.playersForRegistration(r.id);
        const players=ps.length?'<div class="bh-q-players"><span class="bh-q-label">Kills por jogador</span><div class="bh-q-chips">'+ps.map(p=>'<label class="bh-q-player"><span>'+h(p.game_name)+'</span><input class="bh-input bh-q-in bh-q-in--sm" name="pk_'+p.id+'" type="number" inputmode="numeric" min="0" max="999" placeholder="0" data-q-pk aria-label="Kills de '+h(p.game_name)+'"></label>').join("")+'</div></div>':"";
        return '<article class="bh-q-team" data-q-team>'
          +'<div class="bh-q-name"><b>'+h(r.team_name)+'</b><small>'+ps.length+' '+(ps.length===1?"jogador":"jogadores")+'</small></div>'
          +'<label class="bh-q-field"><span class="bh-q-label">Colocação</span><span class="bh-q-place"><input class="bh-input bh-q-in" name="placement_'+r.id+'" type="number" inputmode="numeric" min="1" max="'+regs.length+'" required value="'+(m?m.placement:"")+'" data-q-place aria-label="Colocação de '+h(r.team_name)+'"><i aria-hidden="true">º</i></span></label>'
          +'<label class="bh-q-field"><span class="bh-q-label">Abates</span><input class="bh-input bh-q-in" name="kills_'+r.id+'" type="number" inputmode="numeric" min="0" max="999"'+(ps.length?' placeholder="soma"':' required')+' value="'+(m?m.kills:"")+'" data-q-kills aria-label="Abates de '+h(r.team_name)+'"></label>'
          +'<div class="bh-q-pts" aria-live="polite"><b data-q-pts>0</b><small>pontos</small></div>'
          +players+'</article>';}).join("");
      main='<form class="bh-q-form" method="post" action="/admin/pontuacao/queda" '+scoreAttrs+'>'+hidden+'<input type="hidden" name="round" value="'+next+'">'
        +'<div class="bh-q-intro"><h2>'+h(roundSettings[next-1].label)+'</h2><p>Coloque a colocação e os kills de cada time. Com os kills por jogador preenchidos, o total do time vira a soma.</p></div>'
        +'<div class="bh-q-list">'+cards+'</div>'
        +'<div class="bh-q-save"><p data-q-warn hidden>Duas equipes com a mesma colocação.</p><span>Ao salvar, a '+h(roundSettings[next-1].label)+' é confirmada, vai para o placar e a próxima abre aqui.</span>'+c.button({label:"Salvar resultado",type:"submit"})+'</div></form>';
    }else{
      const published=Boolean(official.published);
      main=panel("Todas as quedas confirmadas",published
        ?'<p class="bh-adm-state" data-on="1">Resultado final publicado.</p><p><a class="bh-adm-link" href="/torneio/'+t.id+'/resultado-final">Ver o resultado oficial</a></p>'
        :'<p class="bh-adm-empty">Confira a classificação abaixo e publique o resultado final.</p><form method="post" action="/admin/oficial">'+hidden+'<input type="hidden" name="operation" value="publish-final"><input type="hidden" name="ack" value="yes">'+c.button({label:"Publicar resultado final",type:"submit"})+'</form>');
    }
    const ranking=store.standings(t.id);
    const medal=i=>i<3?' data-medal="'+(i+1)+'"':"";
    const standing=ranking.length&&done.size?panel("Classificação",'<ol class="bh-q-rank">'
      +ranking.map((r,i)=>'<li'+medal(i)+'><span class="bh-q-pos">'+(i+1)+'º</span><b>'+h(r.team_name)+'</b><span class="bh-q-k">'+r.kills+' abates</span><span class="bh-q-p"><b>'+r.points+'</b> pts</span></li>').join("")+'</ol>',
      {hint:"Soma das quedas confirmadas.",actions:c.button({label:"Placar público",variant:"ghost",href:"/torneio/"+t.id+"/pontuacao"})}):"";
    const last=Math.max(0,...done);
    const fix=last&&!official.published?'<details class="bh-flow-more"><summary>Corrigir a '+h(roundSettings[last-1].label)+'</summary><div class="bh-flow-more-body">'
      +'<form method="post" action="/admin/oficial">'+hidden+'<input type="hidden" name="round" value="'+last+'"><input type="hidden" name="operation" value="reopen-round">'
      +'<label class="bh-adm-check"><input type="checkbox" name="ack" value="yes" required><span>Reabrir a '+h(roundSettings[last-1].label)+' para corrigir (ela volta para a tela de lançamento)</span></label>'
      +c.button({label:"Reabrir para corrigir",variant:"ghost",type:"submit"})+'</form></div></details>':"";
    // Times montando a sala (dono, 2026-12-02): o ADM confirma direto aqui, mesmo incompleto.
    const rooms=t.status==="closed"?store.all("SELECT r.id,r.name,(SELECT COUNT(*) FROM squad_members m WHERE m.room_id=r.id AND m.reserve=0) n FROM squad_rooms r WHERE r.tournament_id=? AND r.status='open' ORDER BY r.id",t.id):[];
    const roomsBlock=rooms.length?panel("Times montando a sala",'<p class="bh-hint">Ainda não entraram no campeonato. Confirme para lançar as quedas com eles (mesmo incompletos).</p><ul class="bh-adm-rooms">'
      +rooms.map(x=>'<li><span><b>'+h(x.name)+'</b> <small>'+Number(x.n)+' de '+Number(t.players_per_team||4)+' jogadores</small></span><form method="post" action="/admin/salas/confirmar">'+hidden+'<input type="hidden" name="sala" value="'+Number(x.id)+'">'+c.button({label:"Confirmar no campeonato",type:"submit",size:"sm"})+'</form></li>').join("")+'</ul>'):"";
    if(!regs.length&&rooms.length)main="";
    content='<div class="bh-q">'+chips+roomsBlock+main+standing+fix+'<p class="bh-hint"><a class="bh-adm-link" href="'+here+'?secao=regras">Regras de pontuação</a></p></div>';
  }

  if(section==="classificacao"){
    const ranking=store.standings(t.id),games=store.matchResults(t.id);
    const matrix=new Map(games.map(m=>[m.registration_id+":"+m.round_no,m]));
    const heads=Array.from({length:t.rounds},(_,i)=>'<th class="is-num">Q'+(i+1)+'</th>').join("");
    const rows=ranking.map((r,i)=>'<tr'+(i===0?' data-rank="1"':"")+'><td class="is-num">'+(i+1)+'º</td><td><b>'+h(r.team_name)+'</b><div class="bh-hint">'+h(r.captain_name)+'</div></td><td class="is-num">'+r.rounds_played+'</td><td class="is-num">'+r.wins+'</td><td class="is-num">'+r.kills+'</td><td class="is-num">'+r.deaths+'</td>'
      +Array.from({length:t.rounds},(_,j)=>{const m=matrix.get(r.registration_id+":"+(j+1));return '<td class="is-num">'+(m?m.score:"—")+'</td>';}).join("")+'<td class="is-num"><b>'+r.points+'</b></td></tr>').join("");
    const players=store.playerResults(t.id).filter(r=>r.games>0).slice(0,30).map((r,i)=>'<tr><td class="is-num">'+(i+1)+'º</td><td><b>'+h(r.game_name)+'</b><div class="bh-hint">'+h(r.team_name)+'</div></td><td class="is-num">'+r.games+'</td><td class="is-num">'+r.kills+'</td><td class="is-num">'+r.deaths+'</td><td class="is-num">'+(r.deaths===0?r.kills.toFixed(1):(r.kills/r.deaths).toFixed(2))+'</td></tr>').join("");
    const playedRounds=new Set(games.map(g=>g.round_no)).size;
    content='<div class="bh-adm-stats">'+stat(playedRounds+"/"+t.rounds,"quedas com resultado")+stat(games.reduce((n,g)=>n+g.kills,0),"abates registrados")+stat(games.reduce((n,g)=>n+g.deaths,0),"mortes registradas")+stat(ranking.length?ranking[0].team_name:"—","líder atual")+'</div>'
      +panel("Classificação por quedas",table("Classificação",'<th class="is-num">Pos.</th><th>Equipe</th><th class="is-num">Partidas</th><th class="is-num">Vitórias</th><th class="is-num">Abates</th><th class="is-num">Mortes</th>'+heads+'<th class="is-num">Total</th>',rows,"Nenhuma equipe confirmada no torneio.",7+t.rounds),
        {hint:"Desempate: vitórias, abates e menos mortes.",actions:c.button({label:"Classificação CSV",variant:"ghost",href:"/admin/ranking/export/"+t.id})+c.button({label:"Placar público",variant:"ghost",href:"/torneio/"+t.id+"/pontuacao"}),flush:true})
      +panel("Ranking individual · MVP",table("Ranking individual",'<th class="is-num">Pos.</th><th>Jogador</th><th class="is-num">Partidas</th><th class="is-num">Abates</th><th class="is-num">Mortes</th><th class="is-num">K/D</th>',players,"Nenhuma estatística individual foi registrada.",6),
        {hint:"Só conta o que foi lançado por jogador; não é calculado a partir dos números da equipe.",flush:true});
  }

  if(section==="publicacao"){
    const readonly=Boolean(official.published),roundOfficial=isOfficial(round);
    const form=(operation,label,variant,disabled)=>'<form class="bh-adm-publish-form" method="post" action="/admin/oficial">'+hidden+'<input type="hidden" name="round" value="'+round+'"><input type="hidden" name="operation" value="'+operation+'">'
      +'<label class="bh-adm-check"><input type="checkbox" name="ack" value="yes" required><span>Confirmo que revisei a publicação</span></label>'+c.button({label,variant,type:"submit",disabled})+'</form>';
    content='<ol class="bh-adm-steps"><li>Revisar resultados</li><li>Encerrar a partida</li><li>Homologar a queda</li><li>Homologar a final</li><li>Divulgar no Discord</li></ol>'
      +roundPills("publicacao")
      +'<div class="bh-adm-cols bh-adm-cols--even">'
      +panel(roundSettings[round-1].label,'<p class="bh-adm-state" data-on="'+(roundOfficial?"1":"0")+'">'+(roundOfficial?"Homologada. Edição bloqueada até reabrir.":"Ainda não oficial · classificação provisória")+'</p>'
        +(roundOfficial?form("reopen-round","Reabrir queda","danger",readonly):form("publish-round","Homologar queda","",readonly)),
        {hint:official.rounds.length+" de "+t.rounds+" quedas homologadas.",actions:c.button({label:"Prévia",variant:"ghost",href:base+"/resultado-final?queda="+round})})
      +panel("Final geral",'<p class="bh-adm-state" data-on="'+(readonly?"1":"0")+'">'+(readonly?"Campeão oficial divulgado.":"Final ainda não homologada")+'</p>'
        +(readonly?form("reopen-final","Reabrir final","danger",false):form("publish-final","Homologar campeonato","",false))
        +(readonly?'<p class="bh-hint"><a class="bh-adm-link" href="/torneio/'+t.id+'/resultado-final">Ver classificação oficial pública</a></p>':""),
        {hint:"Publica o pódio e trava as correções.",actions:c.button({label:"Prévia",variant:"ghost",href:base+"/resultado-final"})})
      +'</div><p class="bh-hint">Segurança: com uma queda homologada, editar seus resultados exige reabertura. Para mudar regras globais, reabra todas as quedas; para corrigir uma final, reabra primeiro a final. Alterações são auditadas.</p>';
  }

  if(section==="regras"){
    content=panel("Regras de pontuação",'<form class="bh-adm-form-stack" method="post" action="/admin/pontuacao/regras">'+hidden
      +'<div class="bh-adm-two">'+num("kill_points","Pontos por abate",rules.killPoints,0,100)+num("death_penalty","Penalidade por morte",rules.deathPenalty,0,100)+'</div>'
      +field("Pontos por colocação (posição:pontos)",'<textarea class="bh-input bh-adm-mono" name="placements" rows="6" required spellcheck="false">'+h(formatPlacement(rules.placements))+'</textarea>',"Exemplo: 1:12 = o primeiro lugar recebe 12 pontos. Posições não listadas valem zero.")
      +'<div class="bh-adm-form-actions">'+c.button({label:"Atualizar regras e recalcular",type:"submit"})+'</div></form>',
      {hint:"Mudar as regras recalcula as quedas já registradas, menos os totais definidos manualmente."});
  }

  if(section==="auditoria"){
    const rows=store.all("SELECT event,entity_id,actor,metadata,created_at FROM audit_logs WHERE event LIKE ? OR event LIKE ? ORDER BY id DESC LIMIT 40","result.%","scoring.%")
      .map(a=>'<tr><td><b>'+h(a.event)+'</b></td><td>'+h(a.created_at)+'</td><td>'+h(a.actor||"sistema")+'</td><td class="is-num">#'+h(String(a.entity_id||"—"))+'</td></tr>').join("");
    content=panel("Alterações recentes de pontos",table("Auditoria",'<th>Evento</th><th>Quando</th><th>Quem</th><th class="is-num">Registro</th>',rows,"Nenhuma alteração registrada.",4),{hint:"As 40 alterações mais recentes de resultados e regras.",flush:true});
  }

  const tabs=tournamentTabs(t,"quedas",store.registrations(t.id).length)
    +(section==="quedas"?"":'<nav class="bh-adm-pills" aria-label="Voltar"><a href="'+here+'">← Lançar quedas</a></nav>');
  return shell(session,"events",{title:t.title,pageTitle:"Quedas · "+t.title,eyebrow:"Campeonato #"+t.id+" · Quedas e placar",
    lead:gameName(t)+" · "+fmtDayTime(t.starts_at),crumbs:[["Campeonatos","/admin/campeonatos"],[t.title,base],["Quedas e placar"]],
    actions:statusOf(t),tabs,content,scripts:["scoreboard-client.js","ui/admin-quedas.js"]});
}

/**
 * Passo a passo do campeonato (dono, 2026-12-03: "muita informação, quero prático"):
 * 3 passos (Inscrições → Quedas → Resultado), o passo de agora com UM botão principal,
 * e o que é raro (finalizar, reabrir) recolhido. Sala do jogo e modo teste ficam ao lado.
 * inscrições abertas -> Iniciar campeonato (fecha inscrições, trava os times, vai para as quedas);
 * em andamento -> Lançar quedas / Finalizar campeonato (publica o resultado final);
 * finalizado -> link do resultado oficial.
 */
function statusControls(t,hidden,paidNotOpen){
  const official=store.officialState(t.id);
  const confirmed=official.rounds.length;
  const finished=Boolean(official.published);
  const started=t.status==="closed";
  const ct=store.counts(t.id);
  const stage=finished?3:started?2:1;
  const stepState=n=>n<stage?"done":n===stage?"now":"next";
  const STEPS=[[1,"Inscrições",t.status==="draft"?"Publique para abrir":"Times entram pelo site"],[2,"Quedas","Lance o resultado de cada queda"],[3,"Resultado","Campeão publicado no site"]];
  const steps='<ol class="bh-flow-steps" aria-label="Passo a passo do campeonato">'+STEPS.map(([n,label,sub])=>{const st=stepState(n);
    return '<li class="bh-flow-step" data-state="'+st+'"'+(st==="now"?' aria-current="step"':"")+'><span class="bh-flow-dot" aria-hidden="true">'+(st==="done"?"✓":n)+'</span><span class="bh-flow-txt"><b>'+h(label)+'</b><small>'+h(sub)+'</small></span></li>';}).join("")+'</ol>';
  const now=(kicker,title,text,cta,extra="")=>'<div class="bh-flow-now"><div class="bh-flow-copy"><span class="bh-flow-kicker">'+h(kicker)+'</span><h3>'+h(title)+'</h3><p>'+text+'</p></div><div class="bh-flow-cta">'+cta+'</div>'+extra+'</div>';
  const forming=store.row("SELECT COUNT(*) n FROM squad_rooms WHERE tournament_id=? AND status='open'",t.id).n;
  const startAsk=t.status==="open"?' data-bh-confirm="'+h(Number(ct.confirmed)+(Number(ct.confirmed)===1?" time inscrito":" times inscritos")+". As inscrições fecham e os times ficam travados."+(forming?" "+forming+(forming===1?" time ainda montando a sala fica de fora.":" times ainda montando a sala ficam de fora."):""))+'" data-bh-confirm-title="Iniciar o campeonato?" data-bh-confirm-ok="Iniciar campeonato"':"";
  const statusForm=(status,label,variant="")=>'<form method="post" action="/admin/status"'+(status==="closed"?startAsk:"")+'>'+hidden+'<input type="hidden" name="status" value="'+status+'">'+(status==="closed"?'<input type="hidden" name="voltar" value="pontuacao">':"")+c.button({label,variant,type:"submit"})+'</form>';
  // Reabrir (dono, 2026-12-02: refazer uma queda ou reiniciar o campeonato por uso de xiter). Recolhido.
  const reopenForm=(modo,title,text,ack,label,variant)=>'<form method="post" action="/admin/reabrir" class="bh-adm-reopen">'+hidden
    +'<input type="hidden" name="modo" value="'+modo+'"><p><strong>'+title+'</strong><br>'+text+'</p>'
    +'<label class="bh-adm-check"><input type="checkbox" name="ack" value="yes" required><span>'+ack+'</span></label>'
    +c.button({label,variant,type:"submit"})+'</form>';
  const reopenForms=isFinished=>(isFinished?reopenForm("andamento","Voltar para Em andamento","Desfaz a finalização. As quedas confirmadas continuam; dá para reabrir e relançar qualquer queda e depois finalizar de novo.",
      "Confirmo: tirar o resultado oficial do ar até finalizar de novo","Voltar para Em andamento","ghost"):"")
    +reopenForm("inscricoes","Reiniciar do zero (voltar para inscrições)","Apaga todos os resultados lançados (quedas, kills e confirmações) e reabre as inscrições. Os times inscritos continuam.",
      "Confirmo: apagar todos os resultados deste campeonato","Reiniciar campeonato","danger");
  const more=inner=>inner?'<details class="bh-flow-more"><summary>Mais opções</summary><div class="bh-flow-more-body">'+inner+'</div></details>':"";
  let body="";
  const note=paidNotOpen?'<p class="bh-adm-note">Campeonato pago: só abre após o Mercado Pago ser homologado.</p>':"";
  // Publicar pelo próprio site (dono, 2026-12-01): o rascunho abre as inscrições aqui, sem precisar do Discord.
  if(t.status==="draft")body=note+now("Agora · passo 1","Publicar o campeonato","Rascunho: ninguém vê ainda. Ao publicar, ele aparece na página do jogo e as inscrições abrem.",statusForm("open","Publicar e abrir inscrições"));
  else if(t.status==="open")body=note+now("Agora · passo 1","Inscrições abertas",'<b class="bh-flow-big">'+Number(ct.confirmed)+'</b> de '+Number(t.capacity)+' vagas confirmadas. Confira os times logo abaixo (confirme ou recuse) e depois inicie: as inscrições fecham e os times ficam travados.',statusForm("closed","Iniciar campeonato"));
  else if(started&&!finished){
    const fin='<form method="post" action="/admin/finalizar" class="bh-flow-finish">'+hidden
      +'<label class="bh-adm-check"><input type="checkbox" name="ack" value="yes" required><span>Encerrar com '+confirmed+' '+(confirmed===1?"queda":"quedas")+' e publicar o campeão</span></label>'
      +c.button({label:"Finalizar campeonato",variant:confirmed>=t.rounds?"":"ghost",type:"submit",disabled:!confirmed})+'</form>';
    body=now("Agora · passo 2",confirmed>=t.rounds?"Todas as quedas lançadas":"Lançar as quedas",'<b class="bh-flow-big">'+confirmed+'</b> de '+Number(t.rounds)+' quedas confirmadas. Ao finalizar, valem só as quedas confirmadas.',
      c.button({label:confirmed>=t.rounds?"Ver placar":"Lançar quedas",href:"/admin/torneio/"+t.id+"/pontuacao"}),fin)
      +more(confirmed?reopenForms(false):statusForm("open","Reabrir inscrições","ghost"));
  }else if(finished){
    body=now("Concluído · passo 3","Campeonato finalizado","O resultado oficial está publicado no site.",c.button({label:"Ver resultado oficial",href:"/torneio/"+t.id+"/resultado-final"}))+more(reopenForms(true));
  }
  return '<section class="bh-flow" aria-label="Situação do campeonato">'+steps+body+'</section>';
}

/** Sala do jogo e modo teste: cartões ao lado do passo a passo (somem depois de finalizado). */
function tournamentExtras(t,hidden){
  if(store.officialState(t.id).published)return "";
  // Modo teste (dono, 2026-12-01): para a organização testar sozinha, sem precisar do time cheio.
  const test=Number(t.test_mode)===1;
  const testBox='<form method="post" action="/admin/teste" class="bh-adm-test bh-flow-card'+(test?' is-on':'')+'">'+hidden
    +'<input type="hidden" name="ligar" value="'+(test?"0":"1")+'">'
    +'<div class="bh-adm-room-head"><strong>Modo teste</strong><span class="bh-adm-room-pill" data-on="'+(test?"1":"0")+'">'+(test?"Ligado":"Desligado")+'</span></div>'
    +'<p>'+(test?'Times de 1 jogador já se inscrevem e o campeonato roda com 1 time só.':'Deixa a organização testar sozinha: time de 1 jogador e campeonato com 1 time.')+'</p>'
    +c.button({label:test?'Desligar':'Ligar modo teste',variant:'ghost',type:'submit'})+'</form>';
  // Sala do jogo (Frente 4 do Hidra, dono, 2026-12-02): a senha só aparece na sala de cada time depois do início;
  // com "Exigir Hidra AC", só para quem está com o Hidra ligado.
  const needHidra=Number(t.require_hidra)===1;
  const pass=String(t.room_password||"");
  const roomState=pass?(needHidra?"Senha salva · Hidra exigido":"Senha salva"):"Sem senha";
  const roomBox='<form method="post" action="/admin/sala-jogo" class="bh-adm-room bh-flow-card">'+hidden
    +'<div class="bh-adm-room-head"><strong>Sala do jogo</strong><span class="bh-adm-room-pill" data-on="'+(pass?"1":"0")+'">'+h(roomState)+'</span></div>'
    +'<p>Cada time vê a senha na própria sala quando o campeonato começa.</p>'
    +'<div class="bh-adm-room-row"><input class="bh-input" name="senha" maxlength="120" autocomplete="off" aria-label="Senha ou código da sala" value="'+h(pass)+'" placeholder="Ex.: sala 4821 · senha bh77">'
    +c.button({label:"Salvar",type:"submit"})+'</div>'
    +'<label class="bh-adm-check"><input type="checkbox" name="hidra" value="1"'+(needHidra?" checked":"")+'><span><b>Exigir Hidra AC</b> · só vê a senha quem está com o Hidra ligado</span></label>'
    +'</form>';
  return '<div class="bh-flow-extras">'+roomBox+testBox+'</div>';
}

/** /admin/campeonatos/novo — só o formulário de criação. */
function adminTournamentNew(session){
  const content=panel("Dados do campeonato",`<form class="bh-admin-form" method="post" action="/admin/criar">${csrf(session)}
      ${field("Nome do campeonato",'<input class="bh-input" name="title" required minlength="2" maxlength="80" placeholder="Ex.: VOID CUP · Abertura">')}
      ${field("Jogo",gameSelect())}
      ${field("Início (horário da Bahia)",'<input class="bh-input" name="starts_at" type="datetime-local" required>')}
      ${field("Modo",`<select class="bh-input" name="mode">${opt("solo","Solo")}${opt("duo","Dupla")}<option value="squad" selected>Equipe</option></select>`)}
      ${field("Jogadores por equipe",'<input class="bh-input" name="team_size" type="number" min="1" max="10" value="4" required>')}
      ${field("Vagas",'<input class="bh-input" name="capacity" type="number" min="2" max="512" value="16" required>')}
      ${field("Inscrição (R$)",'<input class="bh-input" name="fee" type="number" min="0" max="100000" step="0.01" value="0" required>',"R$ 0,00: gratuito. Acima de zero: fica como rascunho pago, sem cobrança, até o Mercado Pago ser homologado.")}
${field("Tipo (aparece na página do jogo)",typeSelect("quedas"),"Cada jogo tem os seus tipos: escolha um do grupo do jogo. Eliminatória, Contra Squad e Duelo usam Mata-mata; Por quedas usa Por quedas.")}
      ${field("Formato da chave",`<select class="bh-input" name="format"><option value="quedas" selected>Por quedas (todos na mesma sala, pontos)</option><option value="mata-mata">Mata-mata (chave espelhada)</option></select>`,"Por quedas: os squads jogam juntos e somam pontos. Mata-mata: um contra um, quem perde sai.")}
      ${field("Quedas",'<input class="bh-input" name="rounds" type="number" min="1" max="50" value="3" required>')}
      ${field("Regras de veículos (opcional)",'<input class="bh-input" name="vehicle" value="Não se aplica">')}
      ${field("Prêmio 1º",'<input class="bh-input" name="first" value="A definir">')}
      ${field("Prêmio 2º",'<input class="bh-input" name="second" value="A definir">')}
      ${field("Prêmio 3º",'<input class="bh-input" name="third" value="A definir">')}
      ${field("Prêmio MVP",'<input class="bh-input" name="mvp" value="A definir">')}
      ${field("Banner HTTPS (opcional)",'<input class="bh-input" name="banner" placeholder="https://...">')}
      <div class="bh-adm-form-actions">${c.button({label:"Criar campeonato",type:"submit"})}${c.button({label:"Cancelar",variant:"ghost",href:"/admin/campeonatos"})}</div></form>`,
    {hint:"Depois de criar, publique o anúncio com /campeonato publicar no Discord. O botão do anúncio leva à inscrição no site."});
  return shell(session,"new",{title:"Novo campeonato",lead:"Preencha os dados do evento. Dá para editar depois, enquanto não houver inscrições.",
    crumbs:[["Campeonatos","/admin/campeonatos"],["Novo campeonato"]],content});
}

const TOURNAMENT_TABS=[["resumo","Resumo"],["inscritos","Inscritos"],["quedas","Quedas e placar"],["editar","Editar"],["financeiro","Financeiro"]];
/** Abas de um campeonato. "Quedas e placar" é uma tela própria (/pontuacao). */
function tournamentTabs(t,current,inscritos){
  const base="/admin/torneio/"+t.id;
  return `<nav class="bh-adm-tabs" aria-label="Seções do campeonato">${TOURNAMENT_TABS.map(([key,text])=>`<a href="${key==="quedas"?base+"/pontuacao":key==="resumo"?base:base+"?aba="+key}"${key===current?' aria-current="page"':""}>${h(text)}${key==="inscritos"?`<span>${Number(inscritos)}</span>`:""}</a>`).join("")}</nav>`;
}
/**
 * Conferir os times antes de iniciar (dono, 2026-12-03: "confirmamos os times e suas inscrições ou recusamos").
 * Só com inscrições abertas: inscritos (com Recusar) e salas ainda montando (Confirmar ou Recusar).
 */
const REG_LABEL={confirmed:["Inscrito","1"],pending:["Aguardando pagamento","0"],review:["Pagamento em revisão","0"]};
function reviewTeams(t,hidden,regs){
  if(t.status!=="open")return "";
  const size=Number(t.players_per_team||4);
  const active=regs.filter(r=>REG_LABEL[r.status]);
  const rooms=store.all("SELECT r.id,r.name,(SELECT COUNT(*) FROM squad_members m WHERE m.room_id=r.id AND m.reserve=0) n FROM squad_rooms r WHERE r.tournament_id=? AND r.status='open' ORDER BY r.id",t.id);
  const refuse=(field,id,name)=>'<form method="post" action="/admin/times/recusar" data-bh-confirm="'+h(name)+' sai do campeonato e a sala do time é fechada. Os jogadores podem montar outro time enquanto as inscrições estiverem abertas." data-bh-confirm-title="Recusar '+h(name)+'?" data-bh-confirm-ok="Recusar time">'
    +hidden+'<input type="hidden" name="'+field+'" value="'+Number(id)+'">'+c.button({label:"Recusar",variant:"danger",type:"submit",size:"sm"})+'</form>';
  const regRows=active.map(r=>{const [label,on]=REG_LABEL[r.status];
    return '<li><span class="bh-adm-review-team"><b>'+h(r.team_name)+'</b> <span class="bh-adm-room-pill" data-on="'+on+'">'+h(label)+'</span>'
      +'<small>'+r.players.length+' de '+size+' · '+(r.players.map(p=>h(p.game_name)).join(", ")||"sem jogadores")+'</small></span>'
      +'<span class="bh-adm-review-acts">'+refuse("inscricao",r.id,r.team_name)+'</span></li>';}).join("");
  const roomRows=rooms.map(x=>'<li><span class="bh-adm-review-team"><b>'+h(x.name)+'</b> <span class="bh-adm-room-pill" data-on="0">Montando a sala</span><small>'+Number(x.n)+' de '+size+' jogadores · ainda não entrou</small></span>'
    +'<span class="bh-adm-review-acts"><form method="post" action="/admin/salas/confirmar">'+hidden+'<input type="hidden" name="sala" value="'+Number(x.id)+'"><input type="hidden" name="voltar" value="resumo">'+c.button({label:"Confirmar",type:"submit",size:"sm"})+'</form>'
    +refuse("sala",x.id,x.name)+'</span></li>').join("");
  const body=active.length||rooms.length
    ?'<ul class="bh-adm-rooms bh-adm-review">'+regRows+roomRows+'</ul>'
    :'<p class="bh-adm-empty">Nenhum time ainda. Quando os times entrarem, eles aparecem aqui para você conferir.</p>';
  const hint=rooms.length?rooms.length+(rooms.length===1?" time ainda montando: confirme ou recuse antes de iniciar.":" times ainda montando: confirme ou recuse antes de iniciar."):"Confira os times antes de iniciar. Depois de iniciado, os times ficam travados.";
  return '<div id="conferir-times">'+panel("Conferir os times",body,{hint})+'</div>';
}

/** /admin/torneio/:id — gestão de um campeonato, uma aba por assunto (?aba=). */
function adminTournament(t,session,wantedTab=""){
  const tab=pickTab(TOURNAMENT_TABS.filter(([key])=>key!=="quedas"),wantedTab);
  const regs=store.registrations(t.id);
  const base="/admin/torneio/"+t.id;
  const hidden=`${csrf(session)}<input type="hidden" name="id" value="${t.id}">`;
  let content="";
  if(tab==="resumo"){
    const ct=store.counts(t.id),s=store.sales(t.id);
    const paidNotOpen=t.fee_cents>0&&t.status!=="open";
    const rounds=store.officialState(t.id).rounds.length;
    const forming=store.row("SELECT COUNT(*) n FROM squad_rooms WHERE tournament_id=? AND status='open'",t.id).n;
    const money4=t.fee_cents>0?stat(money(s.revenue),"receita bruta",ct.review?"warn":""):stat("Grátis","inscrição");
    content=`<div class="bh-adm-stats bh-flow-stats">${stat(ct.confirmed+"/"+t.capacity,"times confirmados")}${stat(rounds+"/"+t.rounds,"quedas confirmadas")}${stat(forming,"montando a sala")}${money4}</div>
    ${ct.review||ct.pending?`<p class="bh-adm-note">${ct.pending?Number(ct.pending)+" reserva(s) aguardando pagamento. ":""}${ct.review?Number(ct.review)+" pagamento(s) em revisão: veja em Financeiro.":""}</p>`:""}
    ${statusControls(t,hidden,paidNotOpen)}
    ${reviewTeams(t,hidden,regs)}
    ${tournamentExtras(t,hidden)}`;
  }
  if(tab==="inscritos"){
    const regRows=regs.map(r=>`<tr><td>#${r.id}</td><td><b>${h(r.team_name)}</b>
        <div class="bh-hint">${r.players.map(p=>h(p.game_name)).join(", ")}</div></td>
        <td>${h(r.captain_name)}</td><td>${c.status(r.status==="confirmed"?"open":"closed")} ${h(r.status)}</td><td>${h(r.payment_id||"—")}</td>
        <td>${r.status==="pending"?`<form method="post" action="/admin/cancelar-inscricao">${csrf(session)}<input type="hidden" name="id" value="${r.id}">${c.button({label:"Liberar reserva",variant:"ghost",type:"submit"})}</form>`:"—"}</td></tr>`).join("");
    content=`${panel("Equipes inscritas",table("Inscritos",'<th>#</th><th>Equipe</th><th>Capitão</th><th>Situação</th><th>Pagamento</th><th>Ação</th>',regRows,"Nenhuma inscrição ainda.",6),
        {actions:c.button({label:"Exportar CSV",variant:"ghost",href:"/admin/export/"+t.id}),flush:true})}`;
  }
  if(tab==="editar"){
    content=panel("Dados do campeonato",`<form class="bh-admin-form" method="post" action="/admin/editar">${hidden}
      ${field("Nome",'<input class="bh-input" name="title" required value="'+h(t.title)+'">')}
      ${field("Jogo",gameSelect(t.game_id||"legacy",{allowLegacy:true}))}
      ${field("Data e horário (Bahia)",'<input class="bh-input" name="starts_at" type="datetime-local" required value="'+h(require("../../src/security").inputDateTime(t.starts_at))+'">')}
      ${field("Modo",`<select class="bh-input" name="mode">${[["solo","Solo"],["duo","Dupla"],["squad","Equipe"]].map(([m,l])=>opt(m,l,t.mode)).join("")}</select>`)}
      ${field("Jogadores por equipe",'<input class="bh-input" name="team_size" type="number" min="1" max="10" required value="'+t.players_per_team+'">')}
      ${field("Vagas",'<input class="bh-input" name="capacity" type="number" min="2" max="512" required value="'+t.capacity+'">')}
      ${field("Inscrição (R$)",'<input class="bh-input" name="fee" type="number" min="0" step="0.01" required value="'+(t.fee_cents/100).toFixed(2)+'">',"Eventos pagos não abrem enquanto o Mercado Pago estiver desligado.")}
${field("Tipo (aparece na página do jogo)",typeSelect(require("../../src/tournament-types").typeOf(t).id,t.game_id))}
      ${field("Formato da chave",`<select class="bh-input" name="format">${[["quedas","Por quedas (todos na mesma sala, pontos)"],["mata-mata","Mata-mata (chave espelhada)"]].map(([m,l])=>opt(m,l,t.format||"quedas")).join("")}</select>`)}
      ${field("Quedas",'<input class="bh-input" name="rounds" type="number" min="1" max="50" required value="'+t.rounds+'">')}
      ${field("Veículos",'<input class="bh-input" name="vehicle" value="'+h(t.vehicle)+'">')}
      ${field("Prêmio 1º",'<input class="bh-input" name="first" value="'+h(t.prize_first)+'">')}
      ${field("Prêmio 2º",'<input class="bh-input" name="second" value="'+h(t.prize_second)+'">')}
      ${field("Prêmio 3º",'<input class="bh-input" name="third" value="'+h(t.prize_third||"A definir")+'">')}
      ${field("Prêmio MVP",'<input class="bh-input" name="mvp" value="'+h(t.prize_mvp)+'">')}
      ${field("Banner HTTPS",'<input class="bh-input" name="banner" value="'+h(t.banner_url||"")+'">')}
      <div class="bh-adm-form-actions">${c.button({label:"Salvar alterações",type:"submit"})}</div></form>`,
      {hint:"Após a primeira inscrição, não dá para mudar preço, formato ou vagas."});
  }
  if(tab==="financeiro"){
    const finRows=store.financialEvents(t.id).map(e=>`<tr><td>${h(e.payment_id)}</td><td>${h(e.resource_type)}</td><td>${h(e.status)}</td>
        <td class="is-num">${h(money(e.gross_cents||0))}</td><td class="is-num">${h(money(e.fee_cents||0))}</td>
        <td>${h(e.reconciliation_status)}</td><td>${h(e.last_seen_at)}</td></tr>`).join("");
    content=panel("Financeiro",table("Financeiro",'<th>Pagamento</th><th>Tipo</th><th>Status</th><th class="is-num">Bruto</th><th class="is-num">Taxa</th><th>Conciliação</th><th>Visto em</th>',finRows,"Nenhum evento financeiro.",7),
      {hint:"Somente leitura. O painel não aprova pagamentos: a confirmação vem dos eventos autênticos do Mercado Pago.",
       actions:c.button({label:"Exportar financeiro (CSV)",variant:"ghost",href:"/admin/export-financeiro/"+t.id}),flush:true});
  }
  const tabs=tournamentTabs(t,tab,regs.length);
  return shell(session,"events",{title:t.title,pageTitle:"Gestão · "+t.title,eyebrow:`Campeonato #${t.id}`,
    lead:`${gameName(t)} · ${fmtDayTime(t.starts_at)}`,crumbs:[["Campeonatos","/admin/campeonatos"],[t.title]],
    actions:statusOf(t),tabs,content});
}

const SHOP_TABS=[["produtos","Produtos"],["novo","Novo produto"]];
/** /admin/loja — produtos e criação, cada um na sua aba. */
function adminShop(session,wantedTab=""){
  const tab=pickTab(SHOP_TABS,wantedTab);
  const licensing=require("../../src/licensing");
  const catLabel={otimizador:"Otimizador",item:"Item de jogo",moeda:"Moeda gamer"};
  let content="";
  if(tab==="produtos"){
    const prodRows=licensing.products().map(p=>`<tr><td><b>${h(p.name)}</b><div class="bh-hint">#${p.id} · ${h(p.slug)}</div></td>
      <td>${h(catLabel[p.category]||p.category||"Otimizador")}</td>
      <td class="is-num">${h(money(p.price_cents))}</td><td>${c.status(p.active?"open":"closed")}</td>
      <td><form method="post" action="/admin/produto/ativar">${csrf(session)}<input type="hidden" name="id" value="${p.id}">
        <input type="hidden" name="active" value="${p.active?"0":"1"}">${c.button({label:p.active?"Desativar":"Ativar",variant:"ghost",type:"submit"})}</form></td></tr>`).join("");
    content=panel("Catálogo",table("Produtos",'<th>Produto</th><th>Categoria</th><th class="is-num">Preço</th><th>Situação</th><th>Ação</th>',prodRows,"Nenhum produto ainda.",5),
      {actions:c.button({label:"Novo produto",href:"/admin/loja?aba=novo"}),flush:true});
  }
  if(tab==="novo"){
    content=panel("Dados do produto",`<form class="bh-admin-form" method="post" action="/admin/produto">${csrf(session)}
      ${field("Nome",'<input class="bh-input" name="name" required minlength="2" maxlength="80" placeholder="Otimizador PRO">')}
      ${field("Slug (a–z, 0–9, hífen)",'<input class="bh-input" name="slug" required placeholder="otimizador-pro">')}
      ${field("Categoria",`<select class="bh-input" name="category">${opt("otimizador","Otimizador")}${opt("item","Item de jogo")}${opt("moeda","Moeda gamer")}</select>`,"Itens e moedas aparecem como vitrine “Em breve” até a entrega ser definida.")}
      ${field("Preço (R$)",'<input class="bh-input" name="price" type="number" min="0" step="0.01" value="0" required>')}
      ${field("Descrição",'<input class="bh-input" name="description" maxlength="300">')}
      <div class="bh-adm-form-actions">${c.button({label:"Criar produto",type:"submit"})}${c.button({label:"Cancelar",variant:"ghost",href:"/admin/loja"})}</div></form>`);
  }
  return shell(session,"shop",{title:"Loja",pageTitle:"Loja · Painel",lead:"Produtos da vitrine: crie, ative ou desative.",
    tabs:tabsNav("/admin/loja",SHOP_TABS,tab,"Seções da loja"),content});
}

/** /admin/verificados — busca uma conta e concede ou retira o selo. */
function adminVerified(session,query=""){
  const community=require("../../src/community");
  const q=String(query||"").trim().slice(0,80);
  const found=q?community.searchAccounts(q):[];
  const verified=community.verifiedAccounts();
  const toggle=(u,on)=>`<form method="post" action="/admin/verificado">${csrf(session)}<input type="hidden" name="discord_id" value="${h(u.discord_id)}">
    <input type="hidden" name="on" value="${on?"1":"0"}"><input type="hidden" name="q" value="${h(q)}">${c.button({label:on?"Verificar":"Remover selo",variant:on?"":"danger",type:"submit"})}</form>`;
  const who=u=>`<td><a class="bh-adm-link" href="/perfil/${h(u.discord_id)}">${h(u.display_name)}</a><div class="bh-hint">@${h(u.username)} · ${h(u.discord_id)}</div></td>`;
  const foundRows=found.map(u=>`<tr>${who(u)}<td>${u.verified?"Verificado":"Sem selo"}</td><td>${toggle(u,!u.verified)}</td></tr>`).join("");
  const verifiedRows=verified.map(u=>`<tr>${who(u)}<td>${toggle(u,false)}</td></tr>`).join("");
  const content=`${panel("Encontrar jogador",`<form class="bh-adm-inline" method="get" action="/admin/verificados">
        ${field("Nome, @usuário ou ID do Discord",`<input class="bh-input" name="q" required minlength="2" maxlength="80" value="${h(q)}" placeholder="Ex.: henrique">`)}
        ${c.button({label:"Buscar",type:"submit"})}</form>
      ${q?table("Resultado da busca",'<th>Jogador</th><th>Situação</th><th>Ação</th>',foundRows,"Ninguém encontrado com esse nome.",3):""}`,
      {hint:"A pessoa precisa ter entrado no site ao menos uma vez."})}
    ${panel(`Verificados (${verified.length})`,table("Perfis verificados",'<th>Jogador</th><th>Ação</th>',verifiedRows,"Nenhum perfil verificado ainda.",2),{flush:true})}`;
  return shell(session,"verified",{title:"Perfis verificados",pageTitle:"Perfis verificados · Painel",
    lead:"O selo aparece ao lado do nome no perfil. Só a organização concede ou retira, por aqui.",content});
}
/**
 * Programa de afiliados: saques via Pix pedidos pelos jogadores. A organização paga pelo
 * banco (prazo: até 3 dias úteis) e marca aqui. Recusar devolve o valor ao saldo da pessoa.
 */
function adminReferrals(session){
  const referrals=require("../../src/referrals");
  const list=referrals.withdrawalQueue();
  const open=list.filter(w=>w.status==="requested");
  const label={requested:"Aguardando pagamento",paid:"Pago",rejected:"Recusado"};
  const act=(w,status,text,variant)=>`<form method="post" action="/admin/afiliados/saque">${csrf(session)}<input type="hidden" name="id" value="${Number(w.id)}"><input type="hidden" name="status" value="${status}">${c.button({label:text,variant,type:"submit"})}</form>`;
  const rows=list.map(w=>`<tr><td><a class="bh-adm-link" href="/perfil/${h(w.discord_id)}">${h(w.display_name||w.discord_id)}</a><div class="bh-hint">@${h(w.username||"")}</div></td>
    <td class="is-num">${h(referrals.money(w.amount_cents))}</td><td><code>${h(w.pix_key)}</code></td><td>${h(String(w.created_at||"").slice(0,16).replace("T"," "))}</td>
    <td>${h(label[w.status]||w.status)}</td><td>${w.status==="requested"?`<div class="bh-adm-inline">${act(w,"paid","Marcar como pago","")}${act(w,"rejected","Recusar","danger")}</div>`:""}</td></tr>`).join("");
  const total=open.reduce((sum,w)=>sum+Number(w.amount_cents),0);
  const content=`<div class="bh-adm-stats">${stat(open.length,"saques aguardando",open.length?"warn":"")}${stat(referrals.money(total),"a pagar")}</div>
    ${panel("Saques via Pix",table("Saques",'<th>Jogador</th><th>Valor</th><th>Chave Pix</th><th>Pedido em</th><th>Situação</th><th>Ação</th>',rows,"Nenhum saque pedido ainda.",6),
      {hint:`Pague pelo banco em até ${referrals.PAYOUT_DAYS} e depois marque como pago. Recusar devolve o valor ao saldo da pessoa.`,flush:true})}`;
  return shell(session,"referrals",{title:"Afiliados",pageTitle:"Afiliados · Painel",lead:"Saques do programa de afiliados.",content});
}
/** /admin/denuncias — denúncias do chat (dentro da Administração; sem item novo no menu). */
function adminReports(session){
  const social=require("../../src/social");
  const list=social.openReports(100);
  const when=ms=>new Date(Number(ms)).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo",day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit"});
  const act=(r,acao,label,variant)=>`<form method="post" action="/admin/denuncias/decidir">${csrf(session)}<input type="hidden" name="report_id" value="${Number(r.id)}"><input type="hidden" name="acao" value="${acao}">${c.button({label,variant,type:"submit"})}</form>`;
  const cards=list.map(r=>`<li class="bh-adm-report">
      <div class="bh-adm-report-head"><span><b>${h(r.reported.name)}</b> <small>· ${h(r.kindLabel)} · ${h(when(r.created_at))}</small></span>
        <small>${Number(r.total_against)} denúncia(s) contra esta conta${r.muted_until?" · silenciado até "+h(when(r.muted_until)):""}</small></div>
      <blockquote class="bh-adm-report-text">${h(r.body||"(mensagem vazia)")}</blockquote>
      <p class="bh-hint">Denunciado por ${h(r.reporter.name)}${r.reason?": “"+h(r.reason)+"”":""}</p>
      <div class="bh-adm-actions">${act(r,"remove","Remover mensagem","ghost")}${act(r,"mute24","Silenciar 24 h","danger")}${act(r,"mute7d","Silenciar 7 dias","danger")}${act(r,"mutePerm","Silenciar sempre","danger")}${act(r,"dismiss","Descartar","ghost")}</div>
    </li>`).join("");
  const content=panel("Denúncias do chat",list.length?`<ul class="bh-adm-reports">${cards}</ul>`:'<p class="bh-adm-empty">Nenhuma denúncia aberta.</p>',
    {hint:"Silenciar também remove a mensagem. A pessoa silenciada não consegue mandar mensagens nem convites até o prazo acabar."});
  return shell(session,"home",{title:"Denúncias do chat",pageTitle:"Denúncias · Painel",crumbs:[["Administração","/admin"],["Denúncias"]],
    lead:"Mensagens que os jogadores denunciaram nas conversas privadas e nos canais das guildas.",content});
}
module.exports={shell,panel,stat,table,csrf,tabsNav,adminReports,adminDashboard,adminTournaments,adminTournamentNew,adminTournament,adminScore,adminShop,adminVerified,adminReferrals};
