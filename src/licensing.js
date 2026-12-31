"use strict";
/*
 * BLACK HOLE — loja do Otimizador / licenças por código (Plano Mestre, Fase 10).
 *
 * REGRA CENTRAL (anti-burla):
 *  - O código NÃO existe pronto. É gerado SÓ quando o pagamento é confirmado
 *    (confirmOrderPayment, chamada pelo webhook autêntico do Mercado Pago).
 *  - Guardamos apenas o HASH do código (SHA-256), nunca o texto. O texto é
 *    mostrado UMA vez (na geração) e some.
 *  - Uso único, preso ao pedido. Webhook repetido NÃO gera segundo código
 *    (UNIQUE(order_id) + verificação em transação).
 *  - Estorno/chargeback revoga o código.
 *  - Resgate e validação SÓ no servidor (redeemCode).
 *
 * Este módulo não fala com o Mercado Pago nem libera pagamento: ele recebe a
 * confirmação já verificada e cuida do código. Pagamentos reais seguem
 * desligados (MP_PAYMENTS_ENABLED=false) até a Fase 11.
 */
const crypto=require("node:crypto");
const store=require("./store");
const community=require("./community");
const {config}=require("./config");

const ORDER_REF=id=>`wc-order-${id}`;
function moneyCents(value){
  if(typeof value==="number"&&Number.isFinite(value)) return Math.round(value*100);
  return null;
}

// Alfabeto sem caracteres ambíguos (0/O, 1/I/L). 4-4-4 com prefixo VOID.
const ALPHABET="ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const GROUPS=3,PER_GROUP=4;

function randomBlock(){
  let out="";
  for(let i=0;i<PER_GROUP;i++) out+=ALPHABET[crypto.randomInt(ALPHABET.length)];
  return out;
}
function generatePlainCode(){
  return "VOID-"+Array.from({length:GROUPS},randomBlock).join("-");
}
/** Normaliza para comparação: maiúsculas, só A–Z/0–9. "void-abcd..." == "VOIDABCD...". */
function normalize(code){
  return String(code||"").toUpperCase().replace(/[^A-Z0-9]/g,"");
}
/**
 * Parte significativa do código: os 12 caracteres, SEM o prefixo "VOID".
 * O alfabeto exclui O/I, então um código de 12 nunca começa com "VOID";
 * assim dá para aceitar o código com OU sem o prefixo ("VOID-XXXX..." ou só
 * os 12 caracteres das células).
 */
function canonical(code){
  const n=normalize(code);
  return n.length>12&&n.startsWith("VOID")?n.slice(4):n;
}
function hashCode(code){
  return crypto.createHash("sha256").update(canonical(code)).digest("hex");
}
const validShape=code=>/^[A-Z0-9]{12}$/.test(canonical(code));
// O código de teste 0000-0000-0000 foi aposentado (2026-11-20): não existe mais código curinga.
const ZERO_TEST_HASH=hashCode("000000000000");

// ---- produtos --------------------------------------------------------------
const PRODUCT_CATEGORIES=Object.freeze(["otimizador","item","moeda"]);
function createProduct({slug,name,description="",priceCents,category="otimizador",actor=null}){
  const s=String(slug||"").toLowerCase().trim();
  if(!/^[a-z0-9-]{2,40}$/.test(s)) throw new Error("Slug do produto inválido (2–40, a–z, 0–9, hífen).");
  const nm=String(name||"").trim();
  if(nm.length<2||nm.length>80) throw new Error("Nome do produto deve ter entre 2 e 80 caracteres.");
  const price=Number(priceCents);
  if(!Number.isInteger(price)||price<0||price>10000000) throw new Error("Preço inválido.");
  const cat=String(category||"otimizador").toLowerCase().trim();
  if(!PRODUCT_CATEGORIES.includes(cat)) throw new Error("Categoria inválida (otimizador, item ou moeda).");
  const r=store.run("INSERT INTO products(slug,name,description,price_cents,category) VALUES(?,?,?,?,?)",s,nm,String(description||"").slice(0,500),price,cat);
  const id=Number(r.lastInsertRowid);
  // Quem criou, com que preço (segurança, 2026-12-06): produto pago não muda sem trilha.
  store.audit("product.created",id,String(actor||"staff"),JSON.stringify({slug:s,price_cents:price,category:cat}));
  return product(id);
}
function product(idOrSlug){
  return typeof idOrSlug==="number"
    ? store.row("SELECT * FROM products WHERE id=?",idOrSlug)
    : store.row("SELECT * FROM products WHERE slug=?",String(idOrSlug));
}
function products({activeOnly=false}={}){
  return store.all(`SELECT * FROM products ${activeOnly?"WHERE active=1":""} ORDER BY id DESC`);
}
function setProductActive(id,active,actor=null){
  const before=product(Number(id));
  store.run("UPDATE products SET active=? WHERE id=?",active?1:0,Number(id));
  if(before)store.audit("product.active",Number(id),String(actor||"staff"),JSON.stringify({slug:before.slug,de:before.active?1:0,para:active?1:0}));
  return product(Number(id));
}

