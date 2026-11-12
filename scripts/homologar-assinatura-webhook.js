"use strict";
/**
 * Homologacao sem dinheiro: assinatura real do PC contra Worker publico.
 * Nao toca na API de criacao de preferencias e nao habilita cobrancas.
 * Um identificador ficticio aleatorio sera removido do D1 apos verificacao.
 */
const {createHmac,randomBytes,randomInt}=require("node:crypto");
const {config}=require("../src/config");
async function main(){
  if(config.paymentsEnabled) throw new Error("ABORTADO: pagamentos estao habilitados");
  if(!config.mpSecret || config.mpSecret.length<20) throw new Error("Segredo MP ausente ou invalido no PC");
  if(!config.mpBridgeToken || config.mpBridgeToken.length<32) throw new Error("Ponte nao configurada no PC");
  const expected="https://blackholecup-mp-webhook.blackholecup-esports.workers.dev/webhooks/mercadopago";
  if(config.mpWebhookUrl!==expected) throw new Error("Endpoint de producao nao corresponde ao verificado");
  const resourceId="99"+String(Date.now()).slice(-10)+String(randomInt(1000,9999));
  const reqId="homolog-"+randomBytes(12).toString("hex");
  const ts=String(Date.now());
  const manifest="id:"+resourceId+";request-id:"+reqId+";ts:"+ts+";";
  const signature=createHmac("sha256",config.mpSecret).update(manifest).digest("hex");
  const body=JSON.stringify({id:"homologacao-sem-cobranca",live_mode:false,
    type:"payment",action:"payment.updated",data:{id:resourceId},
    date_created:new Date().toISOString()});
  const endpoint=expected+"?data.id="+resourceId;
  const headers={"content-type":"application/json","x-request-id":reqId};
  async function post(sig) {
    const resp=await fetch(endpoint,{method:"POST",headers:{...headers,"x-signature":"ts="+ts+",v1="+sig},body,signal:AbortSignal.timeout(12000)});
    const txt=(await resp.text()).slice(0,150);
    return {status:resp.status,body:txt};
  }
  console.log("HOMOLOG_RESOURCE_ID="+resourceId);
  const bad=await post("0".repeat(64));
  console.log("INVALID_SIGNATURE_STATUS="+bad.status);
  if(bad.status!==401) throw new Error("Protecao de assinatura INVALIDA falhou");
  const good=await post(signature);
  console.log("VALID_SIGNATURE_STATUS="+good.status);
  if(good.status!==200 || !good.body.includes('"received":true'))
    throw new Error("Assinatura valida NAO aceita: "+good.status+" "+good.body);
  const retry=await post(signature);
  console.log("DUPLICATE_STATUS="+retry.status);
  if(retry.status!==200) throw new Error("Retry de mesma notificacao falhou");
  const resp=await fetch(config.mpBridgeBaseUrl+"/internal/events?limit=50",
    {headers:{Authorization:"Bearer "+config.mpBridgeToken},signal:AbortSignal.timeout(12000)});
  if(resp.status!==200) throw new Error("Ponte nao autenticou: HTTP "+resp.status);
  const data=await resp.json();
  const ours=data.events?.filter(e=>e.topic==="payment"&&e.resource_id===resourceId)||[];
  console.log("BRIDGE_MATCHING_EVENTS="+ours.length);
  if(ours.length!==1) throw new Error("Nao foi possivel confirmar exatamente um evento pendente via ponte");
  console.log("HOMOLOGATION_RESULT=PASS");
}
main().catch(e=>{console.log("HOMOLOGATION_RESULT=FAIL");console.error("HOMOLOGATION_ERROR="+String(e.message||e).slice(0,210));process.exitCode=1});
