"use strict";
/*
 * Aba "Afiliados" do Meu perfil (/afiliados), no modelo "Carteira" escolhido pelo dono
 * (2026-11-28): saldo em destaque com o olhinho para esconder, saque via Pix, o link de
 * convite, os elos dos convidados e as movimentações. Desde 2 Jan 2027 todas as abas têm o mesmo desenho (afiliados.css):
 * título, cartão, link, botões e quadros no mesmo lugar; só a cor muda (data-cor).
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

// Tudo numa p\u00e1gina s\u00f3 (dono, 16 Dez 2026): HIDRA Otimizador e HIDRA Security s\u00e3o abas de /afiliados.
function referralsPage(session,{flash="",error="",openTerms=false}={}){
  const d=referrals.dashboard(session.userId);
  const account=community.account(session.userId)||{};
  // Afiliados HH (Hermes + Hidra, 2026-12-06): código @discord, comissão a liberar e liberada.
  const hh=require("../../src/afiliados-hh").summary(session.userId);
  const base=String(config.publicBaseUrl||"").replace(/\/+$/,"");
  const link=`${base}/c/${d.code}`;
  // Depósito na carência conta para gastar, não para sacar: o saque usa só o valor sacável.
  // Saque sem espera (dono, 27 Dez 2026): ligado, pede-se todo o saldo na hora. naHora = limite do dia que cai sozinho
  // no Pix, só com o saque automático do Mercado Pago pronto (0 = a equipe paga pelo Cofre).
  const semEspera=(()=>{try{return require("../../src/saque-na-hora").ligado();}catch{return false;}})();
  const naHora=(()=>{try{const s=require("../../src/saque-na-hora");return s.automatico()?s.limiteDia():0;}catch{return 0;}})();
  const withdrawable=semEspera?d.balance.requestable:d.balance.withdrawable;
  const minOk=withdrawable>=referrals.MIN_WITHDRAWAL_CENTS;
  const holdNote=!semEspera&&withdrawable<d.balance.available?`<span data-aff-hold>Dá para sacar agora até ${h(money(withdrawable))}. Depósito só pode ser sacado ${h(referrals.holdDays())} dias depois; até lá, use no site.</span>`:"";
  const open=d.withdrawals.find(w=>w.status==="requested");

  const who=u=>h(u||"Convidado");
  const avatar=(id,hash)=>community.avatarUrl({discord_id:id,avatar_hash:hash});
  const shareText="Bora jogar campeonatos na BLACK HOLE ESPORTS? Cria a conta pelo meu link: "+link;

  const {assetUrl}=require("../../src/static-assets");

  // Aba Convite: um bônus por elo que o convidado alcança (src/convite.js). A trava de lucro aparece só como "liberando".
  const {ELOS}=require("../../src/convite");
  const reais=cents=>money(cents).replace(",00","");
  const elosTopo=`<ul class="bh-af-elos" role="list">${ELOS.map(e=>`<li><img src="${assetUrl(e.icone)}" alt="" width="56" height="56" loading="lazy"><b>${h(e.name)}</b><em>+ ${h(reais(e.voce))}</em></li>`).join("")}</ul>`;
  const totalEarned=d.invited.reduce((n,u)=>n+(u.earned||0),0);
  const liberando=d.invited.filter(u=>u.convite.noElo).length;
  const inviteRow=u=>{
    const k=u.convite,falta=!k.prox?"<b>Completou todos os elos</b>":k.noElo?`<span>Liberando <b>+ ${h(reais(k.prox.voce))}</b></span><progress max="100" value="${k.pct}" aria-label="Quanto falta para liberar">${k.pct}%</progress>`:`<span>Próximo: ${h(k.prox.name)} <b>+ ${h(reais(k.prox.voce))}</b></span>`;
    return `<li class="bh-af-conv">
      <img src="${h(avatar(u.discord_id,u.avatar_hash))}" alt="" width="40" height="40" loading="lazy" referrerpolicy="no-referrer">
      <span class="bh-af-conv-q"><b>${who(u.display_name||u.username)}</b><small>${h(k.rank.name)} · entrou ${h(day(u.referred_at))}</small></span>
      <span class="bh-af-conv-e" role="img" aria-label="${k.pagos.filter(Boolean).length} de ${ELOS.length} bônus recebidos">${ELOS.map((e,i)=>`<img class="${k.pagos[i]?"is-pago":k.chegou[i]?"is-espera":""}" src="${assetUrl(e.icone)}" alt="" title="${h(e.name)}" width="30" height="30" loading="lazy">`).join("")}</span>
      <span class="bh-af-conv-p">${falta}</span>
      <b class="bh-af-conv-v${u.earned?"":" is-zero"}">${cash(u.earned||0)}</b></li>`;
  };

  // Movimentações (uma lista só): quem entrou pelo link, o que você ganhou e os saques. Sem o elo de cada um.
    // Regra nova (21 Dez 2026): o bônus de R$ 4 sai quando o convidado gasta R$ 20 no site; os antigos dizem "depositou".
  const eloNome=l=>(require("../../src/rank").RANKS[l]||{name:"elo"}).name;
  const rewardText=r=>r.kind==="deposit"?`${who(r.source_name)} ${Number(r.regra_gasto)?"gastou":"depositou"} ${h(money(referrals.DEPOSIT_TRIGGER_CENTS))} ${Number(r.regra_gasto)?"no site":"na carteira"}`
    :r.kind==="elo"?`${who(r.source_name)} chegou no ${h(eloNome(r.level))}`
    :r.kind==="elo_ele"?`Bônus de convidado: você chegou no ${h(eloNome(r.level))}`
    :r.kind==="player"?`Prêmio de jogador: você chegou no ${h(LEVELS[r.level].name)}`
    :`${who(r.source_name)} chegou no ${h(LEVELS[r.level].name)}`;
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
      ${example("ganho","↑","Mika chegou no Esmeralda","hoje","+ R$ 5,00","is-plus")}
      ${example("hh","HH","Nyx comprou o HIDRA · 15 dias","ontem · libera em 7 dias","+ R$ 4,25","is-plus")}
      ${example("saque","PIX","Saque via Pix","3 dias atrás · pago","− R$ 10,00","is-minus")}</ul>`;
  const filters=events.length?`<div class="bh-aff-filters" role="group" aria-label="Filtrar movimentações">
    <button type="button" class="bh-aff-chip is-on" data-aff-filter="todos" aria-pressed="true">Tudo <i>${events.length}</i></button>
    <button type="button" class="bh-aff-chip" data-aff-filter="hh" aria-pressed="false">HIDRA <i>${count("hh")}</i></button>
    <button type="button" class="bh-aff-chip" data-aff-filter="convidado" aria-pressed="false">Convidados <i>${count("convidado")}</i></button>
    <button type="button" class="bh-aff-chip" data-aff-filter="ganho" aria-pressed="false">Bônus <i>${count("ganho")}</i></button>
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
  // "Como funciona" e as dúvidas abrem uma janela na frente da tela; fecha no X ou clicando fora (dono, 2026-12-07).
  const infoDialogs=[];
  const infoBox=(id,title,html)=>{infoDialogs.push(`<dialog class="bh-modal bh-aff-dialog bh-aff-info" id="${id}" aria-labelledby="${id}-t" data-lenis-prevent>
    <div class="bh-aff-form"><button type="button" class="bh-aff-x" data-bh-close aria-label="Fechar"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
      <h2 id="${id}-t">${title}</h2>${html}</div></dialog>`);return id;};
  let howN=0;
  const how=(...lines)=>{const id=infoBox("aff-how-"+(++howN),"Como funciona",lines.map(l=>`<p>${l}</p>`).join(""));
    return `<button type="button" class="bh-aff-howbtn" data-bh-open="${id}"><span aria-hidden="true">?</span>Como funciona</button>`;};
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
  const TABS=[["painel","Painel","ouro"],["hh","HIDRA Otimizador","verde"],["sec","HIDRA Security","roxo"],["convite","Convite","azul"],["movimentacoes","Movimentações","prata"],["overlays","Overlays","rosa"]];
  const dock=`<nav class="bh-aff-dock" aria-label="Seções de afiliados">${TABS.map(([id,label,cor],i)=>`<a href="#${id}" class="bh-aff-tab${i===0?" is-on":""}" data-cor="${cor}" data-aff-tab="${id}"${i===0?' aria-current="true"':""}><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${dockIcon[id]}</svg><span>${h(label)}</span>${id==="overlays"?'<em class="bh-af-breve">Em breve</em>':""}</a>`).join("")}</nav>`;

  const parts=[["hh","HIDRA",hh.released],["conv","Convite",d.balance.earned],["wait","A liberar",hh.pending]];
  const total=parts.reduce((n,p)=>n+p[2],0);
  const chart=`<div class="bh-aff-chart" aria-label="De onde vêm os seus ganhos">
    <div class="bh-aff-chart-bar" aria-hidden="true">${total?parts.filter(p=>p[2]>0).map(p=>`<i class="is-${p[0]}" data-pct="${Math.max(2,Math.round(p[2]*100/total))}"></i>`).join(""):'<i class="is-empty" data-pct="100"></i>'}</div>
    <ul class="bh-aff-chart-legend" role="list">${parts.map(p=>`<li class="is-${p[0]}"><span>${h(p[1])}</span><b>${total?Math.round(p[2]*100/total):0}%</b></li>`).join("")}</ul></div>`;
  // Afiliado do Hermes (dono, 2026-12-07): antes do código e do link, o convite para virar afiliado.
  // O link só aparece depois de aceitar os termos. Toda dúvida abre uma janela na frente.
  const HH=require("../../src/afiliados-hh");
  const hhAccepted=HH.termsAccepted(session.userId);
  const plans=HH.planTable();
  const p15=plans.find(x=>x.slug==="hermes-15-dias");
  const rate=p15?p15.rate:20;
  const planRows=`<table class="bh-aff-plans"><thead><tr><th>Plano</th><th>Preço</th><th>Com o seu código</th><th>Você ganha</th></tr></thead><tbody>${plans.map(x=>`<tr><th>${h(x.name)}</th><td>${h(money(x.price))}</td><td>${h(money(x.paid))}</td><td><b>${h(money(x.commission))}</b></td></tr>`).join("")}</tbody></table>`;
  const ganhoHtml=`<p>Você ganha <b>${rate}% do valor pago</b> em cada compra feita com o seu código. Quem compra com o código ganha um desconto, e os ${rate}% são sobre o valor já com desconto.</p>${planRows}<p>Na 1ª compra de cada pessoa você ganha também <b>+${HH.BONUS_DAYS} dias de HIDRA</b>.</p>`;
  const quandoHtml=`<p>A comissão entra como <b>a liberar</b> e fica 7 dias esperando, que é o prazo de arrependimento da compra.</p><p>Depois dos 7 dias ela cai no seu saldo e você pode sacar via Pix a partir de ${h(money(referrals.MIN_WITHDRAWAL_CENTS))}, pago em até ${h(referrals.PAYOUT_DAYS)}.</p><p>Se a compra for reembolsada nesse prazo, a comissão não entra.</p>`;
  // Aceite (dono, 13 Dez 2026): o que atrai primeiro, o essencial curto e o resto em /otimizador/afiliados/termos.
  const qTermos=`<p class="bh-aff-tos-win"><b>${rate}% de cada venda</b> \u00b7 saque no Pix \u00b7 sem pagar nada para entrar</p><ul class="bh-aff-terms"><li>Comiss\u00e3o s\u00f3 em compra feita com o seu c\u00f3digo; fica a liberar por 7 dias e sai se a compra for reembolsada ou estornada.</li><li>Proibido: comprar com o pr\u00f3prio c\u00f3digo, contas falsas, spam, prometer o que o HIDRA n\u00e3o faz e an\u00fancio pago com o nome HIDRA ou BLACK HOLE.</li><li>Fraude = perde a comiss\u00e3o e a conta. Exemplos de ganho n\u00e3o s\u00e3o promessa.</li><li>Saque por Pix no CPF da conta, a partir de ${h(money(referrals.MIN_WITHDRAWAL_CENTS))}. Regras podem mudar com aviso.</li></ul><p class="bh-aff-tos-link"><a href="/otimizador/afiliados/termos" target="_blank" rel="noopener">Ler os termos completos</a></p>`;
  infoBox("aff-termos","Termos do afiliado do HIDRA",`${qTermos}<form method="post" action="/afiliados/hermes/aceitar" class="bh-aff-accept"><input type="hidden" name="csrf" value="${h(session.csrf)}">
      <label class="bh-aff-check"><input type="checkbox" name="aceito" value="sim" required> Tenho 18 anos ou mais (ou autoriza\u00e7\u00e3o do respons\u00e1vel) e concordo com os termos</label>
      <div class="bh-aff-form-actions"><button type="button" class="bh-aff-ghost" data-bh-close>Agora não</button><button type="submit" class="bh-aff-cta">Aceitar e virar afiliado</button></div></form>`);
  // Janela "Como funciona" do painel HIDRA BANK.
  infoBox("aff-hh-how","Como funciona",`<p>Compartilhe o link ou o código. Quem compra o HIDRA com ele ganha desconto e você ganha comissão em toda compra.</p>
            <div class="bh-aff-faq">
              <details open><summary>Quanto eu ganho?</summary>${ganhoHtml}</details>
              <details><summary>Quando recebo?</summary>${quandoHtml}</details>
              <details><summary>Minha mensagem</summary><textarea class="bh-input" id="aff-msg" rows="3" maxlength="300" aria-label="Mensagem padrão do HIDRA" data-aff-default-msg="hh">${h(hhText)}</textarea><p>Fica salva neste aparelho. O link entra sozinho.</p></details>
            </div>`);
  // Painel do afiliado HIDRA na aba pr\u00f3pria (dono, 13 Dez 2026): cart\u00e3o "HIDRA BANK" com o c\u00f3digo,
  // painel de ganhos (gr\u00e1fico dos \u00faltimos 30 dias) e o atalho para "Crie sua bio".
  const holder=String(account.display_name||account.username||"Afiliado").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toUpperCase().slice(0,22);
  /*
   * Peças iguais em todas as abas (dono, 2 Jan 2027: "padronizar e deixar os cartões só mudando a cor").
   * quadro() monta a aba: cartão + link + botões à esquerda; quadro alto, 4 números e quadro baixo à direita; rodapé.
   */
  const ICO={loja:'<circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M2 3h3l2.7 12.4a2 2 0 0 0 2 1.6h7.6a2 2 0 0 0 2-1.5L21 8H6"/>',hora:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    cifra:'<path d="M12 2v20M17 6H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>',raio:'<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',gente:'<circle cx="9" cy="8" r="4"/><path d="M2 21a7 7 0 0 1 14 0M19 8v6M16 11h6"/>',
    pix:'<path d="M12 3l9 9-9 9-9-9z"/>',feito:'<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',baixa:'<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>',lista:'<path d="M4 6h16M4 12h16M4 18h10"/>',mais:'<path d="M12 5v14M5 12h14"/>',taca:'<path d="M7 4h10v5a5 5 0 0 1-10 0zM7 6H4v2a3 3 0 0 0 3 3M17 6h3v2a3 3 0 0 1-3 3M12 14v4M8 21h8M9 18h6"/>'};
  const ic=(k,n=18)=>`<svg viewBox="0 0 24 24" width="${n}" height="${n}" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ICO[k]}</svg>`;
  const marcaBH='<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true" focusable="false"><path d="M19.8 7A9 9 0 1 0 19.8 17" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round"/></svg>';
  const cartao=x=>`<div class="bh-af-cartao">
      <div class="bh-af-c1"><span class="bh-af-marca">${x.logo?`<img src="${h(x.logo)}" alt="" width="28" height="28">`:marcaBH}${h(x.marca)}</span>${x.olho||`<span class="bh-af-selo">${h(x.selo)}</span>`}</div>
      <div class="bh-af-c2"><span class="bh-af-chip" aria-hidden="true"><i></i><i></i><i></i></span><svg viewBox="0 0 24 24" width="25" height="25" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true" focusable="false"><path d="M8.5 7.5a6 6 0 0 1 0 9M12 5a9.5 9.5 0 0 1 0 14M15.5 2.5a13 13 0 0 1 0 19"/></svg></div>
      <div class="bh-af-c3"><small id="${x.id}-t">${h(x.rotulo)}</small><b class="bh-af-grande${x.longo?" is-longo":""}">${x.grande}</b></div>
      <div class="bh-af-c4"><span><small>Titular</small>${h(holder)}</span><span><small>${h(x.campo[0])}</small>${x.campo[1]}</span><span class="bh-af-vivo">${h(x.vivo||"Ativo")}</span></div></div>`;
  const nums=l=>`<div class="bh-af-nums">${l.map(([i,t,v])=>`<div>${ic(i)}<span>${h(t)}</span><b>${v}</b></div>`).join("")}</div>`;
  const quadro=x=>`<section class="bh-aff-panel bh-af" id="${x.id}" data-aff-panel data-cor="${x.cor}" aria-labelledby="${x.id}-t">
    <div class="bh-af-esq">${cartao(x)}<div class="bh-af-linha">${x.linha}</div><div class="bh-af-acoes">${x.acoes}</div></div>
    <div class="bh-af-dir">${x.direita||`<div class="bh-af-caixa is-topo">${x.topo}</div>${nums(x.nums)}<div class="bh-af-caixa is-pe">${x.pe}</div>`}</div>
    <p class="bh-af-rodape">${x.rodape}</p>${x.resto||""}</section>`;
  // Gráfico dos últimos 30 dias: comissões do HIDRA (e, no Painel, os bônus de convite juntos).
  const dias=Array.from({length:30},(_,i)=>new Date(Date.now()-(29-i)*864e5).toISOString().slice(0,10)),esteMes=new Date().toISOString().slice(0,7);
  const vendas=hh.rows.filter(x=>x.product!=="hidra"&&x.status!=="cancelada"&&x.status!=="estornada");
  const ganhos=(titulo,valor,linhas)=>{
    const por=Object.fromEntries(dias.map(x=>[x,0]));let mes=0;
    for(const x of linhas){const k=String(x.created_at||"").slice(0,10),v=Number(x.amount_cents)||0;if(k in por)por[k]+=v;if(k.slice(0,7)===esteMes)mes+=v;}
    const maior=Math.max(1,...Object.values(por)),soma=Object.values(por).reduce((n,v)=>n+v,0);
    return `<div class="bh-af-ganho"><div><small>${h(titulo)}</small><b>${cash(valor)}</b></div><p><span>Este mês <b>${cash(mes)}</b></span><span>30 dias <b>${cash(soma)}</b></span></p></div>
      <svg class="bh-af-grafico" viewBox="0 0 300 74" preserveAspectRatio="none" role="img" aria-label="Ganhos por dia nos últimos 30 dias">${dias.map((x,i)=>{const v=por[x],a=v?Math.max(4,Math.round(v/maior*70)):2;return `<rect x="${i*10+1.5}" y="${74-a}" width="7" height="${a}"${v?' class="tem"':""}><title>${h(day(x))}: ${h(money(v))}</title></rect>`;}).join("")}</svg>`;
  };
  const sacar=(txt="Sacar via Pix")=>open?`<span class="bh-af-bt is-vazio">Saque de ${cash(open.amount_cents)} em andamento</span>`:`<button type="button" class="bh-af-bt is-cheio" data-wallet-open data-wallet-tab="saq" aria-haspopup="dialog"${minOk?"":" disabled"}>${txt}</button>`;
  const faltaSacar=minOk?"Já dá para sacar no Pix.":`Faltam ${h(money(Math.max(0,referrals.MIN_WITHDRAWAL_CENTS-withdrawable)))} para sacar.`;
  const pct=Math.min(100,Math.round(withdrawable*100/Math.max(1,referrals.MIN_WITHDRAWAL_CENTS)));
  const peSaque=`<div class="bh-af-saque"><div><small>Saldo para sacar</small><b>${cash(withdrawable)}</b></div><div class="bh-af-barra" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="Caminho até o saque"><i data-pct="${pct}"></i></div><p>${faltaSacar}</p></div>`;
  // HIDRA Otimizador (verde) e HIDRA Security (roxo): mesmo código, links diferentes.
  const mkSolo=({id,cor,link,texto,logo})=>quadro({id,cor,marca:"HIDRA BANK",logo,selo:"Afiliado",rotulo:"Seu código",grande:`@${h(hh.code)}`,longo:hh.code.length>12,campo:["Comissão",`${rate}%`],
    linha:copyBox(`aff-${id}-link`,link,"Seu link do HIDRA"),
    acoes:`<a class="bh-af-bt is-wa" href="https://wa.me/?text=${encodeURIComponent(texto)}" target="_blank" rel="noopener noreferrer" data-aff-wa="${id}">${shareIcon.wa}WhatsApp</a>
      <a class="bh-af-bt" href="https://drive.google.com/drive/folders/1SEFodgAYCEy5Gw3J_CTG99UdUyHlcZV-?usp=sharing" target="_blank" rel="noopener noreferrer">${ic("baixa")}Baixar logo</a><input type="hidden" value="${h(texto)}" data-aff-text="${id}">`,
    topo:ganhos("Total ganho",hh.released+hh.pending,vendas),
    nums:[["loja","Vendas",hh.sales],["hora","A liberar",cash(hh.pending)],["cifra","Liberado",cash(hh.released)],["raio","Dias de HIDRA",`+${hh.bonusDays}`]],
    pe:peSaque,
    rodape:`<button type="button" class="bh-af-como" data-bh-open="aff-hh-how">Como funciona</button><a href="/otimizador/afiliados/termos">Termos do afiliado</a><a href="#movimentacoes" data-aff-tab-link="movimentacoes">Histórico</a>`,
    resto:`<a class="bh-af-bio" href="/otimizador/afiliados/bio"><img src="${h(logo)}" alt="" width="44" height="44"><span><b>Crie sua bio</b><small>Um link só para Instagram, TikTok e Twitch, com o HIDRA em destaque.</small></span><i aria-hidden="true">→</i></a>`});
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
  // Dono, 16 Dez 2026: tudo na mesma p\u00e1gina; HIDRA Otimizador e HIDRA Security viram abas da barra lateral.
  const hidraTabs=()=>{
    const lO=`${base}/hh/${hh.code}`,lS=lO+"?ir=security";
    const tO=`Uso o HIDRA Optimizer no meu PC. Com o meu c\u00f3digo ${hh.code} voc\u00ea ganha desconto: ${lO}`;
    const tS=`Anti-cheat para o seu campeonato: HIDRA Security. Com o meu c\u00f3digo ${hh.code} voc\u00ea ganha desconto: ${lS}`;
    const join='<button type="button" class="bh-aff-hero-btn" data-bh-open="aff-termos">Aceitar e virar afiliado</button>';
    const perks=tone=>require("./aff-perks").perksHtml({rate:"at\u00e9 20%",tone});
    const opt=hhAccepted?mkSolo({id:"hh",cor:"verde",link:lO,texto:tO,logo:assetUrl("images/hermes-logo.webp")})
      :`<section class="bh-aff-panel bh-aff-hx" id="hh" data-aff-panel data-cor="verde" aria-label="HIDRA Otimizador">${hidraHero(join)}${perks("verde")}</section>`;
    const secHtml=hhAccepted?mkSolo({id:"sec",cor:"roxo",link:lS,texto:tS,logo:assetUrl("images/hidra-ac-dragao.webp")})
      :`<section class="bh-aff-panel bh-aff-secp" id="sec" data-aff-panel data-cor="roxo" aria-label="HIDRA Security">
      <div class="bh-aff-secpitch"><img src="${h(assetUrl("images/hidra-ac-dragao.webp"))}" alt="" width="120" height="120"><div><span class="bh-aff-eyebrow">HIDRA Security</span><h2>Venda o anti-cheat para organizadores de campeonato</h2><p>O mesmo c\u00f3digo do HIDRA Optimizer. Quem compra ganha 5% de desconto e voc\u00ea ganha at\u00e9 20%.</p>${join}<a class="bh-aff-ghost" href="/security">Ver a p\u00e1gina do Security</a></div></div>
      ${perks("roxo")}</section>`;
    return opt+secHtml;
  };
  const senhaSaque=require("../../src/senha-saque").estado(session.userId);
  // Quem ainda n\u00e3o aceitou os termos abre direto no convite do HIDRA (dono, 16 Dez 2026).
  const body=`<div class="bh-aff has-dock bh-af-pg" data-aff data-cor="${hhAccepted?"ouro":"verde"}"${hhAccepted?"":' data-aff-start="hh"'}>
  <div class="bh-aff-glow" aria-hidden="true"></div>
  <div class="bh-wrap">
    <header class="bh-aff-head"><h1>Afiliados</h1></header>
    ${flash==="ok"?`<p class="bh-aff-flash" role="status">${naHora?`Saque pedido. Até ${h(money(naHora))} por dia cai na hora no seu Pix; acima disso a equipe confere antes.`:`Saque pedido. A organização paga via Pix em até ${h(referrals.PAYOUT_DAYS)}.`}</p>`:""}
    ${error?`<p class="bh-aff-flash is-error" role="alert">${h(error)}</p>`:""}
    ${flash==="bio"&&hhAccepted?'<p class="bh-aff-flash" role="status">Bio salva. J\u00e1 est\u00e1 no ar.</p>':""}
    ${openTerms&&!hhAccepted?'<span hidden data-aff-autoopen="aff-termos"></span>':""}

    ${quadro({id:"painel",cor:"ouro",marca:"BLACK HOLE",rotulo:"Saldo disponível",grande:cash(d.balance.available),campo:["A liberar",cash(d.balance.pending)],vivo:open?"Sacando":"Ativo",
      olho:`<button type="button" class="bh-aff-eye" data-aff-eye aria-pressed="false" aria-label="Esconder saldo" title="Esconder saldo">${eye}</button>`,
      linha:sacar(),acoes:`<button type="button" class="bh-af-bt" data-wallet-open data-wallet-tab="dep" aria-haspopup="dialog">${ic("mais")}Depositar</button><a class="bh-af-bt" href="#movimentacoes" data-aff-tab-link="movimentacoes">${ic("lista")}Histórico</a>`,
      topo:ganhos("Total ganho",d.balance.earned+hh.released+hh.pending,[...vendas,...d.rewards]),
      nums:[["raio","HIDRA",cash(hh.released)],["gente","Convite",cash(d.balance.earned)],["pix","Em saque",cash(d.balance.requested)],["feito","Já recebido",cash(d.balance.paid)]],
      pe:chart,
      rodape:how("O saldo junta o que você ganha com o seu código do HIDRA e com o convite.","Comissão de venda fica <b>a liberar</b> por 7 dias. Se a compra for reembolsada, ela não entra.",`Saque via Pix a partir de ${h(money(referrals.MIN_WITHDRAWAL_CENTS))}, pago em até ${h(referrals.PAYOUT_DAYS)}.`)+holdNote,
      resto:events.length?`<section class="bh-af-ult bh-aff-feed-mini" aria-label="Últimas movimentações"><h2>Últimas movimentações</h2><ul class="bh-aff-list" role="list">${events.slice(0,3).map(e=>`<li class="bh-aff-row">${e.html}</li>`).join("")}</ul></section>`:""})}

    ${quadro({id:"movimentacoes",cor:"prata",marca:"BLACK HOLE",selo:"Extrato",rotulo:"Já recebido no Pix",grande:cash(d.balance.paid),campo:["Movimentos",String(events.length)],
      linha:sacar(),acoes:`<button type="button" class="bh-af-bt" data-wallet-open data-wallet-tab="dep" aria-haspopup="dialog">${ic("mais")}Depositar</button><a class="bh-af-bt" href="#painel" data-aff-tab-link="painel">${ic("cifra")}Saldo</a>`,
      direita:`<section class="bh-af-caixa bh-aff-feed is-alta" aria-label="Movimentações">${filters}<div class="bh-af-rola" data-lenis-prevent tabindex="0">${feed}</div></section>`,
      rodape:how("Tudo o que entra e sai: vendas com o seu código, convidados, bônus e saques.","Venda nova aparece <b>a liberar</b>; depois de 7 dias vira saldo. Se a compra for desfeita, aparece cancelada ou estornada.")})}

    ${hidraTabs()}

    ${quadro({id:"overlays",cor:"rosa",marca:"BLACK HOLE",selo:"Live",rotulo:"Overlays para a sua live",grande:"Em breve",campo:["Programa","OBS"],vivo:"Em breve",
      linha:'<span class="bh-af-bt is-vazio">Ainda não está pronto</span>',acoes:`<a class="bh-af-bt" href="#convite" data-aff-tab-link="convite">${ic("gente")}Convidar</a><a class="bh-af-bt" href="#painel" data-aff-tab-link="painel">${ic("cifra")}Saldo</a>`,
      direita:`<section class="bh-af-caixa is-alta bh-af-ovl" aria-label="Overlays em breve"><b>Em breve</b><p>Telas prontas para colocar na sua live.</p><ul role="list"><li><i></i>QR do convite</li><li><i></i>Código do HIDRA</li><li><i></i>Cartão de jogador</li></ul></section>`,
      rodape:"<span>Avisamos aqui quando abrir.</span>"})}

    ${quadro({id:"convite",cor:"azul",marca:"BLACK HOLE",selo:"Convite",rotulo:"Seu código",grande:h(d.code),campo:["Convidados",String(d.invited.length)],
      linha:copyBox("aff-invite",link,"Seu link de convite"),
      acoes:`<a class="bh-af-bt is-wa" href="https://wa.me/?text=${encodeURIComponent(shareText)}" target="_blank" rel="noopener noreferrer" data-aff-wa="convite">${shareIcon.wa}WhatsApp</a>
        <button type="button" class="bh-af-bt" data-aff-msg="convite">${shareIcon.msg}<span>Mensagem</span></button><button type="button" class="bh-af-bt" data-bh-open="aff-qr">${shareIcon.qr}QR code</button><input type="hidden" value="${h(shareText)}" data-aff-text="convite">`,
      topo:`<small class="bh-af-rot">Quanto você ganha por convidado</small>${elosTopo}`,
      nums:[["gente","Convidados",d.invited.length],["cifra","Já renderam",cash(totalEarned)],["hora","Liberando",liberando],["taca","Por convidado",`até ${h(reais(ELOS.reduce((n,e)=>n+e.voce,0)))}`]],
      pe:"<p>O bônus cai quando o convidado <b>chega no elo</b> e <b>já usou o site</b> o bastante. Ele também ganha.</p>",
      rodape:how("Quem cria a conta pelo seu link vira seu convidado.",`Quando ele chega em cada elo jogando, você ganha: ${ELOS.map(e=>`<b>${h(e.name)}</b> ${h(reais(e.voce))}`).join(", ")}. Ele ganha de ${h(reais(ELOS[0].ele))} a ${h(reais(ELOS[ELOS.length-1].ele))}.`,"O bônus sai de uma parte do que o site ganha com esse convidado: loja, Passe Elite, plano Pro, campeonato oficial e Partida Valendo. Por isso ele pode ficar <b>liberando</b> até completar.","Cada compra começa a contar depois de 7 dias. Compra devolvida não conta."),
      resto:`<section class="bh-af-convs" aria-label="Seus convidados"><h2>Seus convidados</h2>${d.invited.length?`<ul role="list">${d.invited.map(inviteRow).join("")}</ul>`:'<p class="bh-aff-empty">Ninguém entrou pelo seu link ainda. Mande o link ou o QR code para os seus amigos.</p>'}</section>`})}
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
</div>`;
  return c.page({title:"Afiliados",description:"O seu programa de afiliados na BLACK HOLE ESPORTS.",body,styles:["referrals.css","aff-perks.css","afiliados.css"],scripts:["ui/afiliados.js"]});
}

module.exports={referralsPage,hidraAffVisitor,hidraAffTerms,HIDRA_TERMS};
