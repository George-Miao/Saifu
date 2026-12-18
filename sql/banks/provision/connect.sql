INSERT INTO connections (id,provider,access) VALUES ($1,'simplefin',$2)
ON CONFLICT (id) DO UPDATE SET access=excluded.access,warning=NULL,attempted=0;
