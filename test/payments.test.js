"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const crypto=require("node:crypto");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");

const temp=fs.mkdtempSync(path.join(os.tmpdir(),"wc-payments-"));
process.env.DB_PATH=path.join(temp,"payments.sqlite");

process.env.MP_PAYMENTS_ENABLED="false";
process.env.MP_ACCESS_TOKEN="APP_USR-test-only";
process.env.MP_WEBHOOK_SECRET="test-webhook-secret";
process.env.MP_COLLECTOR_ID="123456789";
process.env.MP_CREDENTIAL_MODE="production";
process.env.PUBLIC_BASE_URL="https://cup.example.com";
process.env.MP_WEBHOOK_URL="https://cup.example.com/webhooks/mercadopago";
process.env.MP_BRIDGE_BASE_URL="https://cup.example.com";
process.env.MP_BRIDGE_TOKEN="test-only-bridge-secret-0123456789abcdef";

const {config,paymentReadiness,requirePaymentsReady}=require("../src/config");
const mp=require("../src/mercadopago");
const {verifiedWebhook}=require("../src/security");
const store=require("../src/store");

test("produção permanece desativada mesmo com credenciais presentes",()=>{
  assert.equal(config.paymentsEnabled,false);
  assert.deepEqual(paymentReadiness(),{ready:false,issues:["MP_PAYMENTS_ENABLED não está ativo."]});
});

test("preferência Checkout Pro usa referência, valor e idempotência estáveis",()=>{
  const tournament={id:7,title:"BLACK HOLE CUP",fee_cents:1250};
  const registration={id:42,team_name:"EQUIPE ÔMEGA",expires_at:Date.now()+20*60*1000};
  const built=mp.buildPreference(tournament,registration);
  assert.equal(built.idempotencyKey,"wc-pref-v1-42");
  assert.equal(built.body.external_reference,"wc-reg-42");
  assert.equal(built.body.items[0].currency_id,"BRL");
  assert.equal(built.body.items[0].unit_price,12.5);
  assert.equal(built.body.notification_url,"https://cup.example.com/webhooks/mercadopago");
  assert.equal(built.body.auto_return,"approved");
  assert.equal(built.body.metadata.registration_id,"42");
});

test("checkout aceita somente init_point HTTPS",()=>{
  assert.equal(mp.checkoutUrl({init_point:"https://www.mercadopago.com.br/checkout/v1/redirect"}),"https://www.mercadopago.com.br/checkout/v1/redirect");
  assert.throws(()=>mp.checkoutUrl({sandbox_init_point:"https://sandbox.example/checkout"}),/init_point/i);
  assert.throws(()=>mp.checkoutUrl({init_point:"http://inseguro.example/checkout"}),/HTTPS/i);
});

test("IDs de recursos são validados por tipo",()=>{
  assert.equal(mp.resourceId("payment","123456789"),"123456789");
  assert.equal(mp.resourceId("order","ORD01ABC_123-XYZ"),"ORD01ABC_123-XYZ");
  assert.throws(()=>mp.resourceId("payment","ORD01ABC"),/pagamento/i);
  assert.throws(()=>mp.resourceId("order","../segredo"),/ordem/i);
});

test("webhook exige assinatura e o mesmo recurso na query e no corpo",()=>{
  const now=Date.now(),ts=String(now),requestId="req-webhook-1",dataId="123456789",secret="segredo-webhook";
  const digest=crypto.createHmac("sha256",secret).update(`id:${dataId};request-id:${requestId};ts:${ts};`).digest("hex");
  const input={signature:`ts=${ts},v1=${digest}`,requestId,queryId:dataId,body:{type:"payment",data:{id:dataId}},secret,now};
  assert.deepEqual(verifiedWebhook(input),{topic:"payment",resourceId:dataId,requestId});
  assert.throws(()=>verifiedWebhook({...input,body:{type:"payment",data:{id:"987654321"}}}),/diverge/i);
  assert.throws(()=>verifiedWebhook({...input,body:{type:"claim",data:{id:dataId}}}),/tipo/i);
});

test("inbox de webhook deduplica, conclui e não reclama evento processado",()=>{
  const first=store.enqueueWebhook({topic:"payment",resourceId:"123456789",requestId:"req-1",payload:{type:"payment",data:{id:"123456789"}}});
  const duplicate=store.enqueueWebhook({topic:"payment",resourceId:"123456789",requestId:"req-2",payload:{type:"payment",data:{id:"123456789"}}});
  assert.equal(first.deduplicated,false);
  assert.equal(duplicate.id,first.id);
  assert.equal(duplicate.deduplicated,true);
  const claimed=store.claimWebhook(first.id);
  assert.equal(claimed.status,"processing");
  assert.equal(claimed.attempts,1);
  store.completeWebhook(first.id,"confirmed");
  assert.equal(store.claimWebhook(first.id),null);
});

