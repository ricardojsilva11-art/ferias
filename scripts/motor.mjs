#!/usr/bin/env node
/*
 * Fonte única do motor de cálculo.
 * Copia da app Vencimento publicada os três blocos do motor (tabelas de IRS, normalização do
 * estado e cálculo do recibo) para os marcadores @motor-vencimento do index.html.
 *
 *   node scripts/motor.mjs                 lê https://vencimento.ricardo-j-silva11.workers.dev/
 *   node scripts/motor.mjs pagina.html     lê uma cópia local da página da Vencimento
 *   node scripts/motor.mjs --verificar     só compara; sai com código 1 se houver diferenças
 *
 * Se a estrutura da página da Vencimento mudar e um bloco deixar de ser encontrado,
 * termina com erro e não altera nada.
 */
import { readFile, writeFile } from "node:fs/promises";

const ORIGEM = "https://vencimento.ricardo-j-silva11.workers.dev/";
const DESTINO = new URL("../index.html", import.meta.url);
// Na página da Vencimento cada bloco vai do início (incluído) ao fim (excluído).
const BLOCOS = [
  { nome: "tabelas", inicio: "/* ===================== Tabelas de retenção na fonte", fim: "let state = load();" },
  { nome: "normalize", inicio: "function normalize(s){", fim: "/* ---------- gravação e sincronização por código" },
  { nome: "calculo", inicio: "/* ---------- feriados ---------- */", fim: "/* ---------- interface ---------- */" },
];

const args = process.argv.slice(2);
const verificar = args.includes("--verificar");
const ficheiro = args.find((a) => !a.startsWith("--"));

function erro(msg) { console.error("motor: " + msg); process.exit(2); }
const unico = (txt, s, onde) => {
  const i = txt.indexOf(s);
  if (i < 0) erro(`não encontrei «${s}» em ${onde}.`);
  if (txt.indexOf(s, i + 1) >= 0) erro(`«${s}» aparece mais de uma vez em ${onde}.`);
  return i;
};

let origem;
if (ficheiro) origem = await readFile(ficheiro, "utf8");
else {
  const r = await fetch(ORIGEM, { headers: { "Cache-Control": "no-cache" } });
  if (!r.ok) erro(`a app Vencimento respondeu ${r.status}.`);
  origem = await r.text();
}
let destino = await readFile(DESTINO, "utf8");
let mudou = [];
for (const b of BLOCOS) {
  const i = unico(origem, b.inicio, "a página da Vencimento");
  const j = origem.indexOf(b.fim, i);
  if (j < 0) erro(`o bloco ${b.nome} não tem fim («${b.fim}») na página da Vencimento.`);
  const novo = origem.slice(i, j).replace(/\s+$/, "") + "\n";
  const mi = `/* @motor-vencimento:${b.nome}:inicio */\n`, mf = `/* @motor-vencimento:${b.nome}:fim */`;
  const a = unico(destino, mi, "index.html") + mi.length, z = unico(destino, mf, "index.html");
  if (z < a) erro(`marcadores de ${b.nome} trocados no index.html.`);
  const seg = destino.slice(a, z), fimSeg = seg.match(/\s*$/)[0];   // mantém os espaços antes do marcador de fim
  if (seg.replace(/\s+$/, "") + "\n" !== novo) { mudou.push(b.nome); destino = destino.slice(0, a) + novo.replace(/\s+$/, "") + fimSeg + destino.slice(z); }
}
if (!mudou.length) { console.log("motor: igual à app Vencimento."); process.exit(0); }
if (verificar) { console.log("motor: diferente da app Vencimento nos blocos: " + mudou.join(", ")); process.exit(1); }
await writeFile(DESTINO, destino);
console.log("motor: atualizado a partir da app Vencimento (blocos: " + mudou.join(", ") + ").");
