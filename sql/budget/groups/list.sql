SELECT g.id,m.category,g.name,g.unassigned
FROM category_groups g JOIN category_group_members m ON m.group_id=g.id
ORDER BY g.name,m.category;
