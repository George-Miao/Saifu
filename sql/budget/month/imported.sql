SELECT t.id, t.reviewed, t.name, t.amount, t.posted, coalesce(t.category, ''), t.decision, t.by_rule,
       a.name,a.id,a.kind,coalesce(outgoing.credit,incoming.debit,b.bill),i.item
FROM transactions t JOIN accounts a ON a.id = t.account
LEFT JOIN transfer_pairs outgoing ON outgoing.debit=t.id
LEFT JOIN transfer_pairs incoming ON incoming.credit=t.id
LEFT JOIN bill_links b ON b.item=t.id
LEFT JOIN match_ignores i ON i.item=t.id
WHERE a.selected=1 AND t.posted BETWEEN (SELECT first_day FROM span) AND (SELECT last_day FROM span)
ORDER BY t.posted DESC,t.id;
