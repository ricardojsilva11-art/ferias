# Hoje

App pessoal que mostra só o essencial do dia: o relógio de 24 horas com o turno, o sono, o treino e as atividades dos miúdos, o que vem a seguir, o que há para resolver e quanto podes gastar hoje. O resto fica no separador **Tudo**.

Funciona com e sem rede: a app fica guardada no aparelho e mostra os últimos dados que recebeu (os 8 dias seguintes vêm sempre juntos).

Publicada em https://hoje.ricardo-j-silva11.workers.dev/ (Worker `hoje` no Cloudflare). No iPhone: abrir no Safari › Partilhar › **Adicionar ao ecrã principal**.

## De onde vêm os dados

| O quê | App | Como |
|---|---|---|
| Turnos (M/T/N/folga) | Vencimento | D1 `vencimento`, só leitura; a conta é a que está ligada ao Finance Control |
| Horas de cada turno, tarefas, prazos, assinaturas | dia. | D1 `dia`, só leitura |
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

- `GET /api/estado` · `POST /api/entrar {codigo}` → `{token}` (o primeiro código escolhido fica a ser o código da app)
- `GET /api/hoje` → resumo dos próximos 8 dias
- `PUT /api/prefs` · `POST /api/resolver {id}` · `POST /api/token-atalho` · `POST /api/sair`
- `POST /api/gasto {valor, nota?}` com `Authorization: Bearer <chave do atalho>` → regista no Finance Control
