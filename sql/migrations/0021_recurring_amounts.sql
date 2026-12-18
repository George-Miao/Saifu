-- A later price change must not rewrite a payment or invalidate a confirmed match.
ALTER TABLE schedule_occurrences ADD COLUMN paid_amount BIGINT CHECK (paid_amount > 0);
UPDATE schedule_occurrences SET paid_amount = (
    SELECT amount FROM schedules WHERE id = schedule_occurrences.schedule
) WHERE paid_on IS NOT NULL;

ALTER TABLE bill_links ADD COLUMN scheduled_amount BIGINT CHECK (scheduled_amount > 0);
UPDATE bill_links SET scheduled_amount = (
    SELECT amount FROM schedules WHERE id = substr(bill_links.bill, 1, 36)
) WHERE substr(bill, 37, 1) = ':';
