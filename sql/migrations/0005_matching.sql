-- Bank facts remain untouched. Only owner choices need durable links.
CREATE TABLE IF NOT EXISTS transfer_pairs (
    debit TEXT PRIMARY KEY REFERENCES transactions (id),
    credit TEXT NOT NULL UNIQUE REFERENCES transactions (id),
    CHECK (debit <> credit)
);
CREATE TABLE IF NOT EXISTS bill_links (
    item TEXT PRIMARY KEY REFERENCES transactions (id),
    bill TEXT NOT NULL UNIQUE
);
CREATE TABLE IF NOT EXISTS match_ignores (
    item TEXT PRIMARY KEY REFERENCES transactions (id)
);
