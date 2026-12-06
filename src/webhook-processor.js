"use strict";

// Isola o processamento financeiro para testar a integração com API simulada.
// Em producao o chamador injeta a API oficial Mercado Pago e a base real.
function createWebhookProcessor({store,mp,notifyPayment=async()=>{},licensing=null,wallet=null,log=console.error}) {
  if(!store || !mp || typeof notifyPayment!=="function") throw new Error("Dependencias ausentes");
  // Decide se o pagamento é de uma INSCRIÇÃO (wc-reg-) ou de um PEDIDO do
  // Otimizador (wc-order-) pela referência externa, e aplica o fluxo certo.
  function applyPayment(resource) {
    // Carteira (2026-12-03): depósito por Pix (wc-dep-).
    if(wallet && /^wc-dep-\d+$/.test(String(resource&&resource.external_reference||"")))
      return wallet.applyVerifiedDeposit(resource);
    if(licensing && /^wc-order-\d+$/.test(String(resource&&resource.external_reference||"")))
      return licensing.applyVerifiedOrderPayment(resource);
    return store.applyVerifiedPayment(resource);
  }
  async function processMercadoPagoEvent(eventId) {
    const event=store.claimWebhook(eventId);
    if(!event) return null;
    try {
      const resource=event.topic==="payment"?
        await mp.payment(event.resource_id):await mp.order(event.resource_id);
      const result=event.topic==="payment"?
        applyPayment(resource):store.applyVerifiedOrder(resource);
      if(!result || typeof result.kind!=="string") throw new Error("Resultado financeiro invalido");
      const completed=store.completeWebhook(event.id,result.kind);
      if(completed.status==="pending") {
        queueMicrotask(()=>processMercadoPagoEvent(completed.id).catch(error=>
          log("[webhook requeue]",error.message)));
      }
      // Inscrições: confirmed/reversed/review. Otimizador: code-issued/revoked. Carteira: deposit-reversed.
      if(["confirmed","reversed","review","code-issued","revoked","deposit-reversed"].includes(result.kind)) {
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
