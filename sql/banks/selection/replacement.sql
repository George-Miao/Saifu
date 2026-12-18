SELECT a.remote,a.name,a.institution,a.balance,a.balance_at FROM accounts a
JOIN accounts prior ON prior.connection=a.connection
WHERE a.id=$1 AND a.selected=0 AND a.missing=0
  AND prior.id=$2 AND prior.missing=1 AND prior.selected=1
  AND NOT EXISTS (SELECT 1 FROM observations WHERE account=a.id)
  AND NOT EXISTS (SELECT 1 FROM transactions WHERE account=a.id);
