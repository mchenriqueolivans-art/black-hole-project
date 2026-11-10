"use strict";

// Isola o processamento financeiro para testar a integração com API simulada.
// Em producao o chamador injeta a API oficial Mercado Pago e a base real.
function createWebhookProcessor({store,mp,notifyPayment=async()=>{},log=console.error}) {
  if(!store || !mp || typeof notifyPayment!=="function") throw new Error("Dependencias ausentes");
  async function processMercadoPagoEvent(eventId) {
    const event=store.claimWebhook(eventId);
    if(!event) return null;
    try {
      const resource=event.topic==="payment"?
        await mp.payment(event.resource_id):await mp.order(event.resource_id);
      const result=event.topic==="payment"?
        store.applyVerifiedPayment(resource):store.applyVerifiedOrder(resource);
      if(!result || typeof result.kind!=="string") throw new Error("Resultado financeiro invalido");
      const completed=store.completeWebhook(event.id,result.kind);
      if(completed.status==="pending") {
        queueMicrotask(()=>processMercadoPagoEvent(completed.id).catch(error=>
          log("[webhook requeue]",error.message)));
      }
      if(["confirmed","reversed","review"].includes(result.kind)) {
        try { await notifyPayment(result); }
        catch(error) { log("[notification]",String(error.message||error).slice(0,180)); }
      }
      return result;
    } catch(error) {
      store.failWebhook(event.id,error);
      log("[Mercado Pago webhook]",event.topic,event.resource_id,String(error.message||error).slice(0,180));
      return null;
    }
  }
  return processMercadoPagoEvent;
}
module.exports={createWebhookProcessor};
