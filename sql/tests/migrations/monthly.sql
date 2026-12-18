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
INSERT INTO schedules (id, name, amount, category, start, frequency)
VALUES ('00000000-0000-4000-8000-000000000001', 'Monthly pass', 3200, 'Transit', '2024-01-01', 'monthly');
INSERT INTO schedule_occurrences (schedule, due, paid_on)
SELECT id, '2024-01-01', '2024-01-02' FROM schedules;
INSERT INTO connections (id, provider) VALUES ('bank', 'simplefin');
INSERT INTO accounts (id, connection, remote, name, institution, balance, balance_at)
VALUES ('a', 'bank', 'a', 'Checking', 'Bank', 0, 0);
INSERT INTO transactions (id, account, remote, name, amount, posted)
VALUES ('fare', 'a', 'fare', 'Monthly pass', -3200, '2024-02-01');
INSERT INTO bill_links (item, bill) SELECT 'fare', id||':2024-02-01' FROM schedules;
