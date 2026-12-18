UPDATE accounts SET remote=$1,name=$2,institution=$3,balance=$4,balance_at=$5,
kind=$6,missing=0 WHERE id=$7;
