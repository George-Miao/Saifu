CREATE TABLE IF NOT EXISTS categories (
    month TEXT NOT NULL,
    name TEXT NOT NULL,
    limit_cents BIGINT NOT NULL CHECK (limit_cents >= 0),
    PRIMARY KEY (month, name)
);

CREATE TABLE IF NOT EXISTS entries (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name TEXT NOT NULL,
    amount_cents BIGINT NOT NULL CHECK (amount_cents > 0),
    date TEXT NOT NULL,
    month TEXT GENERATED ALWAYS AS (substr(date, 1, 7)) STORED,
    category TEXT,
    kind TEXT NOT NULL CHECK (kind IN ('expense', 'bill', 'income')),
    reviewed BIGINT NOT NULL DEFAULT 0 CHECK (reviewed IN (0, 1)),
    CHECK ((kind = 'income') = (category IS NULL)),
    FOREIGN KEY (month, category) REFERENCES categories (month, name)
);

CREATE INDEX IF NOT EXISTS entries_month_date ON entries (month, date);