// ---- pedidos ---------------------------------------------------------------
/** Cria um pedido PENDENTE. O pagamento (e o código) vêm depois, na confirmação. */
/** opts (só a compra pela carteira usa): desconto do código de afiliado HH, já calculado no servidor. */
function createOrder(discordId,slug,{discountCents=0,affiliateId=null}={}){
  if(!community.account(discordId)) throw new Error("Entre com Discord antes de comprar.");
  const p=product(slug);
  if(!p||!p.active) throw new Error("Produto indisponível.");
  // Rodada de testes de pagamento (2026-12-19): quem j\u00e1 tem um plano vital\u00edcio n\u00e3o paga de novo por nada.
  const owns=s=>Boolean(store.row("SELECT 1 FROM orders o JOIN products p ON p.id=o.product_id WHERE o.discord_id=? AND o.status='paid' AND p.slug=? LIMIT 1",String(discordId),s));
  if((p.slug==="hidra-controle-vitalicio"&&owns(p.slug))||(/^hermes-/.test(p.slug)&&owns("hermes-max")))
    throw new Error("Voc\u00ea j\u00e1 tem o plano vital\u00edcio: n\u00e3o precisa comprar de novo. Nenhuma cobran\u00e7a foi feita.");
  const discount=Number.isSafeInteger(discountCents)&&discountCents>0&&discountCents<p.price_cents?discountCents:0;
  const r=store.run("INSERT INTO orders(product_id,discord_id,status,price_cents,discount_cents,affiliate_discord_id) VALUES(?,?, 'pending', ?,?,?)",
    p.id,String(discordId),p.price_cents-discount,discount,affiliateId?String(affiliateId):null);
  const id=Number(r.lastInsertRowid);
  store.audit("order.created",id,String(discordId),p.slug);
  return order(id);
}
function order(id){ return store.row("SELECT * FROM orders WHERE id=?",Number(id)); }
function attachCheckout(orderId,{paymentId=null,checkoutUrl=null}={}){
  store.run("UPDATE orders SET payment_id=COALESCE(?,payment_id),checkout_url=COALESCE(?,checkout_url) WHERE id=?",
    paymentId?String(paymentId):null,checkoutUrl?String(checkoutUrl):null,Number(orderId));
  return order(orderId);
}
function myOrders(discordId){
  return store.all(`SELECT o.*,p.name product_name,p.slug product_slug,
    (SELECT status FROM license_codes WHERE order_id=o.id) code_status
    FROM orders o JOIN products p ON p.id=o.product_id
    WHERE o.discord_id=? ORDER BY o.id DESC LIMIT 50`,String(discordId));
}

/**
 * Confirma o pagamento de um pedido e gera o código UMA vez (idempotente).
 * Deve ser chamada só com uma confirmação JÁ verificada (webhook autêntico).
 * Retorna {order, code, generated}. `code` (texto) só vem quando é gerado agora.
 */
function confirmOrderPayment(orderId,paymentId){
  return store.tx(()=>{
    const o=order(orderId);
    if(!o) throw new Error("Pedido não encontrado.");
    if(o.status==="refunded"||o.status==="cancelled") throw new Error("Pedido não está apto a receber código.");
    // Idempotência: já existe código para este pedido? Então nada de novo.
    const existing=store.row("SELECT status FROM license_codes WHERE order_id=?",o.id);
    if(existing){
      if(o.status!=="paid") store.run("UPDATE orders SET status='paid',paid_at=COALESCE(paid_at,CURRENT_TIMESTAMP) WHERE id=?",o.id);
      return {order:order(o.id),code:null,generated:false};
    }
    // Gera um código único (tenta de novo no caso raríssimo de colisão de hash).
    let plain,hash;
    for(let attempt=0;attempt<5;attempt++){
      plain=generatePlainCode();hash=hashCode(plain);
      if(!store.row("SELECT 1 FROM license_codes WHERE code_hash=?",hash)) break;
      plain=null;
    }
    if(!plain) throw new Error("Falha ao gerar código único. Tente de novo.");
    store.run("UPDATE orders SET status='paid',payment_id=COALESCE(payment_id,?),paid_at=CURRENT_TIMESTAMP WHERE id=?",paymentId?String(paymentId):null,o.id);
    store.run("INSERT INTO license_codes(order_id,product_id,code_hash) VALUES(?,?,?)",o.id,o.product_id,hash);
    store.audit("license.issued",o.id,"system",String(paymentId||"").slice(0,80));
    // Compra paga conta como gasto no site: confere o bônus de R$ 4 de quem convidou (dono, 21 Dez 2026).
    require("./referrals").syncPlayer(o.discord_id);
    return {order:order(o.id),code:plain,generated:true};
  });
}

