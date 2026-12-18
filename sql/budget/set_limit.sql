UPDATE category_catalog SET limit_cents=$1 WHERE name=$2 AND ($3=1 OR limit_cents IS NULL);
