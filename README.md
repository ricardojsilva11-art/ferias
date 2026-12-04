# Férias e trocas

App pessoal que lê a escala e os valores da app Vencimento (só leitura) para:
- marcar férias e ver os pontos (AE SITAVA/TAP, cláusula 52.ª) e o custo no líquido por período;
- simular trocas de turno e ver o efeito em cada recibo.

`index.html` é a página servida pelo Worker `ferias` no Cloudflare (lida daqui, com cache de 1 minuto).
`worker-src.js` é o código do Worker (sem a cópia embutida da página).
