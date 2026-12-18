UPDATE connections SET oldest=$1,empty_windows=$2,backfill_until=$3 WHERE id=$4;
