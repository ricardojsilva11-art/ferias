#!/usr/bin/env node
/*
 * Prepara a página para o Worker: lê index.html, calcula o hash SHA-256 de cada <script> embutido
 * e escreve build/pagina.js com a página e a Content-Security-Policy que só deixa correr esses scripts.
 * Corre antes de cada deploy (npm run deploy / GitHub Actions).
 */
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createHash } from "node:crypto";

const raiz = new URL("../", import.meta.url);
const html = await readFile(new URL("index.html", raiz), "utf8");
if (!html.startsWith("<!DOCTYPE html>")) throw new Error("index.html não começa por <!DOCTYPE html>.");

const hashes = [];
for (const m of html.matchAll(/<script(\s[^>]*)?>([\s\S]*?)<\/script>/gi)) {
  if (m[1] && /\ssrc\s*=/.test(m[1])) throw new Error("Scripts externos não são permitidos pela CSP: " + m[0].slice(0, 80));
  hashes.push(`'sha256-${createHash("sha256").update(m[2], "utf8").digest("base64")}'`);
}
if (!hashes.length) throw new Error("index.html não tem scripts: algo está errado.");
if (/\son[a-z]+\s*=\s*["']/i.test(html.replace(/<script[\s\S]*?<\/script>/gi, "")))
  throw new Error("Há atributos on…= no HTML: a CSP bloqueia-os. Use addEventListener no script.");

const CSP = [
  "default-src 'none'",
  `script-src ${hashes.join(" ")}`,
  "style-src 'self' 'unsafe-inline'",   // atributos style="" e o <style> da página
  "font-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "manifest-src 'self'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

await mkdir(new URL("build/", raiz), { recursive: true });
await writeFile(new URL("build/pagina.js", raiz),
  "// Gerado por scripts/build.mjs a partir de index.html. Não editar.\n" +
  `export const HTML = ${JSON.stringify(html)};\nexport const CSP = ${JSON.stringify(CSP)};\n`);
console.log(`build: página com ${html.length} caracteres, ${hashes.length} scripts autorizados na CSP.`);
