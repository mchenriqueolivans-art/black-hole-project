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

/** Nível de jogador (saiu da aba Afiliados e foi para o Meu perfil, dono 2026-12-04). */
function playerLevelCard(discordId){
  const d=referrals.dashboard(discordId),p=d.player,lv=p.level;
  const from=referrals.PLAYER_STEPS[lv],pct=p.next==null?100:Math.max(4,Math.round((p.count-from)/(p.next-from)*100));
  return `<div class="bh-plv bh-plv--${LEVELS[lv].key}" data-plv>${badge(lv,40)}
    <span class="bh-plv-text"><span class="bh-plv-eyebrow">Nível de jogador</span><b>${h(LEVELS[lv].name)}</b>
      <span>${p.next==null?"Nível máximo":`${p.count} ${p.count===1?"campeonato":"campeonatos"} · faltam ${p.next-p.count} para ${h(LEVELS[lv+1].name)}`}</span>
      <span class="bh-plv-bar" aria-hidden="true"><i data-pct="${pct}"></i></span>
      ${d.referred&&p.next!=null?`<span class="bh-plv-gift">Ao chegar em ${h(LEVELS[lv+1].name)} você ganha ${h(money(referrals.PLAYER_REWARD[lv]))}</span>`:""}</span></div>`;
}

