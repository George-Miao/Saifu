INSERT INTO skipped_bills (entry_id)
SELECT id FROM entries WHERE id=$1 AND kind='bill'
AND NOT EXISTS (SELECT 1 FROM bill_links WHERE bill=CAST(entries.id AS TEXT))
ON CONFLICT (entry_id) DO NOTHING RETURNING entry_id;
