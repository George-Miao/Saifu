INSERT INTO payments (entry_id, paid_on)
SELECT id, $1 FROM entries WHERE id = $2 AND kind = 'bill'
AND NOT EXISTS (SELECT 1 FROM skipped_bills WHERE entry_id=$2)
AND NOT EXISTS (SELECT 1 FROM bill_links WHERE bill=CAST(entries.id AS TEXT))
ON CONFLICT (entry_id) DO NOTHING RETURNING entry_id;
