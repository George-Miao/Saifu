DELETE FROM category_group_members WHERE category=(SELECT previous FROM reassignment);
