DELETE FROM transfer_pairs WHERE debit=$1 OR credit=$1 RETURNING debit;
