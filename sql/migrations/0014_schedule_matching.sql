-- A missing rule keeps the original amount, name and global date window.
ALTER TABLE schedules ADD COLUMN matching TEXT;

-- A confirmed link keeps the rule that approved it, even after a schedule edit.
ALTER TABLE bill_links ADD COLUMN matching TEXT;
CREATE INDEX bill_link_matching ON bill_links (item) WHERE matching IS NOT NULL;
