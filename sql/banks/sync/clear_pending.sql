DELETE FROM pending WHERE account IN
(SELECT id FROM accounts WHERE connection=$1 AND selected=1);
