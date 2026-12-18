-- Keep the allocation's category foreign key tied to the original due month.
CREATE TABLE IF NOT EXISTS payments (
    entry_id BIGINT PRIMARY KEY REFERENCES entries (id),
    paid_on TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS payments_dates ON payments (paid_on);
CREATE INDEX IF NOT EXISTS entries_dates ON entries (date);
CREATE TABLE IF NOT EXISTS skipped_bills (
    entry_id BIGINT PRIMARY KEY REFERENCES entries (id)
);
