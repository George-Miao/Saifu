UPDATE connections SET last_sync=$1,oldest=$2,backfill_until=$3,empty_windows=0 WHERE id=$4;
