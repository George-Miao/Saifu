, series AS (SELECT id,name,amount,category,start,frequency,matching FROM schedules)
, timeline AS (SELECT schedule,since,status FROM schedule_changes)
