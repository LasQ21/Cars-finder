-- Cars Finder initial schema (D1 / SQLite). Owned by the orchestrator.

CREATE TABLE users (
  id              INTEGER PRIMARY KEY,           -- Telegram user id
  lang            TEXT    NOT NULL DEFAULT 'ru' CHECK (lang IN ('ru','uk')),
  base_costs_usd  INTEGER NOT NULL DEFAULT 150,
  min_profit_usd  INTEGER NOT NULL DEFAULT 800,
  quiet_from      INTEGER DEFAULT 23,            -- Europe/Kyiv hour, NULL = no quiet hours
  quiet_to        INTEGER DEFAULT 7,
  paused          INTEGER NOT NULL DEFAULT 0,
  active          INTEGER NOT NULL DEFAULT 1,    -- 0 after Telegram 403
  created_at      TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE searches (
  id          TEXT PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name        TEXT    NOT NULL,
  params_json TEXT    NOT NULL,
  enabled     INTEGER NOT NULL DEFAULT 1,
  updated_at  TEXT    NOT NULL
);
CREATE INDEX idx_searches_user ON searches(user_id);

CREATE TABLE listings (
  id             TEXT PRIMARY KEY,               -- `${source}:${externalId}`
  source         TEXT    NOT NULL,
  external_id    TEXT    NOT NULL,
  make           TEXT    NOT NULL,
  model          TEXT    NOT NULL,
  year           INTEGER NOT NULL,
  mileage_kkm    INTEGER,
  price_usd      INTEGER NOT NULL,
  price_prev_usd INTEGER,
  gearbox        TEXT,
  fuel           TEXT,
  region_id      INTEGER,
  seller_key     TEXT,
  is_dealer      INTEGER,
  hidden         INTEGER NOT NULL DEFAULT 0,
  hide_reasons   TEXT    NOT NULL DEFAULT '[]',
  data_json      TEXT    NOT NULL,               -- full Listing + verdict + estimate
  first_seen_at  TEXT    NOT NULL,
  last_seen_at   TEXT    NOT NULL
);
CREATE INDEX idx_listings_model_year ON listings(make, model, year);
CREATE INDEX idx_listings_seller ON listings(seller_key);
CREATE INDEX idx_listings_last_seen ON listings(last_seen_at);

CREATE TABLE sellers (
  seller_key    TEXT PRIMARY KEY,
  listings_60d  INTEGER NOT NULL DEFAULT 0,
  blocked       INTEGER NOT NULL DEFAULT 0,
  blocked_by    INTEGER,
  updated_at    TEXT    NOT NULL
);

CREATE TABLE deals (
  listing_id   TEXT    NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  profit_usd   INTEGER,
  flags_json   TEXT    NOT NULL DEFAULT '[]',
  notified_at  TEXT    NOT NULL,
  PRIMARY KEY (listing_id, user_id)
);
CREATE INDEX idx_deals_user_time ON deals(user_id, notified_at);

CREATE TABLE favorites (
  listing_id          TEXT    NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  user_id             INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status              TEXT    NOT NULL DEFAULT 'new',
  note                TEXT    NOT NULL DEFAULT '',
  repair_estimate_usd INTEGER,
  buy_price           INTEGER,
  repair_actual_usd   INTEGER,
  sell_price          INTEGER,
  updated_at          TEXT    NOT NULL,
  PRIMARY KEY (listing_id, user_id)
);

CREATE TABLE feedback (
  listing_id  TEXT    NOT NULL,
  user_id     INTEGER NOT NULL,
  kind        TEXT    NOT NULL CHECK (kind IN ('not_interested','reseller')),
  created_at  TEXT    NOT NULL,
  PRIMARY KEY (listing_id, user_id, kind)
);

CREATE TABLE collector_heartbeat (
  collector_id     TEXT PRIMARY KEY,
  last_seen_at     TEXT NOT NULL,
  last_stats_json  TEXT NOT NULL DEFAULT '{}',
  last_alert_at    TEXT
);
