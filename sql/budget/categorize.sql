UPDATE entries SET category=$1
WHERE id=$2 AND kind IN ('expense','bill')
  AND EXISTS (SELECT 1 FROM category_catalog WHERE name=$1)
  AND NOT EXISTS (SELECT 1 FROM skipped_bills WHERE entry_id=$2)
RETURNING id;
