INSERT INTO dismissed_suggestions (name,amount) VALUES ($1,$2)
ON CONFLICT (name,amount) DO NOTHING;
