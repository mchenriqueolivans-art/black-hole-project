"use strict";
const {productionHostAllowed}=require("./config");

// Cliente privado da fila Cloudflare D1. Nunca confirma pagamentos:
// o processador local sempre consulta a API oficial do Mercado Pago.
function createBridgeClient({baseUrl,token,fetchImpl=fetch}) {
  const url=new URL(baseUrl);
  if(!productionHostAllowed(url.origin)||url.pathname!=="/"||url.search||url.hash)
    throw new Error("MP_BRIDGE_BASE_URL precisa ser dominio publico HTTPS.");
  if(typeof token!=="string"||token.length<32||token.length>512)
    throw new Error("MP_BRIDGE_TOKEN deve ter ao menos 32 caracteres aleatorios.");
  const origin=url.origin;
  async function call(method,path) {
    const response=await fetchImpl(origin+path,{
      method,
      headers:{Authorization:"Bearer "+token,Accept:"application/json"},
      signal:AbortSignal.timeout(15000)
    });
    if(!response.ok) throw new Error("Falha no gateway Cloudflare: HTTP "+response.status);
    return response.json();
  }
  return {
    async list(limit=25) {
      const amount=Math.max(1,Math.min(50,Math.floor(Number(limit)||25)));
      const payload=await call("GET","/internal/events?limit="+amount);
      if(!Array.isArray(payload.events)) throw new Error("Resposta inesperada do gateway.");
      return payload.events;
    },
    async ack(id) {
      if(!Number.isSafeInteger(Number(id))||Number(id)<1||!/^\d+$/.test(String(id)))
        throw new Error("ID de evento invalido.");
      return call("POST","/internal/events/"+id+"/ack");
    }
  };
}
module.exports={createBridgeClient};
