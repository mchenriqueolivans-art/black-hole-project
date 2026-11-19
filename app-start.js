"use strict";

// BLACK HOLE CUP — Single process (site + optional Discord Gateway).
// Pagamentos continuam BLOQUEADOS nesta fase da homologação.
process.env.MP_PAYMENTS_ENABLED="false";
process.env.BIND_HOST="0.0.0.0";
process.env.PORT=process.env.PORT||"80";
process.env.DB_PATH=process.env.DB_PATH||"./data/winnerscup.sqlite";

// --- SEED TEMPORARIO (fase de criacao): codigo de resgate 0000-0000-0000 do
// Otimizador, so para VER a animacao de resgate no site. So roda quando a env
// SEED_TEST_OPT_CODE=1 estiver definida. Para REMOVER depois:
//   squarecloud app env remove SEED_TEST_OPT_CODE --app <id>  (e restart)
// O alfabeto real dos codigos nao usa "0", entao esse codigo nunca seria gerado
// de verdade. Pagamentos seguem desligados.
if(process.env.SEED_TEST_OPT_CODE==="1") {
  try {
    const store=require("./src/store");
    const community=require("./src/community");
    const licensing=require("./src/licensing");
    const SEED_ID="900000000000000001"; // conta tecnica so para o pedido do seed
    const hash=licensing.hashCode("000000000000");
    const existing=store.row("SELECT id,status FROM license_codes WHERE code_hash=?",hash);
    if(existing) {
      if(existing.status!=="active") store.run("UPDATE license_codes SET status='active',redeemed_at=NULL,redeemed_by=NULL WHERE id=?",existing.id);
      console.info("[SEED] codigo de teste 0000-0000-0000 ativo (reativado)");
    } else {
      try { community.syncDiscordProfile({id:SEED_ID,username:"seed_teste"}); } catch(_) {}
      let prod;
      try { prod=licensing.product("otimizador")||licensing.createProduct({slug:"otimizador",name:"Otimizador BLACK HOLE",description:"Otimizador oficial da BLACK HOLE.",priceCents:2990}); }
      catch(_) { prod=licensing.product("otimizador"); }
      if(prod) {
        store.run("UPDATE products SET active=1 WHERE id=?",prod.id);
        const ord=licensing.createOrder(SEED_ID,"otimizador");
        store.run("INSERT INTO license_codes(order_id,product_id,code_hash) VALUES(?,?,?)",ord.id,prod.id,hash);
        console.info("[SEED] codigo de teste 0000-0000-0000 criado");
      }
    }
  } catch(e) { console.warn("[SEED] falhou:",String(e&&e.message||e).slice(0,160)); }
}

if(process.env.DISCORD_GATEWAY_ENABLED==="true") {
  require("./src/index");
} else {
  console.info("[BLACK HOLE CUP] Modo website-only: Discord gateway desligado; pagamentos desativados");
  require("./src/http").createHttp();
}
