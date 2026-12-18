SELECT id,merchant,exact,kind,category,needle,revision,nickname FROM category_rules
ORDER BY exact DESC,length(needle) DESC,needle,kind;
