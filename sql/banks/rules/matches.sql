SELECT t.name,t.posted,t.amount,t.reviewed FROM transactions t
JOIN matches m ON m.id=t.id ORDER BY t.posted DESC,t.id;
