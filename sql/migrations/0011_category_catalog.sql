CREATE TABLE IF NOT EXISTS category_catalog (
    name TEXT PRIMARY KEY NOT NULL,
    emoji TEXT
);

-- Preserve names from ledgers that predate the cross-month catalog.
INSERT INTO category_catalog (name)
SELECT name FROM categories
UNION SELECT category FROM schedules
UNION SELECT category FROM category_rules
UNION SELECT category FROM transactions WHERE category IS NOT NULL AND category <> ''
ON CONFLICT (name) DO NOTHING;
