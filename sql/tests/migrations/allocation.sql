SELECT e.name, e.amount_cents, c.limit_cents, c.name
FROM entries e JOIN category_catalog c ON c.name = e.category
WHERE e.name = 'Train';
