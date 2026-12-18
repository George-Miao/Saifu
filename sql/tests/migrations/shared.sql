SELECT c.limit_cents, g.unassigned, e.name, e.reviewed, p.paid_on, skipped.name,
       (SELECT paid_amount FROM schedule_occurrences WHERE due='2024-01-01'),
       (SELECT scheduled_amount FROM bill_links WHERE item='fare')
FROM category_catalog c
JOIN category_group_members m ON m.category = c.name
JOIN category_groups g ON g.id = m.group_id
JOIN entries e ON e.category = c.name
JOIN payments p ON p.entry_id = e.id
JOIN entries skipped ON skipped.category = c.name
JOIN skipped_bills s ON s.entry_id = skipped.id;
