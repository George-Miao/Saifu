UPDATE entries SET kind = 'expense', reviewed = 0 WHERE id = $1 AND kind = 'bill'
AND EXISTS (SELECT 1 FROM payments WHERE entry_id=$1);
