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

/**
 * Tela de entrada dos afiliados do HIDRA (dono, 13 Dez 2026): drag\u00e3o animado, gatilhos e o bot\u00e3o
 * "Aceitar e virar afiliado". N\u00fameros reais da tabela de planos (regra: n\u00fameros honestos).
 * cta = HTML do bot\u00e3o principal (abre os termos, ou leva ao login para o visitante).
 */
function hidraHero(cta){
  const HH=require("../../src/afiliados-hh");
  const {assetUrl}=require("../../src/static-assets");
  const plans=HH.planTable();
  const p30=plans.find(p=>p.slug==="hermes-30-dias")||plans[0];
  const rate=p30?p30.rate:20;
  const ex=p30?money(p30.commission*100):"";
  const min=money(referrals.MIN_WITHDRAWAL_CENTS);
  const ic=p=>`<i aria-hidden="true"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" focusable="false">${p}</svg></i>`;
  const perk=(icon,t,s)=>`<li>${ic(icon)}<span><b>${t}</b><small>${s}</small></span></li>`;
  return `<section class="bh-aff-hero" aria-labelledby="aff-hero-t">
    <div class="bh-aff-hero-txt">
      <span class="bh-aff-hero-tag">Programa de afiliados \u00b7 HIDRA Optimizer</span>
      <h1 id="aff-hero-t">Seja afiliado e ganhe <em>${rate}% de comiss\u00e3o</em> s\u00f3 deixando o seu link na bio.</h1>
      <p class="bh-aff-hero-lead">Sem pagar nada, sem estoque e sem vender cara a cara. O link trabalha 24 horas por dia: vendeu de madrugada, a comiss\u00e3o \u00e9 sua.</p>
      <p class="bh-aff-hero-quote">O dinheiro e a oportunidade chegam quando voc\u00ea mais precisa. Aqui eles come\u00e7am com um link.</p>
      <div class="bh-aff-hero-cta">${cta}<span class="bh-aff-hero-fast">Leva 1 minuto. Comece hoje.</span></div>
      ${p30?`<p class="bh-aff-hero-ex">Exemplo: <b>100 pessoas</b> compram o plano de 30 dias com o seu c\u00f3digo = <b>${h(ex)}</b> no seu saldo. <small>Exemplo de c\u00e1lculo, n\u00e3o \u00e9 promessa de ganho.</small></p>`:""}
    </div>
    <div class="bh-aff-hero-art" aria-hidden="true">
      <span class="bh-aff-hero-ring"></span><span class="bh-aff-hero-ring is-2"></span>
      <img src="${assetUrl("images/hermes-logo.webp")}" alt="" width="360" height="360" decoding="async" fetchpriority="high">
      <span class="bh-aff-hero-coin is-1">R$</span><span class="bh-aff-hero-coin is-2">%</span><span class="bh-aff-hero-coin is-3">Pix</span>
    </div>
    <ul class="bh-aff-hero-perks" role="list">
      ${perk('<path d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>',"R$ 0 para come\u00e7ar","Voc\u00ea n\u00e3o compra nada para ser afiliado.")}
      ${perk('<path d="M19 5 5 19"/><circle cx="6.5" cy="6.5" r="2.5"/><circle cx="17.5" cy="17.5" r="2.5"/>',rate+"% de cada venda","Sobre o valor pago, em todos os planos.")}
      ${perk('<path d="M12 3l9 9-9 9-9-9z"/>',"Saque no Pix","Cai no seu saldo e voc\u00ea saca a partir de "+h(min)+".")}
      ${perk('<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',"O link vende dormindo","Vendeu \u00e0s 3 da manh\u00e3? A comiss\u00e3o \u00e9 sua.")}
      ${perk('<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',"C\u00f3digo com o seu nome","O c\u00f3digo \u00e9 o seu @. S\u00f3 voc\u00ea tem.")}
      ${perk('<path d="M20 12v8H4v-8M2 7h20v5H2zM12 22V7M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7zM12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z"/>',"Quem compra ganha desconto","Indicar fica f\u00e1cil: todo mundo sai ganhando. E voc\u00ea ganha +"+HH.BONUS_DAYS+" dias de HIDRA.")}
    </ul>
    <div class="bh-aff-hero-who">
      <div><b>Come\u00e7ando do zero?</b><span>Renda extra sem gastar nada. Mande o link no grupo da fam\u00edlia, no grupo do jogo, no status.</span></div>
      <div><b>J\u00e1 tem p\u00fablico?</b><span>Live, canal, perfil grande: transforme seguidor em comiss\u00e3o com o QR na tela da live.</span></div>
      <div><b>Gamer de qualquer lugar</b><span>Todo PC que trava no jogo \u00e9 uma venda esperando o seu link.</span></div>
    </div>
    <ol class="bh-aff-hero-steps">
      <li><b>1</b><span>Aceite os termos</span></li>
      <li><b>2</b><span>Coloque o link na bio</span></li>
      <li><b>3</b><span>Receba ${rate}% no Pix</span></li>
    </ol>
  </section>`;
}

