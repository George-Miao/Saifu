DELETE FROM category_groups WHERE id=$1 RETURNING id;
