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
const {assetUrl}=require("../../src/static-assets");
const {GAMES,findGame}=require("../../src/games");
const store=require("../../src/store");
const {html:h,money,fmtDate,fmtDayTime,fmtRoundTime,fmtSqlTime}=require("../../src/security");

const csrf=s=>`<input type="hidden" name="csrf" value="${h(s.csrf)}">`;
const opt=(v,l,sel)=>`<option value="${h(v)}"${sel===v?" selected":""}>${h(l)}</option>`;
const field=(label,input,hint)=>`<div class="bh-field"><label>${h(label)}</label>${input}${hint?`<p class="bh-hint">${h(hint)}</p>`:""}</div>`;
/**
 * Tipo de campeonato: com o jogo definido, só os tipos dele; sem jogo, um grupo por estilo de jogo.
 * preferGenre: no modo agrupado, marca o tipo só no grupo desse estilo (ids como "eliminatoria" existem nos dois).
 */
function typeSelect(selected,gameId,preferGenre=null){
  const tt=require("../../src/tournament-types");
  // data-format (P6): o script do formulário esconde o Formato da chave quando o tipo já decide a chave.
  const row=(x,genre)=>`<option data-format="${h(x.format||"")}" value="${h(x.id)}"${(!preferGenre||genre===preferGenre)&&selected===x.id?" selected":""}>${h(x.name+" — "+x.text)}</option>`;
  if(gameId&&gameId!=="legacy")return `<select class="bh-input" name="category">${tt.typesFor(gameId).map(x=>row(x)).join("")}</select>`;
  const groups={};
  for(const g of GAMES)(groups[tt.genreOf(g.id)]||(groups[tt.genreOf(g.id)]=[])).push(g.name);
  return `<select class="bh-input" name="category">${Object.entries(groups).map(([genre,names])=>
    `<optgroup data-genre="${h(genre)}" label="${h(names.join(", "))}">${tt.typesFor(genre==="fps"?"valorant":"free-fire").map(x=>row(x,genre)).join("")}</optgroup>`).join("")}</select>`;
}
/** locked (P6): select desligado e SEM name (o valor vai num hidden ao lado); data-genre liga o jogo aos tipos no script. */
function gameSelect(selected="",{allowLegacy=false,locked=false}={}){
  const tt=require("../../src/tournament-types");
  const list=(allowLegacy&&selected==="legacy"?[{id:"legacy",name:"Jogo não definido"}]:[]).concat(GAMES);
  return `<select class="bh-input"${locked?" disabled":' name="game" required'} data-camp-game>${!selected?'<option value="" disabled selected>Escolha o jogo</option>':""}${list.map(g=>
    `<option data-genre="${h(tt.genreOf(g.id))}" value="${h(g.id)}"${selected===g.id?" selected":""}>${h(g.name)}</option>`).join("")}</select>`;
}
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
ICONS.cofre='<rect x="3" y="5" width="18" height="15" rx="2"/><circle cx="12" cy="12.5" r="3"/><path d="M12 9.5v-1M15 12.5h1M7 20v1M17 20v1"/>';
const NAV_PAINEL=[
  ["home","Administração","/admin",ICONS.home],
  ["shop","Loja","/admin/loja",ICONS.shop],
  ["hermes","Optimizer","/admin/hermes",'<path d="M13 3 5 13.5h6L10.5 21 19 10h-6z"/>'],
  // HIDRA Security (dono, 16 Dez 2026): quem tem o Hidra Controle e dias grátis, igual ao Optimizer.
  ["security","Security","/admin/security",'<path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.2 7.5 9.5 4.3-1.3 7.5-4.9 7.5-9.5V6z"/>'],
  ["verified","Verificados","/admin/verificados",ICONS.verified],
  ["referrals","Afiliados","/admin/afiliados",ICONS.referrals],
  ["reports","Denúncias","/admin/denuncias",'<path d="M5 21V4.5"/><path d="M5 5h11.5l-2 3.8 2 3.7H5"/>'],
  ["situacoes","Resolver situação","/admin/situacoes",'<path d="M12 3v18M5 7h14M5 7l-3 7h6zM19 7l-3 7h6zM8 21h8"/>'],
  // Funções de cada jogo (dono, 2 Jan 2027): liga Partida Valendo, Diário etc. por jogo, sem reiniciar.
  ["jogos","Jogos","/admin/jogos",'<rect x="2.5" y="7" width="19" height="11" rx="4"/><path d="M7.5 10.5v4M5.5 12.5h4M15.5 11.5h.01M18 13.5h.01"/>'],
  ["valendo","Partidas valendo","/admin/valendo",'<path d="M14.5 17.5 3 6V3h3l11.5 11.5M13 19l6-6M16 16l4 4M19 21l2-2"/>'],
];
const NAV_CAMP=[
  ["events","Campeonatos","/admin/campeonatos",ICONS.events],
  ["new","Novo campeonato","/admin/campeonatos/novo",ICONS.new],
  ["api","API dos jogos","/admin/campeonatos/api",'<path d="M8 9 4 12l4 3"/><path d="m16 9 4 3-4 3"/><path d="m13.5 6-3 12"/>'],
];
const isCampArea=active=>active==="events"||active==="new"||active==="api";
// Hidra AC é uma área própria, igual a Campeonatos (dono, 2026-12-02): menu lateral só dele.
// Dono, 2026-12-03: o dia a dia (telas, alertas...) em destaque no topo; o que é configuração fica separado embaixo.
const NAV_HIDRA=[
  ["hidra-ao-vivo","Ao vivo","/admin/hidra",'<circle cx="12" cy="12" r="3"/><path d="M5.6 5.6a9 9 0 0 0 0 12.8M18.4 5.6a9 9 0 0 1 0 12.8M8.5 8.5a5 5 0 0 0 0 7M15.5 8.5a5 5 0 0 1 0 7"/>'],
  ["hidra-telas","Telas","/admin/hidra?aba=telas",'<rect x="3.5" y="5" width="7.5" height="6" rx="1"/><rect x="13" y="5" width="7.5" height="6" rx="1"/><rect x="3.5" y="13" width="7.5" height="6" rx="1"/><rect x="13" y="13" width="7.5" height="6" rx="1"/>'],
  ["hidra-alertas","Alertas","/admin/hidra?aba=alertas",'<path d="M12 4 21 19H3z"/><path d="M12 10v4M12 16.5v.5"/>'],
  ["hidra-jogadores","Jogadores","/admin/hidra?aba=jogadores",'<circle cx="9" cy="8" r="3.2"/><path d="M3.5 19c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5"/><circle cx="17" cy="9" r="2.4"/><path d="M15.5 14.2c2.6.2 4.4 1.8 5 4.8"/>'],
  ["hidra-banidos","Banidos","/admin/hidra?aba=banidos",'<circle cx="12" cy="12" r="8.5"/><path d="M6 6l12 12"/>'],
  ["--","Configurações"],
  ["hidra-regras","Regras","/admin/hidra?aba=regras",'<path d="M8 6 3 12l5 6M16 6l5 6-5 6M13.5 4l-3 16"/>'],
  ["hidra-assinaturas","Assinaturas","/admin/hidra?aba=assinaturas",'<path d="M4 7h16M4 12h10M4 17h7"/><circle cx="17.5" cy="16.5" r="3"/><path d="M19.6 18.6 21 20"/>'],
  ["hidra-auditoria","Auditoria","/admin/hidra?aba=auditoria",'<path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.2 7.5 9.5 4.3-1.3 7.5-4.9 7.5-9.5V6z"/><path d="m8.8 12 2.2 2.2 4.2-4.4"/>'],
  ["hidra-cofre","Cofre de cheats","/admin/hidra?aba=cofre",'<rect x="4" y="5" width="16" height="15" rx="2"/><circle cx="12" cy="12.5" r="3"/><path d="M12 9.5V8M12 17v-1.5M4 9h-1M4 16h-1"/>'],
  ["hidra-manual","Manual da staff","/admin/hidra?aba=manual",'<path d="M5 4.5h9.5A2.5 2.5 0 0 1 17 7v12.5H7.5A2.5 2.5 0 0 1 5 17z"/><path d="M17 7h2v14H7.5"/><path d="M8.5 8.5h5M8.5 12h5"/>'],
  ["hidra-piloto","Piloto","/admin/hidra?aba=piloto",'<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4h6v3H9z"/><path d="m9 13 2 2 4-4"/>'],
];
function hidraBadges(){
  try{return {"hidra-alertas":require("../../src/hidra-ac").countOpenAlerts()};}catch{return {};}
}
const isHidraArea=active=>String(active).startsWith("hidra");

/**
 * Moldura de todas as telas do painel: menu lateral + cabeçalho + conteúdo.
 * crumbs: [[rótulo, endereço?]]; actions: HTML de botões no cabeçalho; tabs: HTML de abas.
 */
/** side:false = página de detalhe em tela cheia, sem o menu lateral (ex.: jogador do Hidra; dono, 2026-12-02). */
/** flash (P7): aviso "Alterações salvas." etc., já em HTML (use flashHtml), logo acima do conteúdo. */
const ICON_SAIR='<path d="M14 4h4.5A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5H14"/><path d="M10 16.5 5.5 12 10 7.5M5.5 12H15"/>';
/** Logo do Hidra no topo do menu do lado: é o botão que recolhe/abre o menu (dono, 2026-12-04). */
function hidraBrand(closed){
  const t=closed?"Abrir o menu":"Recolher o menu";
  return `<button type="button" class="bh-hd-brand" data-hd-side-toggle aria-controls="bh-hd-menu" aria-expanded="${closed?"false":"true"}" aria-label="Hidra AC: ${t.toLowerCase()}" title="${t}">
    <img src="${assetUrl("images/hidra-emblema.webp")}" alt="" width="176" height="176">
    <span class="bh-hd-brand-txt"><small>Black Hole</small><strong>Hidra AC</strong></span>
    <svg class="bh-hd-brand-arrow" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="m14.5 6-6 6 6 6"/></svg></button>`;
}
function shell(session,active,{title,titleIcon="",head=true,lead="",eyebrow,crumbs=[],actions="",tabs="",content,pageTitle,scripts=[],styles=[],side=true,flash=""}){
  const camp=isCampArea(active),hidraArea=isHidraArea(active);
  const sideClosed=hidraArea&&side&&require("../../src/request-context").current()?.hdSide==="fechado";
  if(eyebrow==null)eyebrow=camp?"Campeonatos · organização":hidraArea?"Hidra AC · anti-cheat":"Painel da organização";
  // Contadores no menu do Hidra (alertas abertos) para a staff ver de longe.
  const badge=hidraArea?hidraBadges():(!camp?(()=>{try{return {reports:require("../../src/social").countOpenReports(),valendo:require("../../src/partida-valendo").pendentesStaff(),situacoes:require("../../src/situacoes").pendentes()};}catch{return {};}})():{});
  // Cofre (dono, 2026-12-03): só quem pode abrir o cofre vê o item; o endereço secreto não aparece para mais ninguém.
  let painel=NAV_PAINEL;
  if(!camp&&!hidraArea){try{const cofre=require("../../src/cofre");const pode=cofre.allowed(session&&session.userId);
    // Financeiro e Jogadores ficam dentro dele, como abas (dono, 27 Dez 2026).
    if(cofre.base()&&pode)painel=[...painel,["cofre","Cofre",cofre.base(),ICONS.cofre]];}catch{/* sem cofre */}
    // Diário separado do resto (dono, 30 Dez 2026): o painel do mediador e, só para o dono, quem é mediador.
    painel=[...painel,["--","Diário"],["diario","Painel do mediador","/jogo/el-rush/mediador",ICONS.events]];
    try{if(require("../../src/diario").dono(session&&session.userId))painel.push(["mediadores","Mediadores","/admin/mediadores",ICONS.referrals],["--","Carteira"],["boxes","Boxes","/admin/boxes",'<path d="M5.5 4h13L21 9v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9zM3 9h18M9.5 9v4.5h5V9"/>']);}catch{/* sem Diário */}}
  const nav=(camp?NAV_CAMP:hidraArea?NAV_HIDRA:painel).map(([key,label,url,paths])=>key==="--"?`<span class="bh-adm-nav-group">${h(label)}</span>`
    :`<a href="${url}"${key===active?' aria-current="page"':""}${hidraArea?` title="${h(label)}" aria-label="${h(label)}${badge[key]?" ("+Number(badge[key])+")":""}" data-tip="${h(label)}"`:""}>${icon(paths)}<span>${h(label)}</span>${badge[key]?`<em class="bh-adm-nav-badge">${Number(badge[key])>99?"99+":Number(badge[key])}</em>`:""}</a>`).join("");
  const trail=crumbs.length?`<nav class="bh-adm-crumbs" aria-label="Você está em">${crumbs.map(([label,url])=>url?`<a href="${h(url)}">${h(label)}</a>`:`<span aria-current="page">${h(label)}</span>`).join('<span aria-hidden="true">/</span>')}</nav>`:"";
  const body=`<div class="bh-adm${hidraArea?" bh-adm--hidra":camp?" bh-adm--camp":""}"><div class="bh-adm-shell${side?"":" bh-adm-shell--full"}${sideClosed?" is-side-closed":""}">
    ${side?`<aside class="bh-adm-side${hidraArea?" bh-hd-side":""}" id="bh-hd-menu">
      ${hidraArea?hidraBrand(sideClosed):`<div class="bh-adm-brand"><span>BLACK HOLE</span><strong>${camp?"Campeonatos":"Painel"}</strong></div>`}
      <nav class="bh-adm-nav" aria-label="${camp?"Seções de campeonatos":hidraArea?"Seções do Hidra AC":"Seções do painel"}">${nav}</nav>
      ${hidraArea?`<a class="bh-hd-exit" href="/admin" title="Sair do Hidra" data-tip="Sair do Hidra">${icon(ICON_SAIR)}<span>Sair do Hidra</span></a>`:""}
      <p class="bh-adm-who">Organização<b>${h(session.username||"conta verificada")}</b></p>
    </aside>`:""}
    <div class="bh-adm-main">
      ${head?`<header class="bh-adm-head">${trail}
        <div class="bh-adm-head-row"><div class="bh-adm-title">${eyebrow?`<span class="bh-adm-eyebrow">${h(eyebrow)}</span>`:""}<h1>${titleIcon}${h(title)}</h1>${lead?`<p>${h(lead)}</p>`:""}</div>
          ${actions?`<div class="bh-adm-actions">${actions}</div>`:""}</div>
        ${tabs}
      </header>`:""}
      ${flash}${content}
    </div></div></div>`;
  // Área do Hidra (dono, 2026-12-04): sem o menu do site nem "BLACK HOLE ESPORTS". A logo do Hidra fica DENTRO do menu do lado
  // e recolhe o menu num trilho de ícones (mais espaço na tela); clicar de novo abre. Telas cheias (sem menu): só a logo, que volta ao Ao vivo.
  const top=hidraArea?(side?"":`<header class="bh-hd-top"><a class="bh-hd-top-logo" href="/admin/hidra" title="Voltar ao Ao vivo"><img src="${assetUrl("images/hidra-emblema.webp")}" alt="" width="176" height="176"><span>Hidra AC</span></a></header>`):null;
  return c.page({title:pageTitle||title,body,motion:false,styles:["admin.css",...styles],scripts,top});
}
const panel=(title,inner,{hint="",actions="",flush=false}={})=>`<section class="bh-adm-panel${flush?" bh-adm-panel--flush":""}"><div class="bh-adm-panel-head"><div><h2>${h(title)}</h2>${hint?`<p>${h(hint)}</p>`:""}</div>${actions?`<div class="bh-adm-actions">${actions}</div>`:""}</div>${inner}</section>`;
const stat=(value,label,tone="")=>`<div class="bh-adm-stat"${tone?` data-tone="${tone}"`:""}><b class="bh-num">${h(String(value))}</b><span>${h(label)}</span></div>`;
const table=(label,head,rows,empty,cols)=>`<div class="bh-table-scroll" tabindex="0" role="region" aria-label="${h(label)}"><table class="bh-table"><thead><tr>${head}</tr></thead><tbody>${rows||`<tr><td colspan="${cols}" class="bh-adm-empty-row">${h(empty)}</td></tr>`}</tbody></table></div>`;
const tabsNav=(base,list,current,label)=>`<nav class="bh-adm-tabs" aria-label="${h(label)}">${list.map(([key,text,count])=>`<a href="${base}${key===list[0][0]?"":"?aba="+key}"${key===current?' aria-current="page"':""}>${h(text)}${count!=null?`<span>${Number(count)}</span>`:""}</a>`).join("")}</nav>`;
const pickTab=(list,wanted)=>list.some(([key])=>key===wanted)?wanted:list[0][0];

// ---- Retorno depois de cada ação (P7) ----
// O servidor redireciona com ?ok=<código> (e &n=<queda>); aqui só códigos conhecidos viram texto.
// Código desconhecido não mostra nada: o texto nunca vem da URL.
const ADM_FLASH={
  "premio-pago":"Pr\u00eamio pago: o valor j\u00e1 est\u00e1 na carteira de cada jogador.",
  "premio-revertido":"Pagamento do pr\u00eamio revertido.",
  "criado":"Campeonato criado. Confira os dados e publique quando estiver pronto.",
  "todos-jogos":"Campeonatos de teste criados em todos os jogos, com inscrições abertas e modo teste ligado.",
  "todos-jogos-parcial":"Campeonatos de teste criados, mas alguns jogos ficaram como rascunho. Confira na lista.",
  "salvo":"Alterações salvas.",
  "escalacao":"Escalação salva.",
  "inscricoes-abertas":"Inscrições abertas.",
  "inscricoes-fechadas":"Campeonato iniciado.",
  "excluido":"Campeonato excluído.",
  "confirmado":"Time confirmado.",
  "recusado":"Time recusado.",
  "teste-on":"Modo teste ligado.",
  "teste-off":"Modo teste desligado.",
  "sala":"Sala do jogo salva.",
  "liberada":"Reserva liberada.",
  "cronograma":"Cronograma salvo.",
  "regras":"Regras de pontuação salvas.",
  "resultado":"Resultado salvo.",
  "resultado-apagado":"Resultado apagado.",
  "publicada":"Queda confirmada.",
  "queda-reaberta":"Queda reaberta para correção.",
  "final-publicado":"Resultado final publicado.",
  "final-reaberto":"Resultado final desfeito: campeonato em andamento.",
  "reaberto":"Campeonato reaberto.",
  "finalizado":"Campeonato finalizado. O campeão já está no site.",
};
/**
 * Texto do aviso. msg={ok,n} vem da URL. t (opcional) é o campeonato: com ele, "queda" diz qual
 * é a próxima queda ainda não confirmada ("Agora a Queda 3."), se existir.
 */
