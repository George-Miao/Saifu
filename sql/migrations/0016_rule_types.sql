-- Opposite sides of the same merchant can have different rules, such as a
-- purchase and a refund. Transfers and duplicates cover both directions.
ALTER TABLE category_rules RENAME TO expense_rules;
CREATE TABLE category_rules (
    id TEXT PRIMARY KEY,
    merchant TEXT NOT NULL,
    needle TEXT NOT NULL,
    exact BIGINT NOT NULL CHECK (exact IN (0, 1)),
    kind TEXT NOT NULL CHECK (kind IN ('expense', 'refund', 'income', 'transfer', 'duplicate')),
    category TEXT CHECK (category IS NULL OR (kind IN ('expense', 'refund') AND length(category) BETWEEN 1 AND 100)),
    nickname TEXT CHECK (length(nickname) BETWEEN 1 AND 100)
);
CREATE UNIQUE INDEX rules_debit ON category_rules (exact, needle) WHERE kind IN ('expense', 'transfer', 'duplicate');
CREATE UNIQUE INDEX rules_credit ON category_rules (exact, needle) WHERE kind IN ('income', 'refund', 'transfer', 'duplicate');
INSERT INTO category_rules (id, merchant, needle, exact, kind, category, nickname)
SELECT id, merchant, needle, exact, 'expense', category, nickname FROM expense_rules;
DROP TABLE expense_rules;

ALTER TABLE transactions ADD COLUMN by_rule BIGINT NOT NULL DEFAULT 0 CHECK (by_rule IN (0, 1));
UPDATE transactions SET by_rule=1 WHERE decision IS NULL AND category IS NOT NULL;
