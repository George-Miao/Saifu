ALTER TABLE category_rules ADD COLUMN nickname TEXT CHECK (length(nickname) BETWEEN 1 AND 100);