function flashText(msg,t=null){
  if(!msg||typeof msg!=="object")return "";
  const code=String(msg.ok||"");
  if(code==="queda"||code==="comecou"){
    const n=Number(msg.n);
    if(msg.n==null||msg.n===""||!Number.isSafeInteger(n)||n<1||n>999)return "";
    if(code==="comecou")return "Queda "+n+" marcada como ao vivo.";
    let next="";
    if(t&&Number.isSafeInteger(Number(t.rounds))){
      let done=new Set();
      try{done=new Set(store.officialState(t.id).rounds.map(r=>Number(r.round_no)));}catch{done=new Set([n]);}
      done.add(n);
      for(let k=1;k<=Number(t.rounds);k++)if(!done.has(k)){next=" Agora a Queda "+k+".";break;}
    }
    return "Queda "+n+" confirmada."+next;
  }
  return Object.prototype.hasOwnProperty.call(ADM_FLASH,code)?ADM_FLASH[code]:"";
}
function flashHtml(msg,t=null){
  const text=flashText(msg,t);
  return text?`<p class="bh-adm-flash" role="status">${h(text)}</p>`:"";
}
/**
 * Erro dentro do painel (P7): em vez da página antiga (que leva para a home), a mesma moldura
 * do painel com o motivo e um caminho de volta. Os campos podem voltar vazios (no-store): não prometemos o contrário.
 */
function adminErrorScreen(session,{message,status,backUrl="/admin/campeonatos",backLabel="Ir para Campeonatos",active="events",crumbs}={}){
  const area=crumbs||[["Campeonatos","/admin/campeonatos"]];
  const inner=`<div class="bh-adm-error"><p class="bh-adm-error-msg">${h(message||"Não foi possível concluir.")}</p>
    <p class="bh-hint">Nada foi alterado. Volte, ajuste e tente de novo.</p>
    <div class="bh-adm-form-actions">${c.button({label:"Voltar",href:backUrl,data:{"bh-back":true}})}${c.button({label:backLabel,variant:"ghost",href:backUrl})}</div></div>`;
  return shell(session,active,{title:"Não deu para concluir",pageTitle:"Erro · Painel",
    crumbs:[...area,["Erro"]],content:panel(Number(status)===404?"Não encontrado":"O que aconteceu",inner)});
}
const isBracket=t=>(t.format||"quedas")==="mata-mata";
/**
 * Campeão da chave (só mata-mata já iniciado); null enquanto a final não tiver vencedor.
 * Só conta final jogada de verdade (brackets.build já ignora o BYE de quem está sozinho na chave).
 * Guardado por objeto do campeonato: a mesma página pergunta várias vezes (selo, cabeçalho, passo a passo).
 */
const championCache=new WeakMap();
function bracketChampion(t){
  if(!isBracket(t)||t.status!=="closed")return null;
  if(championCache.has(t))return championCache.get(t);
  const champ=require("../../src/brackets").build(t.id).champion;
  championCache.set(t,champ);
  return champ;
}
/**
 * Fase real do campeonato (o selo do cabeçalho e da lista). "closed" no banco quer dizer
 * "iniciado": em andamento, quedas concluídas ou finalizado — nunca "Inscrições encerradas".
 */
function phaseOf(t,official){
  if(t.status!=="closed")return c.status(t.status);
  official=official||store.officialState(t.id);
  const pill=(state,text)=>'<span class="bh-status" data-state="'+state+'">'+h(text)+'</span>';
  if(official.published)return pill("done","Finalizado");
  if(isBracket(t)){
    // Mata-mata: o campeão sai da chave (setWinner não publica nada em official_tournaments).
    const champ=bracketChampion(t);
    return champ?pill("done","Campeão: "+champ.name):pill("live","Em andamento");
  }
  const done=new Set(official.rounds.map(r=>r.round_no));
  let next=1;while(done.has(next)&&next<=t.rounds)next++;
  return next<=t.rounds?pill("live","Em andamento · Queda "+next+" de "+t.rounds):pill("live","Quedas concluídas · falta finalizar");
}
/** Times que ainda montam a sala (não entraram no campeonato). */
const formingCount=t=>Number(store.row("SELECT COUNT(*) n FROM squad_rooms WHERE tournament_id=? AND status='open'",t.id).n)||0;
const modeLabel=t=>t.mode==="solo"?"Solo":t.mode==="duo"?"Dupla":"Equipe de "+Number(t.players_per_team||4);
const undefinedPrize=v=>!String(v||"").trim()||String(v).trim()==="A definir";
/**
 * Cabeçalho do campeonato (P2): o selo da fase e, fora do rascunho, "Ver página pública" e
 * "Copiar divulgação". O texto da divulgação é montado aqui e o link vai para a página do
 * campeonato (nunca para o placar, que é fechado para quem não está inscrito).
 */
function headerActions(t,official){
  official=official||(t.status==="closed"?store.officialState(t.id):null);
  const pill=phaseOf(t,official||undefined);
  if(t.status!=="open"&&t.status!=="closed")return pill;
  const {config}=require("../../src/config");
  const done=t.status==="closed"&&(Boolean(official&&official.published)||Boolean(bracketChampion(t)));
  const lines=[t.status==="open"?"Inscrições abertas":done?"Resultado final no ar":"Rolando agora · acompanhe",
    t.title,gameName(t),fmtDayTime(t.starts_at)];
  if(t.status==="open"){const free=Math.max(0,Number(t.capacity)-Number(store.counts(t.id).confirmed));lines.push(free+(free===1?" vaga livre":" vagas livres"));}
  lines.push("Inscrição: "+(t.fee_cents>0?money(t.fee_cents):"Grátis"));
  if(!undefinedPrize(t.prize_first))lines.push("Prêmio 1º: "+String(t.prize_first).trim());
  lines.push(String(config.publicBaseUrl||"").replace(/\/+$/,"")+"/torneio/"+t.id);
  const text=lines.filter(Boolean).join("\n");
  return pill+c.button({label:"Ver página pública",variant:"ghost",href:"/torneio/"+t.id})
    +c.button({label:"Copiar divulgação",variant:"ghost",data:{"bh-copy":text,"bh-copy-ok":"Divulgação copiada!"}});
}
/**
 * Checklist "Pronto para começar?" (P2), só com inscrições abertas. Não bloqueia nada: mostra
 * o que falta e onde resolver. level: need (falta de verdade), warn (cuidado), tip (dica).
 * confirm: entra no aviso do Iniciar; short: a frase curta usada nesse aviso.
 */
function readiness(t,ct,forming,regs){
  if(t.status!=="open")return [];
  ct=ct||store.counts(t.id);
  if(forming==null)forming=formingCount(t);
  const test=Number(t.test_mode)===1;
  const base="/admin/torneio/"+t.id;
  const items=[];
  const n=Number(ct.confirmed)||0,min=test?1:2;
  items.push({key:"times",level:"need",ok:n>=min,confirm:true,href:"#conferir-times",
    text:n>=min?n+" de "+Number(t.capacity)+(Number(t.capacity)===1?" time confirmado":" times confirmados")
      :(n===0?"Nenhum time confirmado":"Só "+n+" time confirmado")+": o mínimo é "+min,
    short:(n===0?"nenhum time confirmado":"só "+n+(n===1?" time confirmado":" times confirmados"))+" (mínimo "+min+")"});
  // Sem time confirmado não há o que conferir: o item "Times completos" daria falsa impressão de pronto.
  if(!test&&n>0){
    const size=Number(t.players_per_team||4);
    const list=(regs||store.registrations(t.id)).filter(r=>r.status==="confirmed"&&(r.players||[]).length<size);
    const k=list.length;
    const names=list.slice(0,2).map(r=>r.team_name+" ("+(r.players||[]).length+" de "+size+")").join(", ")+(k>2?" +"+(k-2):"");
    items.push({key:"incompletos",level:"need",ok:k===0,confirm:true,href:"#conferir-times",
      text:k===0?"Times completos":k+(k===1?" time incompleto: ":" times incompletos: ")+names,
      short:k+(k===1?" time incompleto":" times incompletos")});
  }
  if(forming>0)items.push({key:"salas",level:"need",ok:false,href:"#conferir-times",
    text:forming+(forming===1?" time ainda montando a sala: fica de fora se você iniciar":" times ainda montando a sala: ficam de fora se você iniciar")});
  const pend=Number(ct.pending)||0;
  if(pend>0)items.push({key:"reservas",level:"need",ok:false,confirm:true,href:base+"?aba=inscritos",
    text:pend+(pend===1?" reserva aguardando pagamento: trava":" reservas aguardando pagamento: travam")+" o lançamento das quedas. Libere em Inscritos.",
    short:pend+(pend===1?" reserva aguardando pagamento":" reservas aguardando pagamento")});
  const pass=String(t.room_password||"").trim();
  items.push({key:"senha",level:"tip",ok:Boolean(pass),confirm:true,href:"#sala-do-jogo",
    text:pass?"Senha da sala salva":"Sem senha da sala: os times não vão ver como entrar",short:"sem senha da sala"});
  if(test)items.push({key:"teste",level:"warn",ok:false,confirm:true,href:"#modo-teste",
    text:"Modo teste ligado: times de 1 jogador entram. Desligue se for campeonato de verdade.",short:"modo teste ligado"});
  const at=Date.parse(t.starts_at);
  if(Number.isFinite(at)){
    const diff=at-Date.now();
    if(diff>0){
      const mins=Math.max(1,Math.round(diff/60000)),hours=Math.round(diff/3600000);
      const left=mins<60?mins+" min":hours<48?hours+" h":Math.round(diff/86400000)+" dias";
      items.push({key:"horario",level:"tip",ok:true,text:"Começa "+fmtDayTime(t.starts_at)+" · em "+left});
    }else items.push({key:"horario",level:"warn",ok:false,href:base+"?aba=editar",text:"Horário já passou ("+fmtDayTime(t.starts_at)+")"});
  }
  // Mata-mata não usa pontos: a regra de pontuação só aparece no formato por quedas.
  if(!isBracket(t)){
    const rules=require("../../src/scoring").scoringRules(t);
    const p=i=>Number(rules.placements[i]||0);
    items.push({key:"regras",level:"tip",ok:true,href:base+"/pontuacao?secao=regras",link:"Ajustar",
      text:"Pontos: 1º "+p(1)+" · 2º "+p(2)+" · 3º "+p(3)+" · abate "+Number(rules.killPoints)+(Number(rules.deathPenalty)>0?" · morte -"+Number(rules.deathPenalty):"")});
    // Cronograma (P4): a queda 1 com horário já aparece para os times na página do campeonato.
    const first=store.roundsForTournament(t.id)[0];
    const when=first?fmtRoundTime(first.scheduled_at):"";
    items.push({key:"cronograma",level:"tip",ok:Boolean(when),href:base+"/pontuacao?secao=cronograma",link:when?"Ajustar":"Definir",
      text:when?"Horário das quedas: "+first.label+" · "+when:"Horário das quedas ainda não definido"});
  }
  const prizesOk=![t.prize_first,t.prize_second,t.prize_third].some(undefinedPrize);
  items.push({key:"premios",level:"tip",ok:prizesOk,href:base+"?aba=editar",text:prizesOk?"Prêmios definidos":"Prêmios ainda \"A definir\""});
  return items;
}
function readinessList(items){
  if(!items.length)return "";
  const ready=items.filter(i=>i.ok).length;
  // Mesmo critério do aviso do Iniciar (startConfirmAttrs): item com confirm que não está ok
  // (ex.: sem senha da sala) tira o "Tudo pronto", para não dizer pronto e depois "Iniciar mesmo assim?".
  const allGood=items.every(i=>i.ok||(i.level==="tip"&&!i.confirm));
  const li=i=>'<li data-ok="'+(i.ok?"1":"0")+'" data-level="'+h(i.level)+'"><span aria-hidden="true">'+(i.ok?"✓":"!")+'</span><span class="bh-visually-hidden">'+(i.ok?"ok":"atenção")+'</span> '
    +'<span>'+h(i.text)+(i.href&&(!i.ok||i.link)?' <a class="bh-adm-link" href="'+h(i.href)+'">'+h(i.link||"Resolver")+'</a>':"")+'</span></li>';
  return '<div class="bh-flow-check"><p><b>'+(allGood?"Tudo pronto para começar":"Pronto para começar?")+'</b> '+ready+' de '+items.length+' prontos</p><ul>'+items.map(li).join("")+'</ul></div>';
}
/**
 * Atributos data-bh-confirm do botão Iniciar (fecha as inscrições). Com pendência, o aviso começa
 * por "Atenção: ..." e o título vira "Iniciar mesmo assim?". Só texto (h()), sem HTML. Usado também
 * no "Iniciar campeonato" da tela de quedas.
 */
function startConfirmAttrs(t,ct,forming,regs){
  if(t.status!=="open")return "";
  ct=ct||store.counts(t.id);
  if(forming==null)forming=formingCount(t);
  const issues=readiness(t,ct,forming,regs).filter(i=>!i.ok&&i.confirm).map(i=>i.short||i.text);
  const n=Number(ct.confirmed)||0;
  const text=(issues.length?"Atenção: "+issues.join("; ")+". ":"")
    +n+(n===1?" time inscrito":" times inscritos")+". As inscrições fecham e os times ficam travados."
    +(forming?" "+forming+(forming===1?" time ainda montando a sala fica de fora.":" times ainda montando a sala ficam de fora."):"");
  return ' data-bh-confirm="'+h(text)+'" data-bh-confirm-title="'+(issues.length?"Iniciar mesmo assim?":"Iniciar o campeonato?")+'" data-bh-confirm-ok="Iniciar campeonato"';
}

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

/**
 * /admin — Administração (refeita, dono 4 Dez 2026): o resumo do dia. Quatro números que mudam de verdade
 * (vendas, Hermes, Hidra, dinheiro para decidir), uma fila única do que pede ação e as últimas movimentações.
 * Só LÊ dados para mostrar: nada aqui movimenta dinheiro. Cada leitura tem fallback, então um módulo fora do ar
 * não derruba a tela. Campeonatos e o Hidra continuam nas áreas próprias.
 */
const DASH_ICON={
  sale:'<path d="M4.5 8h15l-1 11.5h-13z"/><path d="M9 8V6.5a3 3 0 0 1 6 0V8"/>',
  hermes:'<path d="M13 3 5 13.5h6L10.5 21 19 10h-6z"/>',
  hidra:'<path d="M12 3.2 19 6v5.4c0 4.3-2.9 7.9-7 9.4-4.1-1.5-7-5.1-7-9.4V6z"/><path d="M12 8.5v4M12 15.5v.4"/>',
  money:'<rect x="3" y="6.5" width="18" height="11" rx="2"/><circle cx="12" cy="12" r="2.6"/><path d="M6.5 9.5v5M17.5 9.5v5"/>',
  flag:'<path d="M5 21V4.5"/><path d="M5 5h11.5l-2 3.8 2 3.7H5"/>',
  deposit:'<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5"/><path d="M5 19.5h14"/>',
  withdraw:'<path d="M12 15V4M7.5 8.5 12 4l4.5 4.5"/><path d="M5 19.5h14"/>',
  queue:'<path d="M4 6h11M4 12h11M4 18h7"/><path d="m15.5 17 2 2 3.5-4"/>',
  ok:'<circle cx="12" cy="12" r="8.5"/><path d="m8.3 12.3 2.5 2.5 4.9-5.2"/>',
};
function dashData(session){
  const safe=(fn,fallback)=>{try{return fn();}catch{return fallback;}};
  // Início de hoje no horário de Brasília (UTC-3), no formato UTC que o SQLite grava em CURRENT_TIMESTAMP.
  const TODAY="datetime(date('now','-3 hours'),'+3 hours')";
  const sum=(sql)=>safe(()=>{const r=store.row(sql);return {n:Number(r.n)||0,v:Number(r.v)||0};},{n:0,v:0});
  const name=r=>String(r.display_name||r.username||"Jogador");
  const cofreUrl=safe(()=>{const cf=require("../../src/cofre");return cf.base()&&cf.allowed(session&&session.userId)?cf.base():"";},"");
  const feed=[
    ...safe(()=>store.all(`SELECT o.price_cents v,o.paid_at t,p.name item,u.display_name,u.username FROM orders o JOIN products p ON p.id=o.product_id
      LEFT JOIN user_accounts u ON u.discord_id=o.discord_id WHERE o.status='paid' AND o.paid_at IS NOT NULL ORDER BY o.paid_at DESC LIMIT 8`),[])
      .map(r=>({kind:"sale",title:r.item,text:"Venda · "+name(r),v:r.v,t:r.t})),
    ...safe(()=>store.all(`SELECT d.amount_cents v,d.approved_at t,u.display_name,u.username FROM wallet_deposits d LEFT JOIN user_accounts u ON u.discord_id=d.discord_id
      WHERE d.status='approved' AND d.approved_at IS NOT NULL ORDER BY d.approved_at DESC LIMIT 8`),[])
      .map(r=>({kind:"deposit",title:"Depósito na carteira",text:name(r),v:r.v,t:r.t})),
    ...safe(()=>store.all(`SELECT w.amount_cents v,w.created_at t,u.display_name,u.username FROM referral_withdrawals w LEFT JOIN user_accounts u ON u.discord_id=w.discord_id
      ORDER BY w.id DESC LIMIT 8`),[])
      .map(r=>({kind:"withdraw",title:"Saque pedido",text:name(r),v:r.v,t:r.t})),
  ].filter(x=>x.t).sort((a,b)=>String(b.t).localeCompare(String(a.t))).slice(0,8);
  return {
    today:sum(`SELECT COUNT(*) n,COALESCE(SUM(price_cents),0) v FROM orders WHERE status='paid' AND paid_at>=${TODAY}`),
    week:sum("SELECT COUNT(*) n,COALESCE(SUM(price_cents),0) v FROM orders WHERE status='paid' AND paid_at>=datetime('now','-7 days')"),
    hermes:safe(()=>require("../../src/hermes-licenca").activeCount(),null),
    alerts:safe(()=>Number(require("../../src/hidra-ac").countOpenAlerts())||0,0),
    suspects:safe(()=>Number(require("../../src/hidra-veredito").summary().suspeito)||0,0),
    reports:safe(()=>Number(require("../../src/social").countOpenReports())||0,0),
    payouts:sum("SELECT COUNT(*) n,COALESCE(SUM(amount_cents),0) v FROM referral_withdrawals WHERE status='requested'"),
    deposits:sum("SELECT COUNT(*) n,COALESCE(SUM(amount_cents),0) v FROM wallet_deposits WHERE status='review'"),
    cofreUrl,feed,
  };
}
const plural=(n,one,many)=>Number(n)+" "+(Number(n)===1?one:many);
function adminDashboard(session){
  const d=dashData(session);
  const moneyUrl=d.cofreUrl||"/admin/afiliados";
  const pendingMoney=d.payouts.n+d.deposits.n;
  const kpi=(href,ico,label,value,sub,tone="")=>`<a class="bh-adm-stat bh-adm-kpi" href="${h(href)}"${tone?` data-tone="${tone}"`:""}>
      <span class="bh-adm-kpi-top">${icon(ico)}<em>${h(label)}</em></span><b class="bh-num">${h(String(value))}</b><span>${h(sub)}</span></a>`;
  const stats=`<div class="bh-adm-stats">
      ${kpi("/admin/loja",DASH_ICON.sale,"Vendas hoje",money(d.today.v),plural(d.today.n,"venda","vendas")+" · "+money(d.week.v)+" em 7 dias")}
      ${kpi("/admin/hermes",DASH_ICON.hermes,"Optimizer",d.hermes==null?"—":d.hermes,d.hermes===1?"licença ativa":"licenças ativas")}
      ${kpi("/admin/hidra?aba=alertas",DASH_ICON.hidra,"Hidra",d.alerts,(d.alerts===1?"alerta aberto":"alertas abertos")+" · "+plural(d.suspects,"suspeito","suspeitos"),d.alerts?"warn":"")}
      ${kpi(moneyUrl,DASH_ICON.money,"Para decidir",pendingMoney,pendingMoney?money(d.payouts.v+d.deposits.v)+" em saques e depósitos":"nenhum saque ou depósito",pendingMoney?"warn":"")}
    </div>`;
  const item=(ico,html,href,go)=>`<li data-tone="warn"><span class="bh-adm-todo-txt">${icon(ico)}<span>${html}</span></span>${href?`<a class="bh-adm-go" href="${h(href)}">${h(go)}</a>`:`<small class="bh-adm-todo-note">Decisão no Cofre</small>`}</li>`;
  const todo=[
    d.reports?item(DASH_ICON.flag,`<b>${d.reports}</b> ${d.reports===1?"denúncia do chat":"denúncias do chat"} para analisar`,"/admin/denuncias","Ver denúncias"):"",
    d.payouts.n?item(DASH_ICON.withdraw,`<b>${d.payouts.n}</b> ${d.payouts.n===1?"saque aguardando":"saques aguardando"} · ${h(money(d.payouts.v))}`,moneyUrl,d.cofreUrl?"Abrir Cofre":"Ver saques"):"",
    d.deposits.n?item(DASH_ICON.deposit,`<b>${d.deposits.n}</b> ${d.deposits.n===1?"depósito da carteira":"depósitos da carteira"} em análise · ${h(money(d.deposits.v))}`,d.cofreUrl,"Abrir Cofre"):"",
    d.alerts?item(DASH_ICON.hidra,`<b>${d.alerts}</b> ${d.alerts===1?"alerta do Hidra aberto":"alertas do Hidra abertos"}`,"/admin/hidra?aba=alertas","Ver alertas"):"",
    d.suspects?item(DASH_ICON.queue,`<b>${d.suspects}</b> ${d.suspects===1?"jogador":"jogadores"} marcado${d.suspects===1?"":"s"} como suspeito${d.suspects===1?"":"s"} no Hidra`,"/admin/hidra?aba=alertas","Revisar"):"",
  ].filter(Boolean).join("");
  const attention=todo?`<ul class="bh-adm-alerts bh-adm-todo">${todo}</ul>`
    :`<p class="bh-adm-allclear">${icon(DASH_ICON.ok)}<span><b>Tudo em dia</b><small>Nenhuma denúncia, saque, depósito ou alerta esperando você.</small></span></p>`;
  const feed=d.feed.length?`<ol class="bh-adm-feed">${d.feed.map(x=>`<li><span class="bh-adm-feed-ico" data-kind="${x.kind}">${icon(DASH_ICON[x.kind])}</span>
      <span class="bh-adm-feed-txt"><b>${h(x.title)}</b><small>${h(x.text)} · ${h(fmtSqlTime(x.t))}</small></span><em class="bh-num">${h(money(Number(x.v)||0))}</em></li>`).join("")}</ol>`
    :'<p class="bh-adm-empty">Nenhuma venda, depósito ou saque ainda.</p>';
  const content=`${stats}
    <div class="bh-adm-cols bh-adm-cols--dash">
      ${panel("Pede atenção",attention,{hint:todo?"Cada item leva direto ao lugar onde se resolve.":""})}
      ${panel("Últimas atividades",feed,{hint:"Vendas, depósitos e saques mais recentes."})}
    </div>`;
  return shell(session,"home",{title:"Central de operações",pageTitle:"Painel",
    lead:"O resumo do dia: vendas, o que pede a sua atenção e as últimas movimentações.",content});
}

