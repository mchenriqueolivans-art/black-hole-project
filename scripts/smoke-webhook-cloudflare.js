"use strict";
// Teste de entrega ASSINADA sem criar pagamentos e sem confirmar inscricoes.
// Requer opcao explicita --live-signed-probe e MP_PAYMENTS_ENABLED=false.
// Nao imprime nem persiste credenciais.
require("dotenv").config();
const {createHmac,randomUUID,randomInt}=require("node:crypto");
const {createBridgeClient}=require("../src/bridge");
async function main() {
  if(!process.argv.includes("--live-signed-probe")) throw Error("Execute apenas com --live-signed-probe");
  if(process.env.MP_PAYMENTS_ENABLED!=="false") throw Error("Cobranças devem estar explicitamente desativadas");
  const url=String(process.env.MP_WEBHOOK_URL||"");
  const secret=process.env.MP_WEBHOOK_SECRET;
  const base=process.env.MP_BRIDGE_BASE_URL;
  const bridgeToken=process.env.MP_BRIDGE_TOKEN;
  if(!url.startsWith("https://")||!secret||!base||!bridgeToken) throw Error("Configuracao incompleta");
  const resourceId=String(randomInt(100000000000,999999999999));
  const requestId="bhc-smoke-"+randomUUID();
  const ts=String(Date.now());
  const manifest="id:"+resourceId.toLowerCase()+";request-id:"+requestId+";ts:"+ts+";";
  const digest=createHmac("sha256",secret).update(manifest).digest("hex");
  const payload=JSON.stringify({type:"payment",action:"payment.created",data:{id:resourceId}});
  const endpoint=new URL(url);
  endpoint.searchParams.set("data.id",resourceId);
  const headers={"content-type":"application/json","x-request-id":requestId,"x-signature":"ts="+ts+",v1="+digest};
  const bad=await fetch(endpoint,{method:"POST",headers:{...headers,"x-signature":"ts="+ts+",v1="+("0".repeat(64))},body:payload,signal:AbortSignal.timeout(10000)});
  console.log("INVALID_HMAC_HTTP="+bad.status);
  if(bad.status!==401) throw Error("Assinatura inválida não foi rejeitada");
  const good=await fetch(endpoint,{method:"POST",headers,body:payload,signal:AbortSignal.timeout(10000)});
  console.log("VALID_HMAC_HTTP="+good.status);
  if(good.status!==200) throw Error("Assinatura correta recusada");
  const bridge=createBridgeClient({baseUrl:base,token:bridgeToken});
  const pending=await bridge.list(50);
  const found=pending.find(row=>row.request_id===requestId&&row.resource_id===resourceId);
  if(!found) throw Error("Evento não está visível na ponte autenticada");
  console.log("SIGNED_EVENT_VISIBLE_IN_D1=true");
  console.log("PROBE_EVENT_ID="+found.id);
  console.log("PROBE_REQUEST_ID="+requestId);
  console.log("NO_PAYMENT_CREATED=true");
  // O evento sintético deve ser APAGADO via ferramenta D1; nunca chamar ACK neste teste.
}
main().catch(e=>{console.error("SMOKE_FAILED="+e.message);process.exitCode=1;});