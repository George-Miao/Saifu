INSERT INTO schedule_occurrences (schedule,due,paid_on,skipped,reviewed,category,paid_amount,paid_name)
SELECT s.id,$1,$2,$3,$4,$5,CASE WHEN $2 IS NOT NULL THEN s.amount END,
       CASE WHEN $2 IS NOT NULL THEN s.name END FROM schedules s
LEFT JOIN bill_links b ON b.bill=s.id||':'||$1
WHERE s.id=$6 AND (
   (b.item IS NULL AND s.start=$7 AND s.frequency=$8 AND (SELECT status FROM schedule_changes
       WHERE schedule=s.id AND since<=$1 ORDER BY since DESC LIMIT 1)='active')
   OR ($2 IS NULL AND $3=0 AND (b.item IS NOT NULL OR EXISTS (
       SELECT 1 FROM schedule_occurrences
       WHERE schedule=s.id AND due=$1 AND paid_on IS NOT NULL))))
ON CONFLICT (schedule,due) DO UPDATE SET
   paid_on=coalesce(schedule_occurrences.paid_on,excluded.paid_on),
   paid_amount=coalesce(schedule_occurrences.paid_amount,excluded.paid_amount),
   paid_name=coalesce(schedule_occurrences.paid_name,excluded.paid_name),
   skipped=excluded.skipped,
   reviewed=CASE WHEN excluded.category IS NULL THEN excluded.reviewed ELSE schedule_occurrences.reviewed END,
   category=coalesce(excluded.category,schedule_occurrences.category)
WHERE schedule_occurrences.skipped=0 AND (schedule_occurrences.paid_on IS NULL
   OR (excluded.paid_on IS NULL AND excluded.skipped=0))
RETURNING schedule;
