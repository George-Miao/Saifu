UPDATE mcp_token SET fingerprint = $1, revision = revision + 1
WHERE id = 1 AND revision = $2 RETURNING revision;
