DELETE FROM category_rules WHERE id=$1 RETURNING id;
