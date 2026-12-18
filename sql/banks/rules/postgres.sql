bank AS (
    SELECT id,account,amount,decision,
           lower(regexp_replace(name COLLATE pg_unicode_fast, '^\s+|\s+$', '', 'g')) AS folded
    FROM transactions
),
