DELETE FROM bill_links WHERE item=$1 RETURNING item;
