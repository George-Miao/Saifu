INSERT INTO category_group_members (group_id,category)
SELECT id,$1 FROM category_groups WHERE id=$2;
