INSERT INTO observations (account,at,balance) VALUES ($1,$2,$3) ON CONFLICT (account,at) DO UPDATE SET balance=excluded.balance;
