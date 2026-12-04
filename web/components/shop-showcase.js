"use strict";
/*
 * Vitrine nova da loja (dono, 2026-12-03, layout "pg01"): fundo cosmos com nebulosa roxa, um destaque que troca
 * entre os produtos pelos cartõezinhos embaixo (Hermes, Hidra AC, Coleção 2026, Mochila) e, abaixo, todos os
 * produtos em cards grandes — roupas e acessórios primeiro, programas por último.
 *  - Hermes: 4 planos, "Comprar" (Mercado Pago, quando ativo) e "Pagar com a carteira" (saldo da conta).
 *  - Hidra AC: grátis nos campeonatos; o download continua pelo cargo no Discord.
 *  - Coleção e acessórios: "Em breve" (sem preço), com setas para trocar de kit/foto.
 * Sem JavaScript aparece só o destaque do Hermes e a grade inteira (ui/loja-vitrine.js troca os destaques).
 */
const {html:h,money}=require("../../src/security");
const {config}=require("../../src/config");
const {assetUrl}=require("../../src/static-assets");

const HERMES_PLANS=["hermes-15-dias","hermes-30-dias","hermes-3-meses","hermes-1-ano"];
const MONTHS={"hermes-15-dias":.5,"hermes-30-dias":1,"hermes-3-meses":3,"hermes-6-meses":6,"hermes-1-ano":12};
// Revisão de 3 Dez 2026 (para anunciar): só o que o app entrega hoje. "Resultado medido / antes e depois" saiu porque
// a aba Desempenho foi tirada do app; "Zero risco" virou "Tudo reversível" (a verificação sfc não tem volta);
// "Mais FPS" virou "Mais desempenho" (o ganho medido é de engasgo/timer, não um número de FPS).
const HERMES_PROMISES=[
  ["Mais desempenho","o Windows ajustado para jogo"],
  ["Menos travadas","timer mais preciso e o que pesa fechado no jogo"],
  ["Foco total no jogo","nunca fecha o jogo, o navegador nem a call"],
  ["Relatório real","mostra o que foi feito no seu PC, sem número inventado"],
  ["Tudo reversível","guarda tudo antes e desfaz em Restauração"],
  ["Diagnóstico","mostra o que dá para melhorar no seu PC"]
];
const HIDRA_PROMISES=[
  ["Tela ao vivo","a organização acompanha a partida"],
  ["PC verificado","arquivos e programas suspeitos"],
  ["Jogo limpo","quem trapaceia vai para a revisão"],
  ["Grátis nos campeonatos","exigido nas copas da Black Hole"]
];
const KITS=[
  ["kit-casaco-fem-1","Kit Casaco Feminino","Casaco branco ou preto e calça"],
  ["kit-casaco-masc-1","Kit Casaco Masculino","Casaco branco ou preto, calça e tênis"],
  ["kit-masc-preto-1","Kit Masculino Preto","Camisa, shorts, meias e tênis"],
  ["kit-masc-branco-1","Kit Masculino Branco","Camisa, calça, meias e tênis"],
  ["kit-fem-branco-1","Kit Feminino Branco","Camisa, saia, meias e tênis"]
];
// Grade: roupas e acessórios primeiro, programas por último (dono, 2026-12-03).
const GRID=[
  {cat:"roupas",shots:["kit-casaco-fem-1","kit-casaco-fem-2","kit-casaco-fem-4","kit-casaco-fem-3"],name:"Kit Casaco Feminino",line:"Casaco branco ou preto e calça"},
  {cat:"roupas",shots:["kit-casaco-masc-1","kit-casaco-masc-2"],name:"Kit Casaco Masculino",line:"Casaco branco ou preto, calça e tênis"},
  {cat:"roupas",shots:["kit-masc-preto-1","kit-masc-preto-2"],name:"Kit Masculino Preto",line:"Camisa, shorts, meias e tênis"},
  {cat:"roupas",shots:["kit-masc-branco-1"],name:"Kit Masculino Branco",line:"Camisa, calça, meias e tênis"},
  {cat:"roupas",shots:["kit-fem-branco-1"],name:"Kit Feminino Branco",line:"Camisa, saia, meias e tênis"},
  {cat:"acessorios",shots:["garrafa-1"],name:"Garrafa Térmica",line:"Preta ou branca"},
  {cat:"acessorios",shots:["mochila-1"],name:"Mochila",line:"Preta ou branca"}
];
const CAT_LABEL={roupas:"Roupas",acessorios:"Acessórios",programas:"Programa"};
const discordUrl=()=>config.guildId?`https://discord.com/channels/${encodeURIComponent(config.guildId)}`:"";
const img=slug=>assetUrl("images/loja/"+slug+".webp");
const check=([t,d])=>`<li><i aria-hidden="true">✓</i><span><b>${h(t)}</b><small>${h(d)}</small></span></li>`;
const walletIcon='<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="6" width="19" height="14" rx="3"/><path d="M16 13h2.5M2.5 10h19M6 6V4.5A1.5 1.5 0 0 1 7.5 3h9"/></svg>';
const dots='<span class="bh-st-dots" aria-hidden="true"><i class="is-black"></i><i class="is-white"></i></span>';
const notify=()=>{const url=discordUrl();return url?`<a class="bh-st-btn" href="${h(url)}" target="_blank" rel="noopener">🔔 Avisos no Discord</a>`:`<span class="bh-st-btn is-off">🔔 Avisos no Discord</span>`;};

