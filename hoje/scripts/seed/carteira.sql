CREATE TABLE estado (k TEXT PRIMARY KEY, v TEXT NOT NULL, upd INTEGER NOT NULL);
INSERT INTO estado VALUES ('st:x', '{"ops":[{"id":"o1"},{"id":"o2"}],"assinaturas":[{"id":"a1","nome":"Netflix","valor":12.99,"freq":"mensal","data":"2026-12-01","aviso":3,"del":false},{"id":"a2","nome":"Apagada","valor":1,"freq":"mensal","data":"2026-12-01","del":true}]}', 1);
INSERT INTO estado VALUES ('st:y', '{"ops":[],"assinaturas":[{"id":"z","nome":"Outra conta","valor":5,"freq":"mensal","data":"2026-12-01"}]}', 1);
