INSERT INTO category_catalog (name,emoji) VALUES ($1,$2)
ON CONFLICT (name) DO UPDATE SET emoji=excluded.emoji
WHERE ($3=1 OR category_catalog.emoji IS NULL) AND excluded.emoji IS NOT NULL;
