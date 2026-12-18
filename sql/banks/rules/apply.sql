UPDATE transactions AS t SET decision=nullif(winner.kind,'expense'),category=winner.category,by_rule=1
FROM (SELECT id AS rule_id,kind,category,revision FROM category_rules
      WHERE (needle=$1 OR (exact=0 AND replace($1,needle,'')<>$1))
        AND (($2<0 AND kind IN ('expense','transfer','duplicate'))
          OR ($2>0 AND kind IN ('income','refund','transfer','duplicate')))
      ORDER BY exact DESC,length(needle) DESC,needle LIMIT 1) AS winner
WHERE winner.rule_id=$3 AND t.id=$4 AND t.account=$5 AND t.name=$6
   AND t.amount=$2 AND t.posted=$7 AND t.reviewed=$8 AND winner.revision=$9 AND
