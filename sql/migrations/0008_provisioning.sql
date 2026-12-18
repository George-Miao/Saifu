-- Reserved before sending a one-use setup token, including UI claims. No raw secrets.
CREATE TABLE IF NOT EXISTS simplefin_claims (
    fingerprint TEXT PRIMARY KEY,
    slot TEXT,
    connection TEXT NOT NULL,
    complete BIGINT NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS simplefin_slots ON simplefin_claims (slot, complete);
CREATE TABLE IF NOT EXISTS initialized (
    fingerprint TEXT PRIMARY KEY
);
