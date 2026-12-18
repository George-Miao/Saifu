UPDATE schedules SET name=$2,amount=$3,category=$4,start=$5,frequency=$6,matching=$7
WHERE id IN (SELECT id FROM editable) RETURNING id;
