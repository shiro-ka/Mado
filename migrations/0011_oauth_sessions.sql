CREATE TABLE IF NOT EXISTS oauth_sessions (
  key        TEXT    PRIMARY KEY,
  value      TEXT    NOT NULL,
  updated_at INTEGER NOT NULL
);
