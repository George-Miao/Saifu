SELECT a.id, a.connection, a.selected, CASE WHEN t.source='manual' THEN a.kind END,
       CAST(CASE WHEN c.access IS NULL THEN 0 ELSE 1 END AS BIGINT)
FROM accounts a JOIN connections c ON c.id=a.connection
LEFT JOIN account_typing t ON t.account=a.id
WHERE $1 IS NULL OR a.connection=$1;
