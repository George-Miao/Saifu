CREATE TABLE IF NOT EXISTS connections (
    id TEXT PRIMARY KEY,
    provider TEXT NOT NULL,
    access TEXT,
    last_sync BIGINT,
    warning TEXT,
    oldest BIGINT,
    backfill_until BIGINT NOT NULL DEFAULT -1,
    empty_windows BIGINT NOT NULL DEFAULT 0,
    attempted BIGINT NOT NULL DEFAULT 0,
    history_attempt BIGINT NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS sync_calls (
    connection TEXT NOT NULL REFERENCES connections (id),
    at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS calls_by_connection ON sync_calls (connection, at);
