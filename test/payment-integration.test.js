"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");

const temp=fs.mkdtempSync(path.join(os.tmpdir(),"black-hole-cup-integracao-"));
process.env.DB_PATH=path.join(temp,"integracao-sintetica.sqlite");
process.env.MP_CREDENTIAL_MODE="production";
process.env.MP_COLLECTOR_ID="123456789";
process.env.MP_PAYMENTS_ENABLED="false";

const store=require("../src/store");
const {config}=require("../src/config");
const {createBridgeClient}=require("../src/bridge");
const {drainBridge}=require("../src/reconciliation");
const {createWebhookProcessor}=require("../src/webhook-processor");

let seq=0;
function createEntry() {
  seq++;
  const tournament=store.createTournament({
    guildId:"guild-sintetico",ownerId:"organizador-sintetico",title:"BLACK HOLE CUP - HOMOLOGACAO "+seq,
    startsAt:new Date(Date.now()+86400000).toISOString(),
    mode:"squad",teamSize:4,capacity:4,feeCents:1250,rounds:3,vehicle:"Livre",
    first:"Troféu",second:"Medalha",mvp:"Destaque"
  });
  // Fixture sintética: simula evento histórico que já estava aberto antes do bloqueio financeiro.
  store.run("UPDATE tournaments SET status=? WHERE id=?","open",tournament.id);
  const registration=store.register({
    tournamentId:tournament.id,discordId:"discord-sintetico-"+seq,
    teamName:"VOID TESTE "+seq,captain:"Capitao "+seq,players:"Capitao "+seq+"\\nJogador B"
  }).registration;
  assert.equal(registration.status,"pending");
  assert.equal(store.counts(tournament.id).confirmed,0);
  return {tournament,registration};
}
function paymentFor(registration,paymentId,updates={}) {
  return {
    id:paymentId,external_reference:"wc-reg-"+registration.id,
    status:"approved",status_detail:"accredited",currency_id:"BRL",
    transaction_amount:12.5,live_mode:true,collector_id:123456789,
    ...updates
  };
}
function fakeBridge(remote) {
  const token="sintetico-ponte-superforte-1234567890abcdef";
  const queue=[...remote],requests=[],acknowledged=[];
  const bridge=createBridgeClient({
    baseUrl:"https://blackholecup-esports.workers.dev",token,
    fetchImpl:async(url,options)=>{
      assert.equal(options.headers.Authorization,"Bearer "+token);
      requests.push({path:new URL(url).pathname,method:options.method});
      if(options.method==="GET") {
        return new Response(JSON.stringify({events:queue}),{status:200});
      }
      const match=new RegExp("^/internal/events/([0-9]+)/ack$").exec(new URL(url).pathname);
      assert.ok(match,"ACK enviado para rota privada");
      const id=Number(match[1]);
      const index=queue.findIndex(item=>item.id===id);
      assert.notEqual(index,-1,"evento aguardava ACK");
      queue.splice(index,1);
      acknowledged.push(id);
      return new Response(JSON.stringify({acknowledged:true}),{status:200});
    }
  });
  return {bridge,queue,requests,acknowledged};
}

test("aprovação validada confirma inscrição e prepara aviso ao Discord sem envio real",async()=>{
  assert.equal(config.paymentsEnabled,false,"nenhuma cobrança real pode ser liberada no teste");
  const {tournament,registration}=createEntry();
  const pid="890001001";
  const remote={id:101,topic:"payment",resource_id:pid,request_id:"synthetic-request-a"};
  const b=fakeBridge([remote]);
  const notified=[];
  let checked=0;
  const processor=createWebhookProcessor({
    store,mp:{payment:async id=>{
      assert.equal(id,pid);checked++;return paymentFor(registration,pid);
    },order:async()=>{throw new Error("Order inesperada");}},
    notifyPayment:async outcome=>notified.push({kind:outcome.kind,registrationId:outcome.registration?.id}),
    log:()=>{}
  });
  const outcome=await drainBridge({bridge:b.bridge,store,processWebhook:processor});
  assert.deepEqual(outcome,{received:1,acknowledged:1,errors:0});
  assert.equal(store.registration(registration.id).status,"confirmed");
  assert.equal(store.counts(tournament.id).confirmed,1);
  assert.equal(store.financialSummary(tournament.id).grossCents,1250);
  assert.deepEqual(notified,[{kind:"confirmed",registrationId:registration.id}]);
  assert.equal(checked,1);
  assert.deepEqual(b.acknowledged,[101]);
  assert.equal(store.row("SELECT COUNT(*) AS n FROM webhook_events WHERE topic=? AND resource_id=?","payment",pid).n,1);
  const second=await drainBridge({bridge:b.bridge,store,processWebhook:processor});
  assert.deepEqual(second,{received:0,acknowledged:0,errors:0});
  assert.equal(checked,1,"duplicação não reconsulta API nem envia novo aviso");
});

