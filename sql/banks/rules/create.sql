INSERT INTO category_rules (merchant,needle,exact,kind,category,nickname,id) VALUES ($1,$2,$3,$4,$5,$6,$7)
ON CONFLICT DO NOTHING RETURNING id;
