INSERT INTO bill_links (item,bill,matching)
SELECT id,$1,(SELECT matching FROM schedules WHERE id=substr($1,1,36))
FROM transactions WHERE id=$2 AND amount=$3 AND decision IS NULL
  AND NOT EXISTS (SELECT 1 FROM match_ignores WHERE item=$2)
  AND NOT EXISTS (SELECT 1 FROM transfer_pairs WHERE debit=$2)
  AND NOT EXISTS (SELECT 1 FROM schedule_occurrences WHERE schedule=substr($1,1,36) AND due=substr($1,38)
      AND (skipped=1 OR paid_on IS NOT NULL))
  AND NOT EXISTS (SELECT 1 FROM payments WHERE CAST(entry_id AS TEXT)=$1)
  AND NOT EXISTS (SELECT 1 FROM skipped_bills WHERE CAST(entry_id AS TEXT)=$1)
ON CONFLICT DO NOTHING RETURNING item;
