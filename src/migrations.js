"use strict";
/*
 * Migrações versionadas do banco (Plano Mestre, Fase 1).
 *
 * Regras:
 *  - SOMENTE aditivas: criar tabela, adicionar coluna, criar índice.
 *    Nunca DROP, nunca reconstruir tabela com dados reais.
 *  - Uma migração publicada nunca é editada; correções entram como nova versão.
 *  - Cada migração roda em transação: ou aplica inteira, ou não aplica.
 *
 * O esquema anterior a este arquivo (schema.sql + ensureColumn em store.js +
 * tabelas de community.js) é a "linha de base" e continua sendo garantido por
 * aqueles módulos. Tudo que for novo entra aqui.
 */
const MIGRATIONS=Object.freeze([
  {
    version:1,
    name:"player_profiles",
    // Perfil competitivo por jogo, separado da conta Discord: a mesma pessoa
    // pode ter apelido, ID e região diferentes em cada modalidade.
    // game_id é validado no código (src/games.js) para que adicionar um jogo
    // não exija alterar uma constraint do banco.
    up:db=>db.exec(`CREATE TABLE player_profiles (
      discord_id TEXT NOT NULL REFERENCES user_accounts(discord_id) ON DELETE CASCADE,
      game_id TEXT NOT NULL,
      nickname TEXT NOT NULL,
      ingame_id TEXT NOT NULL DEFAULT '',
      platform TEXT NOT NULL DEFAULT '',
      region TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY(discord_id,game_id)
    );
    CREATE INDEX player_profiles_by_game ON player_profiles(game_id,nickname COLLATE NOCASE);`)
  },
  {
    version:2,
    name:"indices_de_relacionamento",
    // Consultas de perfil/histórico percorrem estes relacionamentos.
    up:db=>db.exec(`CREATE INDEX IF NOT EXISTS registrations_by_guild ON registrations(esports_guild_id);
    CREATE INDEX IF NOT EXISTS players_by_registration ON players(registration_id);
    CREATE INDEX IF NOT EXISTS matches_by_registration ON matches(registration_id);
    CREATE INDEX IF NOT EXISTS player_match_stats_by_player ON player_match_stats(player_id);`)
  },
  {
    version:3,
    name:"oauth_return_to",
    // Fase 3: guarda, junto do state do OAuth, a página interna para onde a
    // pessoa volta depois de entrar. O valor é validado antes de gravar e ao ler.
    up:db=>db.exec("ALTER TABLE oauth_login_states ADD COLUMN return_to TEXT")
  },
  {
    version:4,
    name:"loja_otimizador",
    // Fase 10: loja do Otimizador. O CÓDIGO não é guardado pronto — ele é
    // gerado SÓ quando o pagamento é confirmado (pelo webhook autêntico), é de
    // uso único e preso ao pedido. Guardamos apenas o HASH do código, nunca o
    // texto. UNIQUE(order_id) em license_codes garante um código por pedido
    // (idempotência contra webhook repetido).
    up:db=>db.exec(`CREATE TABLE products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      price_cents INTEGER NOT NULL CHECK(price_cents >= 0 AND price_cents <= 10000000),
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL REFERENCES products(id),
      discord_id TEXT NOT NULL REFERENCES user_accounts(discord_id),
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','paid','refunded','cancelled')),
      price_cents INTEGER NOT NULL,
      payment_id TEXT UNIQUE,
      checkout_url TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      paid_at TEXT
    );
    CREATE INDEX orders_by_account ON orders(discord_id,id);
    CREATE TABLE license_codes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
      product_id INTEGER NOT NULL REFERENCES products(id),
      code_hash TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','used','revoked')),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      redeemed_at TEXT,
      redeemed_by TEXT
    );`)
  }
]);

function validate(migrations){
  let previous=0;
  for(const m of migrations){
    if(!Number.isInteger(m.version)||m.version<=previous)
      throw new Error("Migrações devem ter versões inteiras, únicas e crescentes.");
    if(typeof m.name!=="string"||!m.name||typeof m.up!=="function")
      throw new Error(`Migração ${m.version} sem nome ou sem função up.`);
    previous=m.version;
  }
}

/** Aplica as migrações pendentes. Retorna as versões aplicadas nesta chamada. */
function runMigrations(db,migrations=MIGRATIONS){
  validate(migrations);
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`);
  const done=new Set(db.prepare("SELECT version FROM schema_migrations").all().map(r=>r.version));
  const applied=[];
  for(const m of migrations){
    if(done.has(m.version))continue;
    db.exec("BEGIN IMMEDIATE");
    try{
      m.up(db);
      db.prepare("INSERT INTO schema_migrations(version,name) VALUES(?,?)").run(m.version,m.name);
      db.exec("COMMIT");
    }catch(error){
      db.exec("ROLLBACK");
      throw new Error(`Migração ${m.version} (${m.name}) falhou e foi revertida: ${error.message}`);
    }
    applied.push(m.version);
  }
  return applied;
}

function appliedMigrations(db){
  return db.prepare("SELECT version,name,applied_at FROM schema_migrations ORDER BY version").all();
}

module.exports={MIGRATIONS,runMigrations,appliedMigrations};
