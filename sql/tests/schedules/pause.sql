UPDATE schedule_changes SET since='2001-01-01' WHERE schedule=$1 AND status='paused';
