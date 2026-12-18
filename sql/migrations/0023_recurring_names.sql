-- A renamed rule must not change a recorded payment or break an explicit bank match.
ALTER TABLE schedule_occurrences ADD COLUMN paid_name TEXT;
UPDATE schedule_occurrences SET paid_name = (
    SELECT name FROM schedules WHERE id=schedule_occurrences.schedule
) WHERE paid_on IS NOT NULL;

ALTER TABLE bill_links ADD COLUMN scheduled_name TEXT;
UPDATE bill_links SET scheduled_name = (
    SELECT name FROM schedules WHERE id=substr(bill_links.bill,1,36)
) WHERE substr(bill,37,1)=':';
