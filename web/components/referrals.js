"use strict";
/*
 * Aba "Afiliados" do Meu perfil (/afiliados), no modelo "Carteira" escolhido pelo dono
 * (2026-11-28): saldo em destaque com o olhinho para esconder, saque via Pix, o link de
 * convite, os dois níveis (como afiliado e como jogador) e as movimentações.
 * Regras e valores: src/referrals.js. Comportamento (olhinho, copiar, saque): ui/afiliados.js.
 */
const c=require("./index");
const community=require("../../src/community");
const referrals=require("../../src/referrals");
const {config}=require("../../src/config");
const {html:h,fmtDay}=require("../../src/security");

const {LEVELS,money}=referrals;
const day=value=>{try{return fmtDay(value);}catch{return String(value||"").slice(0,10);}};
const eye=`<svg class="bh-aff-eye-on" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg><svg class="bh-aff-eye-off" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M3 3l18 18"/><path d="M10.6 5.6A9.7 9.7 0 0 1 12 5.5c6.4 0 10 6.5 10 6.5a17 17 0 0 1-3.2 3.9M6.6 6.6C3.7 8.4 2 12 2 12s3.6 6.5 10 6.5c1.6 0 3-.4 4.3-1"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>`;
const copyIcon=`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true" focusable="false"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>`;

/** Valor em dinheiro que o olhinho esconde: o valor real e a máscara ficam lado a lado. */
const cash=(cents,sign="")=>`<span class="bh-aff-money"><span data-money>${sign}${h(money(cents))}</span><span class="bh-aff-mask" aria-hidden="true">R$ ••••</span></span>`;

/** Emblema do nível (escudo com divisas; Diamante com gema). Desenho próprio, em SVG. */
function badge(level,size=40,dim=false){
  const k=LEVELS[level].key;
  const inner=level===3
    ?'<path d="M30 46 L40 34 H60 L70 46 L50 74 Z" fill="#fff" fill-opacity=".92"/><path d="M30 46 H70 M40 34 L46 46 L50 74 L54 46 L60 34" stroke="currentColor" stroke-width="2" fill="none" stroke-linejoin="round"/>'
    :Array.from({length:level+1},(_,i)=>`<path d="M34 ${64-i*10} L50 ${54-i*10} L66 ${64-i*10}" stroke="#fff" stroke-opacity=".92" stroke-width="5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`).join("");
  return `<svg class="bh-aff-badge bh-aff-badge--${k}${dim?" is-dim":""}" width="${size}" height="${Math.round(size*1.16)}" viewBox="0 0 100 116" aria-hidden="true" focusable="false">
    <path class="bh-aff-badge-fill" d="M50 4 L92 22 V60 C92 86 72 104 50 112 C28 104 8 86 8 60 V22 Z"/>
    <path d="M50 14 L83 28 V60 C83 80 68 94 50 101 C32 94 17 80 17 60 V28 Z" fill="none" stroke="#000" stroke-opacity=".25" stroke-width="2"/>${inner}</svg>`;
}
const pill=level=>`<span class="bh-aff-pill bh-aff-pill--${LEVELS[level].key}">${h(LEVELS[level].name)}</span>`;