test("falha de processamento permanece durável e retryable",()=>{
  const event=store.enqueueWebhook({topic:"order",resourceId:"ORD01ABC123",requestId:"req-order",payload:{type:"order",data:{id:"ORD01ABC123"}}});
  store.claimWebhook(event.id);
  store.failWebhook(event.id,new Error("API indisponível"),0);
  const due=store.webhooksDue(Date.now()+1);
  assert.equal(due.some(row=>row.id===event.id),true);
  assert.equal(due.find(row=>row.id===event.id).status,"retry");
});

function paidTournament(title="Financeiro") {
  const t=store.createTournament({guildId:"guild-test",ownerId:"admin",title,startsAt:"2027-12-01T18:00:00.000Z",mode:"squad",teamSize:4,
    capacity:8,feeCents:1250,rounds:3,vehicle:"Livre",first:"Troféu",second:"Medalha",mvp:"MVP"});
  // Teste de reconciliação sintética; ignora propositalmente a interface de publicação.
  store.run("UPDATE tournaments SET status=? WHERE id=?","open",t.id);
  return t;
}
function registration(t,suffix) {
  return store.register({tournamentId:t.id,discordId:`captain-${suffix}`,teamName:`TIME ${suffix}`,captain:`Capitão ${suffix}`,players:`Capitão ${suffix}`}).registration;
}
function approvedPayment(r,overrides={}) {
  return {id:`1000${r.id}`,external_reference:`wc-reg-${r.id}`,status:"approved",status_detail:"accredited",currency_id:"BRL",
    transaction_amount:12.5,live_mode:true,collector_id:123456789,fee_details:[{type:"mercadopago_fee",amount:1.25}],
    transaction_details:{net_received_amount:11.25},...overrides};
}

test("pagamento da conta recebedora errada entra em revisão",()=>{
  const t=paidTournament("Recebedor"),r=registration(t,"RECEBEDOR");
  const result=store.applyVerifiedPayment(approvedPayment(r,{collector_id:999999999}));
  assert.equal(result.kind,"review");
  assert.equal(result.reason,"receiver-mismatch");
  assert.equal(store.registration(r.id).status,"review");
  assert.equal(store.financialSummary(t.id).grossCents,0,"Pagamento de outro recebedor não é receita própria");
});

test("order processada é normalizada e confirma uma única vez",()=>{
  const t=paidTournament("Orders"),r=registration(t,"ORDER");
  const order={id:"ORD01ABC123",external_reference:`wc-reg-${r.id}`,status:"processed",status_detail:"accredited",currency_id:"BRL",
    total_paid_amount:"12.50",live_mode:true,user_id:"123456789",transactions:{payments:[{id:"PAY01ABC123",amount:"12.50",paid_amount:"12.50",status:"processed",status_detail:"accredited"}]}};
  assert.equal(store.applyVerifiedOrder(order).kind,"confirmed");
  assert.equal(store.applyVerifiedOrder(order).kind,"unchanged");
  assert.equal(store.registration(r.id).payment_id,"PAY01ABC123");
});

test("evento aprovado fora de ordem não desfaz estorno",()=>{
  const t=paidTournament("Fora de ordem"),r=registration(t,"ORDEM");
  const payment=approvedPayment(r);
  assert.equal(store.applyVerifiedPayment(payment).kind,"confirmed");
  assert.equal(store.applyVerifiedPayment({...payment,status:"refunded"}).kind,"reversed");
  assert.equal(store.applyVerifiedPayment(payment).kind,"review");
  assert.equal(store.registration(r.id).status,"refunded");
});

test("reconciliação ignora execução concorrente",async()=>{
  const {createReconciler}=require("../src/reconciliation");
  let release;
  const wait=new Promise(resolve=>{release=resolve;});
  const fakeStore={all:()=>[{id:1}],applyVerifiedPayment:()=>({kind:"unchanged"})};
  const fakeMp={searchByReference:async()=>{await wait;return [];},payment:async p=>p};
  const reconcile=createReconciler({store:fakeStore,mp:fakeMp,notify:async()=>{}});
  const first=reconcile.run();
  assert.deepEqual(await reconcile.run(),{skipped:true,reason:"already-running"});
  release();
  assert.equal((await first).registrations,1);
});

