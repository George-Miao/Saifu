-- Manual spending requires a category key. An occurrence with NULL inherits
-- its schedule's category, so explicitly uncategorized allocations use ''.
INSERT INTO category_catalog (name) VALUES ('') ON CONFLICT (name) DO NOTHING;
