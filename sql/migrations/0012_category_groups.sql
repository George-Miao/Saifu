CREATE TABLE IF NOT EXISTS category_groups (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS category_group_members (
    category TEXT PRIMARY KEY NOT NULL REFERENCES category_catalog (name) ON UPDATE CASCADE,
    group_id TEXT NOT NULL REFERENCES category_groups (id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS category_group_members_by_group ON category_group_members (group_id);

CREATE TABLE IF NOT EXISTS category_group_budgets (
    group_id TEXT NOT NULL REFERENCES category_groups (id) ON DELETE CASCADE,
    month TEXT NOT NULL,
    unassigned BIGINT NOT NULL CHECK (unassigned > 0),
    PRIMARY KEY (group_id, month)
);
