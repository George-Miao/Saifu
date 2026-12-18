UPDATE transactions SET decision=$1, category=$2, by_rule=0
WHERE id=$3 AND ($1 IN ('transfer','duplicate') OR (amount > 0 AND $1 IN ('income','refund')) OR (amount < 0 AND $1='expense'))
AND ($2 IS NULL OR EXISTS (SELECT 1 FROM category_catalog WHERE name=$2))
AND NOT EXISTS (SELECT 1 FROM transfer_pairs WHERE debit=$3 OR credit=$3)
AND NOT EXISTS (SELECT 1 FROM bill_links WHERE item=$3) RETURNING id;
