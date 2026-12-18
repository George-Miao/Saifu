INSERT INTO categories (month, name, limit_cents) VALUES
    ('2024-01', 'Transit', 4000), ('2024-03', 'Transit', 0), ('9999-12', 'Transit', 7500);
INSERT INTO entries (name, amount_cents, date, category, kind, reviewed) VALUES
    ('Pass', 3100, '2024-02-29', 'Transit', 'expense', 1),
    ('Ticket', 800, '2024-03-18', 'Transit', 'bill', 0);
INSERT INTO payments (entry_id, paid_on) SELECT id, '2024-03-01' FROM entries WHERE name='Pass';
INSERT INTO skipped_bills (entry_id) SELECT id FROM entries WHERE name='Ticket';
INSERT INTO category_groups (id, name) VALUES ('travel', 'Travel');
INSERT INTO category_group_members (group_id, category) VALUES ('travel', 'Transit');
INSERT INTO category_group_budgets (group_id, month, unassigned) VALUES
    ('travel', '2024-01', 700), ('travel', '2024-02', 500), ('travel', '9999-12', 900);
