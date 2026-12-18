-- Saved choices live in accounts.kind. Record their origin so an explicit
-- 'other' survives deselection, even when the bank later supplies a type.
CREATE TABLE IF NOT EXISTS account_typing (
    account TEXT PRIMARY KEY REFERENCES accounts (id) ON DELETE CASCADE,
    source TEXT NOT NULL CHECK (source IN ('provider', 'manual')),
    provider_kind TEXT
);