function hermesPane(session,plans,{csrf,payOn,error}){
  const base=plans.find(p=>p.slug==="hermes-30-dias");
  const chosen=plans.some(p=>p.slug==="hermes-30-dias")?"hermes-30-dias":plans[0].slug;
  const label=p=>String(p.name).replace(/^Hermes Optimizer\s*·\s*/,"");
  const tile=p=>{
    const months=MONTHS[p.slug]||1,perMonth=Math.round(p.price_cents/months);
    const save=base&&months>1?Math.round((1-perMonth/base.price_cents)*100):0;
    const sub=months<1?"teste rápido":months===1?`${money(Math.round(p.price_cents/30))}/dia`:save>0?`economize ${save}%`:`${money(perMonth)}/mês`;
    return `<label class="bh-st-plan"><input type="radio" name="slug" value="${h(p.slug)}" data-price="${h(money(p.price_cents))}" data-plan="${h(label(p))}"${p.slug===chosen?" checked":""}>
      ${p.slug==="hermes-30-dias"?'<em>Mais escolhido</em>':""}<span>${h(label(p))}</span><b>${h(money(p.price_cents))}</b><small>${h(sub)}</small></label>`;
  };
  const first=plans.find(p=>p.slug===chosen);
  const next="/entrar?next="+encodeURIComponent("/loja#destaque");
  const actions=!session
    ?`<a class="bh-st-buy" href="${h(next)}">Entrar com Discord para comprar</a>`
    :`<button class="bh-st-buy" type="submit"${payOn?"":" disabled"} data-st-buy>${payOn?`Comprar ${h(label(first))} · ${h(money(first.price_cents))}`:"Pix em breve"}</button>
      <button class="bh-st-wallet" type="submit" formaction="/loja/carteira">${walletIcon} Pagar com a carteira</button>`;
  return `<div class="bh-st-pane" data-st-pane="hermes">
    <div class="bh-st-text">
      <span class="bh-st-kick">● Lançamento</span>
      <h1 class="bh-st-title">Hermes <span>Optimizer</span></h1>
      <p class="bh-st-sub">Mais desempenho, menos travadas e tudo reversível.</p>
      ${error?`<p class="bh-st-error" role="alert">${h(error)}</p>`:""}
      <form class="bh-st-form" method="post" action="/loja/comprar">
        ${csrf?`<input type="hidden" name="csrf" value="${h(csrf)}">`:""}<input type="hidden" name="pagamento" value="pix">
        <div class="bh-st-plans" role="radiogroup" aria-label="Plano do Hermes Optimizer">${plans.map(tile).join("")}</div>
        <div class="bh-st-actions">${actions}</div>
      </form>
      <div class="bh-st-actions"><a class="bh-st-btn" href="/hermes/baixar">⬇ Baixar o instalador</a><a class="bh-st-btn" href="/hermes/termos">Termos e reembolso</a></div>
    </div>
    <ul class="bh-st-checks">${HERMES_PROMISES.map(check).join("")}</ul>
    <div class="bh-st-art"><img src="${assetUrl("images/hermes-logo.webp")}" alt="Hermes Optimizer" width="440" height="440"></div>
  </div>`;
}
// 2026-12-03 (dono): download do Hidra bloqueado na loja para todo mundo (sem link, botão travado).
function hidraPane(){
  return `<div class="bh-st-pane" data-st-pane="hidra" hidden>
    <div class="bh-st-text">
      <span class="bh-st-kick">● Nos campeonatos</span>
      <h2 class="bh-st-title">Hidra <span>AC</span></h2>
      <p class="bh-st-sub">Jogue contra quem joga limpo.</p>
      <div class="bh-st-free"><span aria-hidden="true">🎟</span><span><b>Grátis</b><small>para quem joga os campeonatos · download fechado por enquanto</small></span></div>
      <div class="bh-st-actions"><span class="bh-st-buy is-off" aria-disabled="true">🔒 Download bloqueado</span><a class="bh-st-btn" href="/hidra">Como funciona</a></div>
    </div>
    <ul class="bh-st-checks">${HIDRA_PROMISES.map(check).join("")}</ul>
    <div class="bh-st-art is-hidra"><img src="${assetUrl("images/hidra-logo-roxa.webp")}" alt="Hidra AC" width="390" height="360"></div>
  </div>`;
}
const colors=`<span class="bh-st-label">Cor</span><div class="bh-st-colors"><span class="is-on"><i class="is-black"></i>Preto</span><span><i class="is-white"></i>Branco</span></div>`;
const soonTag='<span class="bh-st-soon">Em breve</span>';
function kitPane(){
  const photos=KITS.map(([slug,name],i)=>`<img src="${img(slug)}" alt="${h(name)}" width="768" height="1024" loading="lazy" data-st-kit="${i}" data-st-name="${h(name)}"${i?" hidden":""}>`).join("");
  return `<div class="bh-st-pane" data-st-pane="colecao" hidden>
    <div class="bh-st-text">
      <span class="bh-st-kick">● Coleção 2026</span>
      <h2 class="bh-st-title">Kit <span>Casaco</span></h2>
      <p class="bh-st-sub">O uniforme da Black Hole.</p>
      ${colors}
      <div class="bh-st-actions">${notify()}${soonTag}</div>
    </div>
    <ul class="bh-st-checks">${[["Casaco + calça","kit completo"],["Branco ou preto","escolha a cor"],["Feminino e masculino","modelos para os dois"],["Logo Black Hole","no peito do casaco"]].map(check).join("")}</ul>
    <div class="bh-st-photo" data-st-gallery>${photos}
      <button type="button" class="bh-st-arrow is-prev" data-st-kitstep="-1" aria-label="Kit anterior">‹</button>
      <button type="button" class="bh-st-arrow is-next" data-st-kitstep="1" aria-label="Próximo kit">›</button>
      <span class="bh-st-count" data-st-count>1 de ${KITS.length} · ${h(KITS[0][1])}</span>
    </div>
  </div>`;
}
function bagPane(){
  return `<div class="bh-st-pane" data-st-pane="mochila" hidden>
    <div class="bh-st-text">
      <span class="bh-st-kick">● Acessórios</span>
      <h2 class="bh-st-title is-small">Mochila <span>Black Hole</span></h2>
      <p class="bh-st-sub">Leve o setup para o campeonato.</p>
      ${colors}
      <div class="bh-st-actions">${notify()}${soonTag}</div>
    </div>
    <ul class="bh-st-checks">${[["Preta ou branca","escolha a cor"],["Logo Black Hole","estampa da equipe"],["Para o dia a dia","e para os eventos"]].map(check).join("")}</ul>
    <div class="bh-st-photo"><img src="${img("mochila-1")}" alt="Mochila Black Hole" width="768" height="1024" loading="lazy"></div>
  </div>`;
}
function switcher(show){
  const items=[...(show.hermes?[["hermes",assetUrl("images/hermes-logo.webp"),"Hermes Optimizer","Otimizador"]]:[]),
    ["hidra",assetUrl("images/hidra-logo-roxa.webp"),"Hidra AC","Nos campeonatos"],
    ["colecao",img("kit-casaco-fem-1"),"Coleção 2026","Roupas"],
    ["mochila",img("mochila-1"),"Mochila","Acessórios"]];
  return `<div class="bh-st-switch" role="tablist" aria-label="Destaques da loja">${items.map(([id,src,name,sub],i)=>`<button type="button" role="tab" data-st-show="${id}" aria-selected="${i===0}"><img src="${src}" alt="" width="44" height="44"><span><b>${h(name)}</b><small>${h(sub)}</small></span></button>`).join("")}</div>`;
}

