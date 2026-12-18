SELECT connection FROM simplefin_claims WHERE slot=$1 AND complete=1 LIMIT 1;
