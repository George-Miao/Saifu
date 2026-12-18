WITH reassignment AS (SELECT $1 AS previous, name AS replacement FROM category_catalog WHERE name=$2)
