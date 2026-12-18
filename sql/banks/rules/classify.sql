UPDATE transactions SET decision=nullif(r.kind,'expense'),category=r.category,by_rule=1
FROM target r WHERE transactions.id IN (SELECT id FROM matches);
