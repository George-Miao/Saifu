UPDATE connections SET oldest=NULL, backfill_until=0, empty_windows=0,
attempted=0, history_attempt=0 WHERE id=$1;
