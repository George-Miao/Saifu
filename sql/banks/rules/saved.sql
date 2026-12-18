WITH target AS (SELECT id,needle,exact,kind,category FROM category_rules WHERE id=$1),