function gridCard(p){
  const many=p.shots.length>1;
  const photos=p.shots.map((s,i)=>`<img src="${img(s)}" alt="${h(p.name)}${many?` — foto ${i+1} de ${p.shots.length}`:""}" width="768" height="1024" loading="lazy" decoding="async" data-shop-shot${i?" hidden":""}>`).join("");
  const nav=many?`<button type="button" class="bh-st-arrow is-prev" data-shop-step="-1" aria-label="Foto anterior de ${h(p.name)}">‹</button><button type="button" class="bh-st-arrow is-next" data-shop-step="1" aria-label="Próxima foto de ${h(p.name)}">›</button>`:"";
  return `<li class="bh-st-card" data-shop-cat="${p.cat}"><div class="bh-st-card-img"${many?" data-shop-gallery":""}>${photos}${nav}${soonTag}</div>
    <div class="bh-st-card-info"><span class="bh-st-label">${CAT_LABEL[p.cat]}</span><h3>${h(p.name)}</h3><p>${h(p.line)}</p>
      <div class="bh-st-card-foot">${dots}<span class="bh-st-notify">🔔 Em breve</span></div></div></li>`;
}
function programCard(slug,name,line,price,href,logo,w,hh){
  return `<li class="bh-st-card is-program" data-shop-cat="programas"><a class="bh-st-card-img" href="${href}" data-st-goto="${slug}"><img src="${assetUrl(logo)}" alt="" width="${w}" height="${hh}" loading="lazy"></a>
    <div class="bh-st-card-info"><span class="bh-st-label">Programa</span><h3>${h(name)}</h3><p>${h(line)}</p><b class="bh-st-price">${h(price)}</b></div></li>`;
}

