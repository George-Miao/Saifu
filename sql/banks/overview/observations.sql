SELECT account,at,balance FROM (SELECT account,at,balance,row_number() OVER (PARTITION BY account ORDER BY at DESC) AS position FROM observations) h WHERE position<=60 ORDER BY at DESC;
