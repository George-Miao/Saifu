UPDATE category_groups SET name=$1,unassigned=$2 WHERE id=$3 RETURNING id;
