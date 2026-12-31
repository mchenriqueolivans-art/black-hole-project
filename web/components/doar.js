"use strict";
/*
 * Doar (dono, 13 Dez 2026): botão DOAR no perfil público. Abre o cartão HIDRA BANK do jogador no meio
 * da tela e, embaixo, DOAR COM: SALDO DA CARTEIRA ou PIX (o checkout do Mercado Pago mostra o QR e o
 * copia e cola). Regras e valores no servidor (src/doacoes.js); script em web/ui/doar.js.
 */
const {html:h}=require("../../src/security");
const {assetUrl}=require("../../src/static-assets");
const doacoes=require("../../src/doacoes");

const GIFT="M20 12v9H4v-9M2 7h20v5H2zM12 21V7M12 7H7.5a2.5 2.5 0 1 1 0-5C11 2 12 7 12 7ZM12 7h4.5a2.5 2.5 0 1 0 0-5C13 2 12 7 12 7Z";
const ic=(d,s=18)=>`<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="${d}"/></svg>`;

/** Botão na barra do perfil. Sem login, leva para entrar e voltar ao perfil. */
function button({logged,profileId}){
  return logged
    ?`<button class="bh-doar-btn" type="button" data-bh-open="doar-dlg">${ic(GIFT)}<span>DOAR</span></button>`
    :`<a class="bh-doar-btn" href="/entrar?next=${encodeURIComponent("/perfil/"+profileId)}">${ic(GIFT)}<span>DOAR</span></a>`;
}

/** Janela: cartão HIDRA BANK de quem recebe + valor + DOAR COM saldo ou Pix. */
function modal({account,hub,own=false}){
  const holder=String(account.display_name||"").normalize("NFD").replace(/[̀-ͯ]/g,"").toUpperCase().slice(0,22)||"JOGADOR";
  const tag=hub&&hub.handle?"@"+hub.handle:holder;
  const vals=[5,10,20,50,100];
  return `<dialog class="bh-modal bh-doar" id="doar-dlg" aria-labelledby="doar-t" data-doar="${h(account.discord_id)}"${own?" data-doar-own":""}>
  <div class="bh-doar-in">
    <button type="button" class="bh-doar-x" data-bh-close aria-label="Fechar">×</button>
    <div class="bh-hxa-card">
      <div class="bh-hxa-card-top"><span class="bh-hxa-bank"><img src="${h(assetUrl("images/hermes-logo.webp"))}" alt="" width="26" height="26">HIDRA BANK</span><span class="bh-hxa-tier">DOAÇÃO</span></div>
      <div class="bh-hxa-card-mid"><span class="bh-hxa-chip" aria-hidden="true"><i></i><i></i><i></i></span><svg class="bh-hxa-nfc" viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true" focusable="false"><path d="M8.5 7.5a6 6 0 0 1 0 9M12 5a9.5 9.5 0 0 1 0 14M15.5 2.5a13 13 0 0 1 0 19"/></svg></div>
      <b class="bh-hxa-codebig" id="doar-t">${h(tag)}</b>
      <div class="bh-hxa-card-bot"><span><small>TITULAR</small>${h(holder)}</span><span><small>VALOR</small><span data-doar-show>R$ 10,00</span></span><span class="bh-hxa-live"><i aria-hidden="true"></i>ATIVO</span></div>
    </div>
    <div class="bh-doar-vals" role="group" aria-label="Valores rápidos">${vals.map(v=>`<button type="button" data-doar-v="${v}"${v===10?' class="is-on"':""}>R$ ${v}</button>`).join("")}</div>
    <label class="bh-doar-val"><span>R$</span><input type="text" inputmode="decimal" value="10" maxlength="9" autocomplete="off" aria-label="Valor da doação em reais" data-doar-input></label>
    ${own?"":'<label class="bh-doar-val bh-doar-senha"><span>Senha</span><input type="password" inputmode="numeric" maxlength="6" autocomplete="new-password" placeholder="só para usar o saldo" aria-label="Senha de saque, só para doar com o saldo" data-doar-senha></label>'}
    <p class="bh-doar-com">DOAR COM:</p>
    <div class="bh-doar-ways">
      <button type="button" class="is-saldo" data-doar-via="saldo">${ic("M3 7h18v12H3zM3 7l2-3h14l2 3M16 13h2")}SALDO DA CARTEIRA</button>
      <button type="button" class="is-pix" data-doar-via="pix">${ic("M12 2 22 12 12 22 2 12ZM8 12l4-4 4 4-4 4Z")}PIX</button>
    </div>
    <p class="bh-doar-msg" role="status" data-doar-msg></p>
    ${own?'<p class="bh-doar-own">PR\u00c9VIA: \u00e9 assim que os visitantes veem o seu cart\u00e3o. O que doarem cai na sua carteira. No seu cart\u00e3o, o PIX abre um dep\u00f3sito de verdade para a sua pr\u00f3pria carteira.</p>':""}
    <p class="bh-doar-note">Pix a partir de R$ ${doacoes.MIN_PIX_CENTS/100}: abre o QR Code e o copia e cola. O valor cai na carteira de quem recebe.</p>
  </div>
</dialog>`;
}
module.exports={button,modal};
