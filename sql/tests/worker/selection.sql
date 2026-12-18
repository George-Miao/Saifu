SELECT a.selected,c.backfill_until FROM accounts a JOIN connections c ON a.connection=c.id WHERE a.id='other' AND c.access IS NULL;
