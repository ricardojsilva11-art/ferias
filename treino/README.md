# Treino

App pessoal de treino, corrida e recuperação. Publicada em https://treino.ricardo-j-silva11.workers.dev/ (Worker `treino`).
Não depende do Claude e abre sem rede.

| Pasta | O que é |
|---|---|
| `public/` | A página (HTML, CSS e JavaScript simples, sem compilação). |
| `supabase/treino-api.ts` | A função `treino-api` do Supabase: acesso por código pessoal, dados e turnos. Publica-se no Supabase, não neste deploy. |
| `supabase/schema.sql` | As tabelas e funções SQL usadas pela app. |

- Este repositório é público: não guardar aqui dados de saúde, treinos, códigos nem chaves.
- As tabelas têm RLS e estão fechadas ao público; só a função lhes acede.
- Ao mudar ficheiros de `public/`, aumentar o número em `CACHE` no `sw.js`.
- Os turnos vêm do calendário da app Férias e trocas (`/cal/<id>.ics`).

Deploy: automático em cada push para `main` que mexa em `treino/` (`.github/workflows/treino.yml`).
