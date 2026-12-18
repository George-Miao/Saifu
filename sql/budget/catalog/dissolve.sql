DELETE FROM category_groups
WHERE id=(SELECT group_id FROM category_group_members JOIN reassignment ON category=previous)
  AND NOT EXISTS (SELECT 1 FROM category_group_members WHERE group_id=category_groups.id AND category<>$1);
