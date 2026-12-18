-- All four projections need the same search window. Keep the narrower indexed
-- reads on ledgers without custom rules, including after an edit is reset.
WITH span AS (
    SELECT CASE WHEN custom THEN $1 ELSE $2 END AS first_day,
           CASE WHEN custom THEN $3 ELSE $4 END AS last_day
    FROM (SELECT EXISTS (SELECT 1 FROM schedules WHERE matching IS NOT NULL)
              OR EXISTS (SELECT 1 FROM bill_links WHERE matching IS NOT NULL) AS custom) AS settings
)
