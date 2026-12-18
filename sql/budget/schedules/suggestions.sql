SELECT name,amount,coalesce(category,'') AS category,posted FROM (
   SELECT e.name,e.amount_cents AS amount,e.category,coalesce(p.paid_on,e.date) AS posted
   FROM entries e LEFT JOIN payments p ON p.entry_id=e.id WHERE e.kind='expense'
   UNION ALL
   SELECT t.name,-t.amount,t.category,t.posted
   FROM transactions t JOIN accounts a ON a.id=t.account
   WHERE a.selected=1 AND t.amount<0 AND coalesce(t.decision,'expense')='expense'
       AND NOT EXISTS (SELECT 1 FROM transfer_pairs WHERE debit=t.id)
       AND NOT EXISTS (SELECT 1 FROM bill_links WHERE item=t.id)
) AS expenses WHERE posted BETWEEN $1 AND $2
ORDER BY posted DESC,name,amount,category DESC LIMIT 2000;
