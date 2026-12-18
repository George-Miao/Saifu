INSERT INTO bill_links (item,bill,matching,scheduled_amount,scheduled_name)
SELECT t.id,$1,s.matching,s.amount,s.name
FROM transactions t LEFT JOIN schedules s ON s.id=substr($1,1,36)
WHERE t.id=$2 AND t.amount=$3 AND t.decision IS NULL
  AND (substr($1,37,1)<>':' OR EXISTS (SELECT 1 FROM schedule_changes WHERE schedule=s.id))
  AND NOT EXISTS (SELECT 1 FROM match_ignores WHERE item=$2)
  AND NOT EXISTS (SELECT 1 FROM transfer_pairs WHERE debit=$2)
  AND NOT EXISTS (SELECT 1 FROM schedule_occurrences WHERE schedule=substr($1,1,36) AND due=substr($1,38)
      AND (skipped=1 OR paid_on IS NOT NULL))
  AND NOT EXISTS (SELECT 1 FROM payments WHERE CAST(entry_id AS TEXT)=$1)
  AND NOT EXISTS (SELECT 1 FROM skipped_bills WHERE CAST(entry_id AS TEXT)=$1)
ON CONFLICT DO NOTHING RETURNING item;
