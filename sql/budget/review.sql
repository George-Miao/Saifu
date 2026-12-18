UPDATE entries SET reviewed = $1 WHERE id = $2 RETURNING id;
