"use strict";

// BLACK HOLE CUP — Single process (site + optional Discord Gateway).
// Pagamentos (dono, 2026-12-12): ligados só pela variável MP_PAYMENTS_ENABLED=true na Square.
// Sem ela (ou com qualquer outro valor) ficam desligados; src/config.js confere o resto (paymentReadiness).
process.env.BIND_HOST="0.0.0.0";
process.env.PORT=process.env.PORT||"80";
process.env.DB_PATH=process.env.DB_PATH||"./data/winnerscup.sqlite";

// O seed temporário do código 0000-0000-0000 foi removido (código aposentado em 2026-11-20).

// A Square Cloud só roda "npm install" quando node_modules NÃO existe. Biblioteca nova no
// package.json (ex.: @napi-rs/canvas do cartão de jogador, 2026-12-06) é instalada aqui, uma vez.
// Se falhar, o site sobe do mesmo jeito; só o cartão em imagem fica indisponível.
for(const dep of ["@napi-rs/canvas"]){
  try{require.resolve(dep);}catch{
    console.info(`[BLACK HOLE CUP] Instalando dependência que falta: ${dep}`);
    try{require("node:child_process").execSync("npm install --omit=dev --no-audit --no-fund",{stdio:"inherit",timeout:240000,cwd:__dirname});}
    catch(e){console.warn(`[BLACK HOLE CUP] Não deu para instalar ${dep}: ${e.message}`);}
    break;
  }
}
// Carrega as fontes do cartão logo no início: o 1º /perfil não espera.
setTimeout(()=>{try{require("./src/player-card").available();}catch{}},3000).unref();

if(process.env.DISCORD_GATEWAY_ENABLED==="true") {
  require("./src/index");
} else {
  console.info("[BLACK HOLE CUP] Modo website-only: Discord gateway desligado; pagamentos desativados");
  // Sessões de painel caem a cada reinício também no modo só-site (igual a src/index.js).
  require("./src/community").revokeAdminSessions();
  require("./src/http").createHttp();
}
