UPDATE schedules SET matching=$1
WHERE id=$2 AND (SELECT status FROM schedule_changes
    WHERE schedule=$2 ORDER BY since DESC LIMIT 1) IN ('active','paused')
RETURNING id;
