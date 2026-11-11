"use strict";
const { randomUUID } = require("node:crypto");
const { config, paymentReadiness } = require("./config");
const API="https://api.mercadopago.com";
async function request(method,endpoint,body,{idempotencyKey}={}) {
  if(!config.mpToken) throw new Error("Mercado Pago indisponível: configure MP_ACCESS_TOKEN.");
  const headers={
    Authorization:`Bearer ${config.mpToken}`,
    "Content-Type":"application/json"
  };
  if(!["GET","HEAD"].includes(method)) headers["X-Idempotency-Key"]=idempotencyKey||randomUUID();
  const response=await fetch(API+endpoint,{method,headers,body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(16000)});
  const data=await response.json().catch(()=>({}));
  if(!response.ok) {
    console.error("[Mercado Pago]",method,endpoint,"HTTP",response.status);
    throw new Error(`Falha no Mercado Pago (HTTP ${response.status}).`);
  }
  return data;
}
function resourceId(type,id) {
  const value=String(id||"").trim();
  if(type==="payment"&&/^\d{1,32}$/.test(value)) return value;
  if(type==="order"&&/^[A-Za-z0-9_-]{6,96}$/.test(value)) return value;
  throw new Error(type==="payment"?"ID de pagamento inválido.":"ID de ordem inválido.");
}
function buildPreference(tournament,registration) {
  const expiration=new Date(Number(registration.expires_at));
  if(!Number.isFinite(expiration.getTime())||expiration.getTime()<=Date.now()) throw new Error("Reserva expirada antes da criação do checkout.");
  return {idempotencyKey:`wc-pref-v1-${registration.id}`,body:{
    items:[{id:`torneio-${tournament.id}`,title:`Inscrição ${tournament.title}`.slice(0,150),
      description:`Equipe ${registration.team_name}`.slice(0,200),currency_id:"BRL",quantity:1,
      unit_price:tournament.fee_cents/100}],
    external_reference:`wc-reg-${registration.id}`,
    metadata:{registration_id:String(registration.id),tournament_id:String(tournament.id)},
    notification_url:config.mpWebhookUrl || config.publicBaseUrl+"/webhooks/mercadopago",
    back_urls:{success:config.publicBaseUrl+"/pagamento/sucesso",pending:config.publicBaseUrl+"/pagamento/pendente",failure:config.publicBaseUrl+"/pagamento/falha"},
    auto_return:"approved",expires:true,expiration_date_from:new Date().toISOString(),
    expiration_date_to:expiration.toISOString(),statement_descriptor:"BLACK HOLE CUP"
  }};
}
function checkoutUrl(preference) {
  const link=String(preference?.init_point||"");
  if(!link) throw new Error("Checkout sem init_point.");
  if(!/^https:\/\//i.test(link)) throw new Error("Checkout sem URL HTTPS válida.");
  return link;
}
async function checkout(tournament,registration) {
  const readiness=paymentReadiness();
  if(!readiness.ready) throw new Error("Pagamentos desativados: "+readiness.issues.join(" "));
  const built=buildPreference(tournament,registration);
  const preference=await request("POST","/checkout/preferences",built.body,{idempotencyKey:built.idempotencyKey});
  if(!preference.id) throw new Error("Checkout sem identificador de preferência.");
  return {preferenceId:String(preference.id),url:checkoutUrl(preference)};
}
// Loja do Otimizador (Fase 11): checkout de um pedido (order), não de inscrição.
function buildOrderPreference(product,orderRow){
  return {idempotencyKey:`wc-order-pref-v1-${orderRow.id}`,body:{
    items:[{id:`otimizador-${product.slug}`.slice(0,120),title:String(product.name).slice(0,150),
      description:String(product.description||"Otimizador").slice(0,200),currency_id:"BRL",quantity:1,
      unit_price:product.price_cents/100}],
    external_reference:`wc-order-${orderRow.id}`,
    metadata:{order_id:String(orderRow.id),product:product.slug},
    notification_url:config.mpWebhookUrl || config.publicBaseUrl+"/webhooks/mercadopago",
    back_urls:{success:config.publicBaseUrl+"/pagamento/sucesso",pending:config.publicBaseUrl+"/pagamento/pendente",failure:config.publicBaseUrl+"/pagamento/falha"},
    auto_return:"approved",statement_descriptor:"BLACK HOLE"
  }};
}
async function checkoutOrder(product,orderRow){
  const readiness=paymentReadiness();
  if(!readiness.ready) throw new Error("Pagamentos desativados: "+readiness.issues.join(" "));
  const built=buildOrderPreference(product,orderRow);
  const preference=await request("POST","/checkout/preferences",built.body,{idempotencyKey:built.idempotencyKey});
  if(!preference.id) throw new Error("Checkout sem identificador de preferência.");
  return {preferenceId:String(preference.id),url:checkoutUrl(preference)};
}
async function payment(id) {
  return request("GET","/v1/payments/"+resourceId("payment",id));
}
async function order(id) {
  return request("GET","/v1/orders/"+resourceId("order",id));
}
async function searchByReference(ref) {
  if(!/^wc-reg-\d+$/.test(ref)) throw new Error("Referência inválida.");
  const q=new URLSearchParams({external_reference:ref,limit:"25",sort:"date_created",criteria:"desc"});
  const data=await request("GET","/v1/payments/search?"+q);
  return Array.isArray(data.results)?data.results:[];
}
module.exports={buildPreference,checkoutUrl,resourceId,checkout,checkoutOrder,buildOrderPreference,payment,order,searchByReference};
