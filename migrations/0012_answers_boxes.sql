CREATE TABLE answers (
  owner_did TEXT NOT NULL,
  rkey TEXT NOT NULL,
  koe_rkey TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (owner_did, rkey)
);
CREATE INDEX answers_by_koe ON answers (owner_did, koe_rkey, created_at);
CREATE TABLE boxes (
  owner_did TEXT NOT NULL,
  rkey TEXT NOT NULL,
  slug TEXT NOT NULL,
  title TEXT NOT NULL,
  PRIMARY KEY (owner_did, rkey)
);
