"use strict";
// Notificações do Mercado Pago (movido de src/http.js na Fase 2, sem mudanças).
// Só entra na fila o evento cuja assinatura foi validada; com pagamentos
// desligados a rota responde 503 de propósito.
const {config}=require("../config");
const store=require("../store");
const {verifiedWebhook}=require("../security");

function createWebhookRoute({send,readBody,processMercadoPagoEvent}){
  return async function onWebhook(req,res,u){
    if(!config.paymentsEnabled || !config.mpSecret) return send(res,503,"Pagamento não configurado.","text/plain");
    let body,verified;
    try {
      body=JSON.parse(await readBody(req,12000));
      verified=verifiedWebhook({signature:req.headers["x-signature"],requestId:req.headers["x-request-id"],
        queryId:u.searchParams.get("data.id")||u.searchParams.get("data_id"),body,secret:config.mpSecret});
    } catch(error) {
      return send(res,401,"Invalid webhook","text/plain");
    }
    const event=store.enqueueWebhook({...verified,payload:body});
    send(res,200,"OK","text/plain");
    if(!event.deduplicated) queueMicrotask(()=>processMercadoPagoEvent(event.id));
  };
}
module.exports={createWebhookRoute};
