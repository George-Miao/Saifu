WITH reassignment AS (
    SELECT src.name AS previous, dst.name AS replacement
    FROM category_catalog src CROSS JOIN category_catalog dst
    WHERE src.name=$1 AND dst.name=$2
)
