WITH editable AS (
    SELECT s.id,s.start,s.category FROM schedules s
    WHERE s.id=$1 AND (SELECT status FROM schedule_changes
        WHERE schedule=s.id ORDER BY since DESC LIMIT 1) IN ('active','paused')
)
