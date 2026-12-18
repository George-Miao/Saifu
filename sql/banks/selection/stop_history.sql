UPDATE connections SET backfill_until=-1 WHERE id=$1
AND NOT EXISTS (SELECT 1 FROM accounts WHERE connection=$1 AND selected=1);
