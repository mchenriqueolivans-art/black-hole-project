"use strict";
/*
 * Afiliados HH — Hermes + Hidra (dono, 2026-12-06).
 * Um código só por conta (o @ do Discord, criado uma vez e nunca muda) vale para os dois produtos.
 * Quem compra com o código ganha desconto; o dono do código ganha comissão sobre o valor pago,
 * que fica "a liberar" nos 7 dias de arrependimento e depois cai no saldo da carteira.
 * (src/affiliates.js é outra coisa: o formulário de pedido de afiliado do P3ninha.)
 */
const store=require("./store");

const CODE_RE=/^[a-z0-9_.]{3,20}$/;
/** "@Nick.Pro " → "nick.pro". Devolve "" se não der um código válido. */
function normalize(code){
  const v=String(code??"").trim().replace(/^@+/,"").toLowerCase().replace(/[^a-z0-9_.]/g,"").slice(0,20);
  return CODE_RE.test(v)?v:"";
}

/** Código HH da conta: criado na 1ª vez a partir do @ do Discord; colisão ganha número. */
function codeOf(discordId){
  const id=String(discordId);
  const acc=store.row("SELECT affiliate_code,username,display_name FROM user_accounts WHERE discord_id=?",id);
  if(!acc)throw new Error("Conta não encontrada.");
  if(acc.affiliate_code)return acc.affiliate_code;
  const base=(normalize(acc.username)||normalize(acc.display_name)||("bh"+id.slice(-4))).slice(0,17);
  for(let i=1;i<1000;i++){
    const code=i===1?base:base+i;
    try{
      const done=store.run("UPDATE user_accounts SET affiliate_code=? WHERE discord_id=? AND affiliate_code IS NULL",code,id);
      return done.changes?code:store.row("SELECT affiliate_code c FROM user_accounts WHERE discord_id=?",id).c;
    }catch(error){if(!/UNIQUE/i.test(String(error?.message)))throw error;}
  }
  throw new Error("Não foi possível criar o código de afiliado.");
}

function ownerOf(code){
  const v=normalize(code);
  if(!v)return null;
  return store.row("SELECT discord_id FROM user_accounts WHERE affiliate_code=?",v)?.discord_id||null;
}

// Regras de dinheiro (dono, 2026-12-06). Desconto para quem compra com código; comissão sobre o valor PAGO.
const DISCOUNT_PCT=Object.freeze({"hermes-15-dias":3,"hermes-30-dias":5,"hermes-3-meses":8,"hermes-6-meses":8,"hermes-1-ano":8,"hermes-max":5,"hidra-controle-7-dias":5,"hidra-controle-vitalicio":5});
// 2026-12-07 (dono): 20% de cada venda dos planos do Hermes vão para o afiliado. HERMES MAX e Hidra seguem como estavam.
const RATE_PCT=Object.freeze({"hermes-15-dias":20,"hermes-30-dias":20,"hermes-3-meses":20,"hermes-6-meses":20,"hermes-1-ano":20,"hermes-max":15,hidra:30,"hidra-controle-7-dias":20,"hidra-controle-vitalicio":15});
const BONUS_DAYS=10;
const DAY=86400000;
const HOLD_MS=7*DAY; // os 7 dias de arrependimento (REFUND_WINDOW do Hermes)
const pct=(cents,p)=>Math.floor(Number(cents)*p/100);

// Cupom do suporte (dono, 2026-12-12): o bot entrega no ticket a quem pedir cupom. 5% em qualquer plano,
// 1 uso por conta, sem comissão de código (quem convidou a conta segue ganhando como numa compra sem código).
const CUPONS=Object.freeze({MENDINGODOSUPORTE2027:5});
const cupomDe=raw=>{const c=String(raw??"").trim().toUpperCase().replace(/\s+/g,"");return CUPONS[c]?c:"";};
const chaveCupom=(c,buyer)=>`cupom:${c}:${String(buyer)}`;
// Cupom ganho numa Box (dono, 2 Jan 2027): só a conta que ganhou usa, uma vez e até vencer.
const CUPOM_BOX=/^BOX[A-HJ-NP-Z2-9]{10}$/;
const cupomDaBox=(raw,buyer)=>{const c=String(raw??"").trim().toUpperCase().replace(/\s+/g,"");
  return CUPOM_BOX.test(c)?store.row("SELECT codigo,pct,expira_em FROM cupons_conta WHERE codigo=? AND discord_id=?",c,String(buyer))||null:null;};
