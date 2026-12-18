INSERT INTO schedule_changes (schedule,since,status)
SELECT schedule,$1,$2 FROM schedule_changes
WHERE schedule=$3 AND since=(SELECT max(since) FROM schedule_changes WHERE schedule=$3)
    AND status<>'archived' AND status<>$2
ON CONFLICT (schedule,since) DO UPDATE SET status=excluded.status
WHERE schedule_changes.status<>'archived' AND schedule_changes.status<>excluded.status
RETURNING schedule;
