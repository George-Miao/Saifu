INSERT INTO account_typing (account,source) VALUES ($1,'manual')
ON CONFLICT (account) DO UPDATE SET source='manual',provider_kind=NULL
WHERE account_typing.source<>'manual';
