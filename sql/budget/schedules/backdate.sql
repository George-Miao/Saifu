INSERT INTO schedule_changes (schedule,since,status)
SELECT id,start,'active' FROM editable
WHERE NOT EXISTS (SELECT 1 FROM schedule_changes WHERE schedule=editable.id AND since<=editable.start);
