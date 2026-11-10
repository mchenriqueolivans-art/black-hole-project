"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {createHmac}=require("node:crypto");
const {pathToFileURL}=require("node:url");
const path=require("node:path");
const workerModule=import(pathToFileURL(path.resolve(__dirname,"../cloudflare/worker.mjs")).href);

function fakeDb() {
  const events=[];
  let next=1;
  return {events,prepare(sql) {
    return {bind(...params) {
      return {
        async run() {
          if (sql.includes("INSERT OR IGNORE")) {
            const [topic,resource_id,request_id,payload]=params;
            if (events.some(x=>x.request_id===request_id)) return {meta:{changes:0}};
            events.push({id:next++,topic,resource_id,request_id,payload,status:"pending"});
            return {meta:{changes:1}};
          }
          if (sql.includes("UPDATE incoming_events")) {
            const row=events.find(x=>x.id===params[0]&&x.status==="pending");
            if (row) row.status="processed";
            return {meta:{changes:row?1:0}};
          }
          throw Error("unknown run query");
        },
        async all() {
          assert.match(sql,/SELECT id,topic,resource_id,request_id/);
          return {results:events.filter(x=>x.status==="pending").slice(0,params[0]).map(({id,topic,resource_id,request_id})=>({id,topic,resource_id,request_id}))};
        },
        async first() {return events.find(x=>x.id===params[0])||null;}
      };
    }};
  }};
}
async function call(url,options={},env={}) {
  const mod=await workerModule;
  const response=await mod.default.fetch(new Request(url,options),env);
  return {status:response.status,body:await response.json()};
}
test("Cloudflare health e bloqueio por falta de segredos",async()=>{
  const url="https://blackholecup.example/health";
  const health=await call(url);
  assert.equal(health.status,200);
  assert.equal(health.body.accepting_payments,false);
  assert.equal((await call("https://blackholecup.example/webhooks/mercadopago",{method:"POST",body:"{}"})).status,503);
  assert.equal((await call("https://blackholecup.example/internal/events")).status,503);
});
test("Cloudflare valida assinatura, grava e permite leitura e ACK autenticados",async()=>{
  const db=fakeDb(), env={EVENTS_DB:db,MP_WEBHOOK_SECRET:"mp-only-test",BRIDGE_TOKEN:"bridge-only-test"};
  const base="https://blackholecup.example";
  const resource="1234567890",requestId="event-1",ts=String(Date.now());
  const digest=createHmac("sha256",env.MP_WEBHOOK_SECRET)
    .update("id:"+resource+";request-id:"+requestId+";ts:"+ts+";").digest("hex");
  const body=JSON.stringify({type:"payment",data:{id:resource}});
  const input={method:"POST",headers:{"x-request-id":requestId,"x-signature":"ts="+ts+",v1="+digest},body};
  assert.equal((await call(base+"/webhooks/mercadopago?data.id="+resource,{...input,headers:{...input.headers,"x-signature":"ts="+ts+",v1="+("0".repeat(64))}},env)).status,401);
  assert.equal(db.events.length,0);
  assert.equal((await call(base+"/webhooks/mercadopago?data.id="+resource,input,env)).status,200);
  assert.equal(db.events.length,1);
  assert.equal((await call(base+"/internal/events",{},env)).status,401);
  const auth={authorization:"Bearer bridge-only-test"};
  const pending=await call(base+"/internal/events",{headers:auth},env);
  assert.equal(pending.status,200);
  assert.deepEqual(pending.body.events.map(e=>e.id),[1]);
  assert.equal(Object.hasOwn(pending.body.events[0],"payload"),false);
  assert.equal((await call(base+"/internal/events/1/ack",{method:"POST",headers:auth},env)).status,200);
  assert.equal((await call(base+"/internal/events/1/ack",{method:"POST",headers:auth},env)).status,200);
  assert.deepEqual((await call(base+"/internal/events",{headers:auth},env)).body.events,[]);
  assert.equal((await call(base+"/internal/events/999/ack",{method:"POST",headers:auth},env)).status,404);
});
