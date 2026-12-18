INSERT INTO transfer_pairs (debit,credit)
SELECT d.id,c.id FROM transactions d JOIN transactions c ON d.amount=-c.amount
WHERE d.id=$1 AND c.id=$2 AND c.amount=$3 AND d.account<>c.account
  AND d.decision IS NULL AND c.decision IS NULL
  AND NOT EXISTS (SELECT 1 FROM match_ignores WHERE item IN ($1,$2))
  AND NOT EXISTS (SELECT 1 FROM bill_links WHERE item=$1)
ON CONFLICT DO NOTHING RETURNING debit;
