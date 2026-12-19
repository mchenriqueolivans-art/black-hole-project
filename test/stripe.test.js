"use strict";
// Stripe (dono, 2026-12-19): cart\u00e3o internacional na loja do HIDRA, aviso assinado e estorno.
const test=require("node:test");
const assert=require("node:assert/strict");
const crypto=require("node:crypto");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bh-stripe-")),"s.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup.com.br";
const store=require("../src/store");
const community=require("../src/community");
const lic=require("../src/licensing");
const stripe=require("../src/stripe");

const SECRET="whsec_"+"testeTESTE0123456789".repeat(2);
function ligar(){process.env.STRIPE_ENABLED="true";process.env.STRIPE_SECRET_KEY="sk_test_"+"Ab1".repeat(10);process.env.STRIPE_WEBHOOK_SECRET=SECRET;}
const bia="6500000000000000077";
community.syncDiscordProfile({id:bia,username:"bia",global_name:"Bia"});
lic.createProduct({slug:"hidra-stripe",name:"Hermes Optimizer Pro",priceCents:2990});
const ok=data=>async()=>({ok:true,status:200,json:async()=>data});
const sign=(raw,t=Math.floor(Date.now()/1000))=>`t=${t},v1=${crypto.createHmac("sha256",SECRET).update(t+"."+raw).digest("hex")}`;
const session=(o,extra={})=>({id:"cs_test_abc12345XYZ",client_reference_id:"wc-order-"+o.id,payment_status:"paid",currency:"brl",amount_total:o.price_cents,payment_intent:"pi_TESTE12345678",...extra});

test("desligado por padr\u00e3o; liga com chave, segredo do aviso e HTTPS",()=>{
  delete process.env.STRIPE_ENABLED;
  assert.equal(stripe.ready(),false);
  ligar();
  assert.equal(stripe.ready(),true);
  assert.equal(stripe.testMode(),true);
  process.env.STRIPE_SECRET_KEY="pk_live_"+"x".repeat(20);
  assert.equal(stripe.ready(),false,"chave public\u00e1vel n\u00e3o serve");
  ligar();process.env.STRIPE_WEBHOOK_SECRET="curto";
  assert.equal(stripe.ready(),false);
  ligar();
});

test("corpo no formato do Stripe",()=>{
  const f=stripe._test.form({mode:"payment",line_items:[{quantity:1,price_data:{currency:"brl",unit_amount:2990}}],metadata:{order:"wc-order-1"}});
  assert.equal(f.get("line_items[0][price_data][unit_amount]"),"2990");
  assert.equal(f.get("line_items[0][quantity]"),"1");
  assert.equal(f.get("metadata[order]"),"wc-order-1");
});

test("assinatura do aviso: s\u00f3 a certa e recente passa",()=>{
  ligar();
  const raw=JSON.stringify({id:"evt_123456789",type:"x"});
  assert.equal(stripe.signatureOk(sign(raw),raw),true);
  assert.equal(stripe.signatureOk(sign(raw),raw+" "),false,"corpo mexido");
  assert.equal(stripe.signatureOk(sign(raw,Math.floor(Date.now()/1000)-900),raw),false,"velho demais");
  assert.equal(stripe.signatureOk("t=1,v1=abc",raw),false);
  assert.equal(stripe.signatureOk("",raw),false);
});

