CREATE TABLE IF NOT EXISTS accounts (
    id TEXT PRIMARY KEY,
    connection TEXT NOT NULL REFERENCES connections (id),
    remote TEXT NOT NULL,
    name TEXT NOT NULL,
    institution TEXT NOT NULL,
    balance BIGINT NOT NULL,
    balance_at BIGINT NOT NULL,
    selected BIGINT NOT NULL DEFAULT 0,
    missing BIGINT NOT NULL DEFAULT 0,
    kind TEXT NOT NULL DEFAULT 'other',
    UNIQUE (connection, remote)
);

CREATE TABLE IF NOT EXISTS observations (
    account TEXT NOT NULL REFERENCES accounts (id),
    at BIGINT NOT NULL,
    balance BIGINT NOT NULL,
    PRIMARY KEY (account, at)
);
CREATE TABLE IF NOT EXISTS pending (
    account TEXT NOT NULL REFERENCES accounts (id),
    remote TEXT NOT NULL,
    name TEXT NOT NULL,
    amount BIGINT NOT NULL,
    PRIMARY KEY (account, remote)
);
CREATE TABLE IF NOT EXISTS transactions (
    id TEXT PRIMARY KEY,
    account TEXT NOT NULL REFERENCES accounts (id),
    remote TEXT NOT NULL,
    name TEXT NOT NULL,
    amount BIGINT NOT NULL,
    posted TEXT NOT NULL,
    decision TEXT,
    category TEXT,
    reviewed BIGINT NOT NULL DEFAULT 0,
    UNIQUE (account, remote)
);
CREATE INDEX IF NOT EXISTS transactions_match ON transactions (account, posted, amount);
CREATE INDEX IF NOT EXISTS transactions_dates ON transactions (posted);