/** Estorno/chargeback: revoga o código e marca o pedido como estornado. */
function revokeForOrder(orderId,reason="refund"){
  return store.tx(()=>{
    const o=order(orderId);
    if(!o) return false;
    store.run("UPDATE orders SET status='refunded' WHERE id=?",o.id);
    // Pago com a carteira: o estorno devolve o valor ao saldo (dono, 2026-12-03).
    store.run("UPDATE wallet_spends SET reverted_at=CURRENT_TIMESTAMP WHERE order_id=? AND reverted_at IS NULL",o.id);
    // Taxa de criação já devolvida na carteira (campeonato apagado) e o Pix dela estornado: a devolução sai (19 Dez 2026).
    store.run(`UPDATE camp_dinheiro SET reverted_at=CURRENT_TIMESTAMP WHERE kind='taxa' AND reverted_at IS NULL
      AND tournament_id IN (SELECT tournament_id FROM campeonato_jogador WHERE order_id=?)`,o.id);
    const changed=store.run("UPDATE license_codes SET status='revoked' WHERE order_id=? AND status!='revoked'",o.id).changes;
    // Pedido que estava pago tamb\u00e9m registra (a staff pode ter devolvido s\u00f3 o pedido): a confer\u00eancia do Stripe l\u00ea este registro.
    if(changed||o.status!=="refunded") store.audit("license.revoked",o.id,"system",String(reason).slice(0,80));
    // Compra devolvida: se o gasto no site do comprador caiu abaixo de R$ 20, o bônus de quem convidou sai (21 Dez 2026).
    require("./referrals").syncPlayer(o.discord_id);
    return changed>0;
  });
}
function revokeForPayment(paymentId,reason="refund"){
  const o=store.row("SELECT id FROM orders WHERE payment_id=?",String(paymentId));
  return o?revokeForOrder(o.id,reason):false;
}

// ---- resgate ---------------------------------------------------------------
/**
 * Resgata um código. Valida no SERVIDOR, exige que esteja ativo, marca como
 * usado. Idempotência não se aplica: um código só pode ser usado uma vez.
 * Lança erro com mensagem amigável; nunca revela se o hash existe para outro estado.
 */
function redeemCode(plainCode,discordId){
  if(!validShape(plainCode)) throw new Error("Código inválido. Confira o formato VOID-XXXX-XXXX-XXXX.");
  if(!community.account(discordId)) throw new Error("Entre com Discord para resgatar.");
  const hash=hashCode(plainCode);
  if(hash===ZERO_TEST_HASH) throw new Error("Código inválido ou inexistente.");
  return store.tx(()=>{
    const code=store.row("SELECT lc.*,p.name product_name,p.slug product_slug FROM license_codes lc JOIN products p ON p.id=lc.product_id WHERE lc.code_hash=?",hash);
    if(!code) throw new Error("Código inválido ou inexistente.");
    if(code.status==="revoked") throw new Error("Este código foi revogado (ex.: estorno).");
    if(code.status==="used") throw new Error("Este código já foi resgatado.");
    store.run("UPDATE license_codes SET status='used',redeemed_at=CURRENT_TIMESTAMP,redeemed_by=? WHERE id=? AND status='active'",String(discordId),code.id);
    store.audit("license.redeemed",code.order_id,String(discordId),code.product_slug);
    return {product:{name:code.product_name,slug:code.product_slug},order_id:code.order_id};
  });
}

/**
 * Aplica um PAGAMENTO JÁ VERIFICADO de um pedido do Otimizador (Fase 11).
 * Chamada só pelo processador de webhook, com o recurso buscado na API.
 * Faz as MESMAS checagens financeiras das inscrições (valor, moeda, modo,
 * recebedor) antes de gerar/revogar o código. Idempotente.
 * Retorna {kind, order, code}. 'code' (texto) só vem quando é gerado agora,
 * para o bot mandar na DM.
 */
