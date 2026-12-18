INSERT INTO account_typing (account,source,provider_kind) VALUES ($1,'provider',$2)
ON CONFLICT (account) DO UPDATE SET provider_kind=excluded.provider_kind
WHERE account_typing.source='provider' AND account_typing.provider_kind IS DISTINCT FROM excluded.provider_kind;
