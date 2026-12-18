SELECT s.id,c.status,s.name,s.amount,s.category,s.start,s.frequency,s.matching
FROM schedules s JOIN schedule_changes c ON c.schedule=s.id
WHERE c.since=(SELECT max(since) FROM schedule_changes WHERE schedule=s.id)
ORDER BY s.name,s.id;
