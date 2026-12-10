# Férias e trocas

App pessoal que lê a escala e os valores da app Vencimento (só leitura) para:
- marcar férias e ver os pontos (AE SITAVA/TAP, cláusula 52.ª) e o custo no líquido por período;
- simular trocas de turno e ver o efeito em cada recibo.
- exportar as férias e os turnos para o calendário (ficheiros `.ics`) ou subscrevê-los por link no Google Calendar / iPhone, com atualização automática;
- ver lembretes no topo: dias de férias por marcar, períodos do plano que já passaram sem estarem nas férias gozadas e as próximas férias.

Publicada em https://ferias.ricardo-j-silva11.workers.dev/ (Worker `ferias` no Cloudflare).

## Ficheiros

| Ficheiro | O que é |
|---|---|
| `index.html` | A página. É embutida no Worker em cada deploy (já não é lida do GitHub em cada visita). |
| `src/worker.js` | O Worker: serve a página e as fontes, lê a app Vencimento e guarda as férias no KV. |
| `fonts/` | Inter e Space Grotesk (SIL OFL 1.1), servidas pelo próprio Worker. |
| `scripts/motor.mjs` | Copia o motor de cálculo da app Vencimento para o `index.html`. |
| `scripts/build.mjs` | Gera `build/pagina.js` com a página e a Content-Security-Policy. |
| `wrangler.toml` | Configuração do Worker e dos bindings (D1 `vencimento` só leitura, KV `ferias`). |

## Motor de cálculo: uma só fonte

As tabelas de IRS, os feriados e o cálculo do recibo pertencem à app Vencimento. No `index.html` estão entre
marcadores `/* @motor-vencimento:…:inicio */` e `…:fim */` e são substituídos pela versão publicada da
Vencimento em cada deploy e numa verificação diária. Não edite esses blocos aqui: altere a app Vencimento.
Se num ano ainda não houver tabelas de IRS, a página avisa que está a usar as do ano mais próximo.

## Deploy

Automático pelo GitHub Actions (`.github/workflows/deploy.yml`) em cada push para `main`, com os segredos
`CLOUDFLARE_API_TOKEN` e `CLOUDFLARE_ACCOUNT_ID`. Manualmente:

```bash
npm ci
npm run deploy
```

Para experimentar localmente: `npm run dev`.

## Calendário por subscrição

A página gera o `.ics` (turnos e férias do ano anterior, do atual e do seguinte) e envia-o para `PUT /api/cal`.
O Worker guarda-o no KV sob um identificador aleatório e serve-o em `/cal/<id>.ics`, que o Google Calendar
relê algumas vezes por dia. A página volta a enviá-lo sempre que lê a app Vencimento ou mudam as férias,
se o conteúdo mudou. O link não contém o código de sincronização e pode ser revogado (`DELETE /api/cal`).

## Segurança

- A página só corre os seus próprios scripts (CSP com o hash de cada `<script>`, gerada no build).
  Não use atributos `onclick=""` no HTML: o build recusa-os.
- Nenhum pedido a terceiros: as fontes vêm do Worker.
- Gravações com conflito (outro aparelho gravou entretanto) recebem 409 e a página carrega a versão mais recente.


## Pasta `hoje/`

A app pessoal **Hoje** (o essencial do dia) vive na pasta `hoje/` deste repositório, com o seu próprio Worker (`hoje`) e o seu próprio deploy (`.github/workflows/hoje.yml`), porque usa os mesmos segredos do Cloudflare. As alterações em `hoje/` não voltam a publicar o Worker `ferias`. Ver `hoje/README.md`.
