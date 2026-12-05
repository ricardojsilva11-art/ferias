/*
 * Férias e trocas — Cloudflare Worker
 * Serve a app e lê (só leitura) os dados da app Vencimento com o código de sincronização.
 * Não guarda nada: o código passa apenas para ler /api/estado da app Vencimento.
 * Em Settings > Bindings: um binding D1 à base de dados "vencimento" com o nome VENC
 * (só é lida, nunca alterada) ou, em alternativa, um Service binding ao Worker "vencimento".
 * E um binding KV namespace "ferias" com o nome FERIAS, para guardar as férias marcadas nesta app.
 */
const VENC_URL = "https://vencimento.ricardo-j-silva11.workers.dev";
// A página é lida do GitHub (ricardojsilva11-art/ferias, ficheiro index.html): basta atualizar lá.
// Se o GitHub não responder, usa a cópia embutida no fim deste ficheiro.
const PAGE_URL = "https://raw.githubusercontent.com/ricardojsilva11-art/ferias/main/index.html";
async function pagina() {
  try {
    const r = await fetch(PAGE_URL, { cf: { cacheTtl: 60, cacheEverything: true } });
    if (r.ok) { const t = await r.text(); if (t.includes("<!DOCTYPE html>") && t.length > 20000) return t; }
  } catch (e) {}
  return HTML;
}
const CODE_RE = /^[A-Z2-7]{24}$/;
const SECURITY = { "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "X-Frame-Options": "DENY" };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...SECURITY } });

async function lerVencimento(request, env) {
  if (request.method !== "GET") return json({ erro: "Método não permitido." }, 405);
  const code = (request.headers.get("X-Sync-Code") || "").toUpperCase();
  if (!CODE_RE.test(code)) return json({ erro: "Código inválido." }, 400);
  // Ligação direta à base de dados D1 da app Vencimento (binding D1 com o nome VENC): só leitura (SELECT)
  // (um Service binding também "tem" prepare, por ser um stub RPC: por isso só se usa D1 quando não há fetch)
  if (env.VENC && typeof env.VENC.fetch !== "function" && typeof env.VENC.prepare === "function") {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("vencimento:" + code));
    const id = [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
    let row;
    try { row = await env.VENC.prepare("SELECT dados, atualizado FROM estados WHERE id = ?").bind(id).first(); }
    catch (e) { return json({ erro: "Não foi possível ler a base de dados da app Vencimento." }, 502); }
    if (!row) return json({ erro: "Este código não tem dados na app Vencimento." }, 404);
    return json({ dados: row.dados, atualizado: row.atualizado });
  }
  const req = new Request(VENC_URL + "/api/estado", { method: "GET", headers: { "X-Sync-Code": code } });
  let r;
  try { r = env.VENC ? await env.VENC.fetch(req) : await fetch(req); }
  catch (e) { return json({ erro: "Não foi possível contactar a app Vencimento." }, 502); }
  const text = await r.text();
  if (r.status === 404) return json({ erro: "Este código não tem dados na app Vencimento." }, 404);
  if (!r.ok) return json({ erro: "A app Vencimento respondeu com erro " + r.status + (env.VENC ? "." : ". Acrescente o Service binding VENC (ver instruções).") }, 502);
  return new Response(text, { status: 200, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...SECURITY } });
}

/* Férias marcadas na própria app: guardadas no KV (binding FERIAS), sob o hash do código. */
async function hashHex(txt) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(txt));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function feriasApi(request, env) {
  const code = (request.headers.get("X-Sync-Code") || "").toUpperCase();
  if (!CODE_RE.test(code)) return json({ erro: "Código inválido." }, 400);
  if (!env.FERIAS) return json({ erro: "Falta a ligação FERIAS (KV) no Worker." }, 503);
  const id = await hashHex("ferias:" + code);
  if (request.method === "GET") {
    const v = await env.FERIAS.get(id);
    let o = {};
    try { o = v ? JSON.parse(v) : {}; } catch (e) {}
    return json({ dias: o.dias || {}, pg: o.pg || null, existe: !!v, versao: 2 });
  }
  if (request.method === "PUT") {
    // só aceita gravar com um código que tenha dados na app Vencimento
    const chk = await lerVencimento(new Request("https://x/api/venc", { headers: { "X-Sync-Code": code } }), env);
    if (chk.status !== 200) return json({ erro: "Código sem dados na app Vencimento." }, 403);
    const text = await request.text();
    if (text.length > 60000) return json({ erro: "Dados demasiado grandes." }, 413);
    let body; try { body = JSON.parse(text); } catch (e) { return json({ erro: "Pedido inválido." }, 400); }
    const dias = {};
    if (body && body.dias && typeof body.dias === "object")
      for (const [k, v] of Object.entries(body.dias)) if (/^\d{4}-\d{2}-\d{2}$/.test(k) && v === 1) dias[k] = 1;
    // plano e férias gozadas: {plano:{ano:[{i,f,n}]}, gozo:{...}, regra}
    let pg = null;
    if (body && body.pg && typeof body.pg === "object") {
      pg = { plano: {}, gozo: {}, regra: body.pg.regra === "12" ? "12" : "max" };
      for (const t of ["plano", "gozo"]) {
        const src = body.pg[t]; if (!src || typeof src !== "object") continue;
        for (const [y, l] of Object.entries(src)) {
          if (!/^\d{4}$/.test(y) || !Array.isArray(l)) continue;
          pg[t][y] = l.slice(0, 40).filter((x) => x && /^\d{4}-\d{2}-\d{2}$/.test(x.i) && /^\d{4}-\d{2}-\d{2}$/.test(x.f))
            .map((x) => ({ i: x.i, f: x.f, n: Math.max(0, Math.min(60, Math.round(+x.n * 2) / 2 || 0)) }));
        }
      }
    }
    await env.FERIAS.put(id, JSON.stringify({ dias, pg, atualizado: Date.now() }));
    return json({ ok: true, dias: Object.keys(dias).length });
  }
  return json({ erro: "Método não permitido." }, 405);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/ferias") {
      try { return await feriasApi(request, env); } catch (e) { return json({ erro: "Erro no servidor." }, 500); }
    }
    if (url.pathname === "/api/venc") {
      try { return await lerVencimento(request, env); } catch (e) { return json({ erro: "Erro no servidor." }, 500); }
    }
    if (request.method !== "GET" && request.method !== "HEAD") return json({ erro: "Método não permitido." }, 405);
    return new Response(await pagina(), { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache", ...SECURITY } });
  },
};

