SELECT a.remote,a.kind,a.balance,t.name,c.attempted,c.backfill_until
FROM accounts a JOIN transactions t ON a.id=t.account JOIN connections c ON c.id=a.connection
WHERE a.selected=1 AND a.missing=0 AND a.id='old';
