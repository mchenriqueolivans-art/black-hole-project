"use strict";
/*
 * HIDRA Security (dono, 16 Dez 2026): p\u00e1gina de venda pr\u00f3pria (/security), igual \u00e0 do Optimizer, em roxo,
 * e p\u00e1gina de afiliados separada (/security/afiliados). O produto \u00e9 o painel Hidra Controle: quem compra
 * usa o anti-cheat no pr\u00f3prio campeonato, de qualquer jogo. Planos: semanal e vital\u00edcio (promo\u00e7\u00e3o com o
 * valor cheio riscado, src/promo-natal.js). Comiss\u00e3o igual \u00e0 do Optimizer (src/afiliados-hh.js).
 */
const c=require("./index");
const {assetUrl}=require("../../src/static-assets");
const {html:h,money}=require("../../src/security");
const store=require("../../src/store");

const SLUGS=["hidra-controle-7-dias","hidra-controle-vitalicio"];
const plans=()=>SLUGS.map(s=>store.row("SELECT slug,name,price_cents FROM products WHERE slug=? AND active=1",s)).filter(Boolean);
const buy=s=>"/loja/checkout?plano="+encodeURIComponent(s);
const ic=d=>`<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;
const FEATS=[
  ["M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7ZM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z","Ao vivo","Telas, alertas e quem ficou sem sinal no seu campeonato."],
  ["M4 4h16v16H4zM9 9h6v6H9z","PC verificado","Arquivos e programas suspeitos aparecem na hora."],
  ["M12 2 4 5v6c0 5 3.4 9.3 8 11 4.6-1.7 8-6 8-11V5Z","Banir do campeonato","Com motivo, s\u00f3 no seu campeonato."],
  ["M7 11V7a5 5 0 0 1 10 0v4M5 11h14v10H5z","C\u00f3digos por jogador","Gere na hora um c\u00f3digo para cada jogador e veja quem entrou."]
];
function planCard(p,ps=[]){
  const vida=p.slug==="hidra-controle-vitalicio";
  const cheio=require("../../src/promo-natal").riscado(p);
  // Destaque honesto (dono, 16 Dez 2026, "capricha"): sem "mais comprado" inventado; s\u00f3 a conta real de quando o vital\u00edcio se paga.
  const sem=ps.find(x=>x.slug==="hidra-controle-7-dias");
  const pagaEm=vida&&sem&&sem.price_cents>0?Math.ceil(p.price_cents/sem.price_cents):0;
  return `<article class="bh-sec-plan${vida?" is-vida":""}">
    ${vida?'<span class="bh-sec-ribbon">\u2605 RECOMENDADO</span>':""}
    <span class="bh-sec-tag">${vida?(cheio?"Vital\u00edcio \u00b7 Promo\u00e7\u00e3o":"Vital\u00edcio"):"Semanal"}</span>
    <p class="bh-sec-price">${cheio?`<s>${h(money(cheio))}</s>`:""}<b>${h(money(p.price_cents))}</b><small>${vida?"pague uma vez, use para sempre":"a cada 7 dias"}</small></p>
    ${cheio?`<p class="bh-sec-until">Promo\u00e7\u00e3o at\u00e9 ${h(require("../../src/promo-natal").fimCurto())}</p>`:""}
    ${pagaEm?`<p class="bh-sec-payback">Se paga em ${pagaEm} semanas. Depois disso, \u00e9 de gra\u00e7a para sempre.</p>`:""}
    <a class="bh-sec-buy" href="${h(buy(p.slug))}">Comprar ${vida?"vital\u00edcio":"semanal"}</a>
  </article>`;
}
// Faixa roxa correndo abaixo do topo, igual \u00e0 verde do HIDRA Optimizer (dono, 16 Dez 2026).
const TICKER=["Jogo limpo vende campeonato","Trapaceiro n\u00e3o passa","Seu campeonato protegido de verdade","Anti-cheat para qualquer jogo"];
const tickRow=hidden=>`<div class="bh-sec-ticker-row"${hidden?' aria-hidden="true"':""}>${TICKER.map(t=>`<span>${h(t)}</span><i aria-hidden="true">\u25c6</i>`).join("")}</div>`;
const ticker=()=>`<div class="bh-sec-ticker" role="marquee" aria-label="Destaques do HIDRA Security"><div class="bh-sec-ticker-track">${tickRow(false)}${tickRow(true)}</div></div>`;
// Topo com a marca do produto, como no Optimizer.
const BRAND=()=>({name:"HIDRA SECURITY",href:"/security",logo:require("../../src/static-assets").assetUrl("images/hidra-ac-dragao.webp")});
function landingPage({bare=false,aviso=""}={}){
  const ps=plans();
  const logo=assetUrl("images/hidra-ac-dragao.webp");
  const body=`${bare?"":ticker()}<main class="bh-sec${bare?" is-bare":""}">
  ${aviso?`<p class="bh-sec-aviso" role="status">${h(aviso)}</p>`:""}
  <section class="bh-sec-hero">
    <div class="bh-sec-copy">
      <span class="bh-sec-kicker">Anti-cheat para o seu campeonato</span>
      <h1>Proteja o seu <em>campeonato</em></h1>
      <p class="bh-sec-lead"><b>Um trapaceiro estraga o campeonato inteiro.</b> Os times param de confiar, os jogadores somem e o seu nome vai junto. Com o <b>HIDRA Security</b> voc\u00ea usa o mesmo anti-cheat das copas da BLACK HOLE no <b>seu</b> campeonato, de qualquer jogo.</p>
      <div class="bh-sec-cta"><a class="bh-sec-buy is-main" href="#planos">Proteger meu campeonato</a><a class="bh-sec-aff" href="/security/afiliados">Seja afiliado</a></div>
      <ul class="bh-sec-proof" role="list"><li>Qualquer jogo</li><li>Painel no launcher</li><li>Pix, saldo ou cart\u00e3o</li></ul>
    </div>
    <div class="bh-sec-art"><img src="${h(logo)}" alt="Drag\u00e3o do HIDRA Security" width="360" height="360"></div>
  </section>
  <section class="bh-sec-feats" aria-label="O que vem">${FEATS.map(([d,t,x])=>`<div class="bh-sec-feat">${ic(d)}<span><b>${h(t)}</b><small>${h(x)}</small></span></div>`).join("")}</section>
  <section class="bh-sec-why"><h2>Jogo limpo vende campeonato</h2><div class="bh-sec-why-grid">
    <div><b>Mais inscri\u00e7\u00f5es</b><span>Time bom quer jogar onde n\u00e3o tem trapa\u00e7a. Mostre que o seu campeonato \u00e9 protegido.</span></div>
    <div><b>Voc\u00ea no controle</b><span>Veja ao vivo quem est\u00e1 conectado, quem ficou sem sinal e o que o HIDRA encontrou no PC de cada um.</span></div>
    <div><b>Decis\u00e3o r\u00e1pida</b><span>Achou trapa\u00e7a? Bana do seu campeonato na hora, com o motivo registrado.</span></div>
  </div></section>
  <section class="bh-sec-how"><h2>Pronto em 3 passos</h2><ol>
    <li><b>Escolha o plano</b><span>Semanal para testar ou vital\u00edcio para nunca mais pagar.</span></li>
    <li><b>Abra a aba Hidra Controle</b><span>No launcher BLACK HOLE, entre com o seu Discord.</span></li>
    <li><b>Proteja o campeonato</b><span>Escreva o nome, gere o c\u00f3digo de cada jogador e acompanhe tudo ao vivo.</span></li>
  </ol></section>
  <section class="bh-sec-plans" id="planos"><h2>Escolha como proteger</h2><div class="bh-sec-grid">${ps.map(p=>planCard(p,ps)).join("")||"<p>Planos em breve.</p>"}</div></section>
  <section class="bh-sec-final"><h2>Seu campeonato merece jogo limpo.</h2><a class="bh-sec-buy is-main" href="#planos">Proteger meu campeonato agora</a></section>
  <p class="bh-sec-note"><a href="/hidra/termos">Termos de Uso e Pol\u00edtica de Privacidade do HIDRA Security</a></p>