function referralsPage(session,{flash="",error=""}={}){
  const d=referrals.dashboard(session.userId);
  // Afiliados HH (Hermes + Hidra, 2026-12-06): código @discord, comissão a liberar e liberada.
  const hh=require("../../src/afiliados-hh").summary(session.userId);
  const base=String(config.publicBaseUrl||"").replace(/\/+$/,"");
  const link=`${base}/c/${d.code}`;
  // Depósito na carência conta para gastar, não para sacar: o saque usa só o valor sacável.
  const withdrawable=d.balance.withdrawable;
  const minOk=withdrawable>=referrals.MIN_WITHDRAWAL_CENTS;
  const holdNote=withdrawable<d.balance.available
    ?`<p class="bh-aff-small" data-aff-hold>Dá para sacar agora até ${h(money(withdrawable))}. Depósito só pode ser sacado ${h(referrals.holdDays())} dias depois; até lá, use no site.</p>`:"";
  const open=d.withdrawals.find(w=>w.status==="requested");

  const avatar=(id,hash)=>community.avatarUrl({discord_id:id,avatar_hash:hash});
  const shareText="Bora jogar campeonatos na BLACK HOLE ESPORTS? Cria a conta pelo meu link: "+link;
  const R=referrals.AFFILIATE_REWARD;

  // Escada (layout escolhido pelo dono, 2026-12-04): quanto você ganha por convidado em cada degrau.
  // Bronze = convidado depositou R$ 20; Ferro / Ouro / Diamante = gasto dele em inscrições.
  const steps=[
    {name:"Bronze",need:`depositou ${money(referrals.DEPOSIT_TRIGGER_CENTS)}`},
    {name:"Ferro",need:"chegou em Ferro"},
    {name:"Ouro",need:"chegou em Ouro"},
    {name:"Diamante",need:"chegou em Diamante"}];
  const ladder=`<section class="bh-aff-card bh-aff-ladder" aria-labelledby="aff-nivel-title">
    <h2 class="bh-aff-ladder-title" id="aff-nivel-title">Quanto você ganha por convidado</h2>
    <ol class="bh-aff-steps" role="list">
      <li class="bh-aff-steps-line" aria-hidden="true"><i data-pct="100"></i></li>
      ${steps.map((st,i)=>`<li class="bh-aff-step bh-aff-step--${LEVELS[i].key}">
        ${badge(i,46)}<b>${h(st.name)}</b>
        <span class="bh-aff-step-need">${h(st.need)}</span>
        <span class="bh-aff-step-pay">+ ${h(money(R[i]))}</span>
        <span class="bh-aff-step-count">${d.reached[i]} ${d.reached[i]===1?"convidado chegou":"convidados chegaram"}</span></li>`).join("")}
    </ol>
    <p class="bh-aff-small bh-aff-ladder-note">Cada convidado rende uma vez em cada degrau. Vale para quem criou a conta pelo seu link.</p>
  </section>`;

  // Movimentações (uma lista só): quem entrou pelo link, o que você ganhou e os saques. Sem o elo de cada um.
  const who=u=>h(u||"Convidado");
  const rewardText=r=>r.kind==="deposit"?`${who(r.source_name)} depositou ${h(money(referrals.DEPOSIT_TRIGGER_CENTS))} na carteira`
    :r.kind==="player"?`Prêmio de jogador: você chegou em ${h(LEVELS[r.level].name)}`
    :`${who(r.source_name)} chegou em ${h(LEVELS[r.level].name)}`;
  const icon=(k,txt)=>`<span class="bh-aff-ic bh-aff-ic--${k}" aria-hidden="true">${txt}</span>`;
  const events=[
    ...hh.rows.map(x=>({at:x.created_at,kind:"hh",html:`${icon("hh","HH")}
      <span class="bh-aff-who"><b>${x.product==="hidra"?`Venda do Hidra · ${who(x.buyer_label)}`:`${who(x.buyer_name)} comprou o Hermes`}</b><span>${h(day(x.created_at))} · ${x.status==="a_liberar"?`libera em ${h(day(new Date(x.release_at).toISOString()))}`:x.status==="liberada"?`liberada${x.bonus_days?` · +${Number(x.bonus_days)} dias de Hermes`:""}`:x.status==="estornada"?"estornada (compra desfeita)":"cancelada (reembolso)"}</span></span>
      <span class="bh-aff-amount ${x.status==="cancelada"||x.status==="estornada"?"is-zero":"is-plus"}">${x.status==="cancelada"||x.status==="estornada"?"—":cash(x.amount_cents,"+ ")}</span>`})),
    ...d.invited.map(u=>({at:u.referred_at,kind:"convidado",html:`${icon("conv","+")}
      <span class="bh-aff-who"><b>${who(u.display_name||u.username)} entrou com o seu link</b><span>${h(day(u.referred_at))}</span></span>
      <span class="bh-aff-amount is-zero">—</span>`})),
    ...d.rewards.map(r=>({at:r.created_at,kind:"ganho",html:`${icon("gain","↑")}
      <span class="bh-aff-who"><b>${rewardText(r)}</b><span>${h(day(r.created_at))}</span></span>
      <span class="bh-aff-amount is-plus">${cash(r.amount_cents,"+ ")}</span>`})),
    ...d.withdrawals.map(w=>({at:w.created_at,kind:"saque",html:`${icon("pix","PIX")}
      <span class="bh-aff-who"><b>Saque via Pix</b><span>${h(day(w.created_at))} · ${w.status==="requested"?`pedido, pago em até ${h(referrals.PAYOUT_DAYS)}`:w.status==="paid"?"pago":w.status==="cancelled"?"cancelado, o valor voltou ao saldo":"recusado, o valor voltou ao saldo"}</span></span>
      <span class="bh-aff-amount is-minus">${cash(w.amount_cents,"− ")}</span>`})),
  ].sort((a,b)=>String(b.at).localeCompare(String(a.at)));
  const count=k=>events.filter(e=>e.kind===k).length;
  const feed=events.length?`<ul class="bh-aff-list" role="list">${events.map(e=>`<li class="bh-aff-row" data-aff-ev="${e.kind}">${e.html}</li>`).join("")}</ul>`
    :`<p class="bh-aff-empty">Nada por aqui ainda. Divulgue o seu código ou o seu convite.</p>`;
  const filters=events.length?`<div class="bh-aff-filters" role="group" aria-label="Filtrar movimentações">
    <button type="button" class="bh-aff-chip is-on" data-aff-filter="todos" aria-pressed="true">Tudo <i>${events.length}</i></button>
    <button type="button" class="bh-aff-chip" data-aff-filter="hh" aria-pressed="false">Hermes &amp; Hidra <i>${count("hh")}</i></button>
    <button type="button" class="bh-aff-chip" data-aff-filter="convidado" aria-pressed="false">Convidados <i>${count("convidado")}</i></button>
    <button type="button" class="bh-aff-chip" data-aff-filter="ganho" aria-pressed="false">Ganhos <i>${count("ganho")}</i></button>
    <button type="button" class="bh-aff-chip" data-aff-filter="saque" aria-pressed="false">Saques <i>${count("saque")}</i></button></div>`:"";

  const shareIcon={
    wa:'<svg viewBox="0 0 24 24" width="17" height="17" fill="currentColor" aria-hidden="true" focusable="false"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm5.3 14.2c-.2.6-1.3 1.2-1.8 1.2-.5.1-1 .2-3.3-.7-2.8-1.1-4.5-3.9-4.7-4.1-.1-.2-1.1-1.5-1.1-2.9s.7-2 1-2.3c.3-.3.6-.3.8-.3h.6c.2 0 .4 0 .6.5l.8 2c.1.2.1.4 0 .6l-.4.6-.4.4c-.1.2-.3.3-.1.6.2.3.8 1.3 1.7 2.1 1.2 1 2.1 1.3 2.4 1.5.3.1.5.1.7-.1l.9-1.1c.2-.3.4-.2.7-.1l1.9.9c.3.1.5.2.5.3.1.2.1.7-.1 1.3Z"/></svg>',
    msg:'<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z"/></svg>',
    ig:'<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true" focusable="false"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="1" fill="currentColor"/></svg>',
    qr:'<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2.5v2.5H14zM17.5 17.5H20V20h-2.5z"/></svg>',
    // Overlays da live (OBS): telas e cartão com o QR do convite.
    live:'<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/><path d="m10 8 4 2-4 2z" fill="currentColor"/></svg>'};

  const hhLink=`${base}/hh/${hh.code}`;
  const hhText=`Uso o Hermes Optimizer no meu PC. Com o meu código ${hh.code} você ganha desconto: ${hhLink}`;
  const cpf=referrals.boundCpf(session.userId);
  const cpfMasked=cpf?`${cpf.slice(0,3)}.***.***-${cpf.slice(9)}`:"";
  const how=(...lines)=>`<details class="bh-aff-how"><summary>Como funciona</summary>${lines.map(l=>`<p>${l}</p>`).join("")}</details>`;
  const copyBox=(id,value,label)=>`<div class="bh-aff-link"><input type="text" readonly value="${h(value)}" aria-label="${h(label)}" id="${id}" data-aff-link>
    <button type="button" class="bh-aff-copy" data-aff-copy="${id}">${copyIcon}<span>Copiar</span></button></div>`;
  const dockIcon={
    painel:'<path d="M3 13h8V3H3zM13 21h8v-8h-8zM13 3v6h8V3zM3 21h8v-4H3z"/>',
    hh:'<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
    convite:'<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6M22 11h-6"/>',
    configurar:'<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'};
  const TABS=[["painel","Painel"],["hh","Hermes & Hidra"],["convite","Convite"],["configurar","Configurar"]];
  const dock=`<nav class="bh-aff-dock" aria-label="Seções de afiliados">${TABS.map(([id,label],i)=>`<a href="#${id}" class="bh-aff-tab${i===0?" is-on":""}" data-aff-tab="${id}"${i===0?' aria-current="true"':""}><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${dockIcon[id]}</svg><span>${h(label)}</span></a>`).join("")}</nav>`;

  const body=`<div class="bh-aff has-dock" data-aff>
  <div class="bh-aff-glow" aria-hidden="true"></div>
  <div class="bh-wrap">
    <header class="bh-aff-head"><span class="bh-aff-eyebrow">Meu perfil</span><h1>Afiliados</h1></header>
    ${flash==="ok"?`<p class="bh-aff-flash" role="status">Saque pedido. A organização paga via Pix em até ${h(referrals.PAYOUT_DAYS)}.</p>`:""}
    ${error?`<p class="bh-aff-flash is-error" role="alert">${h(error)}</p>`:""}

    <section class="bh-aff-panel" id="painel" data-aff-panel aria-labelledby="aff-p1">
      <h2 class="bh-visually-hidden" id="aff-p1">Painel</h2>
      <div class="bh-aff-grid">
        <section class="bh-aff-wallet" id="carteira" aria-labelledby="aff-saldo-title">
          <div class="bh-aff-wallet-top"><span class="bh-aff-eyebrow" id="aff-saldo-title">Saldo</span>
            <button type="button" class="bh-aff-eye" data-aff-eye aria-pressed="false" aria-label="Esconder saldo" title="Esconder saldo">${eye}</button></div>
          <b class="bh-aff-balance">${cash(d.balance.available)}</b>
          <span class="bh-aff-wallet-sub">disponível${d.balance.pending?` · <span class="bh-aff-pending">${cash(d.balance.pending,"+ ")} a liberar</span>`:""}</span>
          <div class="bh-aff-wallet-actions">
            ${open?`<span class="bh-aff-wait">Saque de ${cash(open.amount_cents)} em andamento</span>`
              :`<button type="button" class="bh-aff-cta" data-bh-open="aff-saque"${minOk?"":" disabled"}>Sacar via Pix</button>`}
            <a class="bh-aff-ghost" href="#movimentacoes">Histórico</a></div>
          ${!open&&!minOk?`<span class="bh-aff-wallet-note">Saque a partir de ${h(money(referrals.MIN_WITHDRAWAL_CENTS))}.</span>`:""}
          ${holdNote}
        </section>
        <section class="bh-aff-card" aria-label="Ganhos por fonte">
          <div class="bh-aff-stats bh-aff-stats--4">
            <div><span>Hermes &amp; Hidra</span><b>${cash(hh.released)}</b></div>
            <div><span>Convite</span><b>${cash(d.balance.earned)}</b></div>
            <div><span>Em saque</span><b>${cash(d.balance.requested)}</b></div>
            <div><span>Já recebido</span><b>${cash(d.balance.paid)}</b></div>
          </div>
          ${how("O saldo junta o que você ganha com o seu código (Hermes &amp; Hidra) e com o convite.","Comissão de venda fica <b>a liberar</b> por 7 dias. Se a compra for reembolsada, ela não entra.",`Saque via Pix a partir de ${h(money(referrals.MIN_WITHDRAWAL_CENTS))}, pago em até ${h(referrals.PAYOUT_DAYS)}.`)}
        </section>
      </div>
      <section class="bh-aff-card bh-aff-feed" id="movimentacoes" aria-labelledby="aff-mov-title">
        <div class="bh-aff-feed-head"><h2 id="aff-mov-title">Movimentações</h2>${filters}</div>
        ${feed}
      </section>
    </section>

    <section class="bh-aff-panel" id="hh" data-aff-panel aria-labelledby="aff-p2">
      <div class="bh-aff-grid">
        <section class="bh-aff-wallet bh-aff-code" aria-labelledby="aff-p2">
          <span class="bh-aff-eyebrow" id="aff-p2">Seu código · Hermes &amp; Hidra</span>
          <b class="bh-aff-codebig">@${h(hh.code)}</b>
          <span class="bh-aff-wallet-sub">quem compra com ele ganha desconto</span>
          ${copyBox("aff-hh-link",hhLink,"Seu link do Hermes e do Hidra")}
          <div class="bh-aff-shares">
            <a class="bh-aff-sh bh-aff-sh--wa" href="https://wa.me/?text=${encodeURIComponent(hhText)}" target="_blank" rel="noopener noreferrer" data-aff-wa="hh">${shareIcon.wa}WhatsApp</a>
            <button type="button" class="bh-aff-sh" data-aff-msg="hh">${shareIcon.msg}<span>Copiar mensagem</span></button>
            <a class="bh-aff-sh" href="/overlay">${shareIcon.live}Overlays</a>
          </div>
          <input type="hidden" value="${h(hhText)}" data-aff-text="hh">
        </section>
        <section class="bh-aff-card" aria-label="Seus números">
          <div class="bh-aff-stats bh-aff-stats--4">
            <div><span>Vendas</span><b>${hh.sales}</b></div>
            <div><span>Comissão</span><b>${cash(hh.released)}</b></div>
            <div><span>A liberar</span><b>${cash(hh.pending)}</b></div>
            <div><span>Dias de Hermes</span><b>+${hh.bonusDays}</b></div>
          </div>
          <div class="bh-aff-direct">
            <span class="bh-aff-eyebrow">Links diretos</span>
            ${copyBox("aff-hh-hermes",hhLink,"Link do Hermes")}
            ${copyBox("aff-hh-hidra",hhLink+"?ir=hidra","Link do Hidra")}
          </div>
          ${how("Compartilhe o link ou o código. Quem compra o Hermes com ele ganha desconto e você ganha comissão em toda compra.","Na 1ª compra de cada pessoa você ganha também <b>+10 dias de Hermes</b>.","Organizador que comprar o Hidra por você: avise a staff com o seu código.","A comissão libera 7 dias depois da compra.")}
        </section>
      </div>
    </section>

    <section class="bh-aff-panel" id="convite" data-aff-panel aria-labelledby="aff-p3">
      <div class="bh-aff-grid">
        <section class="bh-aff-card bh-aff-invite" aria-labelledby="aff-p3">
          <span class="bh-aff-eyebrow" id="aff-p3">Convite para a plataforma</span>
          ${copyBox("aff-invite",link,"Seu link de convite")}
          <div class="bh-aff-shares">
            <a class="bh-aff-sh bh-aff-sh--wa" href="https://wa.me/?text=${encodeURIComponent(shareText)}" target="_blank" rel="noopener noreferrer" data-aff-wa="convite">${shareIcon.wa}WhatsApp</a>
            <button type="button" class="bh-aff-sh" data-aff-msg="convite">${shareIcon.msg}<span>Copiar mensagem</span></button>
            <button type="button" class="bh-aff-sh" data-bh-open="aff-qr">${shareIcon.qr}QR code</button>
            <a class="bh-aff-sh" href="/overlay">${shareIcon.live}Overlays</a>
          </div>
          <input type="hidden" value="${h(shareText)}" data-aff-text="convite">
          ${how("Quem cria a conta pelo seu link vira seu convidado.",`Você ganha <b>${h(money(R[0]))}</b> quando ele deposita ${h(money(referrals.DEPOSIT_TRIGGER_CENTS))}, e <b>${h(money(R[1]))}</b>, <b>${h(money(R[2]))}</b> e <b>${h(money(R[3]))}</b> quando chega em Ferro, Ouro e Diamante.`,"O QR e os overlays também levam o seu código do Hermes &amp; Hidra.")}
        </section>
        ${ladder}
      </div>
    </section>

    <section class="bh-aff-panel" id="configurar" data-aff-panel aria-labelledby="aff-p4">
      <section class="bh-aff-card bh-aff-config" aria-labelledby="aff-p4">
        <h2 id="aff-p4">Configurar</h2>
        <div class="bh-aff-set"><span>CPF do saque</span><b>${cpfMasked?h(cpfMasked):"Ainda não ligado"}</b>
          <small>${cpfMasked?"Os saques vão só para este CPF.":"O primeiro saque liga o CPF à sua conta."}</small></div>
        <label class="bh-aff-set bh-aff-switch"><span>Esconder o saldo ao abrir</span><input type="checkbox" data-aff-hide-default></label>
        <label class="bh-aff-set" for="aff-msg"><span>Mensagem padrão do Hermes &amp; Hidra</span>
          <textarea class="bh-input" id="aff-msg" rows="3" maxlength="300" data-aff-default-msg="hh">${h(hhText)}</textarea>
          <small>Fica salva neste navegador. O link entra sozinho.</small></label>
        ${how("O CPF não muda depois do primeiro saque: é a sua proteção.","O saldo escondido e a mensagem ficam salvos só neste aparelho.")}
      </section>
    </section>
  </div>
  ${dock}
  <dialog class="bh-modal bh-aff-dialog bh-aff-qr" id="aff-qr" aria-labelledby="aff-qr-title" data-lenis-prevent>
    <div class="bh-aff-form">
      <h2 id="aff-qr-title">QR code do seu convite</h2>
      <p>Mostre na live, no vídeo ou numa arte: quem escanear cai no seu link.</p>
      <img class="bh-aff-qr-img" data-aff-qr data-src="/c/${h(d.code)}/qr.svg" width="220" height="220" alt="QR code do seu link de convite">
      <div class="bh-aff-form-actions"><button type="button" class="bh-aff-ghost" data-bh-close>Fechar</button><a class="bh-aff-cta" href="/c/${h(d.code)}/qr.png" download="convite-blackhole.png">Baixar PNG</a></div>
    </div>
  </dialog>
  <dialog class="bh-modal bh-aff-dialog" id="aff-saque" aria-labelledby="aff-saque-title" data-lenis-prevent>
    <form method="post" action="/afiliados/saque" class="bh-aff-form">
      <input type="hidden" name="csrf" value="${h(session.csrf)}">
      <h2 id="aff-saque-title">Sacar via Pix</h2>
      <p>Disponível: <b>${h(money(withdrawable))}</b>. A organização paga em até ${h(referrals.PAYOUT_DAYS)}.</p>
      ${holdNote}
      <label for="aff-amount">Valor (R$)</label>
      <input class="bh-input" id="aff-amount" name="amount" inputmode="decimal" required pattern="\\d{1,6}([.,]\\d{1,2})?" value="${h(String(Math.floor(withdrawable/100)))}">
      ${cpf?`<p>Vai para o CPF ligado à conta: <b>${h(cpfMasked)}</b>.</p>`:`<label for="aff-pix">CPF (chave Pix)</label>
      <input class="bh-input" id="aff-pix" name="pix_key" required minlength="11" maxlength="14" inputmode="numeric" autocomplete="off" placeholder="000.000.000-00">`}
      <div class="bh-aff-form-actions"><button type="button" class="bh-aff-ghost" data-bh-close>Cancelar</button><button type="submit" class="bh-aff-cta">Pedir saque</button></div>
    </form>
  </dialog>
</div>`;
  return c.page({title:"Afiliados",description:"O seu programa de afiliados na BLACK HOLE ESPORTS.",body,styles:["referrals.css"],scripts:["ui/afiliados.js"]});
}

module.exports={referralsPage,badge};
