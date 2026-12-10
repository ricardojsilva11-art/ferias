CREATE TABLE docs (uid TEXT NOT NULL, id TEXT NOT NULL, data TEXT, updated INTEGER NOT NULL, srv INTEGER NOT NULL, PRIMARY KEY (uid, id));
INSERT INTO docs VALUES ('__import__','events:e1','{"child":"noah","title":"Futebol","start":"18:45","end":"20:15","type":"atividade","weekdays":[2,4,5],"from":"2026-11-13","until":"2027-06-30","skip":[],"id":"e1"}',1,1);
INSERT INTO docs VALUES ('__import__','breaks:natal','{"id":"natal","from":"2026-12-16","until":"2027-01-03","kids":["afonso","noah","gabriel"],"title":"Férias de Natal","kind":"ferias"}',1,1);
INSERT INTO docs VALUES ('__import__','settings','{"split":50}',1,1);
