DELETE FROM schedule_occurrences
WHERE schedule=$1 AND paid_on IS NULL
  AND NOT EXISTS (SELECT 1 FROM bill_links WHERE bill=$1||':'||schedule_occurrences.due);
