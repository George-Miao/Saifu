UPDATE transactions SET category=nullif(replacement,'') FROM reassignment WHERE category=previous;
