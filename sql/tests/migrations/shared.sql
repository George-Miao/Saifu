SELECT c.limit_cents, g.unassigned, e.name, e.reviewed, p.paid_on, skipped.name
FROM category_catalog c
JOIN category_group_members m ON m.category = c.name
JOIN category_groups g ON g.id = m.group_id
JOIN entries e ON e.category = c.name
JOIN payments p ON p.entry_id = e.id
JOIN entries skipped ON skipped.category = c.name
JOIN skipped_bills s ON s.entry_id = skipped.id;
