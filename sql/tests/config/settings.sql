SELECT (SELECT count(*) FROM category_rules), (SELECT count(*) FROM schedules),
       (SELECT status FROM schedule_changes), (SELECT limit_cents FROM category_catalog WHERE name='Home');
