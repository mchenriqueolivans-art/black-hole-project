"use strict";
/*
 * Stripe (dono, 2026-12-19): cart\u00e3o internacional na loja do HIDRA (Optimizer e Security).
 *  - O comprador paga na p\u00e1gina do pr\u00f3prio Stripe (Checkout hospedado). O site nunca v\u00ea dado de cart\u00e3o.
 *  - Pre\u00e7o em reais; o Adaptive Pricing da conta mostra a moeda local de quem compra de fora.
 *  - O aviso (webhook) vem assinado (Stripe-Signature) e o site confere tudo de novo na API antes de
 *    mexer no pedido. Estorno ou contesta\u00e7\u00e3o derruba a licen\u00e7a na hora.
 * Vari\u00e1veis na Square: STRIPE_ENABLED=true, STRIPE_SECRET_KEY (sk_live_... ou rk_live_...),
 * STRIPE_WEBHOOK_SECRET (whsec_..., do destino /webhooks/stripe). Chave sk_test_ s\u00f3 para teste.
 */
const crypto=require("node:crypto");
const store=require("./store");
const {config}=require("./config");

const API="https://api.stripe.com/v1";
// Tira espa\u00e7os e aspas coladas por engano no painel da Square (dono, 2026-12-19).
const envClean=n=>String(process.env[n]||"").trim().replace(/^(["'])(.*)\1$/s,"$2").trim();
const key=()=>envClean("STRIPE_SECRET_KEY");
const hookSecret=()=>envClean("STRIPE_WEBHOOK_SECRET");
const ORDER_REF=/^wc-order-(\d{1,15})$/;
const SESSION_ID=/^cs_(live|test)_[A-Za-z0-9]{8,200}$/;
const PI_ID=/^pi_[A-Za-z0-9]{8,64}$/;
const CHARGE_ID=/^(ch|py)_[A-Za-z0-9]{8,64}$/;
const DISPUTE_ID=/^dp_[A-Za-z0-9]{8,64}$/;
const EVENT_ID=/^evt_[A-Za-z0-9]{8,64}$/;
const TOLERANCE_S=300;

/** O que falta para o Stripe funcionar (lista vazia = pronto). */
function issues(){
  const out=[];
  if(envClean("STRIPE_ENABLED").toLowerCase()!=="true")out.push("STRIPE_ENABLED n\u00e3o est\u00e1 ativo.");
  if(!/^(sk|rk)_(live|test)_[A-Za-z0-9]{10,}$/.test(key()))out.push("STRIPE_SECRET_KEY ausente ou inv\u00e1lida.");
  if(!/^whsec_[A-Za-z0-9+/=]{16,}$/.test(hookSecret()))out.push("STRIPE_WEBHOOK_SECRET ausente (whsec_...).");
  if(!/^https:\/\//.test(config.publicBaseUrl||""))out.push("PUBLIC_BASE_URL HTTPS ausente.");
  return out;
}
const ready=()=>issues().length===0;
const testMode=()=>/_test_/.test(key());

class StripeError extends Error{constructor(message,{status=0}={}){super(message);this.status=status;}}

/** Corpo no formato do Stripe (a[b][0][c]=v). */
function form(obj,prefix="",out=new URLSearchParams()){
  for(const [k,v] of Object.entries(obj||{})){
    if(v===undefined||v===null)continue;
    const name=prefix?`${prefix}[${k}]`:k;
    if(Array.isArray(v))v.forEach((item,i)=>typeof item==="object"?form(item,`${name}[${i}]`,out):out.append(`${name}[${i}]`,String(item)));
    else if(typeof v==="object")form(v,name,out);
    else out.append(name,String(v));
  }
  return out;
}

async function request(method,endpoint,body,{fetcher=fetch,idempotencyKey}={}){
  if(!key())throw new StripeError("Stripe sem chave configurada.");
  const headers={Authorization:"Bearer "+key(),"User-Agent":"BLACK HOLE CUP"};
  if(body)headers["Content-Type"]="application/x-www-form-urlencoded";
  if(idempotencyKey)headers["Idempotency-Key"]=String(idempotencyKey);
  let response;
  try{response=await fetcher(API+endpoint,{method,headers,body:body?form(body).toString():undefined,signal:AbortSignal.timeout(16000)});}
  catch{throw new StripeError("Stripe n\u00e3o respondeu.");}
  const data=await response.json().catch(()=>({}));
  if(!response.ok){
    // S\u00f3 o tipo e o c\u00f3digo do erro (sem e-mail, nome ou n\u00fameros de quem paga).
    const e=data&&data.error||{};
    console.error("[Stripe]",method,endpoint.split("?")[0],"HTTP",response.status,String(e.type||"").slice(0,40),String(e.code||"").slice(0,60));
    throw new StripeError(`Falha no Stripe (HTTP ${response.status}${e.code?" "+String(e.code).slice(0,60):""}).`,{status:response.status});
  }
  return data;
}

/** Pagamento no cart\u00e3o (Stripe) de um pedido da loja: devolve a p\u00e1gina de pagamento do Stripe. */
async function checkoutOrderCard(product,orderRow,{discordId,backUrl},opts={}){
  if(!ready())throw new Error("Cart\u00e3o internacional ainda n\u00e3o est\u00e1 ligado.");
  const ref="wc-order-"+Number(orderRow.id);
  const name=String(product&&product.name||"HIDRA").replace(/^Hermes Optimizer/,"HIDRA Optimizer").slice(0,200);
  const back=/^\/[A-Za-z0-9/_?=&%.-]*$/.test(String(backUrl||""))?String(backUrl):"/loja";
  const body={
    mode:"payment",
    client_reference_id:ref,
    line_items:[{quantity:1,price_data:{currency:"brl",unit_amount:Number(orderRow.price_cents),product_data:{name}}}],
    metadata:{order:ref,discord:String(discordId)},
    payment_intent_data:{description:name+" \u00b7 pedido #"+Number(orderRow.id),metadata:{order:ref}},
    success_url:config.publicBaseUrl+"/pagamento/sucesso",
    cancel_url:config.publicBaseUrl+back,
    locale:"auto",
    submit_type:"pay"
  };
  const s=await request("POST","/checkout/sessions",body,{...opts,idempotencyKey:ref+"-"+Number(orderRow.price_cents)});
  const url=String(s&&s.url||"");
  let host="";try{host=new URL(url).hostname;}catch{}
  if(!SESSION_ID.test(String(s&&s.id||""))||!/^https:\/\//.test(url)||host!=="checkout.stripe.com"){
    console.error("[Stripe] sess\u00e3o com formato inesperado, host",host||"(sem link)");
    throw new StripeError("Stripe devolveu um pagamento inv\u00e1lido.");
  }
  store.audit("stripe.sessao.criada",Number(orderRow.id),String(discordId),String(s.id));
  return {sessionId:String(s.id),url};
}

/* ---------- Webhook ---------- */

/** Confere o cabe\u00e7alho Stripe-Signature (HMAC-SHA256 de "t.corpo" com o segredo whsec_). */
function signatureOk(header,rawBody,{now=Date.now()}={}){
  const secret=hookSecret();
  if(!secret)return false;
  let t="";const v1=[];
  for(const part of String(header||"").split(",")){
    const i=part.indexOf("=");if(i<1)continue;
    const k=part.slice(0,i).trim(),v=part.slice(i+1).trim();
    if(k==="t")t=v;else if(k==="v1"&&/^[a-f0-9]{64}$/.test(v))v1.push(v);
  }
  if(!/^\d{9,11}$/.test(t)||!v1.length)return false;
  if(Math.abs(now/1000-Number(t))>TOLERANCE_S)return false;
  const want=crypto.createHmac("sha256",secret).update(t+"."+String(rawBody),"utf8").digest();
  return v1.some(sig=>crypto.timingSafeEqual(Buffer.from(sig,"hex"),want));
}

/** Valor do pedido em centavos de real. Com Adaptive Pricing o cliente pode pagar em outra moeda. */
function brlCents(s){
  const conv=s&&s.currency_conversion;
  if(conv&&String(conv.source_currency||"").toLowerCase()==="brl")return Number(conv.amount_total);
  return String(s&&s.currency||"").toLowerCase()==="brl"?Number(s.amount_total):NaN;
}
const piOf=x=>typeof x==="string"?x:String(x&&x.id||"");

/** Aplica uma sess\u00e3o do Checkout J\u00c1 conferida na API (nunca o corpo do webhook). */
function applyVerifiedSession(s){
  const licensing=require("./licensing");
  const m=ORDER_REF.exec(String(s&&s.client_reference_id||""));
  if(!m)return {kind:"ignored",reason:"unknown-reference"};
  const o=licensing.order(Number(m[1]));
  if(!o)return {kind:"review",reason:"unknown-order"};
  if(s.payment_status!=="paid")return {kind:"unchanged",order:o};
  const pi=piOf(s.payment_intent);
  if(!PI_ID.test(pi))return {kind:"review",reason:"no-payment-intent",order:o};
  const pid="stripe-"+pi;
  if(brlCents(s)!==Number(o.price_cents)){
    store.audit("order.payment.review",o.id,pid,JSON.stringify({stripe:true,moeda:s.currency,valor:s.amount_total}));
    return {kind:"review",reason:"amount",order:o};
  }
  if(o.status==="refunded"||o.status==="cancelled"){
    const again=o.payment_id===pid;
    store.audit("order.payment.review",o.id,pid,again?"pago-apos-estorno":"stale-after-reversal");
    return {kind:"review",reason:again?"pago-apos-estorno":"stale-after-reversal",order:o};
  }
  if(o.payment_id&&o.payment_id!==pid){store.audit("order.payment.review",o.id,pid,"second-payment");return {kind:"review",reason:"second-payment",order:o};}
  const res=licensing.confirmOrderPayment(o.id,pid);
  if(res.generated){
    try{const pr=store.row("SELECT slug FROM products WHERE id=?",o.product_id);
      require("./afiliados-hh").recordSale(res.order,{buyerId:o.discord_id,affiliateId:o.affiliate_discord_id||null,slug:pr&&pr.slug});}
    catch(e){store.audit("afiliado.comissao.erro",o.id,"system",String(e&&e.message||e).slice(0,120));}
  }
  return res.generated?{kind:"code-issued",order:res.order,code:res.code}:{kind:"unchanged",order:res.order};
}

/** Cobran\u00e7a conferida na API: estorno (total ou parcial) ou contesta\u00e7\u00e3o derruba a licen\u00e7a do pedido. */
function applyVerifiedCharge(ch,{disputeStatus=""}={}){
  const licensing=require("./licensing");
  const pi=piOf(ch&&ch.payment_intent);
  if(!PI_ID.test(pi))return {kind:"ignored"};
  const pid="stripe-"+pi;
  const row=store.row("SELECT id FROM orders WHERE payment_id=?",pid);
  if(!row)return {kind:"ignored",reason:"unknown-payment"};
  const o=licensing.order(row.id);
  if(disputeStatus==="won"){
    store.audit("order.payment.review",o.id,pid,"chargeback-revertido");
    return {kind:"review",reason:"chargeback-revertido",order:o};
  }
  const undo=ch.refunded===true||Number(ch.amount_refunded)>0||ch.disputed===true;
  if(!undo)return {kind:"unchanged",order:o};
  // O estado da cobran\u00e7a vai junto (valor estornado e se h\u00e1 contesta\u00e7\u00e3o): a confer\u00eancia de hora em hora usa
  // isso para n\u00e3o derrubar de novo uma licen\u00e7a devolvida pela staff, mas ainda derrubar se vier estorno/contesta\u00e7\u00e3o NOVA.
  const why=(ch.disputed?"stripe:contestacao":"stripe:estorno")+":"+Math.max(0,Math.trunc(Number(ch.amount_refunded)||0))+":"+(ch.disputed?1:0);
  const revoked=licensing.revokeForOrder(o.id,why);
  return {kind:revoked?"revoked":"unchanged",order:licensing.order(o.id)};
}

const SESSION_EVENTS=new Set(["checkout.session.completed","checkout.session.async_payment_succeeded"]);
const CHARGE_EVENTS=new Set(["charge.refunded","charge.dispute.created","charge.dispute.closed"]);

/** Webhook: s\u00f3 usa o tipo e o id do evento; o resto vem da API do Stripe. */
async function processEvent(ev,opts={}){
  const type=String(ev&&ev.type||"");
  const obj=ev&&ev.data&&ev.data.object||{};
  if(SESSION_EVENTS.has(type)){
    const id=String(obj.id||"");
    if(!SESSION_ID.test(id))return {kind:"ignored"};
    const s=await request("GET","/checkout/sessions/"+id,null,opts);
    return applyVerifiedSession(s);
  }
  if(CHARGE_EVENTS.has(type)){
    let chargeId=String(type==="charge.refunded"?obj.id:obj.charge||"");
    let disputeStatus="";
    if(type!=="charge.refunded"){
      const did=String(obj.id||"");
      if(!DISPUTE_ID.test(did))return {kind:"ignored"};
      const d=await request("GET","/disputes/"+did,null,opts);
      chargeId=piOf(d&&d.charge);disputeStatus=String(d&&d.status||"");
    }
    if(!CHARGE_ID.test(chargeId))return {kind:"ignored"};
    const ch=await request("GET","/charges/"+chargeId,null,opts);
    return applyVerifiedCharge(ch,{disputeStatus});
  }
  return {kind:"ignored"};
}

// Entrega "pelo menos uma vez": o mesmo evento n\u00e3o roda duas vezes seguidas.
const seen=new Map();
function firstTime(eventId){
  const id=String(eventId||"");if(!EVENT_ID.test(id))return true;
  if(seen.has(id))return false;
  seen.set(id,Date.now());
  if(seen.size>2000)for(const k of [...seen.keys()].slice(0,1000))seen.delete(k);
  return true;
}
function forget(eventId){seen.delete(String(eventId||""));}

/*
 * Confer\u00eancia sozinha: mesmo sem aviso, a cada 5 minutos o site pergunta ao Stripe pelos pedidos de cart\u00e3o
 * internacional abertos (3 dias); a cada hora, pelos pagos nos \u00faltimos 120 dias (estorno/contesta\u00e7\u00e3o).
 */
// Pedido pago de novo depois de o Stripe derrub\u00e1-lo = a staff devolveu (disputa ganha, estorno de cortesia). A cobran\u00e7a
// continua marcada como contestada/estornada; s\u00f3 derruba de novo se o estado piorou desde a \u00faltima revoga\u00e7\u00e3o
// (mais valor estornado ou contesta\u00e7\u00e3o nova). Rodada de testes de pagamento, 2026-12-19.
function alreadyHandled(orderId,ch){
  const last=store.row("SELECT metadata FROM audit_logs WHERE event='license.revoked' AND entity_id=? AND metadata LIKE 'stripe:%' ORDER BY id DESC LIMIT 1",Number(orderId));
  const m=last&&/^stripe:[a-z]+:(\d+):([01])$/.exec(String(last.metadata||""));
  if(!m)return false;
  return Math.trunc(Number(ch.amount_refunded)||0)<=Number(m[1])&&(ch.disputed?1:0)<=Number(m[2]);
}
async function reconcile({full=false,opts={}}={}){
  if(!ready())return {skipped:true};
  const out=[];
  const pend=store.all(`SELECT id,checkout_url FROM orders WHERE status='pending' AND checkout_url LIKE 'https://checkout.stripe.com/%'
    AND created_at>datetime('now','-3 days') ORDER BY id DESC LIMIT 50`);
  for(const o of pend){
    const m=/\/(cs_(?:live|test)_[A-Za-z0-9]{8,200})/.exec(String(o.checkout_url));
    if(!m)continue;
    try{const s=await request("GET","/checkout/sessions/"+m[1],null,opts);if(s&&s.payment_status==="paid")out.push(applyVerifiedSession(s));}
    catch(e){console.error("[Stripe] conferir pedido",o.id,String(e&&e.message||e).slice(0,120));}
  }
  if(full){
    const paid=store.all(`SELECT id,payment_id p FROM orders WHERE payment_id LIKE 'stripe-pi_%' AND status='paid'
      AND COALESCE(paid_at,created_at)>datetime('now','-120 days') ORDER BY id DESC LIMIT 200`);
    for(const row of paid){
      const pi=String(row.p).slice(7);if(!PI_ID.test(pi))continue;
      try{
        const p=await request("GET","/payment_intents/"+pi+"?expand[]=latest_charge",null,opts);
        const ch=p&&typeof p.latest_charge==="object"?p.latest_charge:null;
        if(ch&&(ch.refunded||Number(ch.amount_refunded)>0||ch.disputed)&&!alreadyHandled(row.id,ch))out.push(applyVerifiedCharge(ch));
      }catch(e){console.error("[Stripe] conferir pago",pi,String(e&&e.message||e).slice(0,120));}
    }
  }
  return {results:out.filter(Boolean)};
}
let timers=null;
function startReconcile(notify){
  if(timers)return timers;
  // S\u00f3 diz O QUE falta, nunca o valor (dono, 2026-12-19).
  if(envClean("STRIPE_ENABLED")||key()||hookSecret())console.log(ready()?"[Stripe] ligado ("+(testMode()?"teste":"produ\u00e7\u00e3o")+").":"[Stripe] desligado: "+issues().join(" "));
  let busy=false,n=0;
  const tick=async()=>{
    if(busy||!ready())return;busy=true;
    try{
      const {results=[]}=await reconcile({full:n++%12===0});
      for(const r of results)if(r.order&&["code-issued","revoked","review"].includes(r.kind)&&notify)await notify(r).catch(()=>{});
    }catch(e){console.error("[Stripe] confer\u00eancia",String(e&&e.message||e).slice(0,160));}
    finally{busy=false;}
  };
  const first=setTimeout(tick,25000);first.unref();
  const t=setInterval(tick,5*60000);t.unref();
  timers={stop(){clearTimeout(first);clearInterval(t);}};
  return timers;
}

module.exports={issues,ready,testMode,request,checkoutOrderCard,signatureOk,applyVerifiedSession,applyVerifiedCharge,
  processEvent,firstTime,forget,reconcile,startReconcile,StripeError,_test:{form,brlCents}};
