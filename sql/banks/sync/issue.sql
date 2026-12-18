INSERT INTO sync_issues (at,request,status,encrypted_errors,connection,response)
SELECT $1,$2,CAST($3 AS BIGINT),$4,id,warning FROM connections WHERE id=$5
ON CONFLICT (connection) DO UPDATE SET at=excluded.at,request=excluded.request,
status=excluded.status,response=excluded.response,encrypted_errors=excluded.encrypted_errors;
