"use strict";
// "Crie seu campeonato" no site (dono, 19 Dez 2026): a mesma tela de entrada da aba CRIAR do launcher,
// aberta pelo botão da vitrine do El Rush. Pelo site, a criação é só do El Rush (/criar?jogo=el-rush).
const c=require("./index");
const {html:h,money}=require("../../src/security");
const {assetUrl}=require("../../src/static-assets");

function crieSeuCampeonatoPage({preco=100,criou=false,ativo=false,jogo,gratis=false}){
  const svg=p=>`<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${p}</svg>`;
  const card='<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/>';
  const people='<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2m0-15a3 3 0 0 1 0 6m2 4a5 5 0 0 1 4 5"/>';
  const shield='<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6l-8-3Z"/>';
  const lock='<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>';
  const valor=money(preco).replace(",00",",00");
  const criar=ativo
    ?`<span class="bh-cs-btn is-off" aria-disabled="true">Campeonato em andamento</span>`
    :`<a class="bh-cs-btn" href="/criar?jogo=${h(jogo.id)}">Criar campeonato</a>`;
  const painel=criou
    ?`<a class="bh-cs-btn2" href="/hidra/controle">Painel Hidra Controle</a>`
    :`<span class="bh-cs-btn2 is-lock" aria-disabled="true">${svg(lock)}Painel Hidra Controle</span>`;
  const body=`<section class="bh-cs">
    <img class="bh-cs-bg" src="${h(assetUrl("images/crie-hero-1100.webp"))}" srcset="${h(assetUrl("images/crie-hero-1100.webp"))} 1100w, ${h(assetUrl("images/crie-hero.webp"))} 2048w" sizes="100vw" alt="" fetchpriority="high" decoding="async">
    <span class="bh-cs-shade" aria-hidden="true"></span>
    <div class="bh-cs-in">
      <p class="bh-cs-k"><b>BLACK HOLE</b><i aria-hidden="true"></i>Seu campeonato de ${h(jogo.name)}</p>
      <h1>Crie seu<br>campeonato</h1>
      <p class="bh-cs-lead">Monte do seu jeito: formato, premiação e cronograma. Você organiza, a BLACK HOLE cuida da chave, dos pontos e do anti-cheat.</p>
      <ul class="bh-cs-chips"><li>${svg(card)}${gratis?"Grátis para criar":h(valor)+" para criar"}</li><li>${svg(people)}Solo, duo, trio e squad</li><li>${svg(shield)}Anti-cheat opcional</li></ul>
      <div class="bh-cs-actions">${criar}${painel}</div>
      <p class="bh-cs-note">${gratis?`Criar campeonato de ${h(jogo.name)} é grátis. Um campeonato ativo por vez.`:`Custa ${h(valor)}, pago com o saldo da carteira. Um pagamento, um campeonato.`}</p>
      ${criou?"":`<p class="bh-cs-note is-gold">O Painel Hidra Controle libera depois que você criar o seu primeiro campeonato.</p>`}
      <ol class="bh-cs-steps">
        <li><b>01</b><span><strong>Monte</strong>Nome, formato e prêmios</span></li>
        <li><b>02</b><span><strong>Escolha o anti-cheat</strong>Com ou sem o HIDRA Security</span></li>
        <li><b>03</b><span><strong>Publique</strong>As inscrições abrem na hora</span></li>
      </ol>
    </div></section>`;
  return c.page({title:"Crie seu campeonato",description:`Crie o seu campeonato de ${jogo.name} na BLACK HOLE.`,body,styles:["crie.css"]});
}
module.exports={crieSeuCampeonatoPage};
