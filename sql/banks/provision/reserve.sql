INSERT INTO simplefin_claims (fingerprint,slot,connection) VALUES ($1,$2,$3)
ON CONFLICT (fingerprint) DO NOTHING RETURNING connection;
