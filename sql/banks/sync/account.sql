INSERT INTO accounts (id,connection,remote,name,institution,balance,balance_at)
VALUES ($1,$2,$3,$4,$5,$6,$7)
ON CONFLICT (connection,remote) DO UPDATE SET name=excluded.name,institution=excluded.institution,missing=0,
    balance=CASE WHEN excluded.balance_at>=accounts.balance_at THEN excluded.balance ELSE accounts.balance END,
    balance_at=CASE WHEN excluded.balance_at>=accounts.balance_at THEN excluded.balance_at ELSE accounts.balance_at END;