</main>`;
  return c.page({title:"HIDRA Security",bare,brand:BRAND(),motion:bare?false:undefined,description:"Anti-cheat da BLACK HOLE para o seu campeonato: ao vivo, PC verificado, c\u00f3digos por jogador e banimento no campeonato.",body,styles:["security.css"]});
}
function affiliatesPage(session){
  const hh=require("../../src/afiliados-hh");
  const rows=plans().map(p=>{const off=Math.floor(p.price_cents*(hh.DISCOUNT_PCT[p.slug]||0)/100),paid=p.price_cents-off,rate=hh.RATE_PCT[p.slug]||0;
    return {name:p.slug==="hidra-controle-vitalicio"?"Vital\u00edcio":"Semanal",paid,rate,ganho:Math.floor(paid*rate/100),off:hh.DISCOUNT_PCT[p.slug]||0};});
  const base=String(require("../../src/config").config.publicBaseUrl||"").replace(/\/+$/,"");
  let mine="";
  if(session){
    if(hh.termsAccepted(session.userId)){
      const code=hh.codeOf(session.userId),link=`${base}/hh/${code}?ir=security`;
      mine=`<div class="bh-sec-mylink"><span>Seu link do HIDRA Security</span><input readonly value="${h(link)}" aria-label="Seu link"><small>O mesmo c\u00f3digo do Optimizer: <b>${h(code)}</b>. Um cadastro s\u00f3 e a comiss\u00e3o vale para os dois: quem compra o Optimizer ou o Security com ele ganha desconto e voc\u00ea ganha a comiss\u00e3o.</small><span class="bh-sec-mylink-acts"><a class="bh-sec-buy" href="/otimizador/afiliados/bio">Crie sua bio</a><a class="bh-sec-ghost" href="/afiliados#hh">Ver minhas comiss\u00f5es</a></span></div>`;
    }else mine=`<a class="bh-sec-buy is-main" href="#termos">Ler os termos e virar afiliado</a>`;
  }else mine=`<a class="bh-sec-buy is-main" href="/entrar?next=${encodeURIComponent("/security/afiliados")}">Entrar com Discord para pegar meu link</a> <a class="bh-sec-ghost" href="#termos">Ler os termos</a>`;
  // Termos antes do link (dono, 16 Dez 2026, "termos para nos proteger"): o aceite grava data, conta e auditoria (afiliados-hh.acceptTerms).
  const acceptedAt=session?hh.termsAcceptedAt(session.userId):"";
  const accepted=Boolean(acceptedAt);
  const quando=accepted?require("../../src/security").fmtDayTime(acceptedAt.replace(" ","T")+(/Z|[+-]\d\d:?\d\d$/.test(acceptedAt)?"":"Z")):"";
  const TERMS=require("./referrals").HIDRA_TERMS;
  const termos=`<section class="bh-sec-terms" id="termos"><h2>Termos do afiliado</h2>
    <p class="bh-sec-note">Estes termos valem para o HIDRA Optimizer e para o HIDRA Security. Onde diz \u201cHIDRA\u201d, vale para os dois.</p>
    <div class="bh-sec-terms-box" tabindex="0" aria-label="Termos do afiliado">${TERMS.map(([t,x],i)=>`<p><b>${i+1}. ${h(t)}</b> ${h(x.replace("PAYOUT",require("../../src/referrals").PAYOUT_DAYS))}</p>`).join("")}</div>
    ${accepted?`<p class="bh-sec-ok">\u2713 Esta conta aceitou estes termos${quando?" em "+h(quando):""}. O aceite vale para o HIDRA Optimizer e o HIDRA Security e fica registrado.</p>`
      :session?`<form method="post" action="/afiliados/hermes/aceitar" class="bh-sec-accept"><input type="hidden" name="csrf" value="${h(session.csrf)}"><input type="hidden" name="volta" value="security">
        <label><input type="checkbox" name="aceito" value="sim" required> Tenho 18 anos ou mais (ou autoriza\u00e7\u00e3o do respons\u00e1vel) e concordo com os termos</label>
        <button type="submit" class="bh-sec-buy">Aceitar e virar afiliado</button></form>`
      :`<p class="bh-sec-note">Entre com o Discord para aceitar os termos e pegar o seu link.</p>`}
  </section>`;
  const body=`${ticker()}<main class="bh-sec">
  ${session?'<a class="bh-sec-back" href="/afiliados"><span aria-hidden="true">\u2039</span>Voltar para Afiliados</a>':""}
  <section class="bh-sec-hero is-aff"><div class="bh-sec-copy">
    <span class="bh-sec-kicker">Afiliados \u00b7 HIDRA Security</span>
    <h1>Ganhe com o <em>HIDRA Security</em></h1>
    <p class="bh-sec-lead">Indique o anti-cheat para organiza\u00e7\u00f5es e donos de campeonato. Cada venda com o seu link vira comiss\u00e3o na sua carteira, liberada em 7 dias.</p>
    ${mine}
  </div><div class="bh-sec-art"><img src="${h(assetUrl("images/hidra-ac-dragao.webp"))}" alt="" width="300" height="300"></div></section>
  <section class="bh-sec-plans"><h2>Quanto voc\u00ea ganha</h2><table class="bh-sec-table"><thead><tr><th>Plano</th><th>Cliente paga</th><th>Desconto do cliente</th><th>Sua comiss\u00e3o</th></tr></thead><tbody>
    ${rows.map(r=>`<tr><td>${h(r.name)}</td><td>${h(money(r.paid))}</td><td>${r.off}%</td><td><b>${h(money(r.ganho))}</b> (${r.rate}%)</td></tr>`).join("")}
  </tbody></table><p class="bh-sec-note">Comiss\u00e3o igual \u00e0 do HIDRA Optimizer. Compra reembolsada ou cancelada n\u00e3o gera comiss\u00e3o.</p></section>
  ${require("./aff-perks").perksHtml({rate:"at\u00e9 20%"})}
  ${termos}
</main>`;
  return c.page({title:"Afiliados do HIDRA Security",brand:BRAND(),description:"Seja afiliado do HIDRA Security e ganhe comiss\u00e3o em cada venda feita com o seu link.",body,styles:["security.css","aff-perks.css"]});
}
module.exports={landingPage,affiliatesPage};