/**
 * Fase de um campeonato na lista (P5), pela mesma regra do phaseOf: draft (rascunho), open (inscrições),
 * live (iniciado e ainda sem resultado) e done (resultado publicado, chave com campeão ou cancelado).
 */
function phaseKey(t,official){
  if(t.status==="draft"||t.status==="open")return t.status;
  if(t.status!=="closed")return "done";
  if(official&&official.published)return "done";
  if(isBracket(t)&&bracketChampion(t))return "done";
  return "live";
}
/** Primeira queda ainda não confirmada (rounds+1 quando todas estão confirmadas). */
function nextRoundNo(t,official){
  const done=new Set((official?official.rounds:[]).map(r=>r.round_no));
  let next=1;while(done.has(next)&&next<=t.rounds)next++;
  return next;
}
/** Coluna "Próximo passo" (P5): sempre um link (nunca POST) para a tela onde a ação acontece. */
function nextStepCell({t,ct,official,phase}){
  const {config}=require("../../src/config");
  const btn=(label,href)=>c.button({label,href,size:"sm",variant:"ghost"});
  const id=Number(t.id);
  if(phase==="draft"){
    if(Number(t.fee_cents)>0&&!config.paymentsEnabled&&!config.simulatedPayments)return '<span class="bh-hint">Aguardando Mercado Pago</span>';
    return btn("Publicar","/admin/torneio/"+id);
  }
  if(phase==="open"){
    const n=Number(ct.confirmed)||0;
    return btn(n>0?"Conferir "+n+(n===1?" time":" times"):"Conferir times","/admin/torneio/"+id+"#conferir-times");
  }
  if(phase==="live"){
    if(isBracket(t))return btn("Abrir a chave","/admin/torneio/"+id+"/pontuacao");
    const k=nextRoundNo(t,official);
    return k<=Number(t.rounds)?btn("Lançar Queda "+k,"/admin/torneio/"+id+"/pontuacao?queda="+k):btn("Finalizar","/admin/torneio/"+id);
  }
  if(t.status!=="closed")return '<span class="bh-hint">—</span>';
  // Mata-mata com campeão: o resultado mora na chave (setWinner não publica resultado oficial).
  if(!(official&&official.published)&&isBracket(t))return btn("Ver a chave","/torneio/"+id+"/chave");
  return btn("Ver resultado","/torneio/"+id+"/resultado-final");
}
const LIST_FILTERS=[["ativos","Ativos","Campeonatos ativos"],["finalizados","Finalizados","Finalizados"],["todos","Todos","Todos os campeonatos"]];
const PHASE_ORDER={live:0,open:1,draft:2};
/**
 * Em andamento (dono, 12 Dez): um cart\u00e3o por campeonato aberto ou rolando, com o painel r\u00e1pido
 * (quedas publicadas, pr\u00f3xima queda, times, l\u00edder) e o bot\u00e3o que abre o painel completo.
 */
