INSERT INTO pending (account,remote,name,amount) VALUES ($1,$2,$3,$4)
ON CONFLICT (account,remote) DO UPDATE SET name=excluded.name,amount=excluded.amount;
