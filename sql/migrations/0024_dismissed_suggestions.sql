CREATE TABLE dismissed_suggestions (
    name TEXT NOT NULL,
    amount BIGINT NOT NULL CHECK (amount > 0),
    PRIMARY KEY (name, amount)
);
