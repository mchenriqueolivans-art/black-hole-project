"use strict";
// Inscrição paga pelo site com PAGAMENTOS LIGADOS e Mercado Pago pronto
// (credenciais de TESTE; nenhuma cobrança real: mp.checkout é stubado e o
// webhook usa API simulada). Cobre: (a) inscrição paga cria reserva pending +
// checkout; (b) reabrir reaproveita o MESMO link; (c) webhook verificado confirma.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");

const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bhc-site-paid-on-"));
process.env.DB_PATH=path.join(temp,"on.sqlite");
process.env.MP_PAYMENTS_ENABLED="true";
process.env.MP_ACCESS_TOKEN="test-access-token-homolog";
process.env.MP_WEBHOOK_SECRET="test-webhook-secret-0123456789abcdef";
process.env.MP_CREDENTIAL_MODE="production";
process.env.MP_COLLECTOR_ID="123456789";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";

const store=require("../src/store");
const community=require("../src/community");
const siteRegistration=require("../src/site-registration");
const mp=require("../src/mercadopago");
const {config}=require("../src/config");
const {createBridgeClient}=require("../src/bridge");
const {drainBridge}=require("../src/reconciliation");
const {createWebhookProcessor}=require("../src/webhook-processor");

const GUILD=process.env.DISCORD_GUILD_ID;
// Stub do checkout: devolve um link HTTPS sem falar com o Mercado Pago real.
let checkoutCalls=0;
mp.checkout=async(tournament,registration)=>{
  checkoutCalls++;
  return {preferenceId:"pref-sintetica-"+registration.id,
    url:"https://blackholecup-bot.squareweb.app/checkout/"+registration.id};
};

let seq=0;
function paidOpenTournament(feeCents=1500) {
  seq++;
  const t=store.createTournament({
    guildId:GUILD,ownerId:"4444444444444444444",title:"BLACK HOLE ON "+seq,
    startsAt:new Date(Date.now()+86400000).toISOString(),
    mode:"squad",teamSize:4,capacity:4,feeCents,rounds:3,vehicle:"Livre",
    first:"Troféu",second:"Medalha",mvp:"Destaque"
  });
  store.run("UPDATE tournaments SET status='open' WHERE id=?",t.id);
  return store.tournament(t.id);
}
function captain(discordId) {
  community.syncDiscordProfile({id:discordId,username:"capitao_"+discordId.slice(-3)});
  // Só o líder de guilda inscreve: cada capitão do teste lidera a sua (mesmo jogo do campeonato).
  if(!community.guildsFor(discordId).length)community.createGuild(discordId,"Guilda "+discordId.slice(-4),"G"+discordId.slice(-4),"","legacy");
  return {userId:discordId};
}
function form(t,teamName) {
  return new URLSearchParams({tournament_id:String(t.id),team_name:teamName,teammates:""});
}
// Ponte Cloudflare simulada (mesmo padrão de payment-integration.test.js).
function fakeBridge(remote) {
  const token="sintetico-ponte-superforte-1234567890abcdef";
  const queue=[...remote],acknowledged=[];
  const bridge=createBridgeClient({
    baseUrl:"https://blackholecup-esports.workers.dev",token,
    fetchImpl:async(url,options)=>{
      if(options.method==="GET") return new Response(JSON.stringify({events:queue}),{status:200});
      const match=/^\/internal\/events\/([0-9]+)\/ack$/.exec(new URL(url).pathname);
      const id=Number(match[1]);
      queue.splice(queue.findIndex(item=>item.id===id),1);
      acknowledged.push(id);
      return new Response(JSON.stringify({acknowledged:true}),{status:200});
    }
  });
  return {bridge,acknowledged};
}

test("pagamentos on: inscrição paga cria reserva pending + checkout e reabre o mesmo link",async()=>{
  assert.equal(config.paymentsEnabled,true,"guarda: pagamentos ligados neste teste");
  const t=paidOpenTournament(1500);
  const session=captain("2000000000000000011");
  const before=checkoutCalls;
  const result=await siteRegistration.enroll(session,form(t,"VOID ON"));
  assert.equal(result.registration.status,"pending");
  assert.match(result.checkoutUrl,/^https:\/\//);
  assert.equal(checkoutCalls,before+1,"checkout criado uma vez");
  assert.equal(store.counts(t.id).pending,1);
  assert.equal(store.counts(t.id).confirmed,0);
  const saved=store.registration(result.registration.id);
  assert.equal(saved.checkout_url,result.checkoutUrl,"link salvo na inscrição");
  assert.ok(saved.checkout_id,"preferência salva");
  // Reabrir: segunda inscrição reaproveita o mesmo link, sem novo checkout.
  const again=await siteRegistration.enroll(session,form(t,"VOID ON"));
  assert.equal(again.already,true);
  assert.equal(again.checkoutUrl,result.checkoutUrl);
  assert.equal(checkoutCalls,before+1,"nenhuma nova cobrança ao reabrir");
});

test("pagamentos on: webhook verificado (API simulada) confirma a reserva criada pelo site",async()=>{
  const t=paidOpenTournament(1500);
  const session=captain("2000000000000000012");
  const result=await siteRegistration.enroll(session,form(t,"VOID WEBHOOK"));
  const reg=result.registration;
  assert.equal(reg.status,"pending");
  const pid="990001001";
  const b=fakeBridge([{id:701,topic:"payment",resource_id:pid,request_id:"synthetic-site"}]);
  const notified=[];
  const processor=createWebhookProcessor({
    store,
    mp:{payment:async id=>{
      assert.equal(id,pid);
      return {id:pid,external_reference:"wc-reg-"+reg.id,status:"approved",status_detail:"accredited",
        currency_id:"BRL",transaction_amount:15,live_mode:true,collector_id:123456789};
    },order:async()=>{throw new Error("Order inesperada");}},
    notifyPayment:async outcome=>notified.push(outcome.kind),
    log:()=>{}
  });
  const outcome=await drainBridge({bridge:b.bridge,store,processWebhook:processor});
  assert.deepEqual(outcome,{received:1,acknowledged:1,errors:0});
  assert.equal(store.registration(reg.id).status,"confirmed");
  assert.equal(store.counts(t.id).confirmed,1);
  assert.deepEqual(notified,["confirmed"]);
});

test.after(()=>{store.db.close();fs.rmSync(temp,{recursive:true,force:true});});
