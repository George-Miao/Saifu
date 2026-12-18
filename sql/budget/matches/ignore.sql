INSERT INTO match_ignores (item) SELECT id FROM transactions WHERE id=$1 AND decision IS NULL
ON CONFLICT DO NOTHING RETURNING item;
