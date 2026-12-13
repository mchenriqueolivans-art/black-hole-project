"use strict";
try { require("dotenv").config(); } catch (e) { if (e.code !== "MODULE_NOT_FOUND") throw e; }
const path = require("node:path");
const net = require("node:net");

function productionHostAllowed(value) {
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase().replace(/^\[|\]$/g,"");
    if(url.protocol!=="https:"||url.username||url.password||url.search||url.hash||
       net.isIP(host)||!host.includes(".")||!/^[a-z0-9.-]+$/.test(host)||host.includes("..")) return false;
    const blocked=["localhost","local","internal","test","invalid","example",
      "example.com","example.net","example.org","trycloudflare.com","ngrok.io","ngrok-free.app"];
    return !blocked.some(suffix=>host===suffix||host.endsWith("."+suffix));
  } catch { return false; }
}

function baseUrl(raw) {
  if (!raw) return "";
  const url = new URL(raw);
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) {
    throw new Error("PUBLIC_BASE_URL precisa ser HTTPS, sem usuário, query ou hash.");
  }
  return url.origin + url.pathname.replace(/\/+$/, "");
}
const config = Object.freeze({
  botToken: process.env.DISCORD_TOKEN || "",
  clientId: process.env.DISCORD_CLIENT_ID || "",
  clientSecret: process.env.DISCORD_CLIENT_SECRET || "",
  guildId: process.env.DISCORD_GUILD_ID || "",
  // Admins fixos (dono, 2026-12-01) + os de ADMIN_DISCORD_IDS na Square Cloud.
  adminIds: new Set(["1005627760485597236", ...(process.env.ADMIN_DISCORD_IDS || "").split(",").map(x => x.trim()).filter(Boolean)]),
  logChannel: process.env.STAFF_LOG_CHANNEL_ID || "",
  // Hidra AC (anti-cheat): canal da staff que recebe os alertas graves. Sem ele, usa o de log.
  hidraChannel: String(process.env.HIDRA_CHANNEL_ID || process.env.STAFF_LOG_CHANNEL_ID || "").trim(),
  // Hidra AC (Fase 3, Discord em camadas): cargo da staff marcado só nos avisos GRAVES. Sem ele, ninguém é marcado.
  hidraStaffRole: String(process.env.HIDRA_STAFF_ROLE_ID || "").trim(),
  // Hidra AC: canal público com o painel "Baixar Hidra AC" (o bot posta uma vez e depois só edita).
  hidraDownloadChannel: String(process.env.HIDRA_DOWNLOAD_CHANNEL_ID ?? "1577710665324433539").trim(),
  // Hermes Optimizer: canal do otimizador com o painel "Baixar versão de teste" (dono, 2026-12-03).
  // HIDRA CORE (transmitir tela / controlar PC): painel de download do bot (dono, 2026-12-12).
  hidraCoreChannel: String(process.env.HIDRA_CORE_CHANNEL_ID ?? "1581377460350615612").trim(),
  hermesTesteChannel: String(process.env.HERMES_TESTE_CHANNEL_ID ?? "1577781070810714362").trim(),
  // Tickets + cérebro no Discord OFICIAL (dono, 2026-12-13; antes ficavam no servidor de suporte HIDRA).
  // Os tickets abrem na mesma categoria do painel; o cargo da equipe de suporte vê e é marcado em cada ticket.
  supportGuildId: String(process.env.SUPPORT_GUILD_ID ?? process.env.DISCORD_GUILD_ID ?? "").trim(),
  ticketPanelChannel: String(process.env.TICKET_PANEL_CHANNEL_ID ?? "1581526389050576937").trim(),
  ticketStaffRole: String(process.env.TICKET_STAFF_ROLE_ID ?? "1544097511415877712").trim(),
  ticketCategory: String(process.env.TICKET_CATEGORY_ID ?? "1581523732143538236").trim(),
  // Canal do Discord que recebe os pedidos de afiliado do P3ninha (loja). O ID do
  // canal não é segredo; dá para trocar pela variável AFFILIATE_CHANNEL_ID.
  affiliateChannel: String(process.env.AFFILIATE_CHANNEL_ID || "1573092492323196928").trim(),
  mpToken: process.env.MP_ACCESS_TOKEN || "",
  mpSecret: process.env.MP_WEBHOOK_SECRET || "",
  mpWebhookUrl: String(process.env.MP_WEBHOOK_URL || "").trim(),
  mpBridgeBaseUrl: String(process.env.MP_BRIDGE_BASE_URL || "").trim(),
  mpBridgeToken: process.env.MP_BRIDGE_TOKEN || "",
  mpCollectorId: String(process.env.MP_COLLECTOR_ID || "").trim(),
  mpCredentialMode: String(process.env.MP_CREDENTIAL_MODE || "test").trim().toLowerCase(),
  paymentsEnabled: process.env.MP_PAYMENTS_ENABLED === "true",
  // Só no teste local (testar-local.js): o pagamento dividido da sala do time é simulado.
  // Em produção fica desligado e a sala recusa pagar campeonato pago (nenhuma cobrança).
  simulatedPayments: process.env.BH_PAGAMENTO_SIMULADO === "1" && process.env.NODE_ENV !== "production",
  publicBaseUrl: baseUrl(process.env.PUBLIC_BASE_URL || ""),
  port: Number(process.env.PORT || 3000),
  bindHost: process.env.BIND_HOST || "127.0.0.1",
  dbPath: path.resolve(process.env.DB_PATH || "./data/winnerscup.sqlite"),
  brand: (process.env.BRAND_NAME || "BLACK HOLE CUP").slice(0,45),
  subtitle: (process.env.BRAND_SUBTITLE || "Black Hole Esports").slice(0,90),
  // TRUST_PROXY=true só atrás de um proxy que ACRESCENTA o IP de quem conecta no fim do X-Forwarded-For (Square Cloud/Cloudflare). Nunca é usado o primeiro item.
  // (Opcional: HTTP_MAX_CONNECTIONS limita as conexões abertas; é lido em src/http.js, padrão 2000.)
  trustProxy: process.env.TRUST_PROXY === "true",
  rateLoginPerMinute: positiveInt(process.env.RATE_LIMIT_LOGIN_PER_MINUTE, 120),
  rateWritePerMinute: positiveInt(process.env.RATE_LIMIT_WRITE_PER_MINUTE, 120),
  // Backup automatico do SQLite. 0 = desligado. Padrao: a cada 6 horas.
  backupIntervalHours: Number.isFinite(Number(process.env.BACKUP_INTERVAL_HOURS))?Math.max(0,Number(process.env.BACKUP_INTERVAL_HOURS)):6,
  backupKeep: positiveInt(process.env.BACKUP_KEEP, 14)
});
function positiveInt(raw, fallback) {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}
function paymentReadiness() {
  if (!config.paymentsEnabled) return {ready:false,issues:["MP_PAYMENTS_ENABLED não está ativo."]};
  const issues=[];
  if (!config.mpToken) issues.push("MP_ACCESS_TOKEN ausente.");
  if (!config.mpSecret) issues.push("MP_WEBHOOK_SECRET ausente.");
  if (config.mpCredentialMode!=="production") issues.push("MP_CREDENTIAL_MODE não está em production.");
  if (!/^\d{4,20}$/.test(config.mpCollectorId)) issues.push("MP_COLLECTOR_ID ausente ou inválido.");
  if (config.mpWebhookUrl) {
    if (!productionHostAllowed(config.mpWebhookUrl) || new URL(config.mpWebhookUrl).pathname!=="/webhooks/mercadopago")
      issues.push("MP_WEBHOOK_URL invalida ou temporaria.");
    if (!productionHostAllowed(config.mpBridgeBaseUrl) || !config.mpBridgeToken || config.mpBridgeToken.length<32)
      issues.push("Ponte Cloudflare nao possui URL HTTPS e token privado configurados.");
  }
  if (!config.publicBaseUrl) issues.push("PUBLIC_BASE_URL HTTPS ausente.");
  else if(!productionHostAllowed(config.publicBaseUrl)) {
    issues.push("PUBLIC_BASE_URL não usa domínio HTTPS público permanente.");
  }
  return {ready:issues.length===0,issues};
}
function requirePaymentsReady() {
  const readiness=paymentReadiness();
  if(!readiness.ready) throw new Error("Pagamentos desativados: "+readiness.issues.join(" "));
}
function requireBotConfig() {
  for (const [name, value] of [["DISCORD_TOKEN",config.botToken],["DISCORD_CLIENT_ID",config.clientId],["DISCORD_GUILD_ID",config.guildId]]) {
    if (!value) throw new Error(`Configure ${name} no .env.`);
  }
  if (config.paymentsEnabled) {
    const readiness=paymentReadiness();
    if (!readiness.ready) throw new Error("Mercado Pago não está pronto: "+readiness.issues.join(" "));
  }
  if (config.clientSecret && !config.publicBaseUrl) throw new Error("Painel OAuth requer PUBLIC_BASE_URL HTTPS.");
  if (!Number.isInteger(config.port) || config.port < 1 || config.port > 65535) throw new Error("PORT inválida.");
}
module.exports = { config, productionHostAllowed, paymentReadiness, requirePaymentsReady, requireBotConfig };
