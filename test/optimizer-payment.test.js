"use strict";
// Fase 11: pagamento do Otimizador (sem dinheiro real). Testa as checagens
// financeiras, a geração do código na confirmação, idempotência, estorno, e o
// roteamento do webhook pedido vs inscrição.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bhc-opay-"));
process.env.DB_PATH=path.join(temp,"o.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_GUILD_ID="3333333333333333333";
// Fixa as credenciais de teste ANTES de carregar config (dotenv não sobrescreve
// o que já está no ambiente). Modo "test" => live_mode esperado = false.
process.env.MP_COLLECTOR_ID="999";
process.env.MP_CREDENTIAL_MODE="test";

const community=require("../src/community");
const store=require("../src/store");
const lic=require("../src/licensing");
const {createWebhookProcessor}=require("../src/webhook-processor");

const ana="2222222222222222222";
let productId;
function paid(orderId,overrides={}){
  return {id:"pay-"+orderId+"-"+(overrides.tag||"a"),external_reference:lic.ORDER_REF(orderId),
    status:"approved",transaction_amount:15,currency_id:"BRL",live_mode:false,
    collector_id:"999",fee_details:[],transaction_details:{net_received_amount:14.5},...overrides};
}
test.before(()=>{
  community.syncDiscordProfile({id:ana,username:"ana",global_name:"Ana",avatar:null});
  productId=lic.createProduct({slug:"otimizador-pro",name:"Otimizador PRO",priceCents:1500}).id;
});
test.after(()=>{store.db.close();fs.rmSync(temp,{recursive:true,force:true});});

test("pagamento aprovado gera o código uma vez; repetido não gera outro",()=>{
  const o=lic.createOrder(ana,"otimizador-pro");
  const r1=lic.applyVerifiedOrderPayment(paid(o.id));
  assert.equal(r1.kind,"code-issued");
  assert.match(r1.code,/^VOID-/);
  assert.equal(lic.order(o.id).status,"paid");
  const r2=lic.applyVerifiedOrderPayment(paid(o.id));
  assert.equal(r2.kind,"unchanged");
  assert.equal(r2.code,undefined,"webhook repetido não devolve o código de novo");
  assert.equal(store.row("SELECT COUNT(*) n FROM license_codes WHERE order_id=?",o.id).n,1);
});

test("estorno revoga o código do pedido",()=>{
  const o=lic.createOrder(ana,"otimizador-pro");
  lic.applyVerifiedOrderPayment(paid(o.id));
  const rev=lic.applyVerifiedOrderPayment(paid(o.id,{status:"refunded"}));
  assert.equal(rev.kind,"revoked");
  assert.equal(lic.codeStatusByOrder(o.id).status,"revoked");
});

test("valor, moeda ou modo errados vão para revisão e NÃO geram código",()=>{
  const o=lic.createOrder(ana,"otimizador-pro");
  assert.equal(lic.applyVerifiedOrderPayment(paid(o.id,{transaction_amount:9.99})).kind,"review");
  assert.equal(lic.applyVerifiedOrderPayment(paid(o.id,{currency_id:"USD"})).kind,"review");
  assert.equal(lic.applyVerifiedOrderPayment(paid(o.id,{live_mode:true})).kind,"review","modo produção com credencial de teste");
  assert.equal(lic.codeStatusByOrder(o.id),null,"nada foi emitido");
});

test("referência de outro tipo é ignorada (não é do Otimizador)",()=>{
  assert.equal(lic.applyVerifiedOrderPayment({external_reference:"wc-reg-5",status:"approved"}).kind,"ignored");
  assert.equal(lic.applyVerifiedOrderPayment({external_reference:"",status:"approved"}).kind,"ignored");
  assert.equal(lic.applyVerifiedOrderPayment({external_reference:"wc-order-99999",status:"approved",transaction_amount:15,currency_id:"BRL",live_mode:false}).kind,"review","pedido inexistente");
});

test("o processador de webhook roteia pedido para o Otimizador e avisa (DM/log)",async()=>{
  const o=lic.createOrder(ana,"otimizador-pro");
  const notified=[];
  const fakeMp={payment:async id=>paid(o.id,{id}),order:async()=>({})};
  const process=createWebhookProcessor({store,mp:fakeMp,licensing:lic,
    notifyPayment:async r=>{notified.push(r);},log:()=>{}});
  const ev=store.enqueueWebhook({topic:"payment",resourceId:"pay-"+o.id,requestId:"req-1",payload:{data:{id:"pay-"+o.id}}});
  const result=await process(ev.id);
  assert.equal(result.kind,"code-issued");
  assert.equal(notified.length,1);
  assert.equal(notified[0].order.id,o.id);
  assert.match(notified[0].code,/^VOID-/,"a DM recebe o código");
  assert.equal(lic.codeStatusByOrder(o.id).status,"active");
});

test("inscrição continua indo pelo fluxo antigo (não vira pedido)",async()=>{
  // Referência wc-reg- não é tratada pelo licensing; o store recebe (e ignora, pois não existe).
  const r=lic.applyVerifiedOrderPayment({external_reference:"wc-reg-123",status:"approved"});
  assert.equal(r.kind,"ignored");
  const viaStore=store.applyVerifiedPayment({external_reference:"wc-reg-123",status:"approved"});
  assert.equal(viaStore.kind,"review","store trata referência de inscrição (inexistente -> review)");
});

// Rodada de testes de pagamento (2026-12-19): webhook morto não pode deixar pedido pago sem licença.
test("conferência de pedidos do MP libera a licença quando o webhook se perdeu",async()=>{
  const {reconcileMpOrders}=require("../src/reconciliation");
  const o=lic.createOrder(ana,"otimizador-pro");
  store.run("UPDATE orders SET checkout_url=? WHERE id=?","https://www.mercadopago.com.br/checkout/v1/redirect?pref_id=x",o.id);
  const outro=lic.createOrder(ana,"otimizador-pro"); // sem link do MP (Stripe/carteira): não é consultado
  const asked=[];
  const mp={
    async searchByReference(ref){asked.push(ref);return ref===lic.ORDER_REF(o.id)?[{id:"pay-"+o.id+"-a",status:"approved"},{id:"x",status:"pending"}]:[];},
    async payment(id){return paid(o.id);}
  };
  const avisos=[];
  const r1=await reconcileMpOrders({store,mp,licensing:lic,notify:async res=>avisos.push(res.kind)});
  assert.equal(r1.issued,1);
  assert.deepEqual(asked,[lic.ORDER_REF(o.id)]);
  assert.equal(lic.order(o.id).status,"paid");
  assert.equal(lic.order(outro.id).status,"pending");
  assert.deepEqual(avisos,["code-issued"]);
  const r2=await reconcileMpOrders({store,mp,licensing:lic,notify:async res=>avisos.push(res.kind)});
  assert.equal(r2.orders,0,"pedido pago sai da fila");
  assert.equal(store.row("SELECT COUNT(*) n FROM license_codes WHERE order_id=?",o.id).n,1);
});

test("quem já tem o HIDRA MAX não cria pedido de outro plano do HIDRA (nenhuma cobrança)",()=>{
  const bia="4444444444444444444";
  community.syncDiscordProfile({id:bia,username:"bia",global_name:"Bia",avatar:null});
  if(!lic.product("hermes-max"))lic.createProduct({slug:"hermes-max",name:"HIDRA MAX",priceCents:38000});
  if(!lic.product("hermes-15-dias"))lic.createProduct({slug:"hermes-15-dias",name:"15 dias",priceCents:2190});
  lic.createOrder(bia,"hermes-15-dias"); // antes do vitalício: pode
  const max=lic.createOrder(bia,"hermes-max");
  lic.confirmOrderPayment(max.id,"pay-max-bia");
  assert.throws(()=>lic.createOrder(bia,"hermes-max"),/já tem o plano vitalício/);
  assert.throws(()=>lic.createOrder(bia,"hermes-15-dias"),/já tem o plano vitalício/);
  assert.ok(lic.createOrder(bia,"otimizador-pro"),"outros produtos seguem normais");
});
