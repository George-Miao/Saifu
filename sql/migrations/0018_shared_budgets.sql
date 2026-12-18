ALTER TABLE category_catalog ADD COLUMN limit_cents BIGINT CHECK (limit_cents >= 0);
ALTER TABLE category_groups ADD COLUMN unassigned BIGINT NOT NULL DEFAULT 0 CHECK (unassigned >= 0);

-- Prefer the latest funded month through today, then the first future one.
-- Manual entries used to create zero-value placeholders.
WITH ranked AS (
    SELECT name, limit_cents,
           row_number() OVER (
               PARTITION BY name
               ORDER BY limit_cents = 0,
                        CASE WHEN month <= substr(CAST(CURRENT_DATE AS TEXT), 1, 7) THEN month END DESC NULLS LAST,
                        month
           ) AS priority
    FROM categories
)
UPDATE category_catalog SET limit_cents = ranked.limit_cents
FROM ranked WHERE ranked.name = category_catalog.name AND ranked.priority = 1;

UPDATE category_groups SET unassigned = coalesce((
    SELECT unassigned FROM category_group_budgets
    WHERE group_id = category_groups.id
    ORDER BY CASE WHEN month <= substr(CAST(CURRENT_DATE AS TEXT), 1, 7) THEN month END DESC NULLS LAST,
             month
    LIMIT 1
), 0);

DROP TABLE category_group_budgets;
DROP TABLE categories;
