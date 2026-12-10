CREATE TABLE estado (k TEXT PRIMARY KEY, v TEXT NOT NULL, upd INTEGER NOT NULL);
CREATE TABLE itens (k TEXT NOT NULL, col TEXT NOT NULL, id TEXT NOT NULL, upd INTEGER NOT NULL, rev INTEGER NOT NULL, v TEXT NOT NULL, PRIMARY KEY (k, col, id));
INSERT INTO estado VALUES ('old:st:x', '{"v":1,"cfg":{"horas":{"M":["06:30","15:00"],"T":["14:45","23:15"],"N":["23:00","07:00"]}}}', 1);
INSERT INTO itens VALUES ('st:x','tarefas','t1',1,1,'{"id":"t1","t":"Medicina do trabalho","data":"2026-12-10","hora":"12:30","feito":false}');
INSERT INTO itens VALUES ('st:x','tarefas','t2',1,1,'{"id":"t2","t":"apagada","data":"2026-12-10","del":true}');
INSERT INTO itens VALUES ('st:x','prazos','p1',1,1,'{"id":"p1","nome":"IUC","data":"2026-12-14","rep":12,"aviso":30}');
INSERT INTO itens VALUES ('st:x','assinaturas','a1',1,1,'{"id":"a1","nome":"netflix","valor":12.99,"freq":"mensal","data":"2026-12-01","aviso":3}');
INSERT INTO itens VALUES ('st:y','tarefas','z',1,1,'{"id":"z","t":"outra conta","data":"2026-12-10"}');
