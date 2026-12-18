SELECT a.id,a.connection,a.name,a.institution,a.balance,a.balance_at,a.selected,a.missing,
       a.kind,t.source,t.provider_kind
FROM accounts a LEFT JOIN account_typing t ON t.account=a.id
ORDER BY a.institution,a.name,a.id;