/** Código e % do cupom para esta conta (o do suporte ou o dela da Box), ou null. */
function cupomPara(raw,buyer,now=Date.now()){
  const c=cupomDe(raw);if(c)return {code:c,pct:CUPONS[c]};
  const b=cupomDaBox(raw,buyer);return b&&Number(b.expira_em)>now?{code:b.codigo,pct:Number(b.pct)}:null;
}
/*
 * Auditoria 2026-12-12: o cupom só fica gasto se o pedido dele foi pago, ou se ainda está aberto (até 1 h,
 * o tempo de pagar). Checkout que falhou, link abandonado ou pedido cancelado devolvem o cupom.
 */
function cupomUsado(c,buyer){
  const r=store.row("SELECT value FROM hidra_settings WHERE key=?",chaveCupom(c,buyer));
  if(!r)return false;
  const o=store.row("SELECT status,created_at FROM orders WHERE id=?",Number(r.value));
  if(!o)return true;
  if(o.status==="cancelled")return false;
  if(o.status!=="pending")return true;
  return Boolean(store.row("SELECT 1 x FROM orders WHERE id=? AND created_at>datetime('now','-60 minutes')",Number(r.value)));
}
/** Marca o cupom como usado pela conta (dentro da transação da compra). Uso ainda valendo quebra a transação. */
function usarCupom(code,buyerId,orderId){
  const c=(cupomPara(code,buyerId)||{}).code;if(!c)return false;
  if(cupomUsado(c,buyerId))throw new Error("Voc\u00ea j\u00e1 usou este cupom.");
  // O pedido antigo deste cupom (aberto há mais de 1 h) é cancelado aqui, na mesma transação: o link dele
  // não pode mais ser pago (confirmOrderPayment recusa pedido cancelado), então o cupom não vale duas vezes.
  const old=store.row("SELECT value FROM hidra_settings WHERE key=?",chaveCupom(c,buyerId));
  if(old&&Number(old.value)!==Number(orderId))
    store.run("UPDATE orders SET status='cancelled' WHERE id=? AND status='pending'",Number(old.value));
  store.run(`INSERT INTO hidra_settings(key,value,updated_by,updated_at) VALUES(?,?,?,?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_by=excluded.updated_by,updated_at=excluded.updated_at`,chaveCupom(c,buyerId),String(orderId),String(buyerId),Date.now());
  return true;
}

/**
 * Preço com o código. Sem código: preço cheio e sem afiliado.
 * error: "Este código é seu." / "Código não encontrado." (a compra não segue com erro).
 */
function quote(buyerId,slug,code){
  const p=store.row("SELECT slug,price_cents FROM products WHERE slug=?",String(slug||""));
  const base=Number(p?.price_cents||0);
  const raw=String(code??"").trim();
  const none={base,price:base,discountPct:0,discount:0,affiliate:null,code:"",error:""};
  if(!raw)return none;
  const achado=cupomPara(raw,buyerId),cupom=achado&&achado.code;
  if(cupom){
    if(cupomUsado(cupom,buyerId))return {...none,error:"Voc\u00ea j\u00e1 usou este cupom."};
    const discount=pct(base,achado.pct);
    return {base,price:base-discount,discountPct:achado.pct,discount,affiliate:null,code:cupom,cupom:true,error:""};
  }
  const owner=ownerOf(raw);
  if(!owner)return {...none,error:"Código não encontrado."};
  if(owner===String(buyerId))return {...none,error:"Este código é seu."};
  const discountPct=DISCOUNT_PCT[p?.slug]||0;
  const discount=pct(base,discountPct);
  return {base,price:base-discount,discountPct,discount,affiliate:owner,code:normalize(raw),error:""};
}

/** Quem ganha a comissão: o dono do código usado; sem código, quem convidou a conta. Nunca a própria conta. */
function beneficiary(buyerId,affiliateId){
  const buyer=String(buyerId);
  const id=affiliateId?String(affiliateId):store.row("SELECT referred_by r FROM user_accounts WHERE discord_id=?",buyer)?.r;
  return id&&id!==buyer?String(id):null;
}

