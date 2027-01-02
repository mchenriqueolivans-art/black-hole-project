"use strict";
const {config,paymentReadiness,requireBotConfig}=require("./config");
requireBotConfig();
const store=require("./store");
// A cada início, cai a sessão de painel de quem saiu de ADMIN_DISCORD_IDS (ou só era dono do servidor).
// Quem continua na lista segue logado depois de uma publicação (dono, 2026-12-02).
require("./community").revokeAdminSessions(config.adminIds);
const {createHttp,processMercadoPagoEvent}=require("./http");
const {startDiscord,notifyPayment}=require("./discord");
const mp=require("./mercadopago");
const {startReconciliation}=require("./reconciliation");
const {createBridgeClient}=require("./bridge");
const server=createHttp();
const bridge=config.paymentsEnabled&&config.mpBridgeBaseUrl?createBridgeClient({baseUrl:config.mpBridgeBaseUrl,token:config.mpBridgeToken}):null;
// Asaas: conferência sozinha a cada 5 min (cartão da loja e saques), mesmo sem webhook (2026-12-12).
const asaasRecon=require("./asaas").startReconcile(notifyPayment);
// Stripe (cart\u00e3o internacional, 2026-12-19): mesma confer\u00eancia sozinha a cada 5 min.
require("./stripe").startReconcile(notifyPayment);
// Saque automático do Mercado Pago (22 Dez 2026): confere a cada 2 min os Pix enviados pelo Cofre.
require("./mp-saque").startReconcile();
// Capas coladas como link do Discord expiram em ~24h: o site guarda uma c\u00f3pia (2026-12-12).
require("./banner-cache").start();
// Promoção de Natal do vitalício (14 Dez): quando acaba, o preço volta sozinho para o valor cheio.
require("./promo-natal").iniciar(store);
// Campeonato criado pelo jogador anda sozinho: começa na hora, abre a queda da vez e encerra no fim (18 Dez).
require("./campeonato-auto").iniciar();
require("./convite").iniciar();   // bônus de convite: a espera de 7 dias vence sozinha
const reconciliation=config.paymentsEnabled?startReconciliation({store,mp,bridge,notify:notifyPayment,processWebhook:processMercadoPagoEvent,licensing:require("./licensing")}):null;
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
