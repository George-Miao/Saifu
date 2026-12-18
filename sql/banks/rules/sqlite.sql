bank AS (SELECT id,account,amount,decision,saifu_fold(name) AS folded FROM transactions),
