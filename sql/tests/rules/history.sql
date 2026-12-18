WITH RECURSIVE charges(n) AS (
    SELECT 1 UNION ALL SELECT n+1 FROM charges WHERE n<64
)
INSERT INTO transactions(id,account,remote,name,amount,posted)
SELECT 'pastry-'||n,'rules-a','pastry-'||n,'Étoile '||n,-1000-n,
       CASE WHEN n<=32 THEN '1999-12-01' ELSE '2000-01-01' END
FROM charges;
