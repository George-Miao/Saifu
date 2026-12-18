UPDATE category_rules SET category=nullif(replacement,'') FROM reassignment WHERE category=previous;
