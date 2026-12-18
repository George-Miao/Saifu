UPDATE category_catalog SET emoji=$1 WHERE name=$2 RETURNING name;
