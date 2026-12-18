INSERT INTO transactions (id,account,remote,name,amount,posted,decision,category,by_rule)
SELECT $1,$2,$3,$4,$5,$6,coalesce(facts.decision,nullif(r.kind,'expense')),r.category,
       CASE WHEN r.id IS NULL THEN 0 ELSE 1 END
FROM (SELECT
   CASE WHEN EXISTS (SELECT 1 FROM transactions WHERE account=$2 AND amount=$5 AND posted=$6 AND remote<>$3)
       OR EXISTS (SELECT 1 FROM entries e LEFT JOIN payments p ON p.entry_id=e.id
          WHERE coalesce(p.paid_on,e.date)=$6 AND e.amount_cents=abs($5) AND e.name=$4 AND e.kind<>'bill')
       THEN 'hold' ELSE NULL END AS decision) AS facts
LEFT JOIN category_rules r ON r.id=$7 AND r.revision=CAST($8 AS BIGINT) AND facts.decision IS NULL
WHERE TRUE
ON CONFLICT (account,remote) DO UPDATE SET name=excluded.name,amount=excluded.amount,posted=excluded.posted,
    reviewed=CASE WHEN transactions.amount=excluded.amount AND transactions.posted=excluded.posted THEN transactions.reviewed ELSE 0 END,
    decision=CASE WHEN (transactions.amount<0)=(excluded.amount<0) THEN transactions.decision ELSE 'hold' END,
    by_rule=CASE WHEN (transactions.amount<0)<>(excluded.amount<0) THEN 0
                 WHEN transactions.decision IS NULL AND transactions.category IS NOT NULL
                   AND substr(transactions.posted,1,7)<>substr(excluded.posted,1,7) THEN 0
                 ELSE transactions.by_rule END,
    category=CASE WHEN substr(transactions.posted,1,7)=substr(excluded.posted,1,7) AND (transactions.amount<0)=(excluded.amount<0) THEN transactions.category ELSE NULL END
WHERE transactions.amount<>excluded.amount OR transactions.name<>excluded.name OR transactions.posted<>excluded.posted;