test("cart\u00e3o: cria o Checkout em reais com o pedido e recusa link de fora",async()=>{
  ligar();
  const o=lic.createOrder(bia,"hidra-stripe");
  const calls=[];
  const fetcher=async(url,init)=>{calls.push({url,init});return {ok:true,status:200,json:async()=>({id:"cs_test_abc12345XYZ",url:"https://checkout.stripe.com/c/pay/cs_test_abc12345XYZ#x"})};};
  const r=await stripe.checkoutOrderCard(lic.product("hidra-stripe"),o,{discordId:bia,backUrl:"/loja/checkout?plano=hidra-stripe"},{fetcher});
  assert.match(r.url,/^https:\/\/checkout\.stripe\.com\//);
  const body=new URLSearchParams(calls[0].init.body);
  assert.equal(calls[0].url,"https://api.stripe.com/v1/checkout/sessions");
  assert.equal(body.get("client_reference_id"),"wc-order-"+o.id);
  assert.equal(body.get("line_items[0][price_data][currency]"),"brl");
  assert.equal(body.get("line_items[0][price_data][unit_amount]"),"2990");
  assert.equal(body.get("line_items[0][price_data][product_data][name]"),"HIDRA Optimizer Pro");
  assert.equal(body.get("cancel_url"),"https://blackholecup.com.br/loja/checkout?plano=hidra-stripe");
  assert.ok(calls[0].init.headers["Idempotency-Key"]);
  const evil=ok({id:"cs_test_abc12345XYZ",url:"https://evil.example/pay"});
  await assert.rejects(stripe.checkoutOrderCard(lic.product("hidra-stripe"),o,{discordId:bia},{fetcher:evil}));
});

test("aviso pago: confere na API e libera o c\u00f3digo uma vez",async()=>{
  ligar();
  const o=lic.createOrder(bia,"hidra-stripe");
  const seen=[];
  const fetcher=async url=>{seen.push(url);return {ok:true,status:200,json:async()=>session(o)};};
  // O corpo do aviso diz "pago" com outro pedido: o site s\u00f3 usa o id e pergunta ao Stripe.
  const ev={id:"evt_pago000001",type:"checkout.session.completed",data:{object:{id:"cs_test_abc12345XYZ",client_reference_id:"wc-order-999999"}}};
  const r=await stripe.processEvent(ev,{fetcher});
  assert.equal(seen[0],"https://api.stripe.com/v1/checkout/sessions/cs_test_abc12345XYZ");
  assert.equal(r.kind,"code-issued");
  assert.equal(lic.order(o.id).status,"paid");
  assert.equal(lic.order(o.id).payment_id,"stripe-pi_TESTE12345678");
  const again=await stripe.processEvent(ev,{fetcher});
  assert.equal(again.kind,"unchanged");
});

test("valor diferente vai para revis\u00e3o; moeda local (Adaptive Pricing) confere pelo valor em reais",async()=>{
  ligar();
  const o=lic.createOrder(bia,"hidra-stripe");
  const wrong=stripe.applyVerifiedSession(session(o,{amount_total:100}));
  assert.equal(wrong.kind,"review");
  assert.equal(lic.order(o.id).status,"pending");
  const usd=stripe.applyVerifiedSession(session(o,{currency:"usd",amount_total:599,payment_intent:"pi_USD1234567890",currency_conversion:{source_currency:"brl",amount_total:2990}}));
  assert.equal(usd.kind,"code-issued");
});

test("n\u00e3o pago ainda (boleto) n\u00e3o libera",()=>{
  ligar();
  const o=lic.createOrder(bia,"hidra-stripe");
  assert.equal(stripe.applyVerifiedSession(session(o,{payment_status:"unpaid",payment_intent:"pi_BOLETO1234567"})).kind,"unchanged");
  assert.equal(lic.order(o.id).status,"pending");
});

test("estorno e contesta\u00e7\u00e3o derrubam a licen\u00e7a; disputa ganha avisa o dono",async()=>{
  ligar();
  const o=lic.createOrder(bia,"hidra-stripe");
  stripe.applyVerifiedSession(session(o,{payment_intent:"pi_ESTORNO1234567"}));
  assert.equal(lic.order(o.id).status,"paid");
  const charge={id:"ch_ESTORNO1234567",payment_intent:"pi_ESTORNO1234567",refunded:true,amount_refunded:2990,disputed:false};
  const r=await stripe.processEvent({id:"evt_estorno0001",type:"charge.refunded",data:{object:{id:"ch_ESTORNO1234567"}}},{fetcher:ok(charge)});
  assert.equal(r.kind,"revoked");
  assert.equal(lic.order(o.id).status,"refunded");
  assert.equal(store.row("SELECT status FROM license_codes WHERE order_id=?",o.id).status,"revoked");

  const o2=lic.createOrder(bia,"hidra-stripe");
  stripe.applyVerifiedSession(session(o2,{payment_intent:"pi_DISPUTA1234567"}));
  const fetcher=async url=>url.includes("/disputes/")
    ?{ok:true,status:200,json:async()=>({id:"dp_DISPUTA1234567",charge:"ch_DISPUTA1234567",status:"needs_response"})}
    :{ok:true,status:200,json:async()=>({id:"ch_DISPUTA1234567",payment_intent:"pi_DISPUTA1234567",refunded:false,amount_refunded:0,disputed:true})};
  const d=await stripe.processEvent({id:"evt_disputa0001",type:"charge.dispute.created",data:{object:{id:"dp_DISPUTA1234567"}}},{fetcher});
  assert.equal(d.kind,"revoked");
  const won=async url=>url.includes("/disputes/")
    ?{ok:true,status:200,json:async()=>({id:"dp_DISPUTA1234567",charge:"ch_DISPUTA1234567",status:"won"})}
    :{ok:true,status:200,json:async()=>({id:"ch_DISPUTA1234567",payment_intent:"pi_DISPUTA1234567",disputed:true})};
  const w=await stripe.processEvent({id:"evt_disputa0002",type:"charge.dispute.closed",data:{object:{id:"dp_DISPUTA1234567"}}},{fetcher:won});
  assert.equal(w.kind,"review");
  assert.equal(w.reason,"chargeback-revertido");
});

test("confer\u00eancia sozinha acha o pedido pago pelo link do Checkout",async()=>{
  ligar();
  const o=lic.createOrder(bia,"hidra-stripe");
  lic.attachCheckout(o.id,{checkoutUrl:"https://checkout.stripe.com/c/pay/cs_test_RECON1234567#frag"});
  const fetcher=async url=>{
    if(url.includes("/checkout/sessions/cs_test_RECON1234567"))return {ok:true,status:200,json:async()=>session(o,{id:"cs_test_RECON1234567",payment_intent:"pi_RECON12345678"})};
    return {ok:true,status:200,json:async()=>({payment_status:"unpaid"})};
  };
  const {results}=await stripe.reconcile({opts:{fetcher}});
  assert.ok(results.some(r=>r.kind==="code-issued"&&r.order.id===o.id));
});

test("evento repetido roda uma vez s\u00f3",()=>{
  assert.equal(stripe.firstTime("evt_repetido0001"),true);
  assert.equal(stripe.firstTime("evt_repetido0001"),false);
  stripe.forget("evt_repetido0001");
  assert.equal(stripe.firstTime("evt_repetido0001"),true);
});

// Rodada de testes de pagamento (2026-12-19): licen\u00e7a devolvida pela staff n\u00e3o cai de novo na confer\u00eancia
// de hora em hora, mas um estorno NOVO (maior) ainda derruba.
test("confer\u00eancia: respeita a licen\u00e7a devolvida pela staff e ainda pega estorno novo",async()=>{
  ligar();
  const o=lic.createOrder(bia,"hidra-stripe");
  stripe.applyVerifiedSession(session(o,{payment_intent:"pi_DEVOLVIDA12345"}));
  let refunded=1000;
  const fetcher=async url=>({ok:true,status:200,json:async()=>url.includes("/payment_intents/pi_DEVOLVIDA12345")
    ?{id:"pi_DEVOLVIDA12345",latest_charge:{id:"ch_DEVOLVIDA12345",payment_intent:"pi_DEVOLVIDA12345",refunded:false,amount_refunded:refunded,disputed:false}}
    :{id:"x"}});
  await stripe.reconcile({full:true,opts:{fetcher}});
  assert.equal(lic.order(o.id).status,"refunded","estorno parcial derruba");
  store.run("UPDATE orders SET status='paid' WHERE id=?",o.id); // staff devolve
  await stripe.reconcile({full:true,opts:{fetcher}});
  assert.equal(lic.order(o.id).status,"paid","mesmo estorno n\u00e3o derruba de novo");
  refunded=2990;
  await stripe.reconcile({full:true,opts:{fetcher}});
  assert.equal(lic.order(o.id).status,"refunded","estorno novo derruba");
});

test("confer\u00eancia: devolvida duas vezes s\u00f3 cai de novo com estorno maior",async()=>{
  ligar();
  const o=lic.createOrder(bia,"hidra-stripe");
  stripe.applyVerifiedSession(session(o,{payment_intent:"pi_DUASVEZES12345"}));
  let refunded=500;
  const fetcher=async url=>({ok:true,status:200,json:async()=>url.includes("/payment_intents/pi_DUASVEZES12345")
    ?{id:"pi_DUASVEZES12345",latest_charge:{id:"ch_DUASVEZES12345",payment_intent:"pi_DUASVEZES12345",refunded:false,amount_refunded:refunded,disputed:false}}
    :{id:"x"}});
  await stripe.reconcile({full:true,opts:{fetcher}});
  store.run("UPDATE orders SET status='paid' WHERE id=?",o.id);
  refunded=900;
  await stripe.reconcile({full:true,opts:{fetcher}});
  assert.equal(lic.order(o.id).status,"refunded");
  store.run("UPDATE orders SET status='paid' WHERE id=?",o.id); // staff devolve de novo
  await stripe.reconcile({full:true,opts:{fetcher}});
  assert.equal(lic.order(o.id).status,"paid","n\u00e3o fica derrubando a cada hora");
});
