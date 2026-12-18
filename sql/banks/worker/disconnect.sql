UPDATE connections SET access=NULL,warning=NULL,backfill_until=-1 WHERE id=$1 AND access IS NOT NULL RETURNING id;