/** Grava a comissão de uma compra do Hermes já paga (chamar dentro da transação da compra). */
function recordSale(order,{buyerId,affiliateId=null,slug,now=Date.now()}){
  const rate=RATE_PCT[slug];
  const aff=beneficiary(buyerId,affiliateId);
  if(!rate||!aff)return null;
  const paid=Number(order.price_cents);
  // Afiliado com licença vitalícia não ganha dias (e a tela não promete o que não entra).
  // HIDRA Security (16 Dez 2026): comiss\u00e3o igual \u00e0 do Optimizer, registrada como venda "hidra" e sem dias de b\u00f4nus do Optimizer.
  const sec=String(slug||"").startsWith("hidra-controle-");
  const lifetime=sec||require("./hermes-licenca").licenseOf(aff,now).endsAt>=require("./hermes-licenca").LIFETIME_END;
  const first=!lifetime&&!store.row("SELECT 1 FROM affiliate_commissions WHERE discord_id=? AND buyer_discord_id=? AND status NOT IN ('cancelada','estornada')",aff,String(buyerId));
  const r=sec?store.run(`INSERT INTO affiliate_commissions(discord_id,buyer_discord_id,buyer_label,product,order_id,paid_cents,rate_pct,amount_cents,bonus_days,release_at)
    VALUES(?,?,'HIDRA Security','hidra',?,?,?,?,0,?)`,aff,String(buyerId),order.id,paid,rate,pct(paid,rate),now+HOLD_MS)
    :store.run(`INSERT INTO affiliate_commissions(discord_id,buyer_discord_id,product,order_id,paid_cents,rate_pct,amount_cents,bonus_days,release_at)
    VALUES(?,?,'hermes',?,?,?,?,?,?)`,aff,String(buyerId),order.id,paid,rate,pct(paid,rate),first?BONUS_DAYS:0,now+HOLD_MS);
  store.audit("afiliado.comissao",order.id,aff,JSON.stringify({comprador:String(buyerId),pago:paid,taxa:rate}));
  return Number(r.lastInsertRowid);
}

/**
 * Fecha as comissões "a liberar" (idempotente; roda ao abrir saldo/painel):
 * pedido reembolsado/cancelado ou gasto da carteira estornado → cancelada;
 * passou dos 7 dias → liberada (entra no saldo) e o afiliado ganha os dias de bônus.
 */
/** Aceite dos termos de afiliado do Hermes (dono, 2026-12-07): só depois disso a aba mostra o código e o link. */
function termsAccepted(discordId){return Boolean(store.row("SELECT hh_terms_at t FROM user_accounts WHERE discord_id=?",String(discordId))?.t);}
/** Quando a conta aceitou (texto SQLite em UTC) ou "" (dono, 16 Dez 2026: mostrar a data do aceite). */
function termsAcceptedAt(discordId){return String(store.row("SELECT hh_terms_at t FROM user_accounts WHERE discord_id=?",String(discordId))?.t||"");}
function acceptTerms(discordId){
  const done=store.run("UPDATE user_accounts SET hh_terms_at=CURRENT_TIMESTAMP WHERE discord_id=? AND hh_terms_at IS NULL",String(discordId));
  if(done.changes){
    store.audit("afiliado.hermes.termos",null,String(discordId),"aceitou");
    // Novo afiliado no canal de afiliados do Discord (dono, 17 Dez 2026). Nunca trava o aceite.
    try{require("./discord").notifyNewAffiliate(String(discordId)).catch(()=>{});}catch{}
  }
  return termsAccepted(discordId);
}
/** Planos do Hermes com preço, preço com código e o que o afiliado ganha (para a aba explicar). */
function planTable(){
  return store.all("SELECT slug,name,price_cents FROM products WHERE slug LIKE 'hermes-%' AND slug!='hermes-max' AND active=1 ORDER BY price_cents").map(p=>{
    const price=Number(p.price_cents),off=pct(price,DISCOUNT_PCT[p.slug]||0),paid=price-off;
    return {slug:p.slug,name:String(p.name).replace(/^(?:Hermes|HIDRA) Optimizer · /,""),price,paid,rate:RATE_PCT[p.slug]||0,commission:pct(paid,RATE_PCT[p.slug]||0)};
  });
}
function settle(now=Date.now()){
  // Compra desfeita: a liberar → cancelada; já liberada → estornada (estorno do Pix do depósito, até 80 dias depois).
  // Os dias de bônus são lidos das comissões liberadas (hermes-licenca.bonusOrders): saem junto. Só escreve se houver o que mudar.
  const undone=store.all(`SELECT c.id,c.status,c.discord_id FROM affiliate_commissions c
    WHERE c.status IN ('a_liberar','liberada') AND c.order_id IS NOT NULL AND (
      EXISTS(SELECT 1 FROM orders o WHERE o.id=c.order_id AND o.status IN ('refunded','cancelled'))
      OR EXISTS(SELECT 1 FROM wallet_spends w WHERE w.order_id=c.order_id AND w.reverted_at IS NOT NULL))`);
  const due=store.all("SELECT id,discord_id FROM affiliate_commissions WHERE status='a_liberar' AND release_at<=?",now);
  if(!undone.length&&!due.length)return 0;
  store.tx(()=>{
    for(const c of undone){
      const to=c.status==='liberada'?'estornada':'cancelada';
      if(store.run("UPDATE affiliate_commissions SET status=?,settled_at=CURRENT_TIMESTAMP WHERE id=? AND status=?",to,c.id,c.status).changes)
        store.audit("afiliado."+to,c.id,c.discord_id,"");
    }
    for(const c of due){
      if(store.run("UPDATE affiliate_commissions SET status='liberada',settled_at=CURRENT_TIMESTAMP WHERE id=? AND status='a_liberar'",c.id).changes)
        store.audit("afiliado.liberada",c.id,c.discord_id,"");
    }
  });
  return undone.length+due.length;
}