/** Termos completos do afiliado do HIDRA (dono, 13 Dez 2026): p\u00e1gina aberta, link no aceite. */
const HIDRA_TERMS=[["Quem pode participar","Pessoa com 18 anos ou mais, com conta na BLACK HOLE (login pelo Discord) e CPF pr\u00f3prio para receber. Menor de 18 s\u00f3 com autoriza\u00e7\u00e3o do respons\u00e1vel legal, que responde pela conta. Uma pessoa, uma conta de afiliado."],["O que voc\u00ea \u00e9 (e o que n\u00e3o \u00e9)","Voc\u00ea divulga por conta pr\u00f3pria, como parceiro independente. N\u00e3o existe v\u00ednculo de emprego, sociedade, representa\u00e7\u00e3o comercial nem exclusividade. Voc\u00ea n\u00e3o fala em nome da BLACK HOLE e n\u00e3o pode assumir compromissos por ela."],["Como a comiss\u00e3o funciona","Voc\u00ea ganha o percentual mostrado na p\u00e1gina de afiliados sobre o valor efetivamente pago (j\u00e1 com o desconto do c\u00f3digo), s\u00f3 em compras feitas com o seu c\u00f3digo ou link. O percentual pode ser diferente por plano. Sem c\u00f3digo na compra, n\u00e3o h\u00e1 comiss\u00e3o, mesmo que a pessoa diga que veio por voc\u00ea."],["Prazo para liberar","Toda comiss\u00e3o fica \u201ca liberar\u201d por 7 dias (prazo de arrependimento da compra). Compra reembolsada, cancelada ou contestada nesse prazo n\u00e3o gera comiss\u00e3o. Se o pagamento for estornado depois (chargeback, Pix devolvido), a comiss\u00e3o j\u00e1 liberada \u00e9 descontada do seu saldo, que pode ficar negativo at\u00e9 ser compensado."],["Saque","O saque \u00e9 por Pix, s\u00f3 para o CPF ligado \u00e0 conta, a partir do valor m\u00ednimo mostrado na p\u00e1gina, em at\u00e9 PAYOUT. Impostos sobre o que voc\u00ea recebe s\u00e3o responsabilidade sua. Podemos pedir confirma\u00e7\u00e3o de identidade antes de pagar."],["\u00c9 proibido (cancela a comiss\u00e3o)","Comprar com o pr\u00f3prio c\u00f3digo ou para voc\u00ea mesmo; criar contas falsas ou usar contas de terceiros; combinar compra e devolu\u00e7\u00e3o; oferecer dinheiro de volta, sorteio ou parte da comiss\u00e3o para algu\u00e9m comprar; qualquer forma de enganar o sistema."],["Divulga\u00e7\u00e3o proibida","Spam (mensagem em massa, marca\u00e7\u00e3o em massa, grupos que n\u00e3o permitem); prometer o que o HIDRA n\u00e3o faz (ex.: \u201cdobra o FPS\u201d, \u201cnunca mais trava\u201d); falar que \u00e9 da equipe; divulgar junto com cheat, hack, pirataria ou conte\u00fado ilegal, adulto ou de \u00f3dio; an\u00fancio pago usando os nomes HIDRA ou BLACK HOLE (Google, Meta, etc.) sem autoriza\u00e7\u00e3o por escrito; criar site, perfil ou loja que pare\u00e7a oficial."],["Uso da marca","Voc\u00ea pode usar o nome HIDRA Optimizer, as imagens da p\u00e1gina oficial e o seu link para divulgar. N\u00e3o pode alterar a logo, registrar dom\u00ednio, perfil ou marca com esses nomes, nem dizer que \u00e9 parceiro oficial al\u00e9m de afiliado."],["Sem promessa de ganho","Os exemplos de ganho s\u00e3o c\u00e1lculos, n\u00e3o promessa. Quanto voc\u00ea ganha depende s\u00f3 das vendas feitas com o seu c\u00f3digo. Pode ser zero."],["Fraude e suspeita","Se houver suspeita de fraude, as comiss\u00f5es envolvidas ficam retidas at\u00e9 a an\u00e1lise. Fraude confirmada: perda das comiss\u00f5es ligadas a ela, sa\u00edda do programa e bloqueio da conta. Podemos cobrar valores pagos indevidamente."],["Mudan\u00e7as nas regras","Podemos mudar percentuais, descontos, b\u00f4nus e estas regras, avisando na p\u00e1gina de afiliados. Vendas j\u00e1 feitas seguem a regra da \u00e9poca. Continuar divulgando depois do aviso vale como aceite das regras novas."],["Sair ou encerrar","Voc\u00ea pode sair quando quiser. Podemos encerrar a sua participa\u00e7\u00e3o se estas regras forem quebradas, ou encerrar o programa para todos, avisando na p\u00e1gina. O saldo j\u00e1 liberado e leg\u00edtimo continua dispon\u00edvel para saque."],["Seus dados","O seu c\u00f3digo (o seu @) fica p\u00fablico no link. Usamos os seus dados de conta e CPF s\u00f3 para pagar, prevenir fraude e cumprir a lei (LGPD). N\u00e3o mostramos o nome de quem comprou al\u00e9m do apelido da conta."],["Responsabilidade","Voc\u00ea responde pelo que publica e pelos danos que a sua divulga\u00e7\u00e3o causar a terceiros ou \u00e0 BLACK HOLE. A BLACK HOLE n\u00e3o responde por perdas indiretas, lucro que voc\u00ea esperava ter, nem por falhas de plataformas de terceiros (Discord, Pix, redes sociais)."],["Aceite eletr\u00f4nico","Marcar a caixa e clicar em \u201cAceitar e virar afiliado\u201d vale como assinatura. Guardamos a data e a conta que aceitou. Se n\u00e3o concordar com algum ponto, n\u00e3o aceite."],["Conta e seguran\u00e7a","A conta \u00e9 pessoal e intransfer\u00edvel. Voc\u00ea cuida do acesso ao seu Discord. Movimenta\u00e7\u00e3o feita pela sua conta \u00e9 considerada feita por voc\u00ea."],["Dados verdadeiros","CPF, nome e informa\u00e7\u00f5es da conta precisam ser verdadeiros e seus. Dado falso ou de outra pessoa cancela as comiss\u00f5es e encerra a participa\u00e7\u00e3o."],["C\u00f3digo e link","O c\u00f3digo \u00e9 o seu @ e n\u00e3o muda. Venda s\u00f3 conta se o c\u00f3digo estiver na compra. N\u00e3o h\u00e1 comiss\u00e3o retroativa nem divis\u00e3o de venda entre afiliados: vale o c\u00f3digo usado no pagamento."],["Registro oficial","O que vale para vendas, comiss\u00f5es e saldo \u00e9 o registro do sistema da BLACK HOLE. Prints, planilhas ou mensagens n\u00e3o substituem esse registro."],["Erros do sistema","Se um erro t\u00e9cnico gerar comiss\u00e3o, saldo ou b\u00f4nus que n\u00e3o deveria existir, o valor pode ser corrigido ou descontado. Aproveitar de prop\u00f3sito um erro conta como fraude."],["Pre\u00e7os e produto","Pre\u00e7os, planos, descontos e recursos do HIDRA podem mudar a qualquer momento. A comiss\u00e3o sempre \u00e9 calculada sobre o valor pago naquela compra."],["Promo\u00e7\u00f5es e cupons","Em promo\u00e7\u00f5es, cupons ou pre\u00e7os especiais, a comiss\u00e3o pode ser menor ou n\u00e3o existir. Isso \u00e9 avisado na promo\u00e7\u00e3o. Cupom n\u00e3o soma com o c\u00f3digo de afiliado, salvo aviso."],["Propaganda honesta","Quando divulgar, deixe claro que voc\u00ea ganha comiss\u00e3o (ex.: \u201clink de afiliado\u201d ou \u201c#publi\u201d), como pede o CONAR e o C\u00f3digo de Defesa do Consumidor."],["Plataformas de terceiros","Voc\u00ea segue as regras de cada rede onde divulga (Discord, YouTube, TikTok, Instagram, WhatsApp...). Banimento ou bloqueio l\u00e1 \u00e9 responsabilidade sua."],["Mensagem a quem n\u00e3o pediu","Proibido mandar mensagem em massa, comprar listas de contatos, usar bots de divulga\u00e7\u00e3o ou divulgar em servidores e grupos que n\u00e3o permitem propaganda."],["P\u00fablico menor de idade","N\u00e3o direcione a divulga\u00e7\u00e3o para crian\u00e7as nem incentive menores a comprar sem o respons\u00e1vel."],["Atendimento ao cliente","Suporte, reembolso e d\u00favidas t\u00e9cnicas de quem comprou s\u00e3o feitos pela BLACK HOLE, no ticket do Discord. N\u00e3o prometa reembolso, desconto extra ou condi\u00e7\u00e3o que n\u00e3o existe."],["Concorr\u00eancia e imagem","N\u00e3o fale mal de concorrentes em nome do HIDRA nem use a marca de forma que prejudique a imagem da BLACK HOLE. Pol\u00eamica, ataque ou golpe envolvendo a marca encerra a participa\u00e7\u00e3o."],["Sigilo","Informa\u00e7\u00f5es internas que voc\u00ea receber (n\u00fameros, planos futuros, materiais n\u00e3o p\u00fablicos) n\u00e3o podem ser divulgadas sem autoriza\u00e7\u00e3o."],["Saldo parado e conta encerrada","Saldo liberado n\u00e3o some por ficar parado. Se a conta for encerrada por quebra das regras, o saldo ligado \u00e0 irregularidade \u00e9 perdido; o restante leg\u00edtimo pode ser sacado."],["Limites de saque","Podemos limitar valor, quantidade ou frequ\u00eancia de saques para prevenir fraude, e pedir documento antes de pagar valores altos."],["Compensa\u00e7\u00e3o de d\u00edvida","Se o seu saldo ficar negativo (estorno, erro ou fraude), comiss\u00f5es futuras s\u00e3o usadas primeiro para cobrir a diferen\u00e7a. Podemos cobrar o que n\u00e3o for coberto."],["Indeniza\u00e7\u00e3o","Se a BLACK HOLE for acionada (reclama\u00e7\u00e3o, processo, multa, den\u00fancia) por algo que voc\u00ea publicou ou fez como afiliado, voc\u00ea arca com os custos e preju\u00edzos causados."],["Fiscaliza\u00e7\u00e3o","Podemos olhar as divulga\u00e7\u00f5es p\u00fablicas feitas com o seu c\u00f3digo e pedir que voc\u00ea altere ou apague o que quebrar estas regras. N\u00e3o atender o pedido encerra a participa\u00e7\u00e3o."],["Comunica\u00e7\u00e3o","Avisos sobre o programa chegam pela p\u00e1gina de afiliados, pelo site ou pelo Discord da BLACK HOLE. \u00c9 sua responsabilidade acompanhar."],["Toler\u00e2ncia n\u00e3o \u00e9 ren\u00fancia","Se deixarmos de cobrar uma regra uma vez, isso n\u00e3o muda a regra nem impede cobrar depois."],["Partes independentes","Se uma regra destes termos for considerada inv\u00e1lida, as outras continuam valendo."],["Pre\u00e7o de entrada","Participar \u00e9 gr\u00e1tis. Ningu\u00e9m da BLACK HOLE cobra taxa para voc\u00ea virar afiliado. Se algu\u00e9m pedir dinheiro em nome do programa, \u00e9 golpe: avise no ticket."],["Lei aplic\u00e1vel","Estes termos seguem a lei brasileira. D\u00favidas: abra um ticket no Discord da BLACK HOLE."]];
function hidraAffTerms(){
  const items=HIDRA_TERMS.map(([t,x],i)=>`<li><h2>${i+1}. ${h(t)}</h2><p>${h(x.replace("PAYOUT",referrals.PAYOUT_DAYS))}</p></li>`).join("");
  const body=`<div class="bh-aff is-hidra"><div class="bh-aff-glow" aria-hidden="true"></div><div class="bh-wrap bh-aff-tos">
    <header class="bh-aff-head"><span class="bh-aff-eyebrow">HIDRA Optimizer</span><h1>Termos do afiliado</h1><p>Vers\u00e3o de 13 Dez 2026. Ao aceitar na p\u00e1gina de afiliados, voc\u00ea concorda com tudo abaixo.</p></header>
    <ol class="bh-aff-tos-list">${items}</ol>
    <p class="bh-aff-solo-more"><a href="/otimizador/afiliados">Voltar para Afiliados do HIDRA</a></p></div></div>`;
  return c.page({title:"Termos do afiliado do HIDRA",description:"Regras do programa de afiliados do HIDRA Optimizer.",body,styles:["referrals.css","aff-perks.css"],
    brand:{name:"HIDRA OPTIMIZER",href:"/otimizador",logo:require("../../src/static-assets").assetUrl("images/hermes-logo.webp")}});
}

