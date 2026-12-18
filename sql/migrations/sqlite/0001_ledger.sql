CREATE TABLE IF NOT EXISTS categories (
    month TEXT NOT NULL,
    name TEXT NOT NULL,
    limit_cents INTEGER NOT NULL CHECK (limit_cents >= 0),
    PRIMARY KEY (month, name)
) STRICT, WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS entries (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
    date TEXT NOT NULL,
    month TEXT AS (substr(date, 1, 7)),
    category TEXT,
    kind TEXT NOT NULL CHECK (kind IN ('expense', 'bill', 'income')),
    reviewed INTEGER NOT NULL DEFAULT 0 CHECK (reviewed IN (0, 1)),
    CHECK ((kind = 'income') = (category IS NULL)),
    FOREIGN KEY (month, category) REFERENCES categories (month, name)
) STRICT;

CREATE INDEX IF NOT EXISTS entries_month_date ON entries (month, date);
