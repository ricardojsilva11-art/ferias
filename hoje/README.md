# Hoje

App pessoal que mostra só o essencial do dia: o relógio de 24 horas com o turno, o sono, o treino e as atividades dos miúdos, o que vem a seguir, o que há para resolver e quanto podes gastar hoje. O resto fica no separador **Tudo**.

Funciona com e sem rede: a app fica guardada no aparelho e mostra os últimos dados que recebeu (os 8 dias seguintes vêm sempre juntos).

Publicada em https://hoje.ricardo-j-silva11.workers.dev/ (Worker `hoje` no Cloudflare). No iPhone: abrir no Safari › Partilhar › **Adicionar ao ecrã principal**.

## De onde vêm os dados

| O quê | App | Como |
|---|---|---|
| Turnos (M/T/N/folga) | Vencimento | D1 `vencimento`, só leitura; a conta é a que está ligada ao Finance Control |
| Assinaturas a renovar | Carteira | D1 `carteira`, só leitura |
| Tarefas e prazos | Hoje | D1 `hoje`, tabela `itens` (Tudo › Tarefas e prazos) |
| Atividades e férias escolares dos filhos | Os Meus Filhos | D1 `filhos`, só leitura (as aulas ficam escondidas, a não ser que se ligue "Mostrar também as aulas") |
| Vencimento, fixas, créditos, poupança, gastos | Finance Control | D1 `finance`, leitura; escreve só novos gastos do atalho do MB WAY em `variable_expenses` |
| Dias com os miúdos, horas de treino, pendentes resolvidos, sessões | Hoje | D1 `hoje` |

## Quanto podes gastar hoje

(vencimento que conta para o mês − despesas fixas − prestações de créditos − poupança mensal planeada − gastos do mês antes de hoje) ÷ dias que faltam, menos o que já gastaste hoje.
Os gastos são os registados no Finance Control (atalho do MB WAY ou à mão) mais os movimentos dos extratos importados que não estejam ligados a nada; um movimento do extrato com o mesmo valor de um gasto do atalho, até 2 dias de diferença, não conta duas vezes.

## Ficheiros

| Ficheiro | O que é |
|---|---|
| `public/index.html` | A app (HTML, CSS e JS num só ficheiro). |
| `public/sw.js` | Guarda a app para abrir sem rede. |
| `src/worker.js` | O Worker: serve a app, a API e o registo de gastos. |
| `src/logica.js` | Cálculo dos dias, pendentes e dinheiro (sem acesso a bases de dados; testável). |
| `scripts/test.mjs` | Testes da lógica (`npm test`). |
| `scripts/seed/` | Bases de exemplo para testar localmente (`wrangler dev --local`). |

## API

- `GET /api/estado` · `POST /api/entrar {codigo}` → `{token, codigoFraco}` (o primeiro código escolhido fica a ser o código da app; tem de ter 8+ caracteres com letras e números)
- `GET /api/seguranca` → `{codigoFraco, sessoes}` · `POST /api/codigo {atual, novo}` (muda o código e termina as sessões dos outros aparelhos) · `POST /api/sair-todos`

### Segurança do acesso

- Bloqueio progressivo: a cada 5 códigos errados seguidos a entrada fica bloqueada 15 min, depois 30 min, 1 h… até 24 h (regras em `src/seguranca.js`, testadas em `scripts/test.mjs`).
- Um código antigo que não cumpra as regras continua a funcionar, mas a app mostra um aviso e o formulário para o mudar em Tudo › Definições.
- As sessões da app caem ao fim de 90 dias sem uso; a chave do atalho do MB WAY ao fim de 1 ano sem uso.
- Pedidos com mais de 64 KB são recusados; todas as respostas levam cabeçalhos de segurança (HSTS, CSP na página, `nosniff`, `frame-ancestors 'none'`).
- `GET /api/hoje` → resumo dos próximos 8 dias
- `POST /api/item {tipo: tarefa|prazo, id?, nome, data, hora?, rep?, aviso?, apagar?}`
- `PUT /api/prefs` · `POST /api/resolver {id}` · `POST /api/token-atalho` · `POST /api/sair`
- `POST /api/gasto {valor, nota?}` com `Authorization: Bearer <chave do atalho>` → regista no Finance Control
