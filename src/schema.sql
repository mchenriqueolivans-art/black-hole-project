PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;
PRAGMA busy_timeout = 5000;
CREATE TABLE IF NOT EXISTS tournaments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  guild_id TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  title TEXT NOT NULL,
  starts_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  mode TEXT NOT NULL CHECK(mode IN ('solo','duo','squad')),
  players_per_team INTEGER NOT NULL CHECK(players_per_team BETWEEN 1 AND 10),
  capacity INTEGER NOT NULL CHECK(capacity BETWEEN 2 AND 512),
  fee_cents INTEGER NOT NULL CHECK(fee_cents BETWEEN 0 AND 10000000),
  rounds INTEGER NOT NULL CHECK(rounds BETWEEN 1 AND 50),
  vehicle TEXT NOT NULL DEFAULT 'Livre',
  prize_first TEXT NOT NULL DEFAULT 'A definir',
  prize_second TEXT NOT NULL DEFAULT 'A definir',
  prize_mvp TEXT NOT NULL DEFAULT 'A definir',
  banner_url TEXT,
  kills_multiplier INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','open','closed','cancelled')),
  announcement_channel TEXT,
  announcement_message TEXT
);
CREATE TABLE IF NOT EXISTS registrations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tournament_id INTEGER NOT NULL REFERENCES tournaments(id),
  captain_discord_id TEXT NOT NULL,
  captain_name TEXT NOT NULL,
  team_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','confirmed','expired','review','refunded','cancelled')),
  checkout_id TEXT,
  checkout_url TEXT,
  payment_id TEXT UNIQUE,
  expires_at INTEGER,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS captain_active_once ON registrations(tournament_id,captain_discord_id) WHERE status IN ('pending','confirmed');
CREATE UNIQUE INDEX IF NOT EXISTS team_active_once ON registrations(tournament_id,team_name COLLATE NOCASE) WHERE status IN ('pending','confirmed');
CREATE INDEX IF NOT EXISTS reg_tournament_status ON registrations(tournament_id,status);
CREATE TABLE IF NOT EXISTS players (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  registration_id INTEGER NOT NULL REFERENCES registrations(id),
  game_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'jogador'
);
CREATE TABLE IF NOT EXISTS matches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tournament_id INTEGER NOT NULL REFERENCES tournaments(id),
  registration_id INTEGER NOT NULL REFERENCES registrations(id),
  round_no INTEGER NOT NULL,
  placement INTEGER NOT NULL CHECK(placement >= 1),
  kills INTEGER NOT NULL CHECK(kills BETWEEN 0 AND 999),
  score INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(tournament_id,registration_id,round_no)
);
CREATE TABLE IF NOT EXISTS payment_events (
  payment_id TEXT PRIMARY KEY,
  registration_id INTEGER,
  resource_type TEXT NOT NULL DEFAULT 'payment',
  resource_id TEXT,
  status TEXT NOT NULL,
  status_detail TEXT,
  gross_cents INTEGER,
  fee_cents INTEGER NOT NULL DEFAULT 0,
  net_cents INTEGER,
  reconciliation_status TEXT NOT NULL DEFAULT 'pending',
  last_seen_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS webhook_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  topic TEXT NOT NULL CHECK(topic IN ('payment','order')),
  resource_id TEXT NOT NULL,
  request_id TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','processing','retry','processed','dead')),
  attempts INTEGER NOT NULL DEFAULT 0,
  outcome TEXT,
  last_error TEXT,
  next_attempt_at INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  requeue INTEGER NOT NULL DEFAULT 0,
  UNIQUE(topic,resource_id)
);
CREATE INDEX IF NOT EXISTS webhook_events_due ON webhook_events(status,next_attempt_at);
CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event TEXT NOT NULL,
  entity_id INTEGER,
  actor TEXT,
  metadata TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- v1.2: resultados oficiais, com possibilidade de reabertura auditada.
CREATE TABLE IF NOT EXISTS official_rounds (
  tournament_id INTEGER NOT NULL REFERENCES tournaments(id),
  round_no INTEGER NOT NULL,
  published_by TEXT NOT NULL,
  published_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (tournament_id,round_no)
);
CREATE TABLE IF NOT EXISTS official_tournaments (
  tournament_id INTEGER PRIMARY KEY REFERENCES tournaments(id),
  published_by TEXT NOT NULL,
  published_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
