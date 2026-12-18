UPDATE schedules SET amount=coalesce(CAST($1 AS BIGINT),amount),
    matching=CASE WHEN $2=1 THEN $3 ELSE matching END
WHERE id=$4 AND (SELECT status FROM schedule_changes
    WHERE schedule=$4 ORDER BY since DESC LIMIT 1) IN ('active','paused')
RETURNING id;
