INSERT INTO transactions (id,account,remote,name,amount,posted,decision) VALUES
('b1','daily','b1','Bank only',-900,$1,NULL), ('b2','daily','b2','Bank only',-900,$2,'expense'),
('bus','daily','bus','BUS',-600,$2,NULL),
('t1','daily','t1','Internal',-700,$1,NULL), ('t2','daily','t2','Internal',-700,$2,NULL),
('c1','daily','c1','Incoming',700,$1,NULL), ('c2','daily','c2','Incoming',700,$2,NULL),
('d1','daily','d1','Duplicate',-100,$1,'duplicate'), ('d2','daily','d2','Duplicate',-100,$2,NULL),
('s1','daily','s1','Same day',-100,$1,NULL), ('s2','daily','s2','Same day',-100,$1,NULL);
