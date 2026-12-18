-- Rebuild both dependent tables with the entries they reference, keeping foreign keys on.
CREATE TABLE new_entries (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
    date TEXT NOT NULL,
    category TEXT REFERENCES category_catalog (name) ON UPDATE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('expense', 'bill', 'income')),
    reviewed INTEGER NOT NULL DEFAULT 0 CHECK (reviewed IN (0, 1)),
    CHECK ((kind = 'income') = (category IS NULL))
) STRICT;
INSERT INTO new_entries (id, name, amount_cents, date, category, kind, reviewed)
SELECT id, name, amount_cents, date, category, kind, reviewed FROM entries;

CREATE TABLE new_payments (
    entry_id INTEGER PRIMARY KEY REFERENCES new_entries (id),
    paid_on TEXT NOT NULL
) STRICT;
INSERT INTO new_payments (entry_id, paid_on) SELECT entry_id, paid_on FROM payments;
CREATE TABLE new_skipped_bills (
    entry_id INTEGER PRIMARY KEY REFERENCES new_entries (id)
) STRICT;
INSERT INTO new_skipped_bills (entry_id) SELECT entry_id FROM skipped_bills;

DROP TABLE payments;
DROP TABLE skipped_bills;
DROP TABLE entries;
ALTER TABLE new_entries RENAME TO entries;
ALTER TABLE new_payments RENAME TO payments;
ALTER TABLE new_skipped_bills RENAME TO skipped_bills;
CREATE INDEX entries_dates ON entries (date);
CREATE INDEX payments_dates ON payments (paid_on);
