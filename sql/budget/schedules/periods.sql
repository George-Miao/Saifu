, periods AS (
   SELECT schedule,status,since,
       lead(since) OVER (PARTITION BY schedule ORDER BY since) AS ends
   FROM schedule_changes WHERE since<=(SELECT last_day FROM span)
)
SELECT s.id,s.name,s.amount,s.category,s.start,s.frequency,s.matching,
       CASE WHEN p.since<first_day THEN first_day ELSE p.since END,p.ends,last_day
FROM periods p JOIN schedules s ON s.id=p.schedule CROSS JOIN span
WHERE s.start<=last_day AND p.status='active' AND (p.ends IS NULL OR p.ends>first_day)
ORDER BY s.id,p.since;
