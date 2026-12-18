SELECT c.id,c.provider,CAST(CASE WHEN c.access IS NULL THEN 0 ELSE 1 END AS BIGINT),
       coalesce(c.last_sync,0),c.warning,coalesce(c.oldest,0),c.backfill_until,
       i.request,coalesce(i.at,0),coalesce(i.status,0),i.response
FROM connections c LEFT JOIN sync_issues i ON i.connection=c.id ORDER BY c.id;
