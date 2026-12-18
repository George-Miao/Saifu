INSERT INTO category_groups (id,name,unassigned) VALUES ($1,$2,$3) RETURNING id;
