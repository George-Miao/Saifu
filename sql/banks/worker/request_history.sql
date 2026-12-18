UPDATE connections SET backfill_until=$1,empty_windows=0,history_attempt=0
WHERE id=$2 AND access IS NOT NULL AND oldest>$1
AND EXISTS(SELECT 1 FROM accounts WHERE connection=$2 AND selected=1) RETURNING id;
