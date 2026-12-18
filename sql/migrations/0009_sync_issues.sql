-- Keep the last failed or partial request, not a copy of every bank feed.
CREATE TABLE IF NOT EXISTS sync_issues (
    connection TEXT PRIMARY KEY REFERENCES connections (id) ON DELETE CASCADE,
    at BIGINT NOT NULL,
    request TEXT NOT NULL,
    status BIGINT,
    response TEXT NOT NULL,
    encrypted_errors TEXT
);
