CREATE TABLE mcp_token (
    id BIGINT PRIMARY KEY NOT NULL CHECK (id = 1),
    revision BIGINT NOT NULL DEFAULT 0,
    fingerprint TEXT
);
INSERT INTO mcp_token (id) VALUES (1);
