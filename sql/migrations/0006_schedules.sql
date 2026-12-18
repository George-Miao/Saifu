CREATE TABLE IF NOT EXISTS schedules (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    amount BIGINT NOT NULL CHECK (amount > 0),
    category TEXT NOT NULL,
    start TEXT NOT NULL,
    frequency TEXT NOT NULL CHECK (frequency IN ('weekly','biweekly','monthly','quarterly','yearly'))
);

-- The last change on a day determines whether that day's bill is reserved.
CREATE TABLE IF NOT EXISTS schedule_changes (
    schedule TEXT NOT NULL REFERENCES schedules (id),
    since TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('active','paused','archived')),
    PRIMARY KEY (schedule, since)
);

-- Ordinary due dates are projected, never inserted by a read.
CREATE TABLE IF NOT EXISTS schedule_occurrences (
    schedule TEXT NOT NULL REFERENCES schedules (id),
    due TEXT NOT NULL,
    paid_on TEXT,
    skipped BIGINT NOT NULL DEFAULT 0 CHECK (skipped IN (0,1)),
    reviewed BIGINT NOT NULL DEFAULT 0 CHECK (reviewed IN (0,1)),
    PRIMARY KEY (schedule, due),
    CHECK (skipped = 0 OR (paid_on IS NULL AND reviewed = 0))
);
CREATE INDEX IF NOT EXISTS schedule_due ON schedule_occurrences (due);
CREATE INDEX IF NOT EXISTS schedule_paid ON schedule_occurrences (paid_on) WHERE paid_on IS NOT NULL;