/** Vitrine inteira. `products` vem de licensing.products({activeOnly:true}). */
function showcase(session,products,{hermesVisible=false,error=""}={}){
  const plans=HERMES_PLANS.map(slug=>products.find(p=>p.slug===slug)).filter(Boolean);
  const show={hermes:hermesVisible&&plans.length>0};
  const csrf=session?session.csrf:"";
  const payOn=Boolean(config.paymentsEnabled);
  const panes=(show.hermes?hermesPane(session,plans,{csrf,payOn,error}):"")+hidraPane().replace(show.hermes?"":" hidden","")+kitPane()+bagPane();
  const progs=[...(show.hermes?[programCard("hermes","Hermes Optimizer","Otimizador de PC",`a partir de ${money(plans[0].price_cents)}`,"#destaque","images/hermes-logo.webp",440,440)]:[]),
    programCard("hidra","Hidra AC","Anti-cheat dos campeonatos","Grátis nos campeonatos","#destaque","images/hidra-logo-roxa.webp",390,360)];
  const total=GRID.length+progs.length,count=cat=>cat==="programas"?progs.length:GRID.filter(p=>p.cat===cat).length;
  const tabs=[["tudo","Todos",total],["roupas","Roupas",count("roupas")],["acessorios","Acessórios",count("acessorios")],["programas","Programas",count("programas")]];
  return `<section class="bh-st" id="destaque" data-st>
    <div class="bh-st-sky" aria-hidden="true"></div>
    <div class="bh-st-hero">${panes}</div>
    ${switcher(show)}
  </section>
  <section class="bh-st-list" id="loja">
    <header class="bh-st-list-head"><div><h2>Todos os produtos</h2><p>${total} produtos · roupas, acessórios e programas</p></div>
      <div class="bh-st-tabs" role="group" aria-label="Filtrar produtos">${tabs.map(([v,l,n],i)=>`<button type="button" data-shop-filter="${v}" aria-pressed="${i===0}">${l} <span>${n}</span></button>`).join("")}</div></header>
    <ul class="bh-st-grid" data-shop-grid>${GRID.map(gridCard).join("")}${progs.join("")}</ul>
  </section>`;
}
module.exports={showcase,HERMES_PLANS};