/** Visitante sem conta: a mesma tela de entrada; o bot\u00e3o leva ao login e volta para c\u00e1. */
function hidraAffVisitor(){
  const body=`<div class="bh-aff is-hidra"><div class="bh-aff-glow" aria-hidden="true"></div><div class="bh-wrap">
    ${hidraHero('<a class="bh-aff-hero-btn" href="/entrar?next=%2Fotimizador%2Fafiliados%3Ftermos%3D1">Aceitar e virar afiliado</a>')}
    ${require("./aff-perks").perksHtml({rate:"at\u00e9 20%",tone:"verde"})}
    <p class="bh-aff-solo-more">Para virar afiliado voc\u00ea entra com o Discord. \u00c9 de gra\u00e7a.</p></div></div>`;
  return c.page({title:"Afiliados do HIDRA",description:"Seja afiliado do HIDRA Optimizer e ganhe 20% de comiss\u00e3o em cada venda feita com o seu link.",body,styles:["referrals.css","aff-perks.css"],
    brand:{name:"HIDRA OPTIMIZER",href:"/otimizador",logo:require("../../src/static-assets").assetUrl("images/hermes-logo.webp")}});
}

// only:"hh" (dono, 13 Dez 2026): aba separada /otimizador/afiliados s\u00f3 com o HIDRA Optimizer, topo do HIDRA.
function referralsPage(session,{flash="",error="",only="",openTerms=false}={}){
  // only:"sec" (dono, 16 Dez 2026): a mesma tela do HIDRA Optimizer para o HIDRA Security, em roxo, com o link ?ir=security.
  const sec=only==="sec",solo=only==="hh"||sec;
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

  const hhLink=`${base}/hh/${hh.code}${sec?"?ir=security":""}`;
  const hhText=sec?`Anti-cheat para o seu campeonato: HIDRA Security. Com o meu código ${hh.code} você ganha desconto: ${hhLink}`:`Uso o HIDRA Optimizer no meu PC. Com o meu código ${hh.code} você ganha desconto: ${hhLink}`;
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
    sec:'<path d="M12 3 4 6v6c0 4.5 3.4 8.3 8 9 4.6-.7 8-4.5 8-9V6z"/><path d="m9 12 2 2 4-4"/>',
    convite:'<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6M22 11h-6"/>',
    overlays:'<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/><path d="m10 8 4 2-4 2z"/>',
    movimentacoes:'<path d="M3 12h4l3-8 4 16 3-8h4"/>'};
  // Aba HIDRA (dono, 14 Dez 2026): abre a página do HIDRA em /otimizador/afiliados em vez do painel simples.
  // Dono, 16 Dez 2026: "HIDRA Otimizador" para diferenciar do HIDRA Security (link para a p\u00e1gina roxa).
  const TABS=[["painel","Painel"],["hh","HIDRA Otimizador"],["sec","HIDRA Security"],["convite","Convite"],["movimentacoes","Movimentações"],["overlays","Overlays"]];
  const dock=`<nav class="bh-aff-dock" aria-label="Seções de afiliados">${TABS.map(([id,label],i)=>`<a href="#${id}" class="bh-aff-tab${i===0?" is-on":""}${id==="sec"?" is-sec":""}" data-aff-tab="${id}"${i===0?' aria-current="true"':""}><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${dockIcon[id]}</svg><span>${h(label)}</span></a>`).join("")}</nav>`;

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
  // Aceite (dono, 13 Dez 2026): o que atrai primeiro, o essencial curto e o resto em /otimizador/afiliados/termos.
  const qTermos=`<p class="bh-aff-tos-win"><b>${rate}% de cada venda</b> \u00b7 saque no Pix \u00b7 sem pagar nada para entrar</p><ul class="bh-aff-terms"><li>Comiss\u00e3o s\u00f3 em compra feita com o seu c\u00f3digo; fica a liberar por 7 dias e sai se a compra for reembolsada ou estornada.</li><li>Proibido: comprar com o pr\u00f3prio c\u00f3digo, contas falsas, spam, prometer o que o HIDRA n\u00e3o faz e an\u00fancio pago com o nome HIDRA ou BLACK HOLE.</li><li>Fraude = perde a comiss\u00e3o e a conta. Exemplos de ganho n\u00e3o s\u00e3o promessa.</li><li>Saque por Pix no CPF da conta, a partir de ${h(money(referrals.MIN_WITHDRAWAL_CENTS))}. Regras podem mudar com aviso.</li></ul><p class="bh-aff-tos-link"><a href="/otimizador/afiliados/termos" target="_blank" rel="noopener">Ler os termos completos</a></p>`;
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
      <label class="bh-aff-check"><input type="checkbox" name="aceito" value="sim" required> Tenho 18 anos ou mais (ou autoriza\u00e7\u00e3o do respons\u00e1vel) e concordo com os termos</label>
      <div class="bh-aff-form-actions"><button type="button" class="bh-aff-ghost" data-bh-close>Agora não</button><button type="submit" class="bh-aff-cta">Aceitar e virar afiliado</button></div></form>`);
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
  // Painel do afiliado HIDRA na aba pr\u00f3pria (dono, 13 Dez 2026): cart\u00e3o "HIDRA BANK" com o c\u00f3digo,
  // painel de ganhos (gr\u00e1fico dos \u00faltimos 30 dias) e o atalho para "Crie sua bio".
  const hxIc=p=>`<i class="bh-hxa-ic" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" focusable="false">${p}</svg></i>`;
  const hxGoal=referrals.MIN_WITHDRAWAL_CENTS,hxHave=withdrawable;
  const hxPct=Math.min(100,Math.round(hxHave*100/Math.max(1,hxGoal)));
  const hxOk=hh.rows.filter(x=>x.product!=="hidra"&&x.status!=="cancelada"&&x.status!=="estornada");
  const hxDays=Array.from({length:30},(_,i)=>new Date(Date.now()-(29-i)*864e5).toISOString().slice(0,10));
  const hxByDay=Object.fromEntries(hxDays.map(d=>[d,0]));
  for(const x of hxOk){const k=String(x.created_at||"").slice(0,10);if(k in hxByDay)hxByDay[k]+=Number(x.amount_cents)||0;}
  const hxMax=Math.max(1,...Object.values(hxByDay));
  const hxMonth=new Date().toISOString().slice(0,7);
  const hxMonthSum=hxOk.filter(x=>String(x.created_at||"").slice(0,7)===hxMonth).reduce((n,x)=>n+(Number(x.amount_cents)||0),0);
  const hx30=Object.values(hxByDay).reduce((n,v)=>n+v,0);
  const hxChart=`<svg class="bh-hxa-chart" viewBox="0 0 300 90" preserveAspectRatio="none" role="img" aria-label="Ganhos por dia nos \u00faltimos 30 dias"><defs><linearGradient id="hxa-g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#34d399"/><stop offset="1" stop-color="#047857"/></linearGradient></defs>${hxDays.map((d,i)=>{const v=hxByDay[d];const hgt=v?Math.max(4,Math.round(v/hxMax*84)):2;return `<rect x="${i*10+1.5}" y="${88-hgt}" width="7" height="${hgt}" rx="2" fill="${v?"url(#hxa-g)":"rgba(255,255,255,.08)"}"><title>${h(day(d))}: ${h(money(v))}</title></rect>`;}).join("")}</svg>`;
  const holder=String(account.display_name||account.username||"Afiliado").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toUpperCase().slice(0,22);
  const dragon=require("../../src/static-assets").assetUrl(sec?"images/hidra-ac-dragao.webp":"images/hermes-logo.webp");
  const mkSolo=(hhLink,hhText,dragon)=>`<section class="bh-aff-panel" id="hh" data-aff-panel aria-labelledby="hxa-code-t">
    <div class="bh-hxa">
      <div class="bh-hxa-left">
        <div class="bh-hxa-card" aria-labelledby="hxa-code-t">
          <div class="bh-hxa-card-top"><span class="bh-hxa-bank"><img src="${h(dragon)}" alt="" width="26" height="26">HIDRA BANK</span><span class="bh-hxa-tier">AFILIADO</span></div>
          <div class="bh-hxa-card-mid"><span class="bh-hxa-chip" aria-hidden="true"><i></i><i></i><i></i></span><svg class="bh-hxa-nfc" viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true" focusable="false"><path d="M8.5 7.5a6 6 0 0 1 0 9M12 5a9.5 9.5 0 0 1 0 14M15.5 2.5a13 13 0 0 1 0 19"/></svg></div>
          <span class="bh-visually-hidden" id="hxa-code-t">Seu c\u00f3digo de afiliado</span>
          <b class="bh-hxa-codebig">@${h(hh.code)}</b>
          <div class="bh-hxa-card-bot"><span><small>TITULAR</small>${h(holder)}</span><span><small>COMISS\u00c3O</small>${rate}%</span><span class="bh-hxa-live"><i aria-hidden="true"></i>ATIVO</span></div>
        </div>
        ${copyBox("aff-hh-link",hhLink,"Seu link do HIDRA")}
        <div class="bh-hxa-shares">
          <a class="bh-aff-sh bh-aff-sh--wa" href="https://wa.me/?text=${encodeURIComponent(hhText)}" target="_blank" rel="noopener noreferrer" data-aff-wa="hh">${shareIcon.wa}WhatsApp</a>
          <a class="bh-aff-sh bh-hxa-logo" href="https://drive.google.com/drive/folders/1SEFodgAYCEy5Gw3J_CTG99UdUyHlcZV-?usp=sharing" target="_blank" rel="noopener noreferrer"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3v12M7 10l5 5 5-5M5 21h14"/></svg>Baixar Logo HIDRA</a>
        </div>
        <input type="hidden" value="${h(hhText)}" data-aff-text="hh">
      </div>
      <section class="bh-hxa-side" aria-label="Seus ganhos">
        <div class="bh-hxa-dash">
          <div class="bh-hxa-dash-top"><div><span>Total ganho</span><b>${cash(hh.released+hh.pending)}</b></div><div class="bh-hxa-dash-mini"><span>Este m\u00eas <b>${cash(hxMonthSum)}</b></span><span>30 dias <b>${cash(hx30)}</b></span></div></div>
          ${hxChart}
          <div class="bh-hxa-chart-axis" aria-hidden="true"><span>${h(day(hxDays[0]))}</span><span>hoje</span></div>
        </div>
        <div class="bh-hxa-stats">
          <div>${hxIc('<circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M2 3h3l2.7 12.4a2 2 0 0 0 2 1.6h7.6a2 2 0 0 0 2-1.5L21 8H6"/>')}<span>Vendas</span><b>${hh.sales}</b></div>
          <div>${hxIc('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>')}<span>A liberar</span><b>${cash(hh.pending)}</b></div>
          <div>${hxIc('<path d="M12 2v20M17 6H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>')}<span>Liberado</span><b>${cash(hh.released)}</b></div>
          <div>${hxIc('<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>')}<span>Dias de HIDRA</span><b>+${hh.bonusDays}</b></div>
        </div>
        <div class="bh-hxa-goal">
          <div class="bh-hxa-goal-top"><span>Saldo para sacar</span><b>${cash(hxHave)}</b></div>
          <div class="bh-hxa-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${hxPct}" aria-label="Caminho at\u00e9 o saque"><i data-pct="${hxPct}"></i></div>
          <div class="bh-hxa-goal-foot"><p>${hxHave>=hxGoal?"J\u00e1 d\u00e1 para sacar no Pix.":`Faltam ${h(money(hxGoal-hxHave))} para sacar (m\u00ednimo ${h(money(hxGoal))}).`}</p><a class="bh-hxa-btn" href="/afiliados">Sacar no Pix</a></div>
        </div>
      </section>
    </div>
    <a class="bh-hxa-bio" href="/otimizador/afiliados/bio">
      <span class="bh-hxa-bio-ic" aria-hidden="true"><img src="${h(dragon)}" alt="" width="34" height="34"></span>
      <span class="bh-hxa-bio-t"><b>CRIE SUA BIO</b><small>Um link s\u00f3 para a bio do Instagram, TikTok e Twitch, com o HIDRA Optimizer e o HIDRA Security em destaque no topo.</small></span>
      <span class="bh-hxa-bio-go" aria-hidden="true">\u2192</span>
    </a>
    <p class="bh-hxa-foot"><button type="button" class="bh-aff-howbtn" data-bh-open="aff-hh-how"><span aria-hidden="true">?</span>Como funciona</button><a href="/otimizador/afiliados/termos">Termos do afiliado</a><a href="/afiliados">Hist\u00f3rico e saques em Meu perfil</a></p>
  </section>`;
  const hidraSolo=mkSolo(hhLink,hhText,dragon);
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
  // Dono, 16 Dez 2026: tudo na mesma p\u00e1gina; HIDRA Otimizador e HIDRA Security viram abas da barra lateral.
  const hidraTabs=()=>{
    const {assetUrl}=require("../../src/static-assets");
    const lO=`${base}/hh/${hh.code}`,lS=lO+"?ir=security";
    const tO=`Uso o HIDRA Optimizer no meu PC. Com o meu c\u00f3digo ${hh.code} voc\u00ea ganha desconto: ${lO}`;
    const tS=`Anti-cheat para o seu campeonato: HIDRA Security. Com o meu c\u00f3digo ${hh.code} voc\u00ea ganha desconto: ${lS}`;
    const join='<button type="button" class="bh-aff-hero-btn" data-bh-open="aff-termos">Aceitar e virar afiliado</button>';
    const perks=tone=>require("./aff-perks").perksHtml({rate:"at\u00e9 20%",tone});
    const opt=hhAccepted?mkSolo(lO,tO,assetUrl("images/hermes-logo.webp")).replace('class="bh-aff-panel"','class="bh-aff-panel bh-aff-hx"')
      :`<section class="bh-aff-panel bh-aff-hx" id="hh" data-aff-panel aria-label="HIDRA Otimizador">${hidraHero(join)}${perks("verde")}</section>`;
    const secHtml=hhAccepted?mkSolo(lS,tS,assetUrl("images/hidra-ac-dragao.webp"))
      .replace('class="bh-aff-panel" id="hh"','class="bh-aff-panel bh-aff-hx bh-aff-secp" id="sec"').split("hxa-code-t").join("hxa-code-ts")
      .split("aff-hh-link").join("aff-sec-link").split('data-aff-text="hh"').join('data-aff-text="sec"').split('data-aff-wa="hh"').join('data-aff-wa="sec"')
      .split('id="hxa-g"').join('id="hxa-gs"').split("url(#hxa-g)").join("url(#hxa-gs)")
      :`<section class="bh-aff-panel bh-aff-secp" id="sec" data-aff-panel aria-label="HIDRA Security">
      <div class="bh-aff-secpitch"><img src="${h(assetUrl("images/hidra-ac-dragao.webp"))}" alt="" width="120" height="120"><div><span class="bh-aff-eyebrow">HIDRA Security</span><h2>Venda o anti-cheat para organizadores de campeonato</h2><p>O mesmo c\u00f3digo do HIDRA Optimizer. Quem compra ganha 5% de desconto e voc\u00ea ganha at\u00e9 20%.</p>${join}<a class="bh-aff-ghost" href="/security">Ver a p\u00e1gina do Security</a></div></div>
      ${perks("roxo")}</section>`;
    return opt+secHtml;
  };
  const back=`<a class="bh-aff-back" href="/afiliados"><span aria-hidden="true">\u2039</span>Voltar para Afiliados</a>`;
  const body=solo?`<div class="bh-aff is-hidra${sec?" is-sec":""}" data-aff>
  <div class="bh-aff-glow" aria-hidden="true"></div>
  <div class="bh-wrap">
    ${back}
    ${hhAccepted?(sec?'<header class="bh-aff-head"><span class="bh-aff-eyebrow">HIDRA Security</span><h1>Afiliados do HIDRA Security</h1></header>':'<header class="bh-aff-head"><span class="bh-aff-eyebrow">HIDRA Optimizer</span><h1>Afiliados do HIDRA</h1></header>'):hidraHero('<button type="button" class="bh-aff-hero-btn" data-bh-open="aff-termos">Aceitar e virar afiliado</button>')}
    ${solo&&!hhAccepted?`${require("./aff-perks").perksHtml({rate:"at\u00e9 20%",tone:"verde"})}`:""}
    ${flash==="bio"&&hhAccepted?'<p class="bh-aff-flash" role="status">Bio salva. J\u00e1 est\u00e1 no ar.</p>':""}
    ${error?`<p class="bh-aff-flash is-error" role="alert">${h(error)}</p>`:""}
    ${hhAccepted?hidraSolo:""}
    ${openTerms&&!hhAccepted?'<span hidden data-aff-autoopen="aff-termos"></span>':""}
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
            ${open?`<span class="bh-aff-wait">Saque de ${cash(open.amount_cents)} em andamento${Number(open.fee_cents)>0?` (Pix de ${cash(referrals.payoutCents(open))})`:""}</span>`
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

    ${hidraTabs()}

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
      ${referrals.withdrawalFeePct()?`<p>Taxa de saque: <b>${h(String(referrals.withdrawalFeePct()).replace(".",","))}%</b> do valor pedido. Ex.: pedindo R$ 100,00, cai ${h(money(10000-referrals.withdrawalFee(10000)))} no seu Pix.</p>`:""}
      ${holdNote}
      <label for="aff-amount">Valor (R$)</label>
      <input class="bh-input" id="aff-amount" name="amount" inputmode="decimal" required pattern="\\d{1,6}([.,]\\d{1,2})?" value="${h(String(Math.floor(withdrawable/100)))}">
      ${cpf?`<p>Vai para o CPF ligado à conta: <b>${h(cpfMasked)}</b>.</p>`:`<label for="aff-pix">CPF (chave Pix)</label>
      <input class="bh-input" id="aff-pix" name="pix_key" required minlength="11" maxlength="14" inputmode="numeric" autocomplete="off" placeholder="000.000.000-00">`}
      <div class="bh-aff-form-actions"><button type="button" class="bh-aff-ghost" data-bh-close>Cancelar</button><button type="submit" class="bh-aff-cta">Pedir saque</button></div>
    </form>
  </dialog>
</div>`;
  if(sec)return c.page({title:"Afiliados do HIDRA Security",description:"Seja afiliado do HIDRA Security: ganhe comiss\u00e3o em cada venda feita com o seu c\u00f3digo.",body,styles:["referrals.css","aff-perks.css"],scripts:["ui/afiliados.js"]});
  if(solo)return c.page({title:"Afiliados do HIDRA",description:"Seja afiliado do HIDRA Optimizer: ganhe comiss\u00e3o em cada venda feita com o seu c\u00f3digo.",body,styles:["referrals.css","aff-perks.css"],scripts:["ui/afiliados.js"],
    brand:{name:"HIDRA OPTIMIZER",href:"/otimizador",logo:require("../../src/static-assets").assetUrl("images/hermes-logo.webp")}});
  return c.page({title:"Afiliados",description:"O seu programa de afiliados na BLACK HOLE ESPORTS.",body,styles:["referrals.css","aff-perks.css"],scripts:["ui/afiliados.js"]});
}

module.exports={referralsPage,badge,hidraAffVisitor,hidraAffTerms,HIDRA_TERMS};
