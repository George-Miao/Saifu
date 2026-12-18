matches AS (
    SELECT t.id FROM bank t
    JOIN accounts a ON a.id=t.account AND a.selected=1
    CROSS JOIN target r
    WHERE (t.decision IS NULL OR t.decision<>'hold')
      AND ((t.amount<0 AND r.kind IN ('expense','transfer','duplicate'))
        OR (t.amount>0 AND r.kind IN ('income','refund','transfer','duplicate')))
      AND (t.folded=r.needle OR (r.exact=0 AND replace(t.folded,r.needle,'')<>t.folded))
      AND NOT EXISTS (SELECT 1 FROM transfer_pairs p WHERE p.debit=t.id OR p.credit=t.id)
      AND NOT EXISTS (SELECT 1 FROM bill_links l WHERE l.item=t.id)
      -- Replace the prior version when editing. Exact wins, then longest, then lexical order.
      AND NOT EXISTS (
          SELECT 1 FROM category_rules other
          WHERE (r.id IS NULL OR other.id<>r.id)
            AND ((t.amount<0 AND other.kind IN ('expense','transfer','duplicate'))
              OR (t.amount>0 AND other.kind IN ('income','refund','transfer','duplicate')))
            AND (other.exact,length(other.needle),r.needle) > (r.exact,length(r.needle),other.needle)
            AND (t.folded=other.needle OR (other.exact=0 AND replace(t.folded,other.needle,'')<>t.folded))
      )
)
