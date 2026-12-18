-- Keep the original spelling for display and the folded text for matching on either database.
CREATE TABLE IF NOT EXISTS category_rules (
    id TEXT PRIMARY KEY,
    merchant TEXT NOT NULL,
    needle TEXT NOT NULL,
    exact BIGINT NOT NULL CHECK (exact IN (0, 1)),
    category TEXT NOT NULL,
    UNIQUE (exact, needle)
);
