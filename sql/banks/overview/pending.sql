SELECT p.account,p.name,p.amount FROM pending p JOIN accounts a ON a.id=p.account WHERE a.selected=1 AND $1=1 ORDER BY p.name;
