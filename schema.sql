-- Estrutura completa do D1 `timer-sessoes`, copiada do sqlite_master de produção em 27/dez/2026.
-- Banco NOVO: rode só este arquivo (já inclui o que está em migrations/):
--   wrangler d1 execute timer-sessoes --remote --file schema.sql -c wrangler.api.jsonc
-- Mudou a estrutura em produção? Atualize aqui também: os testes de tests/worker/ usam este arquivo.

CREATE TABLE IF NOT EXISTS sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uid TEXT NOT NULL,
  date TEXT NOT NULL,
  category TEXT NOT NULL,
  duration_ms INTEGER NOT NULL,
  started_at INTEGER NOT NULL, -- apesar do nome, é o FIM da sessão (o `at` do app)
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  subcategory TEXT
);
CREATE INDEX IF NOT EXISTS idx_sessions_uid_date ON sessions(uid, date);
CREATE INDEX IF NOT EXISTS idx_sessions_uid_started ON sessions(uid, started_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_sessions_unique ON sessions(uid, started_at, category);

CREATE TABLE IF NOT EXISTS categories (
  uid TEXT NOT NULL,
  name TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (uid, name)
);

CREATE TABLE IF NOT EXISTS settings (
  uid TEXT NOT NULL,
  key TEXT NOT NULL,
  value TEXT,
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  stamp INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (uid, key)
);

CREATE TABLE IF NOT EXISTS whoop_tokens (
  uid TEXT PRIMARY KEY,
  access_token TEXT NOT NULL,
  refresh_token TEXT,
  expires_at INTEGER NOT NULL,
  whoop_user_id TEXT,
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);

CREATE TABLE IF NOT EXISTS oauth_states (
  state TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);
