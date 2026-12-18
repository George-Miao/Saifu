UPDATE category_catalog SET name=$1,emoji=$2 WHERE name=$3 RETURNING name;