test("resumo e CSV financeiro conciliam bruto, taxas, líquido e estorno",()=>{
  const t=paidTournament("Relatório"),r=registration(t,"FINANCEIRO");
  const payment=approvedPayment(r);
  assert.equal(store.applyVerifiedPayment(payment).kind,"confirmed");
  assert.deepEqual(store.financialSummary(t.id),{
    registrations:1,confirmed:1,pending:0,review:0,grossCents:1250,refundCents:0,feeCents:125,netCents:1125
  });
  const csv=store.financialCsv(t.id);
  assert.match(csv,/Pagamento ID;Recurso;Status;Bruto;Taxas;Líquido;Conciliação/);
  assert.match(csv,/1000\d+;payment;approved;12,50;1,25;11,25;verified/);
  assert.equal(store.applyVerifiedPayment({...payment,status:"refunded"}).kind,"reversed");
  assert.deepEqual(store.financialSummary(t.id),{
    registrations:1,confirmed:0,pending:0,review:0,grossCents:1250,refundCents:1250,feeCents:125,netCents:0
  });
});

test("painel administrativo mostra finanças e página pública não mostra pagamento",()=>{
  const pages=require("../web/views");
  const t=paidTournament("Painel financeiro"),r=registration(t,"PAINEL");
  const payment=approvedPayment(r);
  store.applyVerifiedPayment(payment);
  const admin=pages.manageEvent(t,{username:"Admin",csrf:"a".repeat(64)});
  assert.match(admin,/Área financeira/);
  assert.match(admin,/Receita bruta/i);
  assert.match(admin,new RegExp(String(payment.id)));
  assert.doesNotMatch(pages.eventDetails(t),new RegExp(String(payment.id)));
});

test("fluxos pagos são bloqueados pela chave geral de ativação",()=>{
  assert.throws(()=>requirePaymentsReady(),/desativad|MP_PAYMENTS_ENABLED/i);
});

test("webhook preso em processamento após queda volta para retry",()=>{
  const event=store.enqueueWebhook({topic:"payment",resourceId:"999999991",
    requestId:"req-crash",payload:{type:"payment",data:{id:"999999991"}}});
  assert.equal(store.claimWebhook(event.id)?.status,"processing");
  const recovered=store.recoverStaleWebhooks(Date.now()+10*60*1000,5*60*1000);
  assert.equal(recovered,1);
  assert.equal(store.webhooksDue(Date.now()+10*60*1000).some(row=>row.id===event.id),true);
});

test("aprovação antiga não sobrescreve status financeiro de estorno",()=>{
  const t=paidTournament("Regressao financeira"),r=registration(t,"REVERSAO");
  const payment=approvedPayment(r);
  assert.equal(store.applyVerifiedPayment(payment).kind,"confirmed");
  assert.equal(store.applyVerifiedPayment({...payment,status:"refunded"}).kind,"reversed");
  assert.equal(store.applyVerifiedPayment(payment).kind,"review");
  const events=store.financialEvents(t.id);
  assert.equal(events.length,1);
  assert.equal(events[0].status,"refunded");
  assert.equal(store.financialSummary(t.id).refundCents,1250);
});

test("webhook atualizado durante processamento não perde a nova notificação",()=>{
  const first=store.enqueueWebhook({topic:"payment",resourceId:"777777771",
    requestId:"req-one",payload:{type:"payment",data:{id:"777777771"}}});
  store.claimWebhook(first.id);
  const updated=store.enqueueWebhook({topic:"payment",resourceId:"777777771",
    requestId:"req-two",payload:{type:"payment",data:{id:"777777771"}}});
  assert.equal(updated.queuedAfterProcessing,true);
  assert.equal(store.completeWebhook(first.id,"confirmed").status,"pending");
  assert.equal(store.claimWebhook(first.id)?.request_id,"req-two");
  assert.equal(store.completeWebhook(first.id,"reversed").status,"processed");
});

test("produção rejeita host local, IP, domínio de exemplo e túnel rápido",()=>{
  const {productionHostAllowed}=require("../src/config");
  for(const value of [
    "https://127.0.0.1:3000","https://localhost","https://192.168.0.12",
    "https://cup.example.com","https://cup.test","https://teste.trycloudflare.com"
  ]) assert.equal(productionHostAllowed(value),false,value);
  assert.equal(productionHostAllowed("https://cup.blackholeesports.com.br"),true);
});

test.after(()=>{store.db.close();fs.rmSync(temp,{recursive:true,force:true});});
