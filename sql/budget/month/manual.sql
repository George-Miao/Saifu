SELECT e.id, e.reviewed, e.name, e.amount_cents, e.date, coalesce(e.category, ''), e.kind, p.paid_on
FROM entries e LEFT JOIN payments p ON p.entry_id = e.id
WHERE (e.date BETWEEN (SELECT first_day FROM span) AND (SELECT last_day FROM span)
    OR p.paid_on BETWEEN (SELECT first_day FROM span) AND (SELECT last_day FROM span))
  AND NOT EXISTS (SELECT 1 FROM skipped_bills WHERE entry_id=e.id)
ORDER BY coalesce(p.paid_on, e.date) DESC, e.id DESC;
