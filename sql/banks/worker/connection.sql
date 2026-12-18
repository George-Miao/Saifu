SELECT provider,access,coalesce(last_sync,0),coalesce(oldest,0),backfill_until,empty_windows,
(SELECT count(*) FROM sync_calls WHERE connection=$1 AND at>$2)
FROM connections WHERE id=$1 AND access IS NOT NULL;