function campLiveBoard(list){
  if(!list.length)return "";
  const art=t=>{const own=typeof t.banner_url==="string"&&/^https:\/\//i.test(t.banner_url.trim())?t.banner_url.trim():null;
    if(own)return own;try{return assetUrl(require("./game").typeArt(t.game_id,"",t.format));}catch{return "";}};
  const card=({t,ct,official,phase})=>{
    const id=Number(t.id),bracket=isBracket(t);
    let progress="",next="",leader="";
    if(!bracket){
      const rounds=store.roundsForTournament(t.id),done=new Set(((official||{}).rounds||[]).map(r=>Number(r.round_no)));
      const total=rounds.length,pub=rounds.filter(r=>done.has(Number(r.round_no))).length;
      const nx=rounds.find(r=>!done.has(Number(r.round_no)));
      progress=`<progress class="bh-cl-bar" max="${Math.max(1,total)}" value="${pub}" aria-label="${pub} de ${total} quedas publicadas"></progress><p class="bh-cl-k">${pub}/${total} quedas publicadas</p>`;
      if(nx)next=`<li><span>Pr\u00f3xima</span><b>${h(nx.label||"Queda "+nx.round_no)}${nx.scheduled_at?" \u00b7 "+h(require("../../src/security").fmtRoundTime(nx.scheduled_at)):""}</b></li>`;
      if(phase==="live"&&pub){try{const L=require("../../src/cup-center").build(t.id).summary.leader;if(L)leader=`<li><span>L\u00edder</span><b>${h(L.name)} \u00b7 ${Number(L.points)} pts</b></li>`;}catch{}}
    }else progress='<p class="bh-cl-k">Chave (mata-mata)</p>';
    return `<article class="bh-cl-card" data-phase="${phase}">
      <div class="bh-cl-art">${art(t)?`<img src="${h(art(t))}" alt="" loading="lazy" referrerpolicy="no-referrer">`:""}<span class="bh-cl-tag">${phase==="live"?"\u25cf Em andamento":phase==="draft"?"Rascunho":"Inscri\u00e7\u00f5es abertas"}</span></div>
      <div class="bh-cl-body"><p class="bh-cl-game">${h(gameName(t))} \u00b7 #${id}</p><h3>${h(t.title)}</h3>${progress}
        <ul class="bh-cl-facts"><li><span>Times</span><b>${Number(ct.confirmed)}/${Number(t.capacity)}</b></li><li><span>In\u00edcio</span><b>${h(fmtDayTime(t.starts_at))}</b></li>${next}${leader}</ul>
        <div class="bh-cl-actions">${c.button({label:"Abrir painel",href:"/admin/torneio/"+id})}${bracket?"":c.button({label:"Quedas e placar",variant:"ghost",href:"/admin/torneio/"+id+"/pontuacao"})}</div></div></article>`;
  };
  return `<section class="bh-cl" aria-label="Campeonatos ativos"><div class="bh-cl-head"><h2>Campeonatos ativos</h2><span>${list.length}</span></div><div class="bh-cl-grid">${list.map(card).join("")}</div></section>`;
}
/** /admin/campeonatos — área de campeonatos: números, o que pede atenção e a lista (?filtro=ativos|finalizados|todos). */
function adminTournaments(session,wantedFilter="",msg=null){
  const filter=LIST_FILTERS.some(([key])=>key===wantedFilter)?wantedFilter:"ativos";
  const events=store.tournaments();
  const data=totals(events);
  // Cada linha montada uma vez: o estado oficial só é consultado para quem já começou (closed).
  const rows=data.rows.map(({t,ct,s})=>{
    const official=t.status==="closed"?store.officialState(t.id):null;
    return {t,ct,s,official,phase:phaseKey(t,official)};
  });
  const byStart=(a,b)=>String(a.t.starts_at||"").localeCompare(String(b.t.starts_at||""));
  const active=rows.filter(r=>r.phase!=="done").sort((a,b)=>PHASE_ORDER[a.phase]-PHASE_ORDER[b.phase]||byStart(a,b));
  const finished=rows.filter(r=>r.phase==="done").sort((a,b)=>byStart(b,a));
  const shown=filter==="ativos"?active:filter==="finalizados"?finished:active.concat(finished);
  const counts={ativos:active.length,finalizados:finished.length,todos:rows.length};
  const open=rows.filter(r=>r.phase==="open").length,live=rows.filter(r=>r.phase==="live").length;
  // Dinheiro só aparece quando existe: campeonato pago, receita, reserva pendente ou pagamento em revisão.
  const showMoney=rows.some(({t,ct,s})=>Number(t.fee_cents)>0||Number(s.revenue)>0||Number(ct.pending)>0||Number(ct.review)>0);
  const now=Date.now();
  const attention=[
    data.review?`<li data-tone="warn"><b>${data.review}</b> pagamento(s) em revisão</li>`:"",
    data.pending?`<li><b>${data.pending}</b> inscrição(ões) com reserva pendente</li>`:"",
    ...rows.map(({t,phase})=>{
      const at=Date.parse(t.starts_at);
      if(!Number.isFinite(at))return "";
      const link=text=>`<li data-tone="warn"><a class="bh-adm-link" href="/admin/torneio/${Number(t.id)}">${h(t.title)}</a> ${h(text)}</li>`;
      if((phase==="open"||phase==="draft")&&at>now&&at-now<24*3600000&&!String(t.room_password||"").trim())return link("começa em menos de 24 h sem senha da sala");
      if(phase==="live"&&at<now-2*86400000)return link("começou há mais de 2 dias e ainda não foi finalizado");
      return "";
    }),
  ].filter(Boolean).join("");
  const pills=`<nav class="bh-adm-pills" aria-label="Filtrar campeonatos">${LIST_FILTERS.map(([key,label])=>
    `<a href="/admin/campeonatos${key==="ativos"?"":"?filtro="+key}"${key===filter?' aria-current="page"':""}>${h(label)} (${counts[key]})</a>`).join("")}</nav>`;
  const cell=(label,inner,cls="")=>`<td data-label="${h(label)}"${cls?` class="${cls}"`:""}>${inner}</td>`;
  const tr=r=>{const {t,ct,s}=r,id=Number(t.id);
    return `<tr>${cell("Evento",`<a class="bh-adm-link" href="/admin/torneio/${id}">${h(t.title)}</a>
      <div class="bh-hint">#${id} · ${h(gameName(t))} · <span class="bh-adm-when">${h(fmtDayTime(t.starts_at))}</span></div>`)}
      ${cell("Situação",phaseOf(t,r.official||undefined))}${cell("Vagas",Number(ct.confirmed)+"/"+Number(t.capacity),"is-num")}
      ${showMoney?cell("Pendentes",String(Number(ct.pending)),"is-num")+cell("Revisão",String(Number(ct.review)),"is-num")+cell("Bruto",h(money(s.revenue)),"is-num"):""}
      ${cell("Próximo passo",nextStepCell(r))}
      ${cell("Ações",`<a href="/admin/torneio/${id}">Gerir</a><a href="/admin/campeonatos/novo?base=${id}">Nova edição</a><a href="/admin/export/${id}">CSV</a>
        <details class="bh-adm-del" data-bh-center="Excluir campeonato"><summary aria-label="${h("Mais ações: excluir "+t.title)}">⋯</summary><form method="post" action="/admin/excluir">${csrf(session)}<input type="hidden" name="id" value="${id}">
          <p>Apagar <b>${h(t.title)}</b> e tudo dele (times, quedas, salas)? <b>Não dá para desfazer.</b></p>${c.button({label:"Sim, excluir",type:"submit",size:"sm",variant:"danger"})}</form></details>`,"bh-adm-row-actions")}</tr>`;};
  const cols=showMoney?8:5;
  const head='<th>Evento</th><th>Situação</th><th class="is-num">Vagas</th>'
    +(showMoney?'<th class="is-num">Pendentes</th><th class="is-num">Revisão</th><th class="is-num">Bruto</th>':"")+'<th>Próximo passo</th><th>Ações</th>';
  const empty=!rows.length?"Nenhum campeonato ainda. Crie o primeiro em “Novo campeonato”."
    :filter==="ativos"?"Nenhum campeonato ativo. Crie um em Novo campeonato.":filter==="finalizados"?"Nenhum campeonato finalizado ainda.":"Nenhum campeonato ainda.";
  const {config}=require("../../src/config");
  const panelTitle=LIST_FILTERS.find(([key])=>key===filter)[2];
  // Vis\u00e3o limpa (dono, 12 Dez 2026: "remove essa parte pra ficar clean"): em Ativos s\u00f3 os cart\u00f5es,
  // sem n\u00fameros nem tabela; Finalizados e Todos continuam com a lista completa.
  if(filter==="ativos"){
    const links=`<nav class="bh-adm-pills bh-cl-more" aria-label="Outras listas"><a href="/admin/campeonatos?filtro=finalizados">Finalizados (${counts.finalizados})</a><a href="/admin/campeonatos?filtro=todos">Todos (${counts.todos})</a></nav>`;
    const board=campLiveBoard(active)||`<p class="bh-adm-empty">${h(empty)}</p>`;
    const content=`${attention?panel("Pede aten\u00e7\u00e3o",`<ul class="bh-adm-alerts">${attention}</ul>`):""}${board}${links}`;
    return shell(session,"events",{title:"Campeonatos",lead:"Criar, gerir inscri\u00e7\u00f5es, lan\u00e7ar resultados e publicar: tudo de campeonato fica aqui.",
      actions:c.button({label:"Novo campeonato",href:"/admin/campeonatos/novo"}),flash:flashHtml(msg),content});
  }
  const content=`<div class="bh-adm-stats">
      ${stat(events.length,"campeonatos")}${stat(open,"com inscrições abertas")}${stat(data.confirmed,"inscrições confirmadas")}${showMoney?stat(money(data.revenue),"receita bruta registrada"):stat(live,"em andamento")}
    </div>
    ${attention?panel("Pede atenção",`<ul class="bh-adm-alerts">${attention}</ul>`):""}
    ${panel(panelTitle,pills+`<div class="bh-adm-camp-table">${table("Campeonatos",head,shown.map(tr).join(""),empty,cols)}</div>`,
      {hint:showMoney?"Receita bruta, sem descontar taxas."+(config.paymentsEnabled?"":" Pagamentos reais seguem desligados."):"",flush:true})}`;
  return shell(session,"events",{title:"Campeonatos",lead:"Criar, gerir inscrições, lançar resultados e publicar: tudo de campeonato fica aqui.",
    actions:c.button({label:"Novo campeonato",href:"/admin/campeonatos/novo"}),flash:flashHtml(msg),content});
}

// ---- Quedas e placar: lançar resultados, classificação, publicação oficial, regras e auditoria ----
const SCORE_SECTIONS=[["quedas","Lançar resultados"],["cronograma","Cronograma"],["classificacao","Classificação"],["publicacao","Publicação oficial"],["regras","Regras"],["auditoria","Auditoria"]];
// Modelos de pontuação (P4): [rótulo, posição:pontos separados por vírgula, pontos por abate, penalidade por morte].
const SCORE_PRESETS=[
  ["Padrão BLACK HOLE (12-9-7-5-4-3-2-1)","1:12,2:9,3:7,4:5,5:4,6:3,7:2,8:1",1,0],
  ["Estilo LBFF (12-9-8-7-6-5-4-3-2-1)","1:12,2:9,3:8,4:7,5:6,6:5,7:4,8:3,9:2,10:1",1,0],
  ["Só abates","1:0",1,0],
];
/** Chips "1º · 12 pts" da tabela de colocação (o JS refaz enquanto o ADM digita). */
const placesChips=placements=>Object.entries(placements).sort((a,b)=>Number(a[0])-Number(b[0]))
  .map(([place,points])=>'<li>'+Number(place)+'º · '+Number(points)+(Number(points)===1?' pt':' pts')+'</li>').join("");
// Auditoria do campeonato (P4): eventos gravados com o id do campeonato e o nome simples de cada evento.
const TOURNAMENT_AUDIT=["scoring.rules","round.edited","official.round.published","official.round.reopened","official.final.published","official.final.reopened","tournament.reopened","tournament.rounds.trimmed"];
const AUDIT_LABEL={"result.upsert":"Resultado lançado","result.deleted":"Resultado apagado","player.result":"Abates do jogador","scoring.rules":"Regras alteradas",
  "round.edited":"Queda editada","official.round.published":"Queda confirmada","official.round.reopened":"Queda reaberta","official.final.published":"Resultado final publicado",
  "official.final.reopened":"Resultado final desfeito","tournament.reopened":"Campeonato reaberto","tournament.rounds.trimmed":"Quedas ajustadas"};
const ROUND_STATE={scheduled:"agendada",live:"ao vivo",finished:"encerrada"};
/** Detalhe legível de um registro: "Queda 1 · Equipe · 2º · 5 abates"; sem JSON, o texto cortado. */
function auditDetail(a){
  const raw=String(a.metadata||"");
  let d=null;try{d=JSON.parse(raw);}catch{d=null;}
  if(typeof d==="number"&&Number.isInteger(d))return "Queda "+d;
  if(!d||typeof d!=="object")return raw.slice(0,120)||"—";
  const src=d.previous&&typeof d.previous==="object"?d.previous:d;
  const parts=[];
  if(d.round!=null)parts.push(d.label?String(d.label):"Queda "+Number(d.round));
  if(a.team_name)parts.push(a.team_name);
  if(src.placement!=null)parts.push(Number(src.placement)+"º");
  const killsText=src.kills!=null?Number(src.kills)+(Number(src.kills)===1?" abate":" abates"):"";
  // Abates de UM jogador: diz de quem são, para não parecer o total do time.
  if(a.event==="player.result"&&killsText)parts.push((a.player_name?String(a.player_name):"jogador")+": "+killsText);
  else if(killsText)parts.push(killsText);
  if(d.mapName&&d.mapName!=="Livre")parts.push(String(d.mapName));
  if(d.scheduledAt)parts.push(fmtRoundTime(d.scheduledAt));
  // Estado da queda: separa "Começar" e "Salvar resultado" de uma edição do cronograma.
  if(a.event==="round.edited"&&ROUND_STATE[d.status])parts.push(ROUND_STATE[d.status]);
  if(d.winner)parts.push("1º: "+String(d.winner));
  if(d.killPoints!=null)parts.push("abate = "+Number(d.killPoints)+(Number(d.deathPenalty)>0?" · morte = -"+Number(d.deathPenalty):""));
  if(d.from!=null&&d.to!=null)parts.push("de "+Number(d.from)+" para "+Number(d.to)+" quedas");
  if(d.mode==="inscricoes")parts.push("voltou para inscrições");
  return parts.length?parts.join(" · ").slice(0,160):raw.slice(0,120);
}
const num=(name,label,value,min,max)=>field(label,'<input class="bh-input" name="'+name+'" type="number" min="'+min+'" max="'+max+'" value="'+h(String(value))+'" required>');
/** /admin/torneio/:id/pontuacao — ?secao= escolhe o assunto, ?queda= escolhe a partida. */
function adminScore(t,session,wantedRound=1,wantedSection="",msg=null){
  const base="/admin/torneio/"+t.id,here=base+"/pontuacao";
  // Vence as reservas antes de contar: a aba Inscritos e o aviso de pendentes usam o mesmo número.
  if(t.status==="closed")store.expirePending();
  const ct=store.counts(t.id);
  const activeCount=ct.confirmed+ct.pending+ct.review;
  // Mata-mata não tem quedas: os resultados vão na chave (clicando no time que venceu).
  if(isBracket(t)){
    return shell(session,"events",{title:t.title,pageTitle:"Chave · "+t.title,eyebrow:"Campeonato #"+t.id+" · Chave",
      lead:gameName(t)+" · "+fmtDayTime(t.starts_at),crumbs:[["Campeonatos","/admin/campeonatos"],[t.title,base],["Chave"]],
      actions:headerActions(t),tabs:tournamentTabs(t,"quedas",activeCount),flash:flashHtml(msg,t),
      content:panel("Chave do campeonato",'<p class="bh-adm-empty">Mata-mata: clique no time que venceu cada jogo para a chave andar. O campeão aparece no fim.</p>'
        +(t.status==="draft"?'<p class="bh-adm-empty">A chave aparece depois que você publicar o campeonato e os times se inscreverem.</p>'
          :require("./squad").adminBracket(t))),styles:["sala.css","chave-live.css"],scripts:t.status==="draft"?[]:["ui/chave.js"]});
  }
  const {scoringRules,formatPlacement}=require("../../src/scoring");
  const section=pickTab(SCORE_SECTIONS,wantedSection);
  const round=Math.max(1,Math.min(t.rounds,Number(wantedRound)||1));
  const hidden=csrf(session)+'<input type="hidden" name="id" value="'+t.id+'">';
  const rules=scoringRules(t);
  const scoreAttrs='data-score-form data-rules="'+h(JSON.stringify(rules.placements))+'" data-kill-points="'+rules.killPoints+'" data-death-penalty="'+rules.deathPenalty+'"';
  // Regras em chips acima do lançamento (P4): "1º = 12 pts · 2º = 9 · 3º = 7 · abate = 1 pt", com link para mudar.
  const pts=i=>Number(rules.placements[i]||0),kp=Number(rules.killPoints),dp=Number(rules.deathPenalty);
  const rulesLine='<p class="bh-q-rules"><span>1º = '+pts(1)+(pts(1)===1?' pt':' pts')+'</span><span>2º = '+pts(2)+'</span><span>3º = '+pts(3)+'</span><span>abate = '+kp+(kp===1?' pt':' pts')+'</span>'
    +(dp>0?'<span>morte = -'+dp+'</span>':"")+'<a class="bh-adm-link" href="'+here+'?secao=regras">Ver regras</a></p>';
  const roundSettings=store.roundsForTournament(t.id);
  const official=store.officialState(t.id);
  const isOfficial=n=>official.rounds.some(r=>r.round_no===n);
  const roundPills=sec=>'<nav class="bh-adm-rounds" aria-label="Escolher a queda">'+roundSettings.map(item=>'<a href="'+here+'?secao='+sec+'&amp;queda='+item.round_no+'"'+(round===item.round_no?' aria-current="page"':"")+'>'+h(item.label)+(isOfficial(item.round_no)?'<span title="Queda confirmada">✓</span>':"")+'</a>').join("")+'</nav>';
  let content="";

  let wantsBracket=false;
  if(section==="quedas"){
    // Lançamento em cartões de vidro (dono, 2026-12-03: "bonito e profissional, prático"): só a queda da vez,
    // um cartão por time (colocação, abates e kills de cada jogador) e a prévia dos pontos ao vivo.
    const done=new Set(official.rounds.map(r=>r.round_no));
    let next=1;while(done.has(next)&&next<=t.rounds)next++;
    const allDone=next>t.rounds;
    // Eliminat\u00f3ria BR (12 Dez): s\u00f3 os times vivos aparecem para lan\u00e7ar a queda da vez.
    const F=require("../../src/formatos"),kind=F.kindOf(t);
    const regs=allDone?store.registrations(t.id,true):F.aliveTeams(t,next);
    const outN=kind==="eliminatoria"&&!allDone?store.registrations(t.id,true).length-regs.length:0;
    // Barra de progresso: quedas feitas (com nome), a da vez (com nome) e as próximas só como traço.
    const bar='<div class="bh-q-bar" aria-hidden="true">'+Array.from({length:t.rounds},(_,i)=>'<i data-state="'+(done.has(i+1)?"done":i+1===next?"now":"next")+'"></i>').join("")+'</div>';
    // Corrigir qualquer queda confirmada (P3): reabre e ela volta para o lançamento já preenchida.
    const fixForm=(roundNo,label)=>'<form class="bh-q-fix" method="post" action="/admin/oficial">'+hidden+'<input type="hidden" name="round" value="'+Number(roundNo)+'"><input type="hidden" name="operation" value="reopen-round">'
      +'<p class="bh-hint">A '+h(label)+' volta para a tela de lançamento com os números atuais já preenchidos, inclusive os kills de cada jogador. Corrija e salve de novo.</p>'
      +'<label class="bh-adm-check"><input type="checkbox" name="ack" value="yes" required><span>Reabrir a '+h(label)+' para corrigir</span></label>'
      +c.button({label:"Reabrir para corrigir",variant:"ghost",type:"submit"})+'</form>';
    const doneChip=r=>official.published
      ?'<span class="bh-adm-round-done">'+h(r.label)+' <span aria-hidden="true">✓</span></span>'
      :'<details class="bh-adm-round-fix" data-bh-center="Corrigir '+h(r.label)+'"><summary class="bh-adm-round-done" title="Corrigir '+h(r.label)+'">'+h(r.label)+' <span aria-hidden="true">✓</span></summary>'+fixForm(r.round_no,r.label)+'</details>';
    const chips='<div class="bh-q-head"><nav class="bh-adm-rounds" aria-label="Quedas">'+roundSettings.filter(r=>done.has(r.round_no)).map(doneChip).join("")
      +(allDone?"":'<span class="bh-adm-round-now" aria-current="step">'+h(roundSettings[next-1].label)+'</span>')+'</nav>'
      +'<span class="bh-q-count">'+done.size+' de '+t.rounds+' confirmadas</span>'+bar+'</div>';
    let main="";
    // Reservas pendentes travam o salvar da queda (publishRound recusa): mostra quem e como liberar.
    let pendingRegs=[];
    if(t.status==="closed"&&!allDone&&Number(ct.pending)>0)pendingRegs=store.registrations(t.id).filter(r=>r.status==="pending");
    if(t.status==="draft"){
      main=panel("Publique o campeonato primeiro",'<p class="bh-adm-empty">Ainda é rascunho: ninguém vê e nenhum time consegue entrar. Publique no Resumo para abrir as inscrições.</p>'
        +c.button({label:"Ir para o Resumo",href:base}));
    }else if(t.status==="open"){
      main=panel("Inicie o campeonato para lançar as quedas",'<p class="bh-adm-empty">As quedas são lançadas com o campeonato iniciado: as inscrições fecham e nenhum time entra no meio.</p>'
        +'<form method="post" action="/admin/status"'+startConfirmAttrs(t,ct)+'>'+hidden+'<input type="hidden" name="status" value="closed"><input type="hidden" name="voltar" value="pontuacao">'+c.button({label:"Iniciar campeonato",type:"submit"})+'</form>');
    }else if(regs.length<1){
      main=panel("Quedas",Number(t.test_mode)===1
        ?'<p class="bh-adm-empty">Modo teste: é preciso ter ao menos uma equipe confirmada para lançar as quedas. Inscreva um time de teste e volte aqui.</p>'
        :'<p class="bh-adm-empty">Nenhuma equipe confirmada ainda. Quando um time entrar, as quedas já podem ser lançadas — mesmo com um time só.</p>');
    }else if(!allDone&&pendingRegs.length){
      const n=pendingRegs.length;
      const list='<ul class="bh-adm-rooms bh-adm-review">'+pendingRegs.map(r=>'<li><span class="bh-adm-review-team"><b>'+h(r.team_name)+'</b> <span class="bh-adm-room-pill" data-on="0">Aguardando pagamento</span>'
        +'<small>capitão '+h(r.captain_name)+'</small></span><span class="bh-adm-review-acts">'
        +'<form method="post" action="/admin/cancelar-inscricao" data-bh-confirm="A vaga volta a ficar livre. Se o time pagar depois, o pagamento vai para revisão no Financeiro." data-bh-confirm-title="Liberar reserva de '+h(r.team_name)+'?" data-bh-confirm-ok="Liberar vaga">'
        +csrf(session)+'<input type="hidden" name="id" value="'+Number(r.id)+'"><input type="hidden" name="voltar" value="pontuacao">'+c.button({label:"Liberar reserva",variant:"ghost",type:"submit",size:"sm"})+'</form></span></li>').join("")+'</ul>';
      main=panel("Antes de lançar: "+n+(n===1?" reserva pendente":" reservas pendentes"),
        '<p class="bh-adm-empty">Esses times reservaram a vaga mas ainda não pagaram. Enquanto houver reserva pendente, a queda não pode ser salva.</p>'+list);
    }else if(!allDone){
      const meta=roundSettings[next-1];
      const prev=new Map(store.matchResults(t.id).filter(m=>m.round_no===next).map(m=>[m.registration_id,m]));
      // Correção: os kills de cada jogador já lançados voltam preenchidos (só onde o time foi lançado
      // por jogador; nos outros casos o campo fica vazio, porque 0 zeraria o total do time).
      const pkPrev=new Map(store.all("SELECT ps.player_id,ps.kills FROM player_match_stats ps JOIN matches m ON m.id=ps.match_id WHERE m.tournament_id=? AND m.round_no=?",t.id,next).map(x=>[x.player_id,x.kills]));
      // Kills de cada jogador (dono, 2026-12-02): preenchidos, o total do time vira a soma deles
      // e a Central do campeonato mostra o histórico de cada jogador.
      const cards=regs.map(r=>{const m=prev.get(r.id);const ps=store.playersForRegistration(r.id);
        const byPlayers=Boolean(m&&m.stats_source==="players");
        const pkValue=p=>byPlayers&&pkPrev.has(p.id)?' value="'+Number(pkPrev.get(p.id))+'"':"";
        const players=ps.length?'<div class="bh-q-players"><span class="bh-q-label">Kills por jogador</span><div class="bh-q-chips">'+ps.map(p=>'<label class="bh-q-player"><span>'+h(p.game_name)+'</span><input class="bh-input bh-q-in bh-q-in--sm" name="pk_'+p.id+'" type="number" inputmode="numeric" min="0" max="999" placeholder="0"'+pkValue(p)+' data-q-pk aria-label="Kills de '+h(p.game_name)+'"></label>').join("")+'</div></div>':"";
        return '<article class="bh-q-team" data-q-team>'
          +'<div class="bh-q-name"><b>'+h(r.team_name)+'</b><small>'+ps.length+' '+(ps.length===1?"jogador":"jogadores")+'</small></div>'
          +'<label class="bh-q-field"><span class="bh-q-label">Colocação</span><span class="bh-q-place"><input class="bh-input bh-q-in" name="placement_'+r.id+'" type="number" inputmode="numeric" min="1" max="'+regs.length+'" required value="'+(m?Number(m.placement):"")+'" data-q-place aria-label="Colocação de '+h(r.team_name)+'"><i aria-hidden="true">º</i></span></label>'
          +'<label class="bh-q-field"><span class="bh-q-label">Abates</span><input class="bh-input bh-q-in" name="kills_'+r.id+'" type="number" inputmode="numeric" min="0" max="999"'+(ps.length?' placeholder="soma"':' required')+' value="'+(m&&!byPlayers?Number(m.kills):"")+'" data-q-kills aria-label="Abates de '+h(r.team_name)+'"></label>'
          +'<div class="bh-q-pts" aria-live="polite"><b data-q-pts>0</b><small>pontos</small></div>'
          +players+'</article>';}).join("");
      // Queda da vez (P3): começar (os jogadores veem "Ao vivo") e a senha da sala, antes do lançamento.
      // Queda reaberta para corrigir (já foi jogada): sem "Começar", só o aviso de correção.
      const live=meta.status==="live",fixing=meta.status==="finished";
      const nowTitle=meta.label+(meta.map_name&&meta.map_name!=="Livre"?" · "+meta.map_name:"");
      const nowCard='<section class="bh-q-now bh-flow-card" data-state="'+(live?"live":fixing?"fix":"scheduled")+'" aria-label="Queda da vez">'
        +'<div class="bh-q-now-go"><div class="bh-adm-room-head"><strong>'+h(nowTitle)+'</strong><span class="bh-adm-room-pill" data-on="'+(live?"1":"0")+'">'+(live?"Ao vivo":fixing?"Em correção":"Ainda não começou")+'</span></div>'
        +(live?'<p>Ao terminar, lance o resultado abaixo.</p>'
          :fixing?'<p>Esta queda já foi jogada. Corrija os números abaixo e salve de novo.</p>'
          :'<form method="post" action="/admin/pontuacao/comecar">'+hidden+'<input type="hidden" name="round" value="'+next+'">'+c.button({label:"Começar "+meta.label,type:"submit"})+'</form>'
            +'<p class="bh-hint">Os jogadores veem no site que a queda começou.</p>')
        +'</div>'
        +roomForm(t,hidden,"pontuacao",{title:"Senha da sala desta queda",text:"Trocou de sala? Atualize aqui: cada time vê na própria sala em segundos."})
        +'</section>';
      main=nowCard+'<form class="bh-q-form" method="post" action="/admin/pontuacao/queda" '+scoreAttrs+'>'+hidden+'<input type="hidden" name="round" value="'+next+'">'
        +'<div class="bh-q-intro"><h2>'+h(meta.label)+'</h2><p>Coloque a colocação e os kills de cada time. Com os kills por jogador preenchidos, o total do time vira a soma. Enter passa para o próximo campo.</p>'+rulesLine
        +(prev.size?'<p class="bh-adm-note">Correção: os números já lançados vêm preenchidos. Confira antes de salvar.</p>':"")
        +(kind==="eliminatoria"?'<p class="bh-adm-note">Eliminat\u00f3ria: '+regs.length+(regs.length===1?' time joga':' times jogam')+' a '+h(meta.label)+(outN?' ('+outN+' j\u00e1 eliminado'+(outN===1?'':'s')+')':'')+(next<t.rounds?'. Depois dela, passam os '+F.advanceAfter(t,next,regs.length)+' melhores desta queda.':'. \u00c9 a Final: a coloca\u00e7\u00e3o dela decide o p\u00f3dio.')+'</p>':"")+'</div>'
        +'<div class="bh-q-list">'+cards+'</div>'
        +'<div class="bh-q-save"><p data-q-warn hidden>Duas equipes com a mesma colocação.</p><b class="bh-q-left" data-q-left aria-live="polite"></b><span>Ao salvar, a '+h(meta.label)+' é confirmada, vai para o placar e a próxima abre aqui.</span>'+c.button({label:"Salvar resultado",type:"submit"})+'</div></form>';
    }else if(kind==="profissional"&&!official.published&&!require("../../src/brackets").build(t.id).champion){
      // Profissional (12 Dez): quedas acabaram; os 4 melhores jogam a chave sala contra sala (1\u00ba x 4\u00ba, 2\u00ba x 3\u00ba).
      main=panel("Final: os 4 melhores, sala contra sala",'<p class="bh-adm-empty">As quedas acabaram. Clique no time que venceu cada jogo: semifinais 1\u00ba x 4\u00ba e 2\u00ba x 3\u00ba; quem vence faz a final. Com o campe\u00e3o definido, publique o resultado aqui.</p>'
        +require("./squad").adminBracket(t));
      wantsBracket=true;
    }else{
      const published=Boolean(official.published);
      if(kind==="profissional"&&!published)wantsBracket=true;
      main=panel("Todas as quedas confirmadas",published
        ?'<p class="bh-adm-state" data-on="1">Resultado final publicado.</p><p><a class="bh-adm-link" href="/torneio/'+t.id+'/resultado-final">Ver o resultado oficial</a></p>'
        :'<p class="bh-adm-empty">Confira a classificação abaixo e publique o resultado final.</p><form method="post" action="/admin/oficial" data-bh-confirm="O campeão e o pódio vão para o site. Para desfazer, use Mais opções no Resumo." data-bh-confirm-title="Publicar o resultado final?" data-bh-confirm-ok="Publicar resultado">'+hidden+'<input type="hidden" name="operation" value="publish-final"><input type="hidden" name="ack" value="yes">'+c.button({label:"Publicar resultado final",type:"submit"})+'</form>');
      if(kind==="profissional"&&!published)main+=panel("Chave final",'<p class="bh-hint">Clique em outro time para corrigir um jogo.</p>'+require("./squad").adminBracket(t));
    }
    const ranking=store.standings(t.id);
    const medal=i=>i<3?' data-medal="'+(i+1)+'"':"";
    const standing=ranking.length&&done.size?panel("Classificação",'<ol class="bh-q-rank">'
      +ranking.map((r,i)=>'<li'+medal(i)+'><span class="bh-q-pos">'+(i+1)+'º</span><b>'+h(r.team_name)+'</b><span class="bh-q-k">'+r.kills+' abates</span><span class="bh-q-p"><b>'+r.points+'</b> pts</span></li>').join("")+'</ol>',
      {hint:"Soma das quedas confirmadas.",actions:c.button({label:"Placar público",variant:"ghost",href:"/torneio/"+t.id+"/pontuacao"})}):"";
    const last=Math.max(0,...done);
    const fix=last&&!official.published?'<details class="bh-flow-more"><summary>Corrigir a '+h(roundSettings[last-1].label)+'</summary><div class="bh-flow-more-body">'
      +fixForm(last,roundSettings[last-1].label)+'</div></details>':"";
    // Times montando a sala (dono, 2026-12-02): o ADM confirma direto aqui, mesmo incompleto.
    const rooms=t.status==="closed"?store.all("SELECT r.id,r.name,(SELECT COUNT(*) FROM squad_members m WHERE m.room_id=r.id AND m.reserve=0) n FROM squad_rooms r WHERE r.tournament_id=? AND r.status='open' ORDER BY r.id",t.id):[];
    const roomsBlock=rooms.length?panel("Times montando a sala",'<p class="bh-hint">Ainda não entraram no campeonato. Confirme para lançar as quedas com eles (mesmo incompletos).</p><ul class="bh-adm-rooms">'
      +rooms.map(x=>'<li><span><b>'+h(x.name)+'</b> <small>'+Number(x.n)+' de '+Number(t.players_per_team||4)+' jogadores</small></span><form method="post" action="/admin/salas/confirmar">'+hidden+'<input type="hidden" name="sala" value="'+Number(x.id)+'">'+c.button({label:"Confirmar no campeonato",type:"submit",size:"sm"})+'</form></li>').join("")+'</ul>'):"";
    if(!regs.length&&rooms.length)main="";
    content='<div class="bh-q">'+chips+roomsBlock+main+standing+fix+'</div>';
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
        {hint:"Só conta o que foi lançado por jogador; não é calculado a partir dos números da equipe.",flush:true})
      // Publicação queda a queda e auditoria são raras: ficam recolhidas aqui (P4).
      +'<details class="bh-flow-more"><summary>Avançado</summary><div class="bh-flow-more-body"><ul class="bh-adm-more-links">'
      +'<li><a class="bh-adm-link" href="'+here+'?secao=publicacao">Publicação oficial queda a queda</a></li>'
      +'<li><a class="bh-adm-link" href="'+here+'?secao=auditoria">Histórico de alterações</a></li></ul></div></details>';
  }

  if(section==="cronograma"){
    // Cronograma (P4): nome, mapa e horário de cada queda num formulário só. O horário é o da Bahia,
    // gravado sem fuso (o datetime-local vai e volta sem conversão).
    const published=Boolean(official.published);
    const freeFire=t.game_id==="free-fire";
    const MAPS=["Bermuda","Purgatório","Kalahari","Alpine","Nova Terra"];
    let editable=0;
    const rowsHtml=roundSettings.map(meta=>{
      const n=meta.round_no,locked=published||isOfficial(n)||meta.status==="finished",live=meta.status==="live";
      const map=meta.map_name&&meta.map_name!=="Livre"?meta.map_name:"";
      if(locked){
        const when=fmtRoundTime(meta.scheduled_at);
        return '<div class="bh-cron-row" data-locked="1"><div class="bh-cron-cell"><span class="bh-q-label">Nome</span><b>'+h(meta.label)+'</b></div>'
          +'<div class="bh-cron-cell"><span class="bh-q-label">Mapa</span><span>'+h(map||"Livre")+'</span></div>'
          +'<div class="bh-cron-cell"><span class="bh-q-label">Horário</span><span>'+h(when||"Sem horário")+'</span></div>'
          // Reaberta para correção: está "finished" mas sem confirmação; não mandar reabrir o que já está aberto.
          +(published?"":isOfficial(n)?'<p class="bh-cron-state">Confirmada ✓ · reabra para editar</p>'
            :'<p class="bh-cron-state" data-state="fix">Já jogada · em correção em <a class="bh-adm-link" href="'+here+'">Lançar resultados</a></p>')+'</div>';
      }
      editable++;
      return '<div class="bh-cron-row" data-cron-row>'
        +'<label class="bh-cron-cell"><span class="bh-q-label">Nome'+(live?' <span class="bh-adm-room-pill" data-on="1">Ao vivo</span>':"")+'</span><input class="bh-input" name="label_'+n+'" required maxlength="50" value="'+h(meta.label)+'"></label>'
        +'<label class="bh-cron-cell"><span class="bh-q-label">Mapa</span><input class="bh-input" name="map_'+n+'" maxlength="50"'+(freeFire?' list="bh-mapas"':"")+' value="'+h(map)+'" placeholder="Livre"></label>'
        +'<label class="bh-cron-cell"><span class="bh-q-label">Horário (Bahia)</span><input class="bh-input" name="when_'+n+'" type="datetime-local" value="'+h(meta.scheduled_at||"")+'" data-cron-when></label>'
        +'</div>';
    }).join("");
    const list='<div class="bh-cron-list">'+rowsHtml+'</div>';
    const intro='<p class="bh-hint">Defina nome, mapa e horário de cada queda. Os times veem isso na página do campeonato.</p>';
    if(published||!editable){
      content=panel("Cronograma das quedas",intro
        +(published?'<p class="bh-adm-note">Resultado final publicado: volte para Em andamento no Resumo para mudar o cronograma.</p>'
          :'<p class="bh-adm-note">Todas as quedas já foram confirmadas. Para mudar uma delas, reabra a queda em Lançar resultados.</p>')
        +'<div class="bh-cron">'+list+'</div>');
    }else{
      const datalist=freeFire?'<datalist id="bh-mapas">'+MAPS.map(m=>'<option value="'+h(m)+'">').join("")+'</datalist>':"";
      content=panel("Cronograma das quedas",intro
        +'<form method="post" action="/admin/pontuacao/cronograma" class="bh-cron">'+hidden+datalist
        +'<div class="bh-cron-tools"><label class="bh-cron-gap"><span class="bh-q-label">Intervalo (min)</span><input class="bh-input" type="text" inputmode="numeric" autocomplete="off" value="20" data-cron-gap aria-label="Intervalo entre as quedas, em minutos"></label>'
        +c.button({label:"Preencher os horários seguintes",variant:"ghost",type:"button",data:{"cron-fill":true}})
        +'<p class="bh-hint">Coloque o horário da primeira queda e clique: as seguintes vazias ganham o intervalo.</p></div>'
        +list
        +'<div class="bh-adm-form-actions">'+c.button({label:"Salvar cronograma",type:"submit"})+'</div></form>');
    }
  }

  if(section==="publicacao"){
    const readonly=Boolean(official.published),roundOfficial=isOfficial(round);
    const form=(operation,label,variant,disabled)=>'<form class="bh-adm-publish-form" method="post" action="/admin/oficial">'+hidden+'<input type="hidden" name="round" value="'+round+'"><input type="hidden" name="operation" value="'+operation+'">'
      +'<label class="bh-adm-check"><input type="checkbox" name="ack" value="yes" required><span>Confirmo que revisei a publicação</span></label>'+c.button({label,variant,type:"submit",disabled})+'</form>';
    content='<ol class="bh-adm-steps"><li>Revisar resultados</li><li>Encerrar a partida</li><li>Confirmar a queda</li><li>Confirmar o resultado final</li></ol>'
      +roundPills("publicacao")
      +'<div class="bh-adm-cols bh-adm-cols--even">'
      +panel(roundSettings[round-1].label,'<p class="bh-adm-state" data-on="'+(roundOfficial?"1":"0")+'">'+(roundOfficial?"Confirmada. Edição bloqueada até reabrir.":"Ainda não oficial · classificação provisória")+'</p>'
        +(roundOfficial?form("reopen-round","Reabrir queda","danger",readonly):form("publish-round","Confirmar queda","",readonly)),
        {hint:official.rounds.length+" de "+t.rounds+" quedas confirmadas."})
      +panel("Final geral",'<p class="bh-adm-state" data-on="'+(readonly?"1":"0")+'">'+(readonly?"Campeão oficial divulgado.":"Final ainda não confirmada")+'</p>'
        +(readonly?form("reopen-final","Reabrir final","danger",false):form("publish-final","Confirmar resultado final","",false))
        +(readonly?'<p class="bh-hint"><a class="bh-adm-link" href="/torneio/'+t.id+'/resultado-final">Ver classificação oficial pública</a></p>':""),
        {hint:"Publica o pódio e trava as correções."})
      +'</div><p class="bh-hint">Segurança: com uma queda confirmada, editar seus resultados exige reabertura. Para mudar regras globais, reabra todas as quedas; para corrigir uma final, reabra primeiro a final. Alterações são auditadas.</p>';
  }

  if(section==="regras"){
    // Modelos prontos (P4): o clique só preenche o formulário; nada é salvo sem "Atualizar regras".
    const locked=official.rounds.length>0||Boolean(official.published);
    const presets='<div class="bh-score-presets"><span class="bh-q-label">Modelos prontos</span><div class="bh-adm-actions">'
      +SCORE_PRESETS.map(([label,placements,kills,deaths])=>c.button({label,variant:"ghost",size:"sm",type:"button",disabled:locked,
        data:{"score-preset":true,placements,kills:String(kills),deaths:String(deaths)}})).join("")+'</div></div>';
    // Com queda confirmada o servidor recusa a mudança: o formulário inteiro fica travado (fieldset disabled)
    // e o aviso vai para o topo, com o caminho para reabrir, em vez de deixar o ADM cair na página de erro.
    const lockNote=locked?'<p class="bh-adm-note">'+(official.published
      ?'Resultado final publicado: as regras estão travadas. Volte para Em andamento no Resumo para mudar.'
      :'As regras estão travadas porque há quedas confirmadas. Reabra essas quedas em <a class="bh-adm-link" href="'+here+'?secao=publicacao">Publicação oficial</a> para mudar.')+'</p>':"";
    content=panel("Regras de pontuação",lockNote+'<form class="bh-adm-form-stack" method="post" action="/admin/pontuacao/regras">'+hidden
      +'<fieldset class="bh-adm-fieldset"'+(locked?" disabled":"")+'>'
      +presets
      +'<div class="bh-adm-two">'+num("kill_points","Pontos por abate",rules.killPoints,0,100)+num("death_penalty","Penalidade por morte",rules.deathPenalty,0,100)+'</div>'
      +field("Pontos por colocação (posição:pontos)",'<textarea class="bh-input bh-adm-mono" name="placements" rows="6" required spellcheck="false">'+h(formatPlacement(rules.placements))+'</textarea>',"Exemplo: 1:12 = o primeiro lugar recebe 12 pontos. Posições não listadas valem zero.")
      +'<ul class="bh-adm-places" data-places-preview aria-label="Pontos por colocação" aria-live="polite">'+placesChips(rules.placements)+'</ul>'
      +'<div class="bh-adm-form-actions">'+c.button({label:"Atualizar regras e recalcular",type:"submit",disabled:locked})+'</div></fieldset></form>',
      {hint:"Mudar as regras recalcula as quedas já registradas, menos os totais definidos manualmente."});
  }

  if(section==="auditoria"){
    // Só o que é deste campeonato (P4): resultados das inscrições dele e eventos com o id dele.
    try{require("../../src/community");}catch{/* a tabela de contas vem do módulo da comunidade */}
    const regEvents="(a.event LIKE 'result.%' OR a.event='player.result')";
    const list=store.all("SELECT a.event,a.entity_id,a.actor,a.metadata,a.created_at,u.display_name,u.username,r.team_name,p.game_name player_name FROM audit_logs a"
      +" LEFT JOIN registrations r ON r.id=a.entity_id AND "+regEvents
      // Nome do jogador nos "Abates do jogador" (o CASE evita erro com metadata que não é JSON).
      +" LEFT JOIN players p ON a.event='player.result' AND p.id=(CASE WHEN json_valid(a.metadata) THEN json_extract(a.metadata,'$.playerId') END)"
      +" LEFT JOIN user_accounts u ON u.discord_id=a.actor"
      +" WHERE ("+regEvents+" AND a.entity_id IN (SELECT id FROM registrations WHERE tournament_id=?))"
      +" OR (a.event IN ("+TOURNAMENT_AUDIT.map(()=>"?").join(",")+") AND a.entity_id=?)"
      +" ORDER BY a.id DESC LIMIT 40",t.id,...TOURNAMENT_AUDIT,t.id);
    const rows=list.map(a=>'<tr><td><b>'+h(AUDIT_LABEL[a.event]||a.event)+'</b></td><td>'+h(auditDetail(a))+'</td><td>'+h(fmtSqlTime(a.created_at))+'</td><td>'+h(a.display_name||a.username||a.actor||"sistema")+'</td></tr>').join("");
    content=panel("Histórico de alterações",table("Histórico de alterações",'<th>O que foi</th><th>Detalhe</th><th>Quando</th><th>Quem</th>',rows,"Nenhuma alteração registrada.",4),{hint:"As 40 alterações mais recentes deste campeonato.",flush:true});
  }

  // Navegação fixa da tela (P4). Publicação e Auditoria ficam em "Avançado", na Classificação.
  const PILLS=[["quedas","Lançar resultados"],["cronograma","Cronograma"],["classificacao","Classificação"],["regras","Regras"]];
  const tabs=tournamentTabs(t,"quedas",activeCount)
    +'<nav class="bh-adm-pills" aria-label="Quedas e placar">'+PILLS.map(([key,label])=>'<a href="'+here+(key==="quedas"?"":"?secao="+key)+'"'+(key===section?' aria-current="page"':"")+'>'+h(label)+'</a>').join("")+'</nav>';
  return shell(session,"events",{title:t.title,pageTitle:"Quedas · "+t.title,eyebrow:"Campeonato #"+t.id+" · Quedas e placar",
    lead:gameName(t)+" · "+fmtDayTime(t.starts_at),crumbs:[["Campeonatos","/admin/campeonatos"],[t.title,base],["Quedas e placar"]],
    actions:headerActions(t,official),tabs,flash:flashHtml(msg,t),content,
    ...(wantsBracket?{styles:["sala.css","chave-live.css"]}:{}),
    scripts:["scoreboard-client.js","ui/admin-quedas.js"].concat(wantsBracket?["ui/chave.js"]:[])});
}

/**
 * Passo a passo do campeonato (dono, 2026-12-03: "muita informação, quero prático"):
 * 3 passos (Inscrições → Quedas → Resultado), o passo de agora com UM botão principal,
 * e o que é raro (finalizar, reabrir) recolhido. Sala do jogo e modo teste ficam ao lado.
 * inscrições abertas -> checklist "Pronto para começar?" + Iniciar campeonato (fecha inscrições, trava os times,
 *   vai para as quedas; com pendência, a confirmação começa por "Atenção:");
 * em andamento, 0 quedas -> só "Lançar quedas" (não dá para finalizar sem queda confirmada);
 * em andamento, parte das quedas -> "Lançar quedas"; encerrar antes fica recolhido em "Mais opções", com checkbox;
 * em andamento, todas as quedas -> "Finalizar e publicar campeão" com confirmação no meio da tela (ack=yes);
 * finalizado -> link do resultado oficial.
 */
function statusControls(t,hidden,paidNotOpen,opts={}){
  const official=opts.official||store.officialState(t.id);
  const confirmed=official.rounds.length;
  const finished=Boolean(official.published);
  const started=t.status==="closed";
  const ct=opts.ct||store.counts(t.id);
  const bracket=isBracket(t);
  const champ=started&&!finished?bracketChampion(t):null;
  const stage=finished||champ?3:started?2:1;
  const stepState=n=>n<stage?"done":n===stage?"now":"next";
  const STEPS=[[1,"Inscrições",t.status==="draft"?"Publique para abrir":"Times entram pelo site"],bracket?[2,"Chave","Marque quem venceu cada jogo"]:[2,"Quedas","Lance o resultado de cada queda"],[3,"Resultado","Campeão publicado no site"]];
  const steps='<ol class="bh-flow-steps" aria-label="Passo a passo do campeonato">'+STEPS.map(([n,label,sub])=>{const st=stepState(n);
    return '<li class="bh-flow-step" data-state="'+st+'"'+(st==="now"?' aria-current="step"':"")+'><span class="bh-flow-dot" aria-hidden="true">'+(st==="done"?"✓":n)+'</span><span class="bh-flow-txt"><b>'+h(label)+'</b><small>'+h(sub)+'</small></span></li>';}).join("")+'</ol>';
  const now=(kicker,title,text,cta,extra="")=>'<div class="bh-flow-now"><div class="bh-flow-copy"><span class="bh-flow-kicker">'+h(kicker)+'</span><h3>'+h(title)+'</h3><p>'+text+'</p></div><div class="bh-flow-cta">'+cta+'</div>'+extra+'</div>';
  const forming=opts.forming!=null?opts.forming:formingCount(t);
  const checks=t.status==="open"?readiness(t,ct,forming,opts.regs):[];
  const startAsk=startConfirmAttrs(t,ct,forming,opts.regs);
  const statusForm=(status,label,variant="")=>'<form method="post" action="/admin/status"'+(status==="closed"?startAsk:"")+'>'+hidden+'<input type="hidden" name="status" value="'+status+'">'+(status==="closed"&&!bracket?'<input type="hidden" name="voltar" value="pontuacao">':"")+c.button({label,variant,type:"submit"})+'</form>';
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
  else if(t.status==="open")body=note+now("Agora · passo 1","Inscrições abertas",'<b class="bh-flow-big">'+Number(ct.confirmed)+'</b> de '+Number(t.capacity)+' vagas confirmadas. Confira os times logo abaixo (confirme ou recuse) e depois inicie: as inscrições fecham e os times ficam travados.',statusForm("closed","Iniciar campeonato"),readinessList(checks));
  else if(started&&!finished&&bracket&&champ){
    // Final com vencedor marcado: a chave está concluída. Trocar o vencedor na chave desfaz isso.
    body=now("Concluído · passo 3","Chave concluída","Campeão: <b>"+h(champ.name)+"</b>. Para corrigir, troque o vencedor do jogo na chave.",
      c.button({label:"Ver a chave",href:"/torneio/"+t.id+"/chave"})
      +c.button({label:"Criar próxima edição",variant:"ghost",href:"/admin/campeonatos/novo?base="+t.id}));
  }
  else if(started&&!finished&&bracket){
    // Mata-mata: sem quedas nem "Finalizar" (finishTournament exige quedas); o campeão sai da chave.
    // Com 1 time a chave mostra quem está inscrito, mas ainda não há confronto nem campeão.
    const n=Number(ct.confirmed)||0,alone=n<2;
    body=now("Agora · passo 2","Jogar a chave",alone?(n===0?"Nenhum time confirmado: a chave aparece com o primeiro time.":"Só 1 time confirmado: a chave já mostra o time aguardando adversário.")+" Reabra as inscrições em Mais opções para entrar mais times."
      :"Clique no time que venceu cada jogo para a chave andar. O campeão aparece no fim da chave.",
      c.button({label:"Abrir a chave",href:"/admin/torneio/"+t.id+"/pontuacao"}))
      +more(statusForm("open","Reabrir inscrições","ghost"));
  }
  else if(started&&!finished){
    const N=Number(t.rounds),score="/admin/torneio/"+t.id+"/pontuacao";
    const launch=c.button({label:"Lançar quedas",href:score});
    // "0 de 1 queda confirmada" / "2 de 3 quedas confirmadas" (campeonato de queda única usa o singular).
    const ofN=' de '+N+(N===1?' queda confirmada':' quedas confirmadas');
    // Próxima queda (P4): nome, mapa e horário do cronograma, com o atalho para ajustar.
    const metas=store.roundsForTournament(t.id),doneSet=new Set(official.rounds.map(r=>r.round_no));
    const nextMeta=metas.find(r=>!doneSet.has(r.round_no));
    const anyTime=metas.some(r=>r.scheduled_at);
    const nextLine=nextMeta?'<p class="bh-flow-next"><span>Próxima: <b>'+h(nextMeta.label)+'</b>'
        +(nextMeta.map_name&&nextMeta.map_name!=="Livre"?" · "+h(nextMeta.map_name):"")
        +(nextMeta.scheduled_at?" · "+h(fmtRoundTime(nextMeta.scheduled_at)):"")+'</span> '
        +'<a class="bh-adm-link" href="'+score+'?secao=cronograma">'+(anyTime?"Ajustar cronograma":"Defina o horário das quedas →")+'</a></p>':"";
    if(!confirmed){
      // Sem queda confirmada o servidor recusa finalizar: nem mostra o botão.
      body=now("Agora · passo 2","Lançar as quedas",'<b class="bh-flow-big">0</b>'+ofN+'. Confirme pelo menos 1 queda para poder finalizar.',launch,nextLine)
        +more(statusForm("open","Reabrir inscrições","ghost"));
    }else if(confirmed<N){
      // Encerrar antes do previsto é raro: fica recolhido e pede o checkbox. Mesma regra do
      // finishTournament: quedas confirmadas em sequência (1..X) e nenhum resultado solto depois
      // da X (queda reaberta para correção). Se não der, só avisa qual queda confirmar.
      const done=official.rounds.map(r=>Number(r.round_no)).sort((a,b)=>a-b);
      const X=done.length,gap=done.findIndex((n,i)=>n!==i+1);
      const loose=gap<0?store.row("SELECT round_no FROM matches WHERE tournament_id=? AND round_no>? ORDER BY round_no LIMIT 1",t.id,X):null;
      const pendingNo=gap>=0?gap+1:loose?Number(loose.round_no):0;
      const cut=X+1===N?"A queda "+N+" é descartada":"As quedas "+(X+1)+" a "+N+" são descartadas";
      const early=pendingNo?'<div class="bh-adm-reopen"><p><strong>Encerrar antes</strong><br>Confirme a Queda '+pendingNo+' antes de encerrar.</p></div>'
        :'<form method="post" action="/admin/finalizar" class="bh-adm-reopen">'+hidden
        +'<p><strong>Encerrar antes (com '+X+' '+(X===1?"queda":"quedas")+')</strong><br>'+cut+' e o campeão sai '+(X===1?"pela queda confirmada":"pelas "+X+" quedas confirmadas")
        +'. Dá para tirar o resultado do ar em "Voltar para Em andamento", mas as quedas descartadas não voltam.</p>'
        +'<label class="bh-adm-check"><input type="checkbox" name="ack" value="yes" required><span>Confirmo: encerrar com '+X+' '+(X===1?"queda":"quedas")+'</span></label>'
        +c.button({label:"Encerrar e publicar campeão",variant:"ghost",type:"submit"})+'</form>';
      body=now("Agora · passo 2","Lançar as quedas",'<b class="bh-flow-big">'+X+'</b>'+ofN+'.',launch,nextLine)
        +more(early+reopenForms(false));
    }else{
      const fin='<form method="post" action="/admin/finalizar" data-bh-confirm="'+(N===1?"A queda está confirmada.":"Todas as "+N+" quedas estão confirmadas.")+' O campeão e o pódio vão para o site." data-bh-confirm-title="Finalizar o campeonato?" data-bh-confirm-ok="Finalizar e publicar">'
        +hidden+'<input type="hidden" name="ack" value="yes">'+c.button({label:"Finalizar e publicar campeão",type:"submit"})+'</form>';
      body=now("Agora · passo 2",N===1?"Queda lançada":"Todas as quedas lançadas",'<b class="bh-flow-big">'+confirmed+'</b>'+ofN+'. Confira o placar e publique o campeão.',
        fin+c.button({label:"Ver placar",variant:"ghost",href:score}))
        +more(reopenForms(false));
    }
  }else if(finished){
    body=now("Concluído · passo 3","Campeonato finalizado","O resultado oficial está publicado no site.",c.button({label:"Ver resultado oficial",href:"/torneio/"+t.id+"/resultado-final"})
      +c.button({label:"Criar próxima edição",variant:"ghost",href:"/admin/campeonatos/novo?base="+t.id}))+more(reopenForms(true));
  }
  return '<section class="bh-flow" aria-label="Situação do campeonato">'+steps+body+'</section>';
}

/** Modo teste: cartão abaixo dos times (some depois de finalizado). */
function tournamentExtras(t,hidden,official){
  if((official||store.officialState(t.id)).published)return "";
  // Modo teste (dono, 2026-12-01): para a organização testar sozinha, sem precisar do time cheio.
  const test=Number(t.test_mode)===1;
  // Ligar com inscrições abertas deixa time de 1 jogador entrar: pede confirmação. Desligar, não.
  const ask=!test&&t.status==="open"?' data-bh-confirm="Times de 1 jogador vão poder se inscrever neste campeonato enquanto o modo teste estiver ligado." data-bh-confirm-title="Ligar modo teste?" data-bh-confirm-ok="Ligar"':"";
  const testBox='<form method="post" action="/admin/teste" id="modo-teste" class="bh-adm-test bh-flow-card'+(test?' is-on':'')+'"'+ask+'>'+hidden
    +'<input type="hidden" name="ligar" value="'+(test?"0":"1")+'">'
    +'<div class="bh-adm-room-head"><strong>Modo teste</strong><span class="bh-adm-room-pill" data-on="'+(test?"1":"0")+'">'+(test?"Ligado":"Desligado")+'</span></div>'
    +'<p>'+(test?'Times de 1 jogador já se inscrevem e o campeonato roda com 1 time só.':'Deixa a organização testar sozinha: time de 1 jogador e campeonato com 1 time.')+'</p>'
    +c.button({label:test?'Desligar':'Ligar modo teste',variant:'ghost',type:'submit'})+'</form>';
  return testBox;
}
/**
 * Sala do jogo (Frente 4 do Hidra, dono, 2026-12-02): a senha só aparece na sala de cada time depois do início;
 * com "Exigir Hidra AC", só para quem está com o Hidra ligado. O checkbox vai sempre junto: sem ele, salvar
 * a senha desligaria o Hidra. voltar="pontuacao" é para quando o form estiver na tela de quedas.
 */
function roomForm(t,hidden,voltar="",{title="Sala do jogo",text="Cada time vê a senha na própria sala quando o campeonato começa."}={}){
  const needHidra=Number(t.require_hidra)===1;
  const pass=String(t.room_password||"");
  const roomState=pass?(needHidra?"Senha salva · Hidra exigido":"Senha salva"):"Sem senha";
  return '<form method="post" action="/admin/sala-jogo" id="sala-do-jogo" class="bh-adm-room bh-flow-card">'+hidden
    +(voltar?'<input type="hidden" name="voltar" value="'+h(voltar)+'">':"")
    +'<div class="bh-adm-room-head"><strong>'+h(title)+'</strong><span class="bh-adm-room-pill" data-on="'+(pass?"1":"0")+'">'+h(roomState)+'</span></div>'
    +'<p>'+h(text)+'</p>'
    +'<div class="bh-adm-room-row"><input class="bh-input" name="senha" maxlength="120" autocomplete="off" aria-label="Senha ou código da sala" value="'+h(pass)+'" placeholder="Ex.: sala 4821 · senha bh77">'
    +c.button({label:"Salvar",type:"submit"})+'</div>'
    +'<label class="bh-adm-check"><input type="checkbox" name="hidra" value="1"'+(needHidra?" checked":"")+'><span><b>Exigir Hidra AC</b> · só vê a senha quem está com o Hidra ligado</span></label>'
    +'</form>';
}

/** Título da próxima edição (P5): "Copa #3" vira "Copa #4"; sem número, ganha " #2". Sempre até 80 caracteres. */
function nextEditionTitle(title){
  const text=String(title||"");
  const m=/#(\d+)\s*$/.exec(text);
  const n=m?Number(m[1]):NaN;
  if(m&&Number.isSafeInteger(n+1)){
    // Corta só o prefixo e mantém um espaço antes do "#" (sem isso, "... #99" viraria "...#100" no limite).
    const suffix="#"+(n+1),prefix=text.slice(0,m.index),room=80-suffix.length;
    return (prefix.length>room?prefix.slice(0,room-1).trimEnd()+" ":prefix)+suffix;
  }
  return text.slice(0,77)+" #2";
}
/** Data da próxima edição: a da base somando semanas até passar de agora + 1 h (horário da Bahia, sem horário de verão). */
function nextEditionDate(iso,now=Date.now()){
  const at=Date.parse(iso);
  if(!Number.isFinite(at))return "";
  const week=7*86400000,min=now+3600000;
  // Pelo menos uma semana depois da base (a próxima edição nunca cai no mesmo dia da anterior).
  const weeks=at+week>min?1:Math.floor((min-at)/week)+1;
  return require("../../src/security").inputDateTime(new Date(at+weeks*week).toISOString());
}
/** A base tem pontuação diferente do padrão (tabela, pontos por abate ou penalidade por morte)? */
function customScoring(t){
  try{
    const sc=require("../../src/scoring"),rules=sc.scoringRules(t);
    return sc.formatPlacement(rules.placements)!==sc.formatPlacement(sc.DEFAULT_PLACEMENT)||Number(rules.killPoints)!==1||Number(rules.deathPenalty)!==0;
  }catch{return false;}
}
/**
 * /admin/campeonatos/novo — só o formulário de criação. Com base (?base=id, P5 "Nova edição"), vem preenchido
 * com os dados da base, igual à aba Editar. Não copia fase, senha da sala, Hidra, modo teste, inscrições nem quedas.
 */
/** Amanhã às 20:00 no horário da Bahia, no formato do datetime-local (P6: o Criar já vem com data). */
function tomorrowAt20(now=Date.now()){
  const p=Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:"America/Bahia",year:"numeric",month:"2-digit",day:"2-digit"})
    .formatToParts(new Date(now+86400000)).map(x=>[x.type,x.value]));
  return p.year+"-"+p.month+"-"+p.day+"T20:00";
}
const MODES=[["solo","Solo"],["duo","Dupla"],["squad","Equipe"]];
const FORMATS=[["quedas","Por quedas (todos na mesma sala, pontos)"],["mata-mata","Mata-mata (chave espelhada)"]];
const LOCK_HINT="Travado: já houve inscrição neste campeonato.";
const isDefaultPrize=v=>!String(v==null?"":v).trim()||String(v).trim()==="A definir";
/** Campo com atributos no invólucro (data-camp-format / data-camp-rounds, que o script esconde). */
const fieldWrap=(attr,label,input,hint)=>`<div class="bh-field" ${attr}><label>${h(label)}</label>${input}${hint?`<p class="bh-hint">${h(hint)}</p>`:""}</div>`;
/**
 * Campos do campeonato em blocos (P6), usados no Criar (e Nova edição) e na aba Editar. Os names são os de sempre:
 * o servidor (eventForm/editTournament) valida igual, com ou sem o script.
 * v: valores já prontos para os inputs (title, game, starts, mode, size, capacity, fee, rounds, vehicle, first...).
 * regLocked: já houve inscrição — jogo e modo vão por hidden; jogadores, vagas e valor ficam readonly (nunca disabled).
 * maxRound: maior queda com resultado (as quedas não descem abaixo dela).
 */
function eventFields(v,{isNew=false,regLocked=false,maxRound=0}={}){
  if(isNew)return newCampFields(v);
  const types=require("../../src/tournament-types");
  const val=x=>' value="'+h(x==null?"":String(x))+'"';
  const lock=!!regLocked&&!isNew;
  const ro=lock?" readonly data-camp-locked":"";
  const keep=(name,value)=>'<input type="hidden" name="'+name+'"'+val(value)+'>';
  const game=v.game||"";
  const genre=game?types.genreOf(game):null;
  const gameInput=lock?gameSelect(game,{allowLegacy:true,locked:true})+keep("game",game):gameSelect(game,{allowLegacy:!isNew});
  const modeInput=`<select class="bh-input"${lock?" disabled":' name="mode"'} data-camp-mode>${MODES.map(([m,l])=>opt(m,l,v.mode)).join("")}</select>`+(lock?keep("mode",v.mode):"");
  // Com o jogo travado, só os tipos dele; senão todos os grupos (o script mostra só o do jogo escolhido).
  const typeInput=lock?typeSelect(v.category,game):typeSelect(v.category,undefined,genre);
  const rounds=Math.max(0,Number(maxRound)||0);
  const prizesOpen=!isNew&&(["first","second","third","mvp"].some(k=>!isDefaultPrize(v[k]))||!!String(v.banner||"").trim());
  const step=n=>isNew?' data-camp-step="'+n+'"':"";
  const prizeFields=`<div class="bh-adm-prizes">
        ${field("Prêmio 1º",'<input class="bh-input" name="first"'+val(v.first)+'>')}
        ${field("Prêmio 2º",'<input class="bh-input" name="second"'+val(v.second)+'>')}
        ${field("Prêmio 3º",'<input class="bh-input" name="third"'+val(v.third)+'>')}
        ${field("Prêmio MVP",'<input class="bh-input" name="mvp"'+val(v.mvp)+'>')}
      </div>`;
  return `<fieldset class="bh-adm-fset"${step(1)}><legend>1. O básico</legend>
      ${field("Nome do campeonato",'<input class="bh-input" name="title" required minlength="2" maxlength="80" placeholder="Ex.: VOID CUP · Abertura"'+(v.title?val(v.title):"")+'>')}
      ${field("Jogo",gameInput,lock?LOCK_HINT:"")}
      ${field("Início (horário da Bahia)",'<input class="bh-input" name="starts_at" type="datetime-local" required'+(v.starts?val(v.starts):"")+(isNew?' min="'+h(require("../../src/security").inputDateTime(new Date()))+'"':"")+'>')}
    </fieldset>
    <fieldset class="bh-adm-fset"${step(2)}><legend>2. Times e formato</legend>
      ${field("Tipo (aparece na página do jogo)",typeInput,"Cada jogo tem os seus tipos. Eliminatória, Contra Squad e Duelo usam Mata-mata; Por quedas usa Por quedas.")}
      ${field("Exclusivo para guildas assinantes",`<select class="bh-input" name="exclusive_tier">${[["","Não: aberto para todos"],["pro","Sim: só guildas do plano Pro"]].map(([m,l])=>opt(m,l,v.exclusive==="elite"?"pro":v.exclusive||"")).join("")}</select>`,"Só entra quem está numa guilda do jogo com o plano Pro.")}
      ${fieldWrap("data-camp-format","Formato da chave",`<select class="bh-input" name="format">${FORMATS.map(([m,l])=>opt(m,l,v.format||"quedas")).join("")}</select>`,"Por quedas: os squads jogam juntos e somam pontos. Mata-mata: um contra um, quem perde sai.")}
      ${field("Modo",modeInput,lock?LOCK_HINT:"")}
      ${field("Jogadores por equipe",'<input class="bh-input" name="team_size" type="number" min="1" max="10" required'+val(v.size)+ro+' data-camp-size>',lock?LOCK_HINT:"")}
      ${field("Vagas",'<input class="bh-input" name="capacity" type="number" min="2" max="512" required'+val(v.capacity)+ro+'>',lock?LOCK_HINT:"")}
      ${fieldWrap("data-camp-rounds","Quedas",'<input class="bh-input" name="rounds" type="number" min="'+Math.max(1,rounds)+'" max="50" required'+val(v.rounds)+'>',rounds>0?"Já há resultado até a Queda "+rounds+".":"")}
      ${field("Inscrição (R$)",'<input class="bh-input" name="fee" type="number" min="0" max="100000" step="0.01" required'+val(v.fee)+ro+'>',
        lock?LOCK_HINT:isNew?"R$ 0,00: gratuito. Acima de zero: fica como rascunho pago, sem cobrança, até o Mercado Pago ser homologado.":"Eventos pagos não abrem enquanto o Mercado Pago estiver desligado.")}
    </fieldset>
    ${isNew?`<fieldset class="bh-adm-fset" data-camp-step="3" data-camp-sched-step><legend>3. Cronograma das quedas</legend>
      <p class="bh-hint">Horário (da Bahia) e mapa de cada queda. Dá para ajustar depois em Quedas e placar.</p>
      <div class="bh-adm-sched" data-camp-sched></div>
    </fieldset>
    <fieldset class="bh-adm-fset" data-camp-step="4"><legend>4. Premiação</legend>${prizeFields}</fieldset>`:""}
    <details class="bh-flow-more bh-adm-fset-more"${prizesOpen||isNew?" open":""}${isNew?' data-camp-step="4"':""}><summary>${isNew?"Extras (opcional)":"Prêmios e extras (opcional)"}</summary><div class="bh-flow-more-body">
      ${isNew?"":prizeFields}
      ${field("Regras de veículos (opcional)",'<input class="bh-input" name="vehicle"'+val(v.vehicle)+'>')}
      ${field("Banner HTTPS (opcional)",'<input class="bh-input" name="banner" placeholder="https://..."'+(v.banner?val(v.banner):"")+'>')}
    </div></details>`;
}
/*
 * Criar campeonato em telas (dono, 12 Dez): 1 o b\u00e1sico (jogo, banner, nome, in\u00edcio) \u2192 2 formato (cart\u00f5es)
 * \u2192 3 times \u2192 4 cronograma (a \u00faltima queda \u00e9 a Final) \u2192 5 premia\u00e7\u00e3o \u2192 6 revisar.
 * O cart\u00e3o do formato preenche tipo (category), chave (format) e modalidade; o servidor confere tudo de novo.
 */
const CAMP_FORMATS=[
  {id:"quedas",genre:"br",category:"quedas",format:"quedas",name:"Battle Royale por Queda",text:"Todos na mesma sala. Pontos por coloca\u00e7\u00e3o e kills somados em cada queda.",icon:"M4 20V10M10 20V4M16 20v-7M22 20H2"},
  {id:"br-eliminatoria",genre:"br",category:"br-eliminatoria",format:"quedas",name:"Battle Royale Eliminat\u00f3ria",text:"A cada queda os piores saem. Quem continua ganhando avan\u00e7a at\u00e9 a final.",icon:"M3 5h6v4h6V5h6M9 9v6h6V9M12 15v5"},
  {id:"relampago",genre:"br",category:"relampago",format:"quedas",name:"Battle Royale Rel\u00e2mpago",text:"Uma queda s\u00f3. 1\u00ba, 2\u00ba e 3\u00ba ganham pela coloca\u00e7\u00e3o, sem pontua\u00e7\u00e3o.",icon:"M13 2 4 14h7l-1 8 9-12h-7z"},
  {id:"contra-squad",genre:"br",category:"contra-squad",format:"mata-mata",name:"Contra Squad",text:"Squad contra squad em chave. Quem ganha avan\u00e7a, quem perde sai.",icon:"M5 4l6 6M19 4l-6 6M5 20l6-6M19 20l-6-6"},
  {id:"profissional",genre:"br",category:"profissional",format:"quedas",name:"Modo Profissional",text:"Semana de quedas por pontos; os 4 melhores v\u00e3o para a final sala contra sala (1\u00ba x 4\u00ba, 2\u00ba x 3\u00ba).",icon:"M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4"},
  {id:"eliminatoria",genre:"fps",category:"eliminatoria",format:"mata-mata",name:"Mata-mata 5x5",text:"Chave de times. Quem ganha avan\u00e7a, quem perde sai.",icon:"M3 5h6v4h6V5h6M9 9v6h6V9M12 15v5"},
  {id:"duelo",genre:"fps",category:"duelo",format:"mata-mata",name:"Duelo 1x1",text:"Duelos individuais em chave. S\u00f3 a mira decide.",icon:"M5 4l6 6M19 4l-6 6M5 20l6-6M19 20l-6-6"},
];
function newCampFields(v){
  const val=x=>' value="'+h(x==null?"":String(x))+'"';
  const types=require("../../src/tournament-types");
  const genres={},arts={};
  // Banner padr\u00e3o = a mesma arte que o site mostra no cart\u00e3o do campeonato (jogo + formato), dono 12 Dez 2026.
  for(const g of GAMES){genres[g.id]=types.genreOf(g.id);arts[g.id]={};
    for(const x of CAMP_FORMATS){try{arts[g.id][x.id]=assetUrl(require("./game").typeArt(g.id,x.category||"",x.format||"quedas"));}catch{arts[g.id][x.id]="";}}}
  // Cart\u00e3o marcado: o do tipo salvo no estilo do jogo; sen\u00e3o, pela chave (mata-mata no BR = Contra Squad).
  const genre=v.game?types.genreOf(v.game):"br";
  const mine=CAMP_FORMATS.filter(x=>x.genre===genre&&!x.soon);
  const cur=(mine.find(x=>x.id===v.category)||mine.find(x=>x.format===(v.format||"quedas"))||mine[0]).id;
  const curCard=CAMP_FORMATS.find(x=>x.id===cur);
  const card=x=>`<label class="bh-cf-card${x.soon?" is-soon":""}" data-genre="${x.genre}"><input type="radio" name="modalidade" value="${h(x.id)}" data-category="${h(x.category||"")}" data-format="${h(x.format||"")}"${x.soon?" disabled":""}${x.id===cur?" checked":""}>
      <span class="bh-cf-ico" aria-hidden="true"><svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${x.icon}"/></svg></span>
      <b>${h(x.name)}</b><span>${h(x.text)}</span>${x.soon?'<em>Em breve</em>':""}</label>`;
  const prize=(k,label,cls,ico)=>`<label class="bh-pz-card ${cls}"><span class="bh-pz-medal" aria-hidden="true">${ico}</span><span class="bh-pz-label">${label}</span>
      <input class="bh-input" name="${k}"${val(v[k])} maxlength="90" placeholder="Ex.: R$ 100"></label>`;
  return `<fieldset class="bh-adm-fset bh-cn-basic" data-camp-step="1"><legend>1. O b\u00e1sico</legend>
      ${field("Jogo",gameSelect(v.game||""))}
      <div class="bh-field bh-cn-banner" data-camp-banner data-arts="${h(JSON.stringify(arts))}" data-genres="${h(JSON.stringify(genres))}"><label>Banner</label>
        <div class="bh-cn-banner-opts" role="radiogroup" aria-label="Banner">
          <label><input type="radio" name="banner_mode" value="padrao" checked> Usar o padr\u00e3o do site</label>
          <label><input type="radio" name="banner_mode" value="proprio"> Enviar meu banner</label>
        </div>
        <div class="bh-cn-banner-up" data-camp-banner-up hidden><input class="bh-input" type="file" accept="image/png,image/jpeg,image/webp" data-camp-banner-file><p class="bh-hint" data-camp-banner-msg>PNG, JPEG ou WebP, at\u00e9 8 MB. Formato largo (ex.: 1600\u00d7600).</p></div>
        <input type="hidden" name="banner"${val(v.banner||"")}>
      </div>
      ${field("Nome do campeonato",'<input class="bh-input" name="title" required minlength="2" maxlength="80" placeholder="Ex.: VOID CUP \u00b7 Abertura"'+(v.title?val(v.title):"")+'>')}
      ${field("Quando come\u00e7a (hor\u00e1rio da Bahia)",'<input class="bh-input" name="starts_at" type="datetime-local" required'+(v.starts?val(v.starts):"")+' min="'+h(require("../../src/security").inputDateTime(new Date()))+'">')}
    </fieldset>
    <fieldset class="bh-adm-fset bh-cf" data-camp-step="2"><legend>2. Formato</legend>
      <p class="bh-hint">Como o campeonato vai ser jogado.</p>
      <div class="bh-cf-grid" role="radiogroup" aria-label="Formato">${CAMP_FORMATS.map(card).join("")}</div>
      <input type="hidden" name="category"${val(curCard.category)}><input type="hidden" name="format"${val(curCard.format)}>
    </fieldset>
    <fieldset class="bh-adm-fset" data-camp-step="3"><legend>3. Times e regras</legend>
      ${field("Modo",'<select class="bh-input" name="mode" data-camp-mode>'+MODES.map(([m,l])=>opt(m,l,v.mode)).join("")+'</select>')}
      ${field("Jogadores por equipe",'<input class="bh-input" name="team_size" type="number" min="1" max="10" required'+val(v.size)+' data-camp-size>')}
      ${field("Vagas",'<input class="bh-input" name="capacity" type="number" min="2" max="512" required'+val(v.capacity)+'>')}
      ${fieldWrap("data-camp-rounds","Quedas",'<input class="bh-input" name="rounds" type="number" min="1" max="50" required'+val(v.rounds)+'>',"A \u00faltima \u00e9 sempre a Final.")}
      ${fieldWrap("data-camp-advance hidden","Times que passam em cada queda",'<input class="bh-input" name="advance" maxlength="80" placeholder="Vazio: passa a metade" inputmode="numeric">',"Um n\u00famero por queda antes da Final, separados por v\u00edrgula. Ex.: 12 times e 3 quedas: 6,3 (6 passam da Queda 1, 3 da Queda 2).")}
      <p class="bh-hint" data-camp-pro hidden>Modo Profissional: as quedas da semana somam pontos. Com todas publicadas, os 4 melhores v\u00e3o para a chave final: 1\u00ba x 4\u00ba e 2\u00ba x 3\u00ba; quem vence faz a final.</p>
      ${field("Inscri\u00e7\u00e3o (R$)",'<input class="bh-input" name="fee" type="number" min="0" max="100000" step="0.01" required'+val(v.fee)+'>',"R$ 0,00: gratuito. Acima de zero: fica como rascunho pago at\u00e9 o pagamento ser liberado.")}
      ${field("Exclusivo para guildas assinantes",`<select class="bh-input" name="exclusive_tier">${[["","N\u00e3o: aberto para todos"],["pro","Sim: s\u00f3 guildas do plano Pro"]].map(([m,l])=>opt(m,l,v.exclusive==="elite"?"pro":v.exclusive||"")).join("")}</select>`)}
      ${field("Regras de ve\u00edculos (opcional)",'<input class="bh-input" name="vehicle"'+val(v.vehicle)+'>')}
    </fieldset>
    <fieldset class="bh-adm-fset" data-camp-step="4" data-camp-sched-step><legend>4. Cronograma</legend>
      <p class="bh-hint">Hor\u00e1rio (da Bahia) e mapa de cada queda. A \u00faltima \u00e9 a Final: marque ali a data da final. D\u00e1 para ajustar depois em Quedas e placar.</p>
      <div class="bh-adm-sched" data-camp-sched></div>
    </fieldset>
    <fieldset class="bh-adm-fset bh-pz" data-camp-step="5"><legend>5. Premia\u00e7\u00e3o</legend>
      <div class="bh-pz-grid">
        ${prize("first","1\u00ba lugar","is-gold","1")}${prize("second","2\u00ba lugar","is-silver","2")}${prize("third","3\u00ba lugar","is-bronze","3")}${prize("mvp","MVP","is-mvp","\u2605")}
      </div>
      <p class="bh-hint bh-pz-hint">Valor em reais (ex.: <b>R$ 100</b>) pode ser pago pela carteira do site no fim do campeonato. Outro pr\u00eamio (skin, headset) fica escrito e \u00e9 entregue por fora. Deixe "A definir" se ainda n\u00e3o sabe.</p>
      ${campLoss()}
    </fieldset>`;
}
/** Resumo ao vivo embaixo do botão (o script preenche; sem script fica vazio). */
const campSummary='<p class="bh-adm-live" data-camp-summary aria-live="polite"></p>';
/**
 * Aviso de prejuízo ao vivo (dono, 22 Dez 2026: "se o prêmio passar do que as inscrições pagam, aparece 'este
 * campeonato pode dar prejuízo de R$ X'"). O script soma os prêmios em reais (mesma regra do pagamento pela carteira)
 * e compara com inscrição × vagas. entrou/pagos: o que já foi pago neste campeonato (só na edição).
 */
const campLoss=({entrou=0,pagos=0}={})=>`<p class="bh-adm-note bh-adm-loss" data-camp-loss data-entrou="${Number(entrou)||0}" data-pagos="${Number(pagos)||0}" role="status" hidden></p>`;
function adminTournamentNew(session,base=null){
  const b=base||null;
  const types=require("../../src/tournament-types");
  const copyRules=b&&customScoring(b);
  const v=b?{title:nextEditionTitle(b.title),game:b.game_id&&b.game_id!=="legacy"?b.game_id:"",starts:nextEditionDate(b.starts_at),
      mode:b.mode,size:Number(b.players_per_team),capacity:Number(b.capacity),fee:(Number(b.fee_cents)/100).toFixed(2),rounds:Number(b.rounds),
      category:types.typeOf(b).id,format:b.format||"quedas",vehicle:b.vehicle,first:b.prize_first,second:b.prize_second,third:b.prize_third||"A definir",
      mvp:b.prize_mvp,banner:b.banner_url||"",exclusive:b.exclusive_tier||""}
    :{title:"",game:"",starts:tomorrowAt20(),mode:"squad",size:4,capacity:16,fee:"0",rounds:3,category:"quedas",format:"quedas",
      vehicle:"Não se aplica",first:"A definir",second:"A definir",third:"A definir",mvp:"A definir",banner:""};
  const note=b?'<p class="bh-adm-note bh-adm-note--info">Copiamos tudo de <b>'+h(b.title)+'</b>. Confira a data e crie: ele nasce como rascunho, ninguém vê até você publicar.</p>':"";
  const content=note+panel("Dados do campeonato",`<form class="bh-admin-form" method="post" action="/admin/criar" data-camp-form data-camp-new="1">${csrf(session)}
      ${eventFields(v,{isNew:true})}
      <fieldset class="bh-adm-fset" data-camp-step="6"><legend>6. Revisar e criar</legend><div class="bh-adm-review" data-camp-review></div>${campLoss()}
      ${b?"":'<label class="bh-adm-check bh-adm-check--test"><input type="checkbox" name="todos_jogos" value="1"><span><b>Publicar em todos os jogos ao mesmo tempo (teste)</b><small>Cria um campeonato igual em cada um dos '+require("../../src/games").GAMES.length+' jogos, já com inscrições abertas e modo teste ligado. O tipo e a chave ficam no padrão de cada jogo.</small></span></label>'}
      ${copyRules?'<input type="hidden" name="regras_de" value="'+Number(b.id)+'"><label class="bh-adm-check"><input type="checkbox" name="copiar_regras" value="1" checked><span>Copiar as regras de pontuação</span></label>':""}
      <div class="bh-adm-form-actions">${c.button({label:"Criar campeonato",type:"submit"})}${c.button({label:"Cancelar",variant:"ghost",href:"/admin/campeonatos"})}</div>
      ${campSummary}</fieldset></form>`,
    {hint:"Ele nasce como rascunho: ninguém vê até você publicar. No Resumo, clique em Publicar e abrir inscrições."});
  const scripts=["ui/admin-campeonato.js"];
  if(b)return shell(session,"new",{title:"Nova edição",pageTitle:"Nova edição · "+b.title,lead:"Mesmos dados da edição anterior. Ajuste o que mudou e crie.",
    crumbs:[["Campeonatos","/admin/campeonatos"],[b.title,"/admin/torneio/"+Number(b.id)],["Nova edição"]],content,scripts});
  return shell(session,"new",{title:"Novo campeonato",lead:"Preencha os dados do evento. Dá para mudar quase tudo depois; após a 1ª inscrição, jogo, modo, jogadores, vagas e valor travam.",
    crumbs:[["Campeonatos","/admin/campeonatos"],["Novo campeonato"]],content,scripts});
}

const TOURNAMENT_TABS=[["resumo","Resumo"],["inscritos","Inscritos"],["quedas","Quedas e placar"],["editar","Editar"],["financeiro","Financeiro"]];
/** Abas de um campeonato. "Quedas e placar" é uma tela própria (/pontuacao); no mata-mata vira "Chave" (/torneio/:id/chave). */
function tournamentTabs(t,current,inscritos){
  const base="/admin/torneio/"+t.id,bracket=isBracket(t);
  // Rascunho não tem página pública (a chave dá 404): a aba fica na tela explicativa do painel.
  const href=key=>key==="quedas"?(bracket&&t.status!=="draft"?"/torneio/"+t.id+"/chave":base+"/pontuacao"):key==="resumo"?base:base+"?aba="+key;
  return `<nav class="bh-adm-tabs" aria-label="Seções do campeonato">${TOURNAMENT_TABS.map(([key,text])=>`<a href="${href(key)}"${key===current?' aria-current="page"':""}>${h(key==="quedas"&&bracket?"Chave":text)}${key==="inscritos"?`<span>${Number(inscritos)}</span>`:""}</a>`).join("")}</nav>`;
}
/**
 * Conferir os times antes de iniciar (dono, 2026-12-03: "confirmamos os times e suas inscrições ou recusamos").
 * Só com inscrições abertas: inscritos (com Recusar) e salas ainda montando (Confirmar ou Recusar).
 */
const REG_LABEL={confirmed:["Inscrito","1"],pending:["Aguardando pagamento","0"],review:["Pagamento em revisão","0"]};
// Rótulo de toda situação de inscrição (a aba Inscritos também mostra quem saiu). REG_LABEL fica só com as ativas.
const REG_STATUS={...REG_LABEL,expired:["Reserva expirada","0"],cancelled:["Recusado ou cancelado","0"],refunded:["Reembolsado","0"]};
const regActive=regs=>regs.filter(r=>REG_LABEL[r.status]);
/** Recusar um time inscrito (field="inscricao") ou uma sala montando (field="sala"). voltar="inscritos" volta para a aba Inscritos. */
function refuseForm(hidden,field,id,name,voltar=""){
  return '<form method="post" action="/admin/times/recusar" data-bh-confirm="'+h(name)+' sai do campeonato e a sala do time é fechada. Os jogadores podem montar outro time enquanto as inscrições estiverem abertas." data-bh-confirm-title="Recusar '+h(name)+'?" data-bh-confirm-ok="Recusar time">'
    +hidden+'<input type="hidden" name="'+field+'" value="'+Number(id)+'">'+(voltar?'<input type="hidden" name="voltar" value="'+h(voltar)+'">':"")
    +c.button({label:"Recusar",variant:"danger",type:"submit",size:"sm"})+'</form>';
}
function reviewTeams(t,hidden,regs){
  if(t.status!=="open")return "";
  const size=Number(t.players_per_team||4);
  const active=regActive(regs);
  const rooms=store.all("SELECT r.id,r.name,(SELECT COUNT(*) FROM squad_members m WHERE m.room_id=r.id AND m.reserve=0) n FROM squad_rooms r WHERE r.tournament_id=? AND r.status='open' ORDER BY r.id",t.id);
  const refuse=(field,id,name)=>refuseForm(hidden,field,id,name);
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
function adminTournament(t,session,wantedTab="",msg=null){
  const tab=pickTab(TOURNAMENT_TABS.filter(([key])=>key!=="quedas"),wantedTab);
  const regs=store.registrations(t.id);
  const base="/admin/torneio/"+t.id;
  const hidden=`${csrf(session)}<input type="hidden" name="id" value="${t.id}">`;
  let content="";
  // No Resumo o estado oficial é lido uma vez e reaproveitado no cabeçalho; nas outras abas o cabeçalho consulta sozinho.
  let official=null;
  if(tab==="resumo"){
    const ct=store.counts(t.id),s=store.sales(t.id);
    const paidNotOpen=t.fee_cents>0&&t.status!=="open";
    // Calculados uma vez e repassados (o passo a passo, o checklist e os cartões usam os mesmos números).
    official=store.officialState(t.id);
    const forming=formingCount(t);
    // Números conforme a fase: com inscrições abertas, vagas livres (e quem monta a sala); no pago, a receita.
    const stats=(t.status==="open"?stat(Math.max(0,Number(t.capacity)-Number(ct.confirmed)),"vagas livres")+(forming>0?stat(forming,"montando a sala"):""):"")
      +(t.fee_cents>0?stat(money(s.revenue),"receita bruta",ct.review?"warn":""):"");
    const showRoom=t.status==="open"||t.status==="closed"&&!official.published;
    content=`${stats?`<div class="bh-adm-stats bh-flow-stats">${stats}</div>`:""}
    ${ct.review||ct.pending?`<p class="bh-adm-note">${ct.pending?Number(ct.pending)+" reserva(s) aguardando pagamento. ":""}${ct.review?Number(ct.review)+" pagamento(s) em revisão: veja em Financeiro.":""}</p>`:""}
    ${(()=>{const a=require("../../src/camp-prejuizo").aviso(t);return a?`<p class="bh-adm-note bh-adm-loss${a.tom==="info"?" bh-adm-note--info":""}" role="status">${a.tom==="warn"?'<b>\u26a0 </b>':""}${h(a.texto)}${a.tom==="warn"?' <a class="bh-adm-link" href="'+base+'?aba=editar">Ajustar prêmio, vagas ou inscrição</a>':""}</p>`:"";})()}
    ${statusControls(t,hidden,paidNotOpen,{forming,official,ct,regs})}
    ${isBracket(t)?"":require("./admin-sala").roundsTimeline(t,official)}
    ${require("./admin-sala").prizeCard(t,session)}
    ${showRoom?roomForm(t,hidden):""}
    ${reviewTeams(t,hidden,regs)}
    ${tournamentExtras(t,hidden,official)}`;
  }
  if(tab==="inscritos"){
    // Aba Inscritos (P1): só as inscrições ativas na tabela; quem saiu fica recolhido embaixo.
    const size=Number(t.players_per_team||4),paid=t.fee_cents>0;
    const active=regActive(regs),gone=regs.filter(r=>!REG_LABEL[r.status]);
    const pill=r=>{const [label,on]=REG_STATUS[r.status]||[r.status,"0"];return '<span class="bh-adm-room-pill" data-on="'+h(on)+'">'+h(label)+'</span>';};
    const teamCell=r=>'<td><b>'+h(r.team_name)+'</b><div class="bh-hint">capitão '+h(r.captain_name)+' · '+r.players.length+' de '+size+' jogadores</div>'
      +'<div class="bh-hint">'+(r.players.map(p=>h(p.game_name)).join(", ")||"sem jogadores")+'</div></td>';
    const payCell=r=>paid?'<td>'+(r.payment_id?(r.status==="confirmed"?'Pago':'Em revisão')+'<div class="bh-hint">'+h(r.payment_id)+'</div>':"—")+'</td>':"";
    const action=r=>{
      if(r.status==="pending")return '<form method="post" action="/admin/cancelar-inscricao" data-bh-confirm="A vaga volta a ficar livre. Se o time pagar depois, o pagamento vai para revisão no Financeiro." data-bh-confirm-title="Liberar reserva de '+h(r.team_name)+'?" data-bh-confirm-ok="Liberar vaga">'
        +csrf(session)+'<input type="hidden" name="id" value="'+Number(r.id)+'">'+c.button({label:"Liberar reserva",variant:"ghost",type:"submit",size:"sm"})+'</form>';
      // Em revisão no pago = chegou dinheiro (atrasado ou divergente): não recusar sem passar pelo Financeiro.
      if(t.status==="open"&&(r.status==="confirmed"&&!(paid&&r.payment_id)||r.status==="review"&&!paid))return refuseForm(hidden,"inscricao",r.id,r.team_name,"inscritos");
      if(paid&&r.status==="review")return (t.status==="open"?'<span class="bh-hint">Pagamento chegou fora do prazo: confira no Financeiro antes de recusar</span>':"")+'<div><a class="bh-adm-link" href="/admin/torneio/'+t.id+'?aba=financeiro">Ver no Financeiro</a></div>';
      if(t.status==="open"&&paid&&r.payment_id&&r.status==="confirmed")return '<span class="bh-hint">Pago: devolva no Mercado Pago para recusar</span>';
      return "—";
    };
    const cols=paid?4:3;
    const regRows=active.map(r=>'<tr>'+teamCell(r)+'<td>'+pill(r)+'</td>'+payCell(r)+'<td>'+action(r)+'</td></tr>').join("");
    const empty=t.status==="draft"?"Nenhum time ainda. Publique o campeonato (aba Resumo) para abrir as inscrições."
      :"Nenhum time inscrito ainda. Divulgue a página do campeonato para os líderes de guilda inscreverem o time.";
    const goneBlock=gone.length?'<details class="bh-adm-gone"><summary>Saíram do campeonato ('+gone.length+')</summary>'
      +table("Saíram do campeonato",'<th>Equipe</th><th>Situação</th>',gone.map(r=>'<tr><td><b>'+h(r.team_name)+'</b><div class="bh-hint">capitão '+h(r.captain_name)+'</div></td><td>'+pill(r)+'</td></tr>').join(""),"",2)
      +'</details>':"";
    const pageLink=t.status!=="draft"?c.button({label:"Abrir página do campeonato",variant:"ghost",href:"/torneio/"+t.id}):"";
    content=panel("Equipes inscritas",table("Inscritos",'<th>Equipe</th><th>Situação</th>'+(paid?'<th>Pagamento</th>':"")+'<th>Ação</th>',regRows,empty,cols)+goneBlock,
        {actions:pageLink+c.button({label:"Exportar CSV",variant:"ghost",href:"/admin/export/"+t.id}),flush:true});
  }
  if(tab==="editar"){
    // P6: o que está travado aparece ANTES de salvar (o servidor recusa igual em editTournament).
    const off=store.officialState(t.id);
    const frozen=t.status==="cancelled"||!!off.published||off.rounds.length>0;
    const regLocked=!frozen&&regs.length>0;
    const maxRound=Number((store.all("SELECT COALESCE(MAX(round_no),0) m FROM matches WHERE tournament_id=?",t.id)[0]||{}).m)||0;
    const quedasHref=isBracket(t)&&t.status!=="draft"?"/torneio/"+t.id+"/chave":base+"/pontuacao";
    const n=off.rounds.length;
    const why=t.status==="cancelled"?"Campeonato cancelado não pode ser editado."
      :off.published?"O resultado final está publicado. Para editar, use 'Voltar para Em andamento' no Resumo.":"";
    const frozenNote=!frozen?""
      :why?'<p class="bh-adm-note">'+h(why)+'</p>'
      :'<p class="bh-adm-note">Há '+n+(n===1?" queda confirmada":" quedas confirmadas")+'. Reabra as quedas em <a class="bh-adm-link" href="'+h(quedasHref)+'">Quedas e placar</a> para editar os dados.</p>';
    const v={title:t.title,game:t.game_id||"legacy",starts:require("../../src/security").inputDateTime(t.starts_at),mode:t.mode,
      size:Number(t.players_per_team),capacity:Number(t.capacity),fee:(Number(t.fee_cents)/100).toFixed(2),rounds:Number(t.rounds),
      category:require("../../src/tournament-types").typeOf(t).id,format:t.format||"quedas",vehicle:t.vehicle,
      first:t.prize_first,second:t.prize_second,third:t.prize_third||"A definir",mvp:t.prize_mvp,banner:t.banner_url||"",exclusive:t.exclusive_tier||""};
    const fields=eventFields(v,{regLocked,maxRound});
    const prej=require("../../src/camp-prejuizo"),prejNow=prej.doCampeonato(t);
    const form=`<form class="bh-admin-form" method="post" action="/admin/editar" data-camp-form>${hidden}
      ${frozen?'<fieldset disabled class="bh-adm-locked">'+fields+'</fieldset>'
        :fields+`${prej.oficial(t)?campLoss({entrou:prejNow.entrou,pagos:prejNow.pagos}):""}<div class="bh-adm-form-actions">${c.button({label:"Salvar alterações",type:"submit"})}</div>${campSummary}`}</form>`;
    // Zona de perigo: a mesma exclusão da lista. Some com a final publicada; com pagamento, só cancelar.
    // Mesma regra de store.deleteTournament: payment_id OU evento de pagamento ligado a uma inscrição.
    const hasPayment=!!store.row(`SELECT 1 x FROM registrations r WHERE r.tournament_id=? AND (r.payment_id IS NOT NULL
      OR EXISTS(SELECT 1 FROM payment_events e WHERE e.registration_id=r.id)) LIMIT 1`,t.id);
    const danger=off.published?"":panel("Zona de perigo",hasPayment
      ?'<p class="bh-adm-note">Tem pagamento registrado: não dá para excluir, só cancelar.</p>'
      :`<details class="bh-adm-del bh-adm-del--zone" data-bh-center="Excluir campeonato"><summary>Excluir campeonato</summary><form method="post" action="/admin/excluir">${csrf(session)}<input type="hidden" name="id" value="${Number(t.id)}">
          <p>Apagar <b>${h(t.title)}</b> e tudo dele (times, quedas, salas)? <b>Não dá para desfazer.</b></p>${c.button({label:"Sim, excluir",type:"submit",size:"sm",variant:"danger"})}</form></details>`);
    content=frozenNote+panel("Dados do campeonato",form,{hint:"Depois da 1ª inscrição, jogo, modo, jogadores, vagas e valor travam."})+danger;
  }
  if(tab==="financeiro"){
    // Só a exibição fala português (P4); o CSV continua com os valores crus do Mercado Pago.
    const PAY_TYPE={payment:"Pagamento",order:"Pedido"};
    const PAY_STATUS={approved:"Aprovado",pending:"Pendente",in_process:"Em análise",authorized:"Autorizado",rejected:"Recusado",cancelled:"Cancelado",refunded:"Reembolsado",charged_back:"Contestado"};
    const RECON={verified:"Conferido",pending:"Aguardando conferência",review:"Precisa revisar"};
    const lbl=(m,v)=>m[v]||v||"—";
    const finRows=store.financialEvents(t.id).map(e=>`<tr><td>${h(e.payment_id)}</td><td>${h(lbl(PAY_TYPE,e.resource_type))}</td><td>${h(lbl(PAY_STATUS,e.status))}</td>
        <td class="is-num">${h(money(e.gross_cents||0))}</td><td class="is-num">${h(money(e.fee_cents||0))}</td>
        <td>${h(lbl(RECON,e.reconciliation_status))}</td><td>${h(fmtSqlTime(e.last_seen_at))}</td></tr>`).join("");
    content=panel("Financeiro",table("Financeiro",'<th>Pagamento</th><th>Tipo</th><th>Status</th><th class="is-num">Bruto</th><th class="is-num">Taxa</th><th>Conciliação</th><th>Visto em</th>',finRows,"Nenhum evento financeiro.",7),
      {hint:"Somente leitura. O painel não aprova pagamentos: a confirmação vem dos eventos autênticos do Mercado Pago.",
       actions:c.button({label:"Exportar financeiro (CSV)",variant:"ghost",href:"/admin/export-financeiro/"+t.id}),flush:true});
  }
  const tabs=tournamentTabs(t,tab,regActive(regs).length);
  return shell(session,"events",{title:t.title,pageTitle:"Gestão · "+t.title,eyebrow:`Campeonato #${t.id}`,
    lead:`${gameName(t)} · ${fmtDayTime(t.starts_at)} · ${modeLabel(t)} · ${t.fee_cents>0?money(t.fee_cents):"Grátis"}`,crumbs:[["Campeonatos","/admin/campeonatos"],[t.title]],
    actions:headerActions(t,official||undefined),tabs,flash:flashHtml(msg,t),content,scripts:tab==="editar"?["ui/admin-campeonato.js"]:[]});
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
  const label={requested:"Aguardando pagamento",paid:"Pago",rejected:"Recusado",cancelled:"Cancelado pelo jogador"};
  // Pagar/recusar saiu daqui (dono, 2026-12-03): dinheiro só se decide no Cofre (endereço secreto + senha).
  const rows=list.map(w=>`<tr><td><a class="bh-adm-link" href="/perfil/${h(w.discord_id)}">${h(w.display_name||w.discord_id)}</a><div class="bh-hint">@${h(w.username||"")}</div></td>
    <td class="is-num">${h(referrals.money(referrals.payoutCents(w)))}${Number(w.fee_cents)>0?`<div class="bh-hint">pedido ${h(referrals.money(w.amount_cents))} · taxa ${h(referrals.money(w.fee_cents))}</div>`:""}</td><td><code>${h(require("../../src/wallet").maskPix(w.pix_key))}</code></td><td>${h(String(w.created_at||"").slice(0,16).replace("T"," "))}</td>
    <td>${h(label[w.status]||w.status)}</td></tr>`).join("");
  const total=open.reduce((sum,w)=>sum+referrals.payoutCents(w),0);
  const content=`<div class="bh-adm-stats">${stat(open.length,"saques aguardando",open.length?"warn":"")}${stat(referrals.money(total),"a pagar")}</div>
    ${panel("Saques via Pix",table("Saques",'<th>Jogador</th><th>Valor</th><th>Chave Pix</th><th>Pedido em</th><th>Situação</th>',rows,"Nenhum saque pedido ainda.",5),
      {hint:`Só leitura. Pagar ou recusar um saque é feito no Cofre, o painel privado do dono (endereço secreto e senha própria). Prazo de pagamento: ${referrals.PAYOUT_DAYS}.`,flush:true})}`;
  return shell(session,"referrals",{title:"Afiliados",pageTitle:"Afiliados · Painel",lead:"Saques do programa de afiliados.",content});
}
/** /admin/denuncias — denúncias do chat (item Denúncias no menu do Painel, dono 4 Dez 2026). */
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
  return shell(session,"reports",{title:"Denúncias do chat",pageTitle:"Denúncias · Painel",crumbs:[["Administração","/admin"],["Denúncias"]],
    lead:"Mensagens que os jogadores denunciaram nas conversas privadas e nos canais das guildas.",content});
}
/** Partida Valendo (dono, 20 Dez 2026): disputas, resultados pela metade e senha da sala da fila. */
function adminValendo(session,{ok=false,erro=""}={}){
  const pv=require("../../src/partida-valendo");
  const list=pv.paraStaff();
  const L=l=>"Time "+String(l).padStart(2,"0");
  const reais=c=>money(c).replace(",00","");
  const ST={liberada:"Jogando / sem resultado",resultado:"Um capitão respondeu",disputa:"Disputa"};
  const nomes=lado=>lado.jogadores.map(j=>h(j.name)+(j.capitao?" (cap.)":"")).join(", ")||"—";
  const cards=list.map(v=>{
    const res=v.resultados.map(r=>`${L(r.lado)} disse: <b>${L(r.vencedor)}</b>${r.prova?` · <a href="${h(r.prova)}" target="_blank" rel="noopener noreferrer">print</a>`:""}`).join("<br>")||"Nenhum capitão respondeu ainda.";
    const act=(acao,label,variant)=>`<form method="post" action="/admin/valendo/decidir">${csrf(session)}<input type="hidden" name="id" value="${v.id}"><input type="hidden" name="acao" value="${acao}"><button class="bh-btn" data-variant="${variant}" type="submit">${label}</button></form>`;
    const senha=v.semSenha?`<form method="post" action="/admin/valendo/senha" class="bh-adm-actions">${csrf(session)}<input type="hidden" name="id" value="${v.id}">
        <input name="senha" required minlength="3" maxlength="24" placeholder="Senha da sala"><input name="sala" maxlength="32" placeholder="ID da sala (opcional)"><button class="bh-btn" type="submit">Liberar senha</button></form>`:"";
    // Sala de Battle Royale pode ter muitos times: a staff mostra só os times com gente.
    const comGente=v.lados.filter(l=>l.jogadores.length);
    return `<li class="bh-adm-report"><div class="bh-adm-report-head"><span><b>${h(v.codigo)}</b> <small>· ${h(v.nome)} · ${h(v.modoNome)} · ${h(reais(v.valor))} por jogador · prêmio ${h(reais(v.pote))}</small></span><small>${h(ST[v.status]||v.status)}${v.origem==="fila"?" · fila":" · sala"}</small></div>
      <p class="bh-hint">${comGente.map(l=>`${L(l.lado)}: ${nomes(l)}`).join("<br>")}</p><p class="bh-hint">${res}</p>${senha}
      <div class="bh-adm-actions">${comGente.map(l=>act("lado"+l.lado,L(l.lado)+" ganhou","gold")).join("")}${act("cancelar","Cancelar e devolver","danger")}</div></li>`;}).join("");
  const msg=erro?`<p class="bh-adm-empty" role="alert">${h(erro)}</p>`:ok?'<p class="bh-adm-empty" role="status">Feito.</p>':"";
  const content=panel("Partidas valendo",msg+(list.length?`<ul class="bh-adm-reports">${cards}</ul>`:'<p class="bh-adm-empty">Nenhuma partida esperando a staff.</p>'),
    {hint:"Vencedor: o prêmio cai na hora na carteira do time (dividido igual). Cancelar devolve a parte de todos. Partidas da fila sem senha aparecem aqui até a API de salas estar ligada."});
  return shell(session,"valendo",{title:"Partidas valendo",pageTitle:"Partidas valendo · Painel",crumbs:[["Administração","/admin"],["Partidas valendo"]],
    lead:"Disputas entre capitães, partidas sem resultado e salas da fila esperando a senha.",content});
}
module.exports={adminValendo,shell,panel,stat,table,csrf,tabsNav,flashHtml,flashText,adminErrorScreen,adminReports,adminDashboard,adminTournaments,adminTournamentNew,adminTournament,adminScore,adminShop,adminVerified,adminReferrals};
