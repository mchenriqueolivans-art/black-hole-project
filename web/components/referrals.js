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

function progress(title,data,steps,unit,hint){
  const lv=data.level,next=data.next,name=LEVELS[lv].name;
  const from=steps[lv],pct=next==null?100:Math.max(4,Math.round((data.count-from)/(next-from)*100));
  return `<div class="bh-aff-level bh-aff-level--${LEVELS[lv].key}">
    ${badge(lv,46)}
    <div class="bh-aff-level-text"><span class="bh-aff-eyebrow">${h(title)}</span><b>${h(name)}</b>
      <span class="bh-aff-level-hint">${next==null?"Nível máximo alcançado.":`${data.count} ${h(unit)} · faltam <b>${next-data.count}</b> para <b>${h(LEVELS[lv+1].name)}</b>`}</span>
      <span class="bh-aff-bar" aria-hidden="true"><i data-pct="${pct}"></i></span>
      <span class="bh-aff-level-sub">${h(hint)}</span></div></div>`;
}

function referralsPage(session,{flash="",error=""}={}){
  const d=referrals.dashboard(session.userId);
  const base=String(config.publicBaseUrl||"").replace(/\/+$/,"");
  const link=`${base}/c/${d.code}`;
  const minOk=d.balance.available>=referrals.MIN_WITHDRAWAL_CENTS;
  const open=d.withdrawals.find(w=>w.status==="requested");
  const affRewards=referrals.AFFILIATE_REWARD[d.affiliate.level];

  // Movimentações: quem entrou pelo link, subidas de nível (com o que rendeu) e saques.
  const avatar=(id,hash)=>community.avatarUrl({discord_id:id,avatar_hash:hash});
  const events=[
    ...d.invited.map(u=>({at:u.referred_at,html:`<li class="bh-aff-row"><img class="bh-aff-av" src="${h(avatar(u.discord_id,u.avatar_hash))}" alt="" width="34" height="34" loading="lazy" referrerpolicy="no-referrer">
      <span class="bh-aff-who"><b>${h(u.display_name||u.username)}</b><span>Entrou com o seu link · ${u.tournaments} ${u.tournaments===1?"campeonato":"campeonatos"}</span></span>
      ${pill(u.level)}<span class="bh-aff-amount is-zero">—</span><span class="bh-aff-when">${h(day(u.referred_at))}</span></li>`})),
    ...d.rewards.map(r=>({at:r.created_at,html:`<li class="bh-aff-row"><img class="bh-aff-av" src="${h(avatar(r.source_discord_id,r.source_avatar))}" alt="" width="34" height="34" loading="lazy" referrerpolicy="no-referrer">
      <span class="bh-aff-who"><b>${r.kind==="player"?"Você":h(r.source_name||"Convidado")}</b><span>${r.kind==="player"?"Prêmio de jogador: você subiu para "+h(LEVELS[r.level].name):"Subiu para "+h(LEVELS[r.level].name)+" · você era "+h(LEVELS[r.affiliate_level??0].name)}</span></span>
      ${pill(r.level)}<span class="bh-aff-amount is-plus">${cash(r.amount_cents,"+ ")}</span><span class="bh-aff-when">${h(day(r.created_at))}</span></li>`})),
    ...d.withdrawals.map(w=>({at:w.created_at,html:`<li class="bh-aff-row"><span class="bh-aff-av bh-aff-av--pix" aria-hidden="true">PIX</span>
      <span class="bh-aff-who"><b>Saque via Pix</b><span>${w.status==="requested"?`Pedido · pago em até ${h(referrals.PAYOUT_DAYS)}`:w.status==="paid"?"Pago":w.status==="cancelled"?"Cancelado por você · o valor voltou ao saldo":"Recusado · o valor voltou ao saldo"}</span></span>
      <span class="bh-aff-pill bh-aff-pill--${w.status}">${w.status==="requested"?"Em análise":w.status==="paid"?"Pago":w.status==="cancelled"?"Cancelado":"Recusado"}</span>
      <span class="bh-aff-amount is-minus">${cash(w.amount_cents,"− ")}</span><span class="bh-aff-when">${h(day(w.created_at))}</span></li>`})),
  ].sort((a,b)=>String(b.at).localeCompare(String(a.at))).map(e=>e.html).join("");

  const rulesRows=LEVELS.map((l,i)=>`<tr${i===d.affiliate.level?' class="is-you"':""}><th scope="row">${badge(i,22)} ${h(l.name)}</th><td>${referrals.AFFILIATE_STEPS[i]}+</td>
    ${referrals.AFFILIATE_REWARD[i].map(v=>`<td>${h(money(v))}</td>`).join("")}</tr>`).join("");

  const body=`<div class="bh-aff" data-aff>
  <div class="bh-aff-glow" aria-hidden="true"></div>
  <div class="bh-wrap">
    <header class="bh-aff-head"><span class="bh-aff-eyebrow">Meu perfil</span><h1>Afiliados</h1>
      <p>Convide jogadores com o seu link. Cada vez que um convidado sobe de nível jogando campeonatos, você ganha, e ele também.</p></header>
    ${flash==="ok"?`<p class="bh-aff-flash" role="status">Saque pedido. A organização paga via Pix em até ${h(referrals.PAYOUT_DAYS)}.</p>`:""}
    ${error?`<p class="bh-aff-flash is-error" role="alert">${h(error)}</p>`:""}
    <div class="bh-aff-grid">
      <div class="bh-aff-side">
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
        <section class="bh-aff-card bh-aff-stats" aria-label="Resumo">
          <div><span>Em saque</span><b>${cash(d.balance.requested)}</b></div>
          <div><span>Já recebido</span><b>${cash(d.balance.paid)}</b></div>
          <div><span>Ganho total</span><b>${cash(d.balance.earned)}</b></div>
        </section>
        <section class="bh-aff-card" aria-labelledby="aff-link-title">
          <span class="bh-aff-eyebrow" id="aff-link-title">Seu link de convite</span>
          <div class="bh-aff-link"><input type="text" readonly value="${h(link)}" aria-label="Seu link de convite" data-aff-link>
            <button type="button" class="bh-aff-copy" data-aff-copy>${copyIcon}<span>Copiar</span></button></div>
          <a class="bh-aff-share" href="https://wa.me/?text=${encodeURIComponent("Bora jogar campeonatos na BLACK HOLE ESPORTS? Cria a conta pelo meu link: "+link)}" target="_blank" rel="noopener noreferrer">Compartilhar no WhatsApp</a>
          <p class="bh-aff-small">Vale para quem ainda não tem conta e entrar pelo link.</p>
        </section>
      </div>
      <div class="bh-aff-main">
        <section class="bh-aff-card bh-aff-levels" aria-label="Seus níveis">
          ${progress("Você como afiliado",d.affiliate,referrals.AFFILIATE_STEPS,d.affiliate.count===1?"convidado ativo":"convidados ativos",
            `Por subida de convidado: Ferro ${money(affRewards[0])} · Ouro ${money(affRewards[1])} · Diamante ${money(affRewards[2])}`)}
          ${progress("Você como jogador",d.player,referrals.PLAYER_STEPS,d.player.count===1?"campeonato jogado":"campeonatos jogados",
            d.referred?`Seus prêmios: Ferro ${money(referrals.PLAYER_REWARD[0])} · Ouro ${money(referrals.PLAYER_REWARD[1])} · Diamante ${money(referrals.PLAYER_REWARD[2])}`
              :"Prêmios de jogador valem para quem entrou pelo link de alguém.")}
        </section>
        <section class="bh-aff-card bh-aff-feed" id="movimentacoes" aria-labelledby="aff-mov-title">
          <div class="bh-aff-feed-head"><h2 id="aff-mov-title">Movimentações</h2><span>${d.invited.length} ${d.invited.length===1?"convidado":"convidados"} · ${d.rewards.length} ${d.rewards.length===1?"recompensa":"recompensas"}</span></div>
          ${events?`<ul class="bh-aff-list" role="list">${events}</ul>`:`<p class="bh-aff-empty">Nada por aqui ainda. Copie o seu link e chame a galera para jogar.</p>`}
        </section>
        <details class="bh-aff-card bh-aff-rules"><summary>Como funciona e quanto vale cada nível</summary>
          <p>Convidado <b>ativo</b> é quem entrou pelo seu link e já jogou ao menos 1 campeonato homologado. Jogador sobe de nível com campeonatos homologados: Ferro com ${referrals.PLAYER_STEPS[1]}, Ouro com ${referrals.PLAYER_STEPS[2]}, Diamante com ${referrals.PLAYER_STEPS[3]}.</p>
          <div class="bh-table-scroll" tabindex="0" role="region" aria-label="Tabela de recompensas"><table class="bh-aff-table"><thead><tr><th>Seu nível de afiliado</th><th>Convidados ativos</th><th>Convidado → Ferro</th><th>→ Ouro</th><th>→ Diamante</th></tr></thead><tbody>${rulesRows}</tbody></table></div>
          <p>Saque via Pix a partir de ${h(money(referrals.MIN_WITHDRAWAL_CENTS))}, pago em até ${h(referrals.PAYOUT_DAYS)}.</p>
        </details>
      </div>
    </div>
  </div>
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

module.exports={referralsPage,badge};
