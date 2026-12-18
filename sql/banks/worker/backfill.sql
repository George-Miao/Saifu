UPDATE connections SET backfill_until=CASE WHEN oldest>$1 THEN $1 ELSE -1 END
WHERE access IS NOT NULL AND oldest IS NOT NULL AND backfill_until<>$1
  AND (oldest>$1 OR backfill_until>=0)
  AND EXISTS (SELECT 1 FROM accounts WHERE connection=connections.id AND selected=1);
