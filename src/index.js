"use strict";
const {config,paymentReadiness,requireBotConfig}=require("./config");
requireBotConfig();
const store=require("./store");
// A cada início, a sessão de painel de todo mundo cai: a organização entra de novo pelo Discord
// (e quem saiu de ADMIN_DISCORD_IDS ou deixou de ser dono do servidor não reaproveita sessão antiga).
require("./community").revokeAdminSessions();
const {createHttp,processMercadoPagoEvent}=require("./http");
const {startDiscord,notifyPayment}=require("./discord");
const mp=require("./mercadopago");
const {startReconciliation}=require("./reconciliation");
const {createBridgeClient}=require("./bridge");
const server=createHttp();
const bridge=config.paymentsEnabled&&config.mpBridgeBaseUrl?createBridgeClient({baseUrl:config.mpBridgeBaseUrl,token:config.mpBridgeToken}):null;
const reconciliation=config.paymentsEnabled?startReconciliation({store,mp,bridge,notify:notifyPayment,processWebhook:processMercadoPagoEvent}):null;
startDiscord().catch(error=>{
  console.error("[FATAL] Discord não iniciou:",error.message);
  server.close();store.db.close();process.exitCode=1;
});
// Um erro assíncrono esquecido em algum canto não pode derrubar o site e o bot juntos: registra e segue.
process.on("unhandledRejection",error=>console.error("[ERRO NÃO TRATADO]",String(error&&error.message||error).slice(0,300)));
process.on("SIGINT",()=>{reconciliation?.stop();server.close();store.db.close();process.exit(0);});
process.on("SIGTERM",()=>{reconciliation?.stop();server.close();store.db.close();process.exit(0);});
const mpState=paymentReadiness();
console.info(`[BOOT] ${config.brand} / Mercado Pago: ${mpState.ready?"produção habilitada":"desativado"}`);
