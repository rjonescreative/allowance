-- Kids shown on the main screen
CREATE TABLE kids (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0,
  photo BLOB,
  photo_type TEXT,
  photo_updated INTEGER
);

-- Every change to a balance. Balance = SUM(amount_cents).
CREATE TABLE transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kid_id TEXT NOT NULL REFERENCES kids(id),
  amount_cents INTEGER NOT NULL,
  note TEXT NOT NULL,
  created_at TEXT NOT NULL,          -- ISO 8601 UTC
  source TEXT NOT NULL DEFAULT 'app', -- 'app' | 'import'
  device_label TEXT
);
CREATE INDEX idx_tx_kid_time ON transactions(kid_id, created_at DESC);

-- Remembered devices (home-screen web apps, browsers). Only token hashes are stored.
CREATE TABLE devices (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('adult', 'kid')),
  kid_id TEXT REFERENCES kids(id),
  label TEXT,
  created_at TEXT NOT NULL,
  last_seen TEXT NOT NULL
);

-- Editable app settings (JSON values)
CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Failed password attempts, for lockout
CREATE TABLE login_attempts (
  ip TEXT PRIMARY KEY,
  failures INTEGER NOT NULL,
  window_start INTEGER NOT NULL
);

INSERT INTO kids (id, name, sort) VALUES
  ('fletcher', 'Fletcher', 1),
  ('preston', 'Preston', 2),
  ('phoenix', 'Phoenix', 3);

INSERT INTO settings (key, value) VALUES
  ('quickButtons', '{"add":{"amountCents":100,"note":"Reward"},"subtract":{"amountCents":100,"note":"Punishment"}}');