test("valor incorreto e recebedor divergente não liberam vaga",async()=>{
  for(const [suffix,overrides,reason] of [
    ["value",{transaction_amount:10.5},"amount-currency-or-mode"],
    ["receiver",{collector_id:777777777},"receiver-mismatch"]
  ]) {
    const {tournament,registration}=createEntry();
    const pid="8900020"+(seq+10);
    const bridge=fakeBridge([{id:201+seq,topic:"payment",resource_id:pid,request_id:"synthetic-"+suffix}]);
    const notified=[];
    const processor=createWebhookProcessor({
      store,mp:{payment:async()=>paymentFor(registration,pid,overrides)},
      notifyPayment:async result=>notified.push(result.kind),
      log:()=>{}
    });
    assert.equal((await drainBridge({bridge:bridge.bridge,store,processWebhook:processor})).acknowledged,1);
    assert.equal(store.registration(registration.id).status,"review");
    assert.equal(store.counts(tournament.id).confirmed,0);
    assert.equal(store.financialSummary(tournament.id).grossCents,0);
    assert.deepEqual(notified,["review"]);
    assert.equal(store.all("SELECT metadata FROM audit_logs WHERE event='payment.review' AND entity_id=?",registration.id)
      .some(a=>a.metadata.includes(reason)),true);
  }
});

test("API temporariamente indisponível bloqueia ACK e pode retomar sem perder evento",async()=>{
  const {registration}=createEntry();
  const pid="890003000";
  const b=fakeBridge([{id:301,topic:"payment",resource_id:pid,request_id:"synthetic-retry"}]);
  let available=false,attempts=0;
  const notifications=[];
  const processor=createWebhookProcessor({
    store,mp:{payment:async()=>{attempts++;if(!available)throw new Error("Falha simulada na API");
      return paymentFor(registration,pid);}},
    notifyPayment:async result=>notifications.push(result.kind),log:()=>{}
  });
  const initial=await drainBridge({bridge:b.bridge,store,processWebhook:processor});
  assert.deepEqual(initial,{received:1,acknowledged:0,errors:0});
  assert.deepEqual(b.acknowledged,[]);
  const local=store.row("SELECT * FROM webhook_events WHERE topic='payment' AND resource_id=?",pid);
  assert.equal(local.status,"retry");
  assert.equal(store.registration(registration.id).status,"pending");
  available=true;
  store.run("UPDATE webhook_events SET next_attempt_at=0 WHERE id=?",local.id);
  const recovered=await drainBridge({bridge:b.bridge,store,processWebhook:processor});
  assert.deepEqual(recovered,{received:1,acknowledged:1,errors:0});
  assert.equal(store.registration(registration.id).status,"confirmed");
  assert.deepEqual(notifications,["confirmed"]);
  assert.equal(attempts,2);
  assert.deepEqual(b.acknowledged,[301]);
});

test("estorno posterior retira confirmação e registra atualização de pagamento",async()=>{
  const {tournament,registration}=createEntry();
  const pid="890004000";
  const b=fakeBridge([{id:401,topic:"payment",resource_id:pid,request_id:"synthetic-approved"}]);
  let status="approved";
  const notifications=[];
  const processor=createWebhookProcessor({
    store,mp:{payment:async()=>paymentFor(registration,pid,{status})},
    notifyPayment:async result=>notifications.push(result.kind),log:()=>{}
  });
  assert.equal((await drainBridge({bridge:b.bridge,store,processWebhook:processor})).acknowledged,1);
  assert.equal(store.registration(registration.id).status,"confirmed");
  status="refunded";
  b.queue.push({id:402,topic:"payment",resource_id:pid,request_id:"synthetic-refund"});
  assert.equal((await drainBridge({bridge:b.bridge,store,processWebhook:processor})).acknowledged,1);
  assert.equal(store.registration(registration.id).status,"refunded");
  assert.equal(store.counts(tournament.id).confirmed,0);
  assert.deepEqual(notifications,["confirmed","reversed"]);
  assert.deepEqual(b.acknowledged,[401,402]);
});

test("notificação Order também confirma inscrição somente após consulta da API simulada",async()=>{
  const {tournament,registration}=createEntry();
  const orderId="ORD01SYNTHETIC01";
  const b=fakeBridge([{id:501,topic:"order",resource_id:orderId,request_id:"synthetic-order"}]);
  let consultations=0;
  const notifications=[];
  const processor=createWebhookProcessor({
    store,
    mp:{
      payment:async()=>{throw new Error("Pagamento direto não esperado");},
      order:async id=>{
        consultations++;
        assert.equal(id,orderId);
        return {
          id:orderId,external_reference:"wc-reg-"+registration.id,
          status:"processed",status_detail:"accredited",currency_id:"BRL",
          total_paid_amount:"12.50",live_mode:true,user_id:"123456789",
          transactions:{payments:[{id:"PAY01SYNTHETIC01",amount:"12.50",
            paid_amount:"12.50",status:"processed",status_detail:"accredited"}]}
        };
      }
    },
    notifyPayment:async result=>notifications.push(result.kind),
    log:()=>{}
  });
  assert.deepEqual(await drainBridge({bridge:b.bridge,store,processWebhook:processor}),
    {received:1,acknowledged:1,errors:0});
  assert.equal(consultations,1);
  assert.equal(store.registration(registration.id).status,"confirmed");
  assert.equal(store.counts(tournament.id).confirmed,1);
  assert.deepEqual(notifications,["confirmed"]);
  assert.deepEqual(b.acknowledged,[501]);
});

test.after(()=>{store.db.close();fs.rmSync(temp,{recursive:true,force:true});});
