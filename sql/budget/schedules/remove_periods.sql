DELETE FROM schedule_changes WHERE schedule=$1 RETURNING schedule;
