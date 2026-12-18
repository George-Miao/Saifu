WITH span AS (SELECT $1 AS first_day,$2 AS last_day)
, draft AS (
    SELECT $3 AS id,$4 AS name,CAST($5 AS BIGINT) AS amount,$6 AS start,$7 AS frequency,$8 AS matching
    WHERE $3='draft' OR EXISTS (SELECT 1 FROM schedule_changes WHERE schedule=$3)
)
, series AS (
    SELECT id,name,amount,category,start,frequency,matching FROM schedules WHERE id<>$3
    UNION ALL
    SELECT id,name,amount,'',start,frequency,matching FROM draft
)
, timeline AS (
    SELECT schedule,since,status FROM schedule_changes
    UNION ALL
    SELECT id,start,'active' FROM draft
    WHERE NOT EXISTS (SELECT 1 FROM schedule_changes WHERE schedule=draft.id AND since<=draft.start)
)
