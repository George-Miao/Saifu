INSERT INTO category_catalog (name)
SELECT category FROM category_rules WHERE id=$1 AND category IS NOT NULL
ON CONFLICT (name) DO NOTHING;
