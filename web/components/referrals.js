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

// only:"hh" (dono, 13 Dez 2026): aba separada /otimizador/afiliados s\u00f3 com o HIDRA Optimizer, topo do HIDRA.
function referralsPage(session,{flash="",error="",only=""}={}){
  const solo=only==="hh";
  const d=referrals.dashboard(session.userId);
  const account=community.account(session.userId)||{};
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

  const who=u=>h(u||"Convidado");
  const avatar=(id,hash)=>community.avatarUrl({discord_id:id,avatar_hash:hash});
  const shareText="Bora jogar campeonatos na BLACK HOLE ESPORTS? Cria a conta pelo meu link: "+link;
  const R=referrals.AFFILIATE_REWARD;

  // Aba Convite (dono, 2026-12-06, layout 1 "Lista com bolinhas"): legenda dos 4 degraus e a lista dos
  // convidados, cada um com as 4 bolinhas, o próximo prêmio e quanto já rendeu. Sem valores de inscrição.
  const P=referrals.PLAYER_REWARD;
  const steps=[
    {key:"dep",name:"Depósito",need:`Depositou ${money(referrals.DEPOSIT_TRIGGER_CENTS)} na carteira`,you:R[0],him:0},
    {key:"ferro",name:"Ferro",need:"Chegou no elo Ferro",you:R[1],him:P[0]},
    {key:"ouro",name:"Ouro",need:"Chegou no elo Ouro",you:R[2],him:P[1]},
    {key:"diamante",name:"Diamante",need:"Chegou no elo Diamante",you:R[3],him:P[2]}];
  const stepIcon=(i,size)=>i===0?`<span class="bh-aff-depico" aria-hidden="true">R$</span>`:badge(i,size);
  const legend=`<ul class="bh-aff-legend" role="list">${steps.map((st,i)=>`<li class="bh-aff-leg bh-aff-leg--${st.key}">${stepIcon(i,26)}
      <span><b>${h(st.name)}</b><small>${h(st.need)}</small><em>você + ${h(money(st.you))}${st.him?` <i>· ele + ${h(money(st.him))}</i>`:""}</em></span></li>`).join("")}</ul>`;
  const doneOf=u=>[!!u.deposited,u.level>=1,u.level>=2,u.level>=3];
  const totalEarned=d.invited.reduce((n,u)=>n+(u.earned||0),0);
  const inviteRow=u=>{
    const done=doneOf(u);const next=done.indexOf(false);
    const dots=steps.map((st,i)=>`<span class="bh-aff-dot bh-aff-dot--${st.key}${done[i]?" is-on":""}" title="${h(st.name)}">${done[i]?"✓":i+1}</span>`).join('<i class="bh-aff-dotline" aria-hidden="true"></i>');
    return `<li class="bh-aff-inv">
      <span class="bh-aff-inv-who"><img src="${h(avatar(u.discord_id,u.avatar_hash))}" alt="" width="34" height="34" loading="lazy" referrerpolicy="no-referrer"><span><b>${who(u.display_name||u.username)}</b><small>entrou ${h(day(u.referred_at))}</small></span></span>
      <span class="bh-aff-dots" role="img" aria-label="${done.filter(Boolean).length} de 4 degraus">${dots}</span>
      <span class="bh-aff-inv-next">${next<0?`<b class="is-gain">Completou todos os degraus</b>`:`Próximo: <b class="bh-aff-c--${steps[next].key}">${h(steps[next].name)}</b> <b class="is-gain">→ + ${h(money(steps[next].you))}</b>`}</span>
      <b class="bh-aff-inv-total${u.earned?"":" is-zero"}">${cash(u.earned||0)}</b></li>`;
  };
  const ladder=`<section class="bh-aff-card bh-aff-ladder" aria-labelledby="aff-nivel-title">
    <h2 class="bh-aff-ladder-title" id="aff-nivel-title">Quanto você ganha por convidado</h2>
    ${legend}
    <div class="bh-aff-invhead"><h3>Seus convidados <span>· ${d.invited.length}</span></h3><span>Já renderam <b>${cash(totalEarned)}</b></span></div>
    ${d.invited.length?`<ul class="bh-aff-invlist" role="list">${d.invited.map(inviteRow).join("")}</ul>`
      :`<p class="bh-aff-empty">Ninguém entrou pelo seu link ainda. Mande o link ou o QR code para os seus amigos.</p>`}
    <p class="bh-aff-small bh-aff-ladder-note">Cada convidado rende uma vez em cada degrau. Vale para quem criou a conta pelo seu link.</p>
  </section>`;

  // Movimentações (uma lista só): quem entrou pelo link, o que você ganhou e os saques. Sem o elo de cada um.
  const rewardText=r=>r.kind==="deposit"?`${who(r.source_name)} depositou ${h(money(referrals.DEPOSIT_TRIGGER_CENTS))} na carteira`
    :r.kind==="player"?`Prêmio de jogador: você chegou em ${h(LEVELS[r.level].name)}`
    :`${who(r.source_name)} chegou em ${h(LEVELS[r.level].name)}`;
  const icon=(k,txt)=>`<span class="bh-aff-ic bh-aff-ic--${k}" aria-hidden="true">${txt}</span>`;
  const events=[
    ...hh.rows.map(x=>({at:x.created_at,kind:"hh",html:`${icon("hh","HH")}
      <span class="bh-aff-who"><b>${x.product==="hidra"?`Venda do Hidra AC · ${who(x.buyer_label)}`:`${who(x.buyer_name)} comprou o HIDRA`}</b><span>${h(day(x.created_at))} · ${x.status==="a_liberar"?`libera em ${h(day(new Date(x.release_at).toISOString()))}`:x.status==="liberada"?`liberada${x.bonus_days?` · +${Number(x.bonus_days)} dias de HIDRA`:""}`:x.status==="estornada"?"estornada (compra desfeita)":"cancelada (reembolso)"}</span></span>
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
  // Sem nada ainda: alguns exemplos apagados, para a aba não ficar vazia (dono, 2026-12-07).
  const example=(k,txt,title,sub,amount,cls)=>`<li class="bh-aff-row is-example" data-aff-ev="${k}">${icon(k==="hh"?"hh":k==="convidado"?"conv":k==="saque"?"pix":"gain",txt)}
      <span class="bh-aff-who"><b>${title}</b><span>${sub}</span></span><span class="bh-aff-amount ${cls}">${amount}</span><em class="bh-aff-extag">Exemplo</em></li>`;
  const feed=events.length?`<ul class="bh-aff-list" role="list">${events.map(e=>`<li class="bh-aff-row" data-aff-ev="${e.kind}">${e.html}</li>`).join("")}</ul>`
    :`<p class="bh-aff-empty">Nada por aqui ainda. Assim vão aparecer as suas movimentações:</p><ul class="bh-aff-list bh-aff-list--example" role="list" aria-label="Exemplos">
      ${example("convidado","+","Mika entrou com o seu link","hoje","—","is-zero")}
      ${example("ganho","↑","Mika depositou R$ 20,00 na carteira","hoje","+ R$ 4,00","is-plus")}
      ${example("hh","HH","Nyx comprou o HIDRA · 15 dias","ontem · libera em 7 dias","+ R$ 4,25","is-plus")}
      ${example("saque","PIX","Saque via Pix","3 dias atrás · pago","− R$ 10,00","is-minus")}</ul>`;
  const filters=events.length?`<div class="bh-aff-filters" role="group" aria-label="Filtrar movimentações">
    <button type="button" class="bh-aff-chip is-on" data-aff-filter="todos" aria-pressed="true">Tudo <i>${events.length}</i></button>
    <button type="button" class="bh-aff-chip" data-aff-filter="hh" aria-pressed="false">HIDRA <i>${count("hh")}</i></button>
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
  const hhText=`Uso o HIDRA Optimizer no meu PC. Com o meu código ${hh.code} você ganha desconto: ${hhLink}`;
  const cpf=referrals.boundCpf(session.userId);
  const cpfMasked=cpf?`${cpf.slice(0,3)}.***.***-${cpf.slice(9)}`:"";
  // "Como funciona" e as dúvidas abrem uma janela na frente da tela; fecha no X ou clicando fora (dono, 2026-12-07).
  const infoDialogs=[];
  const infoBox=(id,title,html)=>{infoDialogs.push(`<dialog class="bh-modal bh-aff-dialog bh-aff-info" id="${id}" aria-labelledby="${id}-t" data-lenis-prevent>
    <div class="bh-aff-form"><button type="button" class="bh-aff-x" data-bh-close aria-label="Fechar"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
      <h2 id="${id}-t">${title}</h2>${html}</div></dialog>`);return id;};
  let howN=0;
  const how=(...lines)=>{const id=infoBox("aff-how-"+(++howN),"Como funciona",lines.map(l=>`<p>${l}</p>`).join(""));
    return `<button type="button" class="bh-aff-howbtn" data-bh-open="${id}"><span aria-hidden="true">?</span>Como funciona</button>`;};
  const ask=(label,title,html)=>`<button type="button" class="bh-aff-ask" data-bh-open="${infoBox("aff-ask-"+(++howN),title,html)}"><span aria-hidden="true">?</span>${label}</button>`;
  const copyBox=(id,value,label)=>`<div class="bh-aff-link"><input type="text" readonly value="${h(value)}" aria-label="${h(label)}" id="${id}" data-aff-link>
    <button type="button" class="bh-aff-copy" data-aff-copy="${id}">${copyIcon}<span>Copiar</span></button></div>`;
  const dockIcon={
    painel:'<path d="M3 13h8V3H3zM13 21h8v-8h-8zM13 3v6h8V3zM3 21h8v-4H3z"/>',
    hh:'<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
    convite:'<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6M22 11h-6"/>',
    overlays:'<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/><path d="m10 8 4 2-4 2z"/>',
    movimentacoes:'<path d="M3 12h4l3-8 4 16 3-8h4"/>'};
  const TABS=[["painel","Painel"],["hh","HIDRA"],["convite","Convite"],["movimentacoes","Movimentações"],["overlays","Overlays"]];
  const dock=`<nav class="bh-aff-dock" aria-label="Seções de afiliados">${TABS.map(([id,label],i)=>`<a href="#${id}" class="bh-aff-tab${i===0?" is-on":""}" data-aff-tab="${id}"${i===0?' aria-current="true"':""}><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${dockIcon[id]}</svg><span>${h(label)}</span></a>`).join("")}</nav>`;

  const parts=[["hh","HIDRA",hh.released],["conv","Convite",d.balance.earned],["wait","A liberar",hh.pending]];
  const total=parts.reduce((n,p)=>n+p[2],0);
  const chart=`<div class="bh-aff-chart" aria-label="De onde vêm os seus ganhos">
    <div class="bh-aff-chart-bar" aria-hidden="true">${total?parts.filter(p=>p[2]>0).map(p=>`<i class="is-${p[0]}" data-pct="${Math.max(2,Math.round(p[2]*100/total))}"></i>`).join(""):'<i class="is-empty" data-pct="100"></i>'}</div>
    <ul class="bh-aff-chart-legend" role="list">${parts.map(p=>`<li class="is-${p[0]}"><span>${h(p[1])}</span><b>${total?Math.round(p[2]*100/total):0}%</b></li>`).join("")}</ul></div>`;
  // Ícones redondos dos números do Painel (layout 2, dono 2026-12-06).
  const sic=p=>`<i class="bh-aff-sic" aria-hidden="true"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" focusable="false">${p}</svg></i>`;
  const statIcon={hh:sic('<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>'),conv:sic('<circle cx="9" cy="8" r="4"/><path d="M2 21a7 7 0 0 1 14 0M19 8v6M16 11h6"/>'),
    pix:sic('<path d="M12 3l9 9-9 9-9-9z"/>'),paid:sic('<path d="M19 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0 0 4h14a2 2 0 0 1 2 2v3"/><path d="M3 5v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-3"/><path d="M21 12h-4a2 2 0 0 0 0 4h4z"/>')};
  // Afiliado do Hermes (dono, 2026-12-07): antes do código e do link, o convite para virar afiliado.
  // O link só aparece depois de aceitar os termos. Toda dúvida abre uma janela na frente.
  const HH=require("../../src/afiliados-hh");
  const hhAccepted=HH.termsAccepted(session.userId);
  const plans=HH.planTable();
  const p15=plans.find(x=>x.slug==="hermes-15-dias");
  const rate=p15?p15.rate:20;
  const planRows=`<table class="bh-aff-plans"><thead><tr><th>Plano</th><th>Preço</th><th>Com o seu código</th><th>Você ganha</th></tr></thead><tbody>${plans.map(x=>`<tr><th>${h(x.name)}</th><td>${h(money(x.price))}</td><td>${h(money(x.paid))}</td><td><b>${h(money(x.commission))}</b></td></tr>`).join("")}</tbody></table>`;
  const ganhoHtml=`<p>Você ganha <b>${rate}% do valor pago</b> em cada compra feita com o seu código. Quem compra com o código ganha um desconto, e os ${rate}% são sobre o valor já com desconto.</p>${planRows}<p>Na 1ª compra de cada pessoa você ganha também <b>+${HH.BONUS_DAYS} dias de HIDRA</b>.</p>`;
  const qGanho=ask("Quanto eu ganho?","Quanto você ganha por venda",ganhoHtml);
  const quandoHtml=`<p>A comissão entra como <b>a liberar</b> e fica 7 dias esperando, que é o prazo de arrependimento da compra.</p><p>Depois dos 7 dias ela cai no seu saldo e você pode sacar via Pix a partir de ${h(money(referrals.MIN_WITHDRAWAL_CENTS))}, pago em até ${h(referrals.PAYOUT_DAYS)}.</p><p>Se a compra for reembolsada nesse prazo, a comissão não entra.</p>`;
  const qQuando=ask("Quando recebo?","Quando a comissão cai no saldo",quandoHtml);
  const qComo=ask("Como divulgo?","Como divulgar o HIDRA",`<p>Depois de aceitar os termos você ganha um código (o seu @) e um link. Mande o link no WhatsApp, no Discord, na bio ou mostre o QR na live.</p><p>Quem entra pelo link já fica com o seu código guardado e ganha o desconto na compra.</p>`);
  const qTermos=`<ul class="bh-aff-terms"><li>Você ganha ${rate}% do valor pago em cada compra do HIDRA feita com o seu código.</li><li>A comissão fica a liberar por 7 dias; compra reembolsada não gera comissão.</li><li>Não vale comprar com o próprio código nem criar contas falsas para gerar vendas: a comissão é cancelada.</li><li>Não prometa nada que o HIDRA não faz e não use spam ou anúncios enganosos.</li><li>A BLACK HOLE pode mudar os valores avisando antes; o que já foi vendido segue a regra da época.</li><li>O saque é via Pix (CPF da conta), a partir de ${h(money(referrals.MIN_WITHDRAWAL_CENTS))}.</li></ul>`;
  const hhGate=`<div class="bh-aff-grid">
      <section class="bh-aff-wallet bh-aff-join" aria-labelledby="aff-join-t">
        <span class="bh-aff-eyebrow">Programa de afiliados</span>
        <h2 class="bh-aff-join-title" id="aff-join-t">Quero me tornar afiliado do HIDRA Optimizer</h2>
        <p class="bh-aff-join-lead">Ganhe <b>${rate}%</b> de cada venda feita com o seu código. ${p15?`O plano de 15 dias custa <b>${h(money(p15.price))}</b>: cada venda dele rende <b>${h(money(p15.commission))}</b> para você.`:""}</p>
        <button type="button" class="bh-aff-cta" data-bh-open="aff-termos">Quero ser afiliado</button>
        <div class="bh-aff-asks">${qGanho}${qQuando}${qComo}</div>
      </section>
      <section class="bh-aff-card bh-aff-perks" aria-label="O que você ganha">
        <ul class="bh-aff-perklist" role="list">
          <li><i class="bh-aff-sic is-a" aria-hidden="true">%</i><span><b>${rate}% de cada venda</b><small>sobre o valor pago, em todos os planos do HIDRA</small></span></li>
          <li><i class="bh-aff-sic is-b" aria-hidden="true">↓</i><span><b>Desconto para quem compra</b><small>quem usa o seu código paga menos</small></span></li>
          <li><i class="bh-aff-sic is-c" aria-hidden="true">+</i><span><b>+${HH.BONUS_DAYS} dias de HIDRA para você</b><small>na 1ª compra de cada pessoa</small></span></li>
          <li><i class="bh-aff-sic is-d" aria-hidden="true">₱</i><span><b>Saque via Pix</b><small>a partir de ${h(money(referrals.MIN_WITHDRAWAL_CENTS))}</small></span></li>
        </ul>
        ${planRows}
      </section>
    </div>`;
  infoBox("aff-termos","Termos do afiliado do HIDRA",`${qTermos}<form method="post" action="/afiliados/hermes/aceitar" class="bh-aff-accept"><input type="hidden" name="csrf" value="${h(session.csrf)}">${solo?'<input type="hidden" name="volta" value="hidra">':""}
      <label class="bh-aff-check"><input type="checkbox" name="aceito" value="sim" required> Li e concordo com os termos</label>
      <div class="bh-aff-form-actions"><button type="button" class="bh-aff-ghost" data-bh-close>Agora não</button><button type="submit" class="bh-aff-cta">Aceitar e liberar meu link</button></div></form>`);
  // Overlays ganham uma aba própria, em destaque (dono, 2026-12-07).
  const overlaysPanel=`<section class="bh-aff-card bh-aff-ovl" aria-labelledby="aff-ovl-t">
      <div class="bh-aff-ovl-head"><span class="bh-aff-eyebrow">Para a sua live</span><h2 id="aff-ovl-t">Overlays do OBS com o seu convite</h2>
        <p>Coloque na tela da live o QR do seu convite e o seu código do HIDRA. Quem escanear cai direto no seu link.</p>
        <a class="bh-aff-cta" href="/overlay">Abrir overlays</a></div>
      <ul class="bh-aff-ovl-list" role="list">
        <li><span class="bh-aff-ovl-pv is-qr" aria-hidden="true"><i></i></span><b>QR do convite</b><small>um cartão com o QR para o canto da tela</small></li>
        <li><span class="bh-aff-ovl-pv is-code" aria-hidden="true"><i>@${h(hhAccepted?hh.code:"seu.codigo")}</i></span><b>Código do HIDRA</b><small>o seu @ com o desconto para quem comprar</small></li>
        <li><span class="bh-aff-ovl-pv is-card" aria-hidden="true"><i></i></span><b>Cartão de jogador</b><small>o seu perfil e os seus números na live</small></li>
      </ul>
      ${ask("Como coloco no OBS?","Como colocar no OBS",`<p>Abra <b>Overlays</b>, escolha o modelo e copie o link. No OBS, adicione uma fonte <b>Navegador</b> e cole o link.</p><p>O overlay já vem com o seu convite e o seu código; não precisa digitar nada.</p>`)}
    </section>`;
  const hhFull=`      <div class="bh-aff-grid">
        <section class="bh-aff-wallet bh-aff-code" aria-labelledby="aff-p2">
          <span class="bh-aff-eyebrow" id="aff-p2">Seu código · HIDRA</span>
          <b class="bh-aff-codebig">@${h(hh.code)}</b>
          <span class="bh-aff-wallet-sub">quem compra com ele ganha desconto</span>
          ${copyBox("aff-hh-link",hhLink,"Seu link do HIDRA")}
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
            <div><span>Dias de HIDRA</span><b>+${hh.bonusDays}</b></div>
          </div>
          <div class="bh-aff-direct">
            <span class="bh-aff-eyebrow">Links diretos</span>
            ${copyBox("aff-hh-hermes",hhLink,"Link do HIDRA")}
          </div>
          <button type="button" class="bh-aff-howbtn" data-bh-open="${infoBox("aff-hh-how","Como funciona",`<p>Compartilhe o link ou o código. Quem compra o HIDRA com ele ganha desconto e você ganha comissão em toda compra.</p>
            <div class="bh-aff-faq">
              <details open><summary>Quanto eu ganho?</summary>${ganhoHtml}</details>
              <details><summary>Quando recebo?</summary>${quandoHtml}</details>
              <details><summary>Minha mensagem</summary><textarea class="bh-input" id="aff-msg" rows="3" maxlength="300" aria-label="Mensagem padrão do HIDRA" data-aff-default-msg="hh">${h(hhText)}</textarea><p>Fica salva neste aparelho. O link entra sozinho.</p></details>
            </div>`)}"><span aria-hidden="true">?</span>Como funciona</button>
        </section>
      </div>
`;
  const welcome=flash==="hermes"&&hhAccepted?`<dialog class="bh-modal bh-aff-welcome" id="aff-bemvindo" aria-labelledby="aff-bv-t" data-aff-welcome data-lenis-prevent>
    <div class="bh-aff-bv">
      <div class="bh-aff-bv-confete" aria-hidden="true">${"<i></i>".repeat(18)}</div>
      <div class="bh-aff-bv-selo" aria-hidden="true"><span class="bh-aff-bv-anel"></span><span class="bh-aff-bv-anel is-2"></span><b>%</b></div>
      <span class="bh-aff-eyebrow">HIDRA Optimizer</span>
      <h2 id="aff-bv-t">Bem-vindo, ${h(String(account.display_name||account.username||"afiliado").split(/\s+/).slice(0,2).join(" "))}!</h2>
      <span class="bh-aff-bv-sub">Agora você é afiliado</span>
      <p>O seu código já está liberado. Cada venda com ele rende <b>${rate}%</b> para você.</p>
      <span class="bh-aff-bv-code">@${h(hh.code)}</span>
      <button type="button" class="bh-aff-cta" data-bh-close>Ver meu link</button>
    </div>
  </dialog>`:"";
  const hhPanel=`<section class="bh-aff-panel" id="hh" data-aff-panel aria-labelledby="aff-p2">
${hhAccepted?hhFull:hhGate}
    </section>`;
  const body=solo?`<div class="bh-aff is-hidra" data-aff>
  <div class="bh-aff-glow" aria-hidden="true"></div>
  <div class="bh-wrap">
    <header class="bh-aff-head"><span class="bh-aff-eyebrow">HIDRA Optimizer</span><h1>Afiliados do HIDRA</h1></header>
    ${error?`<p class="bh-aff-flash is-error" role="alert">${h(error)}</p>`:""}
    ${hhPanel}
    <p class="bh-aff-solo-more"><a href="/afiliados">Saldo, saque e convites ficam em Meu perfil \u203a Afiliados</a></p>
  </div>
  ${infoDialogs.join("")}
  ${welcome}
</div>`:`<div class="bh-aff has-dock" data-aff>
  <div class="bh-aff-glow" aria-hidden="true"></div>
  <div class="bh-wrap">
    <header class="bh-aff-head"><span class="bh-aff-eyebrow">Meu perfil</span><h1>Afiliados</h1></header>
    ${flash==="ok"?`<p class="bh-aff-flash" role="status">Saque pedido. A organização paga via Pix em até ${h(referrals.PAYOUT_DAYS)}.</p>`:""}
    ${error?`<p class="bh-aff-flash is-error" role="alert">${h(error)}</p>`:""}

    <section class="bh-aff-panel" id="painel" data-aff-panel aria-labelledby="aff-p1">
      <h2 class="bh-visually-hidden" id="aff-p1">Painel</h2>
      <div class="bh-aff-grid">
        <section class="bh-aff-wallet bh-aff-bank" id="carteira" aria-labelledby="aff-saldo-title">
          <div class="bh-aff-wallet-top"><span class="bh-aff-chip-card" aria-hidden="true"></span>
            <span class="bh-aff-bank-brand"><b aria-hidden="true">BLACK HOLE</b><button type="button" class="bh-aff-eye" data-aff-eye aria-pressed="false" aria-label="Esconder saldo" title="Esconder saldo">${eye}</button></span></div>
          <span class="bh-aff-eyebrow" id="aff-saldo-title">Saldo disponível</span>
          <b class="bh-aff-balance">${cash(d.balance.available)}</b>
          <span class="bh-aff-bank-name">${h(String(account.display_name||account.username||"").toUpperCase())}</span>
          ${d.balance.pending?`<span class="bh-aff-wallet-sub"><span class="bh-aff-pending">${cash(d.balance.pending,"+ ")} a liberar</span></span>`:""}
          <div class="bh-aff-wallet-actions">
            ${open?`<span class="bh-aff-wait">Saque de ${cash(open.amount_cents)} em andamento</span>`
              :`<button type="button" class="bh-aff-cta" data-bh-open="aff-saque"${minOk?"":" disabled"}>Sacar via Pix</button>`}
            <a class="bh-aff-ghost" href="#movimentacoes" data-aff-tab-link="movimentacoes">Histórico</a></div>
          ${!open&&!minOk?`<span class="bh-aff-wallet-note">Saque a partir de ${h(money(referrals.MIN_WITHDRAWAL_CENTS))}.</span>`:""}
          ${holdNote}
        </section>
        <section class="bh-aff-card" aria-label="Ganhos por fonte">
          ${chart}
          <div class="bh-aff-stats bh-aff-stats--4 bh-aff-stats--ic">
            <div class="is-hh">${statIcon.hh}<span>HIDRA</span><b>${cash(hh.released)}</b></div>
            <div class="is-conv">${statIcon.conv}<span>Convite</span><b>${cash(d.balance.earned)}</b></div>
            <div class="is-wait">${statIcon.pix}<span>Em saque</span><b>${cash(d.balance.requested)}</b></div>
            <div class="is-paid">${statIcon.paid}<span>Já recebido</span><b>${cash(d.balance.paid)}</b></div>
          </div>
          ${how("O saldo junta o que você ganha com o seu código do HIDRA e com o convite.","Comissão de venda fica <b>a liberar</b> por 7 dias. Se a compra for reembolsada, ela não entra.",`Saque via Pix a partir de ${h(money(referrals.MIN_WITHDRAWAL_CENTS))}, pago em até ${h(referrals.PAYOUT_DAYS)}.`)}
        </section>
      </div>
    </section>

    <section class="bh-aff-panel" id="movimentacoes" data-aff-panel aria-labelledby="aff-mov-title">
      <section class="bh-aff-card bh-aff-feed" aria-labelledby="aff-mov-title">
        <div class="bh-aff-feed-head"><h2 id="aff-mov-title">Movimentações</h2>${filters}</div>
        ${feed}
        ${how("Tudo o que entra e sai: vendas com o seu código, convidados, ganhos e saques.","Venda nova aparece <b>a liberar</b>; depois de 7 dias vira saldo. Se a compra for desfeita, aparece cancelada ou estornada.")}
      </section>
    </section>

    ${hhPanel}

    <section class="bh-aff-panel" id="overlays" data-aff-panel aria-label="Overlays">${overlaysPanel}</section>

    <section class="bh-aff-panel" id="convite" data-aff-panel aria-labelledby="aff-p3">
      <div class="bh-aff-grid">
        <section class="bh-aff-card bh-aff-invite" aria-labelledby="aff-p3">
          <span class="bh-aff-eyebrow" id="aff-p3">Convite para a plataforma</span>
          ${copyBox("aff-invite",link,"Seu link de convite")}
          <div class="bh-aff-shares">
            <a class="bh-aff-sh bh-aff-sh--wa" href="https://wa.me/?text=${encodeURIComponent(shareText)}" target="_blank" rel="noopener noreferrer" data-aff-wa="convite">${shareIcon.wa}WhatsApp</a>
            <button type="button" class="bh-aff-sh" data-aff-msg="convite">${shareIcon.msg}<span>Copiar mensagem</span></button>
            <button type="button" class="bh-aff-sh" data-bh-open="aff-qr">${shareIcon.qr}QR code</button>
          </div>
          <input type="hidden" value="${h(shareText)}" data-aff-text="convite">
          ${how("Quem cria a conta pelo seu link vira seu convidado.",`Você ganha <b>${h(money(R[0]))}</b> quando ele deposita ${h(money(referrals.DEPOSIT_TRIGGER_CENTS))}, e <b>${h(money(R[1]))}</b>, <b>${h(money(R[2]))}</b> e <b>${h(money(R[3]))}</b> quando chega em Ferro, Ouro e Diamante.`,"O QR e os overlays também levam o seu código do HIDRA.")}
        </section>
        ${ladder}
      </div>
    </section>
    </section>
  </div>
  ${dock}
  ${infoDialogs.join("")}
  ${welcome}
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
  if(solo)return c.page({title:"Afiliados do HIDRA",description:"Seja afiliado do HIDRA Optimizer: ganhe comiss\u00e3o em cada venda feita com o seu c\u00f3digo.",body,styles:["referrals.css"],scripts:["ui/afiliados.js"],
    brand:{name:"HIDRA OPTIMIZER",href:"/otimizador",logo:require("../../src/static-assets").assetUrl("images/hermes-logo.webp")}});
  return c.page({title:"Afiliados",description:"O seu programa de afiliados na BLACK HOLE ESPORTS.",body,styles:["referrals.css"],scripts:["ui/afiliados.js"]});
}

module.exports={referralsPage,badge};