function applyVerifiedOrderPayment(payment){
  const match=/^wc-order-(\d+)$/.exec(String(payment&&payment.external_reference||""));
  if(!match) return {kind:"ignored",reason:"unknown-reference"};
  // Sem transação externa aqui: confirmOrderPayment/revokeForOrder abrem a sua
  // própria (e são idempotentes). As checagens abaixo são só leitura.
  const o=order(Number(match[1]));
  if(!o) return {kind:"review",reason:"unknown-order"};
  const paymentId=String(payment.id||"").trim();
  if(!/^[A-Za-z0-9_-]{1,96}$/.test(paymentId)){store.audit("order.payment.review",o.id,paymentId,"bad-payment-id");return {kind:"review",reason:"bad-payment-id",order:o};}
  const cents=moneyCents(payment.transaction_amount);
  const expectedLive=config.mpCredentialMode==="production";
  const receiverId=String(payment.collector_id??(payment.collector&&payment.collector.id)??payment.user_id??"");
  const receiverMismatch=Boolean(config.mpCollectorId)&&receiverId!==config.mpCollectorId;
  const financialMismatch=!Number.isSafeInteger(cents)||cents!==o.price_cents||payment.currency_id!=="BRL"||payment.live_mode!==expectedLive;
  if(receiverMismatch||financialMismatch){
    store.audit("order.payment.review",o.id,paymentId,JSON.stringify({receiverMismatch,financialMismatch,cents}));
    return {kind:"review",reason:receiverMismatch?"receiver-mismatch":"amount-currency-or-mode",order:order(o.id)};
  }
  if(payment.status==="approved"){
    if(o.status==="refunded"||o.status==="cancelled"){store.audit("order.payment.review",o.id,paymentId,"stale-after-reversal");return {kind:"review",reason:"stale-after-reversal",order:o};}
    // Segundo pagamento aprovado do MESMO pedido (link pago duas vezes): não passa calado.
    if(o.payment_id&&o.payment_id!==paymentId){store.audit("order.payment.review",o.id,paymentId,"second-payment");return {kind:"review",reason:"second-payment",order:o};}
    // confirmOrderPayment é idempotente: webhook repetido não gera 2º código.
    const res=confirmOrderPayment(o.id,paymentId);
    // Taxa REAL que o Mercado Pago cobrou nessa compra (Financeiro, 22 Dez 2026).
    {const taxa=require("./fin-taxas").taxaReal(payment);if(taxa!=null)store.run("UPDATE orders SET taxa_cents=? WHERE id=? AND taxa_cents IS NULL",taxa,o.id);}
    // Comissão do afiliado (2026-12-12): pedido pago por Pix/cartão também conta, igual à carteira.
    if(res.generated){
      try{const pr=store.row("SELECT slug FROM products WHERE id=?",o.product_id);
        require("./afiliados-hh").recordSale(res.order,{buyerId:o.discord_id,affiliateId:o.affiliate_discord_id||null,slug:pr&&pr.slug});}
      catch(e){store.audit("afiliado.comissao.erro",o.id,"system",String(e&&e.message||e).slice(0,120));}
    }
    return res.generated
      ?{kind:"code-issued",order:res.order,code:res.code}
      :{kind:"unchanged",order:res.order};
  }
  if(["refunded","charged_back"].includes(payment.status)){
    // Só revoga se foi estornado o pagamento que pagou o pedido (ou se o pedido nem tem pagamento
    // gravado). Devolver um pagamento em dobro não tira a licença de quem pagou.
    if(o.payment_id&&o.payment_id!==paymentId){store.audit("order.payment.review",o.id,paymentId,"refund-of-other-payment:"+payment.status);return {kind:"review",reason:"refund-of-other-payment",order:o};}
    const revoked=revokeForOrder(o.id,payment.status);
    return {kind:revoked?"revoked":"unchanged",order:order(o.id)};
  }
  return {kind:"unchanged",order:o};
}

/** Situação do código de um pedido (para a conta do comprador). */
function codeStatusByOrder(orderId){
  return store.row("SELECT status,created_at,redeemed_at FROM license_codes WHERE order_id=?",Number(orderId))||null;
}
/** Para o painel admin: lista códigos emitidos (sem o texto, que não é guardado). */
function issuedCodes({limit=100}={}){
  return store.all(`SELECT lc.id,lc.order_id,lc.status,lc.created_at,lc.redeemed_at,lc.redeemed_by,
    p.name product_name,o.discord_id,a.display_name buyer
    FROM license_codes lc JOIN products p ON p.id=lc.product_id
    JOIN orders o ON o.id=lc.order_id LEFT JOIN user_accounts a ON a.discord_id=o.discord_id
    ORDER BY lc.id DESC LIMIT ?`,Math.max(1,Math.min(500,Number(limit)||100)));
}

module.exports={generatePlainCode,normalize,hashCode,validShape,PRODUCT_CATEGORIES,
  createProduct,product,products,setProductActive,
  createOrder,order,attachCheckout,myOrders,confirmOrderPayment,
  revokeForOrder,revokeForPayment,applyVerifiedOrderPayment,ORDER_REF,
  redeemCode,codeStatusByOrder,issuedCodes};
