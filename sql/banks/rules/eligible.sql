t.decision IS NULL AND t.category IS NULL AND t.by_rule=0
AND EXISTS (SELECT 1 FROM accounts a WHERE a.id=t.account AND a.selected=1)
AND NOT EXISTS (SELECT 1 FROM transfer_pairs p WHERE p.debit=t.id OR p.credit=t.id)
AND NOT EXISTS (SELECT 1 FROM bill_links l WHERE l.item=t.id)
