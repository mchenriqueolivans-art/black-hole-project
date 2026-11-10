"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {createBridgeClient}=require("../src/bridge");
const {drainBridge}=require("../src/reconciliation");

test("bridge rejeita origem temporaria e token fraco",()=>{
  assert.throws(()=>createBridgeClient({baseUrl:"https://a.trycloudflare.com",token:"a".repeat(64)}),/dominio/i);
  assert.throws(()=>createBridgeClient({baseUrl:"https://bridge.example-real.com",token:"short"}),/32/);
});
test("cliente da ponte faz leitura e ACK autenticados",async()=>{
  const requests=[];
  const bridge=createBridgeClient({
    baseUrl:"https://blackholecup-esports.workers.dev",
    token:"x".repeat(64),
    fetchImpl:async(url,options)=>{
      requests.push({url,method:options.method,auth:options.headers.Authorization});
      return new Response(JSON.stringify(options.method==="GET"?{events:[{id:17,topic:"payment",resource_id:"123",request_id:"test"}]}:{acknowledged:true}),{status:200,headers:{"content-type":"application/json"}});
    }
  });
  assert.equal((await bridge.list())[0].id,17);
  assert.equal((await bridge.ack(17)).acknowledged,true);
  assert.equal(requests.length,2);
  assert.match(requests[0].url,/internal\/events\?limit=25$/);
  assert.match(requests[1].url,/internal\/events\/17\/ack$/);
  assert.equal(requests[1].auth,"Bearer "+"x".repeat(64));
  await assert.rejects(()=>bridge.ack("../17"),/invalido/i);
});
test("ponte confirma evento somente depois do processamento local",async()=>{
  const states=new Map(),acked=[];
  const remote=[{id:1,topic:"payment",resource_id:"12345678",request_id:"a"},
    {id:2,topic:"payment",resource_id:"23456789",request_id:"b"}];
  const store={
    enqueueWebhook(event) {
      const id=Number(event.resourceId);
      const state={id,status:"pending"};
      states.set(id,state);
      return state;
    },
    webhookEvent(id){return states.get(id)}
  };
  const result=await drainBridge({
    bridge:{list:async()=>remote,ack:async id=>acked.push(id)},
    store,
    processWebhook:async id=>{
      if(id===12345678){states.get(id).status="processed";return {kind:"confirmed"};}
      return null;
    }
  });
  assert.deepEqual(acked,[1]);
  assert.deepEqual(result,{received:2,acknowledged:1,errors:0});
});
