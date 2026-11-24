"use strict";

// BLACK HOLE CUP — Single process (site + optional Discord Gateway).
// Pagamentos continuam BLOQUEADOS nesta fase da homologação.
process.env.MP_PAYMENTS_ENABLED="false";
process.env.BIND_HOST="0.0.0.0";
process.env.PORT=process.env.PORT||"80";
process.env.DB_PATH=process.env.DB_PATH||"./data/winnerscup.sqlite";

// O seed temporário do código 0000-0000-0000 foi removido (código aposentado em 2026-11-20).

if(process.env.DISCORD_GATEWAY_ENABLED==="true") {
  require("./src/index");
} else {
  console.info("[BLACK HOLE CUP] Modo website-only: Discord gateway desligado; pagamentos desativados");
  // Sessões de painel caem a cada reinício também no modo só-site (igual a src/index.js).
  require("./src/community").revokeAdminSessions();
  require("./src/http").createHttp();
}
