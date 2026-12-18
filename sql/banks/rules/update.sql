UPDATE category_rules
SET merchant=$1, needle=$2, exact=$3, kind=$4, category=$5, nickname=$6, revision=revision+1
WHERE id=$7 RETURNING id;
