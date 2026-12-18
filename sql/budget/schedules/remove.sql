-- Recorded payments and confirmed links still need the name, category and cadence.
DELETE FROM schedules
WHERE id=$1 AND NOT EXISTS (SELECT 1 FROM schedule_occurrences WHERE schedule=$1)
  AND NOT EXISTS (SELECT 1 FROM bill_links WHERE substr(bill,1,37)=$1||':');
