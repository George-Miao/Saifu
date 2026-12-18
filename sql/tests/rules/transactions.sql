INSERT INTO transactions(id,account,remote,name,amount,posted,reviewed,decision,category)
VALUES ('h1','rules-a','remote-1','Aster Market',-401,'2000-01-03',1,NULL,NULL),
       ('h2','rules-a','remote-2','Aster Cafe',-402,'2000-01-03',0,NULL,NULL),
       ('h3','rules-a','remote-3','Aster Deli',-403,'2000-01-03',0,NULL,NULL),
       ('h4','rules-a','remote-4','Aster Books',-404,'2000-01-03',0,NULL,NULL),
       ('h5','rules-a','remote-5','Aster Lunch',-405,'2000-01-03',0,NULL,NULL),
       ('h6','rules-a','remote-6','Aster Move',-406,'2000-01-03',0,NULL,NULL),
       ('h7','rules-b','remote-7','Aster Credit',406,'2000-01-03',0,NULL,NULL),
       ('h8','rules-a','remote-8','Aster Bill',-408,'2000-01-03',0,NULL,NULL),
       ('h9','rules-c','hidden','Aster Hidden',-409,'2000-01-03',0,NULL,NULL),
       ('hold','rules-a','hold','Aster Hold',-410,'2000-01-03',0,'hold',NULL),
       ('prior','rules-a','prior','Aster Prior',-411,'2000-01-03',0,NULL,'Other'),
       ('kept','rules-a','kept','Aster Manual',-412,'2000-01-03',0,'expense',NULL),
       ('news','rules-a','news','Aster News',-413,'2000-01-03',0,NULL,NULL);
