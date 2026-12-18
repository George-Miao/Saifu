DELETE FROM category_catalog WHERE name=(SELECT previous FROM reassignment) RETURNING name;
