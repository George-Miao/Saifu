UPDATE category_rules SET nickname=$1 WHERE id=$2 RETURNING id;