/** Venda do Hidra a organizador de fora, registrada pela staff (no Cofre): 30% para quem trouxe. */
function recordHidraSale({code,amountCents,buyerLabel,actor,now=Date.now()}){
  const aff=ownerOf(code);
  if(!aff)throw new Error("Código não encontrado.");
  const paid=Number(amountCents);
  if(!Number.isSafeInteger(paid)||paid<100||paid>10000000)throw new Error("Valor da venda inválido (R$ 1 a R$ 100.000).");
  const label=String(buyerLabel??"").replace(/[\u0000-\u001f\u007f]/g," ").trim().slice(0,80);
  if(label.length<2)throw new Error("Informe quem comprou (organizador).");
  const rate=RATE_PCT.hidra;
  const r=store.run(`INSERT INTO affiliate_commissions(discord_id,buyer_label,product,paid_cents,rate_pct,amount_cents,release_at,actor)
    VALUES(?,?,'hidra',?,?,?,?,?)`,aff,label,paid,rate,pct(paid,rate),now+HOLD_MS,String(actor||"staff"));
  const id=Number(r.lastInsertRowid);
  store.audit("afiliado.hidra",id,String(actor||"staff"),JSON.stringify({afiliado:aff,valor:paid,quem:label}));
  return id;
}

/** Cancela uma comissão que ainda não foi liberada (venda desfeita). */
function cancel(id,actor){
  const c=store.row("SELECT status FROM affiliate_commissions WHERE id=?",Number(id));
  if(!c)throw new Error("Comissão não encontrada.");
  if(c.status==="liberada")throw new Error("Essa comissão já foi liberada.");
  if(c.status==="cancelada")return false;
  store.run("UPDATE affiliate_commissions SET status='cancelada',settled_at=CURRENT_TIMESTAMP,actor=? WHERE id=? AND status='a_liberar'",String(actor||"staff"),Number(id));
  store.audit("afiliado.cancelada",Number(id),String(actor||"staff"),"");
  return true;
}

/** Totais em centavos para o saldo: liberadas (entram no saldo) e a liberar (aparecem à parte). */
function totals(discordId){
  const r=store.row(`SELECT COALESCE(SUM(CASE WHEN status='liberada' THEN amount_cents END),0) released,
    COALESCE(SUM(CASE WHEN status='a_liberar' THEN amount_cents END),0) pending FROM affiliate_commissions WHERE discord_id=?`,String(discordId));
  return {released:Number(r.released),pending:Number(r.pending)};
}

/** O que a aba Hermes & Hidra mostra. */
function summary(discordId){
  settle();
  const t=totals(discordId);
  const k=store.row(`SELECT COUNT(*) sales,COALESCE(SUM(CASE WHEN status='liberada' THEN bonus_days END),0) days
    FROM affiliate_commissions WHERE discord_id=? AND status NOT IN ('cancelada','estornada')`,String(discordId));
  const rows=store.all(`SELECT c.*,u.display_name buyer_name FROM affiliate_commissions c
    LEFT JOIN user_accounts u ON u.discord_id=c.buyer_discord_id WHERE c.discord_id=? ORDER BY c.id DESC LIMIT 60`,String(discordId));
  return {code:codeOf(discordId),released:t.released,pending:t.pending,sales:Number(k.sales),bonusDays:Number(k.days),rows};
}

/** Lista para o Cofre: vendas do Hidra e comissões ainda a liberar. */
function staffList(){
  return store.all(`SELECT c.*,u.display_name name,u.affiliate_code code FROM affiliate_commissions c
    LEFT JOIN user_accounts u ON u.discord_id=c.discord_id
    WHERE c.product='hidra' OR c.status='a_liberar' ORDER BY c.id DESC LIMIT 60`);
}

module.exports={cupomUsado,termsAcceptedAt,usarCupom,CUPONS,termsAccepted,acceptTerms,planTable,normalize,codeOf,ownerOf,quote,recordSale,beneficiary,settle,recordHidraSale,cancel,totals,summary,staffList,DISCOUNT_PCT,RATE_PCT,BONUS_DAYS,HOLD_MS};
