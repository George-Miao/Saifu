INSERT INTO category_catalog (name,emoji)
SELECT category,$2 FROM editable WHERE category<>''
ON CONFLICT (name) DO UPDATE SET emoji=excluded.emoji WHERE excluded.emoji IS NOT NULL;
