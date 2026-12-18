SELECT t.name,t.posted,t.amount,t.reviewed,t.id,t.account FROM transactions t
WHERE (($1=1 AND t.amount<0) OR ($2=1 AND t.amount>0)) AND
