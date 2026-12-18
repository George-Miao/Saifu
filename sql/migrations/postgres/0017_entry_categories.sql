-- Dropping the generated month removes its composite foreign key and index.
ALTER TABLE entries DROP COLUMN month;
ALTER TABLE entries ADD FOREIGN KEY (category) REFERENCES category_catalog (name) ON UPDATE CASCADE;