function referralsPage(session,{flash="",error=""}={}){
  const d=referrals.dashboard(session.userId);
  const base=String(config.publicBaseUrl||"").replace(/\/+$/,"");
  const link=`${base}/c/${d.code}`;
  const minOk=d.balance.available>=referrals.MIN_WITHDRAWAL_CENTS;
  const open=d.withdrawals.find(w=>w.status==="requested");

  const avatar=(id,hash)=>community.avatarUrl({discord_id:id,avatar_hash:hash});
  const aff=d.affiliate,affLv=aff.level;
  const shareText="Bora jogar campeonatos na BLACK HOLE ESPORTS? Cria a conta pelo meu link: "+link;

  // Escada de níveis (layout escolhido pelo dono, 2026-12-04): Bronze → Ferro → Ouro → Diamante,
  // onde a pessoa está e quanto cada degrau paga por convidado que chega em Ferro / Ouro / Diamante.
  const ladderPct=Math.round(affLv/(LEVELS.length-1)*100);
  const nextPct=aff.next==null?100:Math.max(4,Math.round((aff.count-referrals.AFFILIATE_STEPS[affLv])/(aff.next-referrals.AFFILIATE_STEPS[affLv])*100));
  const ladder=`<section class="bh-aff-card bh-aff-ladder" aria-labelledby="aff-nivel-title">
    <h2 class="bh-visually-hidden" id="aff-nivel-title">Seu nível de afiliado</h2>
    <ol class="bh-aff-steps" role="list">
      <li class="bh-aff-steps-line" aria-hidden="true"><i data-pct="${ladderPct}"></i></li>
      ${LEVELS.map((l,i)=>`<li class="bh-aff-step bh-aff-step--${l.key}${i===affLv?" is-you":i<affLv?" is-done":""}"${i===affLv?' aria-current="step"':""}>
        ${badge(i,46,i>affLv)}<b>${h(l.name)}</b>
        <span class="bh-aff-step-need">${referrals.AFFILIATE_STEPS[i]===0?"início":referrals.AFFILIATE_STEPS[i]+" ativos"}</span>
        <span class="bh-aff-step-pay">${referrals.AFFILIATE_REWARD[i].map(v=>h(money(v))).join(" / ")}</span>
        ${i===affLv?'<span class="bh-aff-here">Você está aqui</span>':""}</li>`).join("")}
    </ol>
    <div class="bh-aff-ladder-foot">
      <span>${aff.next==null?"Você chegou no nível máximo de afiliado.":`${aff.count} ${aff.count===1?"convidado ativo":"convidados ativos"} · faltam <b>${aff.next-aff.count}</b> para <b>${h(LEVELS[affLv+1].name)}</b>`}</span>
      <span class="bh-aff-bar bh-aff-bar--${LEVELS[affLv].key}" aria-hidden="true"><i data-pct="${nextPct}"></i></span>
      <span class="bh-aff-small">Valores por convidado que chega em Ferro / Ouro / Diamante.</span>
    </div>
  </section>`;

  // Histórico de convidados: todos que entraram pelo link, com nível, progresso e o próximo ganho.
  const guests=d.invited.map(u=>{
    const next=referrals.PLAYER_STEPS[u.level+1];
    const from=referrals.PLAYER_STEPS[u.level];
    const pct=next==null?100:Math.max(3,Math.round((u.tournaments-from)/(next-from)*100));
    const gain=next==null?null:referrals.AFFILIATE_REWARD[affLv][u.level];
    const name=u.display_name||u.username||"Convidado";
    return `<li class="bh-aff-guest" data-aff-guest="${u.tournaments>0?"ativo":"novo"}">
      <a class="bh-aff-guest-who" href="/perfil/${h(u.discord_id)}"><img class="bh-aff-av" src="${h(avatar(u.discord_id,u.avatar_hash))}" alt="" width="36" height="36" loading="lazy" referrerpolicy="no-referrer">
        <span><b>${h(name)}</b><span>entrou em ${h(day(u.referred_at))}</span></span></a>
      ${pill(u.level)}
      <span class="bh-aff-guest-prog"><span class="bh-aff-bar bh-aff-bar--${LEVELS[u.level].key}" aria-hidden="true"><i data-pct="${pct}"></i></span>
        <span>${next==null?"nível máximo":`${u.tournaments}/${next} campeonatos para ${h(LEVELS[u.level+1].name)}`}</span></span>
      <span class="bh-aff-guest-gain">${gain==null?"—":`<b>+ ${cash(gain)}</b><span>para você</span>`}</span></li>`;
  }).join("");
  const actives=d.invited.filter(u=>u.tournaments>0).length;
  const guestsCard=`<section class="bh-aff-card bh-aff-guests" id="convidados" aria-labelledby="aff-conv-title">
    <div class="bh-aff-feed-head"><h2 id="aff-conv-title">Histórico de convidados</h2>
      ${d.invited.length?`<div class="bh-aff-filters" role="group" aria-label="Filtrar convidados">
        <button type="button" class="bh-aff-chip is-on" data-aff-filter="todos" aria-pressed="true">Todos <i>${d.invited.length}</i></button>
        <button type="button" class="bh-aff-chip" data-aff-filter="ativo" aria-pressed="false">Ativos <i>${actives}</i></button>
        <button type="button" class="bh-aff-chip" data-aff-filter="novo" aria-pressed="false">Ainda não jogaram <i>${d.invited.length-actives}</i></button></div>`:""}</div>
    ${d.invited.length?`<div class="bh-aff-guest-head" aria-hidden="true"><span>Convidado</span><span>Nível</span><span>Progresso</span><span>Próximo ganho</span></div>
      <ul class="bh-aff-guest-list" role="list">${guests}</ul>`
      :`<p class="bh-aff-empty">Ninguém entrou pelo seu link ainda. Quem criar a conta pelo link aparece aqui, com o nível e quanto falta para você ganhar.</p>`}
  </section>`;

  // Movimentações: recompensas e saques (os convidados têm o histórico próprio acima).
  const events=[
    ...d.rewards.map(r=>({at:r.created_at,html:`<li class="bh-aff-row"><img class="bh-aff-av" src="${h(avatar(r.source_discord_id,r.source_avatar))}" alt="" width="34" height="34" loading="lazy" referrerpolicy="no-referrer">
      <span class="bh-aff-who"><b>${r.kind==="player"?"Você":h(r.source_name||"Convidado")}</b><span>${r.kind==="player"?"Prêmio de jogador: você subiu para "+h(LEVELS[r.level].name):"Subiu para "+h(LEVELS[r.level].name)+" · você era "+h(LEVELS[r.affiliate_level??0].name)}</span></span>
      ${pill(r.level)}<span class="bh-aff-amount is-plus">${cash(r.amount_cents,"+ ")}</span><span class="bh-aff-when">${h(day(r.created_at))}</span></li>`})),
    ...d.withdrawals.map(w=>({at:w.created_at,html:`<li class="bh-aff-row"><span class="bh-aff-av bh-aff-av--pix" aria-hidden="true">PIX</span>
      <span class="bh-aff-who"><b>Saque via Pix</b><span>${w.status==="requested"?`Pedido · pago em até ${h(referrals.PAYOUT_DAYS)}`:w.status==="paid"?"Pago":w.status==="cancelled"?"Cancelado por você · o valor voltou ao saldo":"Recusado · o valor voltou ao saldo"}</span></span>
      <span class="bh-aff-pill bh-aff-pill--${w.status}">${w.status==="requested"?"Em análise":w.status==="paid"?"Pago":w.status==="cancelled"?"Cancelado":"Recusado"}</span>
      <span class="bh-aff-amount is-minus">${cash(w.amount_cents,"− ")}</span><span class="bh-aff-when">${h(day(w.created_at))}</span></li>`})),
  ].sort((a,b)=>String(b.at).localeCompare(String(a.at))).map(e=>e.html).join("");

  const rulesRows=LEVELS.map((l,i)=>`<tr${i===affLv?' class="is-you"':""}><th scope="row">${badge(i,22)} ${h(l.name)}</th><td>${referrals.AFFILIATE_STEPS[i]}+</td>
    ${referrals.AFFILIATE_REWARD[i].map(v=>`<td>${h(money(v))}</td>`).join("")}</tr>`).join("");

  const shareIcon={
    wa:'<svg viewBox="0 0 24 24" width="17" height="17" fill="currentColor" aria-hidden="true" focusable="false"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm5.3 14.2c-.2.6-1.3 1.2-1.8 1.2-.5.1-1 .2-3.3-.7-2.8-1.1-4.5-3.9-4.7-4.1-.1-.2-1.1-1.5-1.1-2.9s.7-2 1-2.3c.3-.3.6-.3.8-.3h.6c.2 0 .4 0 .6.5l.8 2c.1.2.1.4 0 .6l-.4.6-.4.4c-.1.2-.3.3-.1.6.2.3.8 1.3 1.7 2.1 1.2 1 2.1 1.3 2.4 1.5.3.1.5.1.7-.1l.9-1.1c.2-.3.4-.2.7-.1l1.9.9c.3.1.5.2.5.3.1.2.1.7-.1 1.3Z"/></svg>',
    msg:'<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z"/></svg>',
    ig:'<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true" focusable="false"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="1" fill="currentColor"/></svg>',
    qr:'<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2.5v2.5H14zM17.5 17.5H20V20h-2.5z"/></svg>'};

  const body=`<div class="bh-aff" data-aff>
  <div class="bh-aff-glow" aria-hidden="true"></div>
  <div class="bh-wrap">
    <header class="bh-aff-head"><span class="bh-aff-eyebrow">Meu perfil</span><h1>Afiliados</h1>
      <p>Convide jogadores com o seu link. Cada vez que um convidado sobe de nível jogando campeonatos, você ganha, e ele também.</p></header>
    ${flash==="ok"?`<p class="bh-aff-flash" role="status">Saque pedido. A organização paga via Pix em até ${h(referrals.PAYOUT_DAYS)}.</p>`:""}
    ${error?`<p class="bh-aff-flash is-error" role="alert">${h(error)}</p>`:""}
    <div class="bh-aff-stack">
      ${ladder}
      <div class="bh-aff-grid">
        <section class="bh-aff-wallet" id="carteira" aria-labelledby="aff-saldo-title">
          <div class="bh-aff-wallet-top"><span class="bh-aff-eyebrow" id="aff-saldo-title">Saldo de afiliado</span>
            <button type="button" class="bh-aff-eye" data-aff-eye aria-pressed="false" aria-label="Esconder saldo" title="Esconder saldo">${eye}</button></div>
          <b class="bh-aff-balance">${cash(d.balance.available)}</b>
          <span class="bh-aff-wallet-sub">disponível para saque</span>
          <div class="bh-aff-wallet-actions">
            ${open?`<span class="bh-aff-wait">Saque de ${cash(open.amount_cents)} em andamento</span>`
              :`<button type="button" class="bh-aff-cta" data-bh-open="aff-saque"${minOk?"":" disabled"}>Sacar via Pix</button>`}
            <a class="bh-aff-ghost" href="#movimentacoes">Histórico</a></div>
          ${!open&&!minOk?`<span class="bh-aff-wallet-note">Saque a partir de ${h(money(referrals.MIN_WITHDRAWAL_CENTS))}.</span>`:""}
        </section>
        <section class="bh-aff-card bh-aff-invite" aria-labelledby="aff-link-title">
          <span class="bh-aff-eyebrow" id="aff-link-title">Seu link de convite</span>
          <div class="bh-aff-link"><input type="text" readonly value="${h(link)}" aria-label="Seu link de convite" data-aff-link>
            <button type="button" class="bh-aff-copy" data-aff-copy>${copyIcon}<span>Copiar</span></button></div>
          <div class="bh-aff-shares">
            <a class="bh-aff-sh bh-aff-sh--wa" href="https://wa.me/?text=${encodeURIComponent(shareText)}" target="_blank" rel="noopener noreferrer">${shareIcon.wa}WhatsApp</a>
            <button type="button" class="bh-aff-sh" data-aff-msg="Discord">${shareIcon.msg}<span>Discord</span></button>
            <button type="button" class="bh-aff-sh" data-aff-msg="Instagram">${shareIcon.ig}<span>Instagram</span></button>
            <button type="button" class="bh-aff-sh" data-bh-open="aff-qr">${shareIcon.qr}QR code</button>
          </div>
          <input type="hidden" value="${h(shareText)}" data-aff-text>
          <p class="bh-aff-small" data-aff-share-note>Discord e Instagram copiam uma mensagem pronta com o link para você colar. Vale para quem ainda não tem conta.</p>
          <div class="bh-aff-stats" aria-label="Resumo">
            <div><span>Em saque</span><b>${cash(d.balance.requested)}</b></div>
            <div><span>Já recebido</span><b>${cash(d.balance.paid)}</b></div>
            <div><span>Ganho total</span><b>${cash(d.balance.earned)}</b></div>
          </div>
        </section>
      </div>
      ${guestsCard}
      <section class="bh-aff-card bh-aff-feed" id="movimentacoes" aria-labelledby="aff-mov-title">
        <div class="bh-aff-feed-head"><h2 id="aff-mov-title">Movimentações</h2><span>${d.rewards.length} ${d.rewards.length===1?"recompensa":"recompensas"} · ${d.withdrawals.length} ${d.withdrawals.length===1?"saque":"saques"}</span></div>
        ${events?`<ul class="bh-aff-list" role="list">${events}</ul>`:`<p class="bh-aff-empty">Nenhuma recompensa ou saque ainda. Quando um convidado subir de nível, o ganho aparece aqui.</p>`}
      </section>
      <details class="bh-aff-card bh-aff-rules"><summary>Como funciona e quanto vale cada nível</summary>
        <p>Convidado <b>ativo</b> é quem entrou pelo seu link e já jogou ao menos 1 campeonato homologado. Jogador sobe de nível com campeonatos homologados: Ferro com ${referrals.PLAYER_STEPS[1]}, Ouro com ${referrals.PLAYER_STEPS[2]}, Diamante com ${referrals.PLAYER_STEPS[3]}. O seu nível de jogador fica no Meu perfil.</p>
        <div class="bh-table-scroll" tabindex="0" role="region" aria-label="Tabela de recompensas"><table class="bh-aff-table"><thead><tr><th>Seu nível de afiliado</th><th>Convidados ativos</th><th>Convidado → Ferro</th><th>→ Ouro</th><th>→ Diamante</th></tr></thead><tbody>${rulesRows}</tbody></table></div>
        <p>Saque via Pix a partir de ${h(money(referrals.MIN_WITHDRAWAL_CENTS))}, pago em até ${h(referrals.PAYOUT_DAYS)}.</p>
      </details>
    </div>
  </div>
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
      <p>Disponível: <b>${h(money(d.balance.available))}</b>. A organização paga em até ${h(referrals.PAYOUT_DAYS)}.</p>
      <label for="aff-amount">Valor (R$)</label>
      <input class="bh-input" id="aff-amount" name="amount" inputmode="decimal" required pattern="\\d{1,6}([.,]\\d{1,2})?" value="${h(String(Math.floor(d.balance.available/100)))}">
      <label for="aff-pix">CPF (chave Pix)</label>
      <input class="bh-input" id="aff-pix" name="pix_key" required minlength="11" maxlength="14" inputmode="numeric" autocomplete="off" placeholder="000.000.000-00">
      <div class="bh-aff-form-actions"><button type="button" class="bh-aff-ghost" data-bh-close>Cancelar</button><button type="submit" class="bh-aff-cta">Pedir saque</button></div>
    </form>
  </dialog>
</div>`;
  return c.page({title:"Afiliados",description:"O seu programa de afiliados na BLACK HOLE ESPORTS.",body,styles:["referrals.css"],scripts:["ui/afiliados.js"]});
}

module.exports={referralsPage,badge,playerLevelCard};
