ALTER TABLE schedule_occurrences ADD COLUMN category TEXT REFERENCES category_catalog (name) ON UPDATE CASCADE;
