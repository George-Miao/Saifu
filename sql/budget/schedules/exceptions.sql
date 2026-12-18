, exceptions AS (
   SELECT schedule,due FROM schedule_occurrences
   WHERE due BETWEEN (SELECT first_day FROM span) AND (SELECT last_day FROM span)
      OR paid_on BETWEEN (SELECT first_day FROM span) AND (SELECT last_day FROM span)
   UNION
   SELECT substr(b.bill,1,36),substr(b.bill,38)
   FROM bill_links b JOIN transactions t ON t.id=b.item CROSS JOIN span
   WHERE substr(b.bill,37,1)=':' AND
       (substr(b.bill,38) BETWEEN first_day AND last_day OR t.posted BETWEEN first_day AND last_day)
)
SELECT x.schedule,x.due,o.paid_on,coalesce(o.skipped,0),coalesce(o.reviewed,0),b.item,o.category,
       coalesce(o.paid_name,b.scheduled_name,s.name),coalesce(o.paid_amount,b.scheduled_amount,s.amount),s.category,
       CASE WHEN EXISTS (SELECT 1 FROM schedule_changes WHERE schedule=s.id) THEN s.frequency END,
       CASE WHEN b.item IS NULL THEN s.matching ELSE b.matching END
FROM exceptions x JOIN series s ON s.id=x.schedule
LEFT JOIN schedule_occurrences o ON o.schedule=x.schedule AND o.due=x.due
LEFT JOIN bill_links b ON b.bill=x.schedule||':'||x.due
ORDER BY x.schedule,x.due;
