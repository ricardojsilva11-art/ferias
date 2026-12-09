/*
 * Férias e trocas — Cloudflare Worker
 * Serve a app e lê (só leitura) os dados da app Vencimento com o código de sincronização.
 * Bindings (definidos em wrangler.toml):
 *  - VENC: base de dados D1 "vencimento" (só é lida, nunca alterada) ou, em alternativa,
 *    um Service binding ao Worker "vencimento";
 *  - FERIAS: KV namespace "ferias", onde ficam as férias marcadas nesta app.
 *
 * A página (index.html) e as fontes são embutidas no deploy por scripts/build.mjs:
 * nada é lido de terceiros enquanto o Worker responde.
 */
import { HTML, CSP } from "../build/pagina.js";
import INTER from "../fonts/inter.woff2";
import SPACE_GROTESK from "../fonts/space-grotesk.woff2";

const VENC_URL = "https://vencimento.ricardo-j-silva11.workers.dev";
const CODE_RE = /^[A-Z2-7]{24}$/;
const SECURITY = { "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "X-Frame-Options": "DENY" };
const FONTES = { "/fonts/inter.woff2": INTER, "/fonts/space-grotesk.woff2": SPACE_GROTESK };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...SECURITY } });

async function hashHex(txt) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(txt));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
// Ligação direta à D1 da app Vencimento. Um Service binding também "tem" prepare (é um stub RPC):
// por isso só se usa D1 quando não há fetch.
const usaD1 = (env) => env.VENC && typeof env.VENC.fetch !== "function" && typeof env.VENC.prepare === "function";

async function lerVencimento(code, env) {
  if (usaD1(env)) {
    const id = await hashHex("vencimento:" + code);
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
  if (!r.ok) return json({ erro: "A app Vencimento respondeu com erro " + r.status + (env.VENC ? "." : ". Acrescente o binding VENC (ver wrangler.toml).") }, 502);
  return new Response(text, { status: 200, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...SECURITY } });
}

/* Só confirma que o código tem dados na app Vencimento, sem os ler (com D1: SELECT 1). */
async function codigoExiste(code, env) {
  if (usaD1(env)) {
    const id = await hashHex("vencimento:" + code);
    try { return !!(await env.VENC.prepare("SELECT 1 AS ok FROM estados WHERE id = ?").bind(id).first()); }
    catch (e) { return false; }
  }
  return (await lerVencimento(code, env)).status === 200;   // por Service binding não há forma mais leve
}

function codigoDoPedido(request) {
  const code = (request.headers.get("X-Sync-Code") || "").toUpperCase();
  return CODE_RE.test(code) ? code : null;
}

/* Férias marcadas na própria app: guardadas no KV (binding FERIAS), sob o hash do código. */
async function feriasApi(request, env) {
  const code = codigoDoPedido(request);
  if (!code) return json({ erro: "Código inválido." }, 400);
  if (!env.FERIAS) return json({ erro: "Falta a ligação FERIAS (KV) no Worker." }, 503);
  const id = await hashHex("ferias:" + code);
  const ler = async () => { const v = await env.FERIAS.get(id); let o = {}; try { o = v ? JSON.parse(v) : {}; } catch (e) {} return { v, o }; };
  if (request.method === "GET") {
    const { v, o } = await ler();
    return json({ dias: o.dias || {}, pg: o.pg || null, atualizado: o.atualizado || null, existe: !!v, versao: 2 });
  }
  if (request.method === "PUT") {
    // só aceita gravar com um código que tenha dados na app Vencimento
    if (!(await codigoExiste(code, env))) return json({ erro: "Código sem dados na app Vencimento." }, 403);
    const text = await request.text();
    if (text.length > 60000) return json({ erro: "Dados demasiado grandes." }, 413);
    let body; try { body = JSON.parse(text); } catch (e) { return json({ erro: "Pedido inválido." }, 400); }
    if (!body || typeof body !== "object") return json({ erro: "Pedido inválido." }, 400);
    // Conflitos: o aparelho diz que versão viu por último (base). Se entretanto outro aparelho gravou,
    // recusa com 409 e devolve a versão atual, em vez de a apagar sem aviso.
    // (O KV não tem escrita condicional e pode demorar alguns segundos a propagar entre locais:
    //  isto apanha os conflitos normais, não garante exclusão total.)
    const atual = await ler();
    if ("base" in body && atual.v && (atual.o.atualizado || null) !== (body.base || null))
      return json({ erro: "As férias foram alteradas noutro aparelho.", dias: atual.o.dias || {}, pg: atual.o.pg || null, atualizado: atual.o.atualizado || null }, 409);
    const dias = {};
    if (body.dias && typeof body.dias === "object")
      for (const [k, v] of Object.entries(body.dias)) if (/^\d{4}-\d{2}-\d{2}$/.test(k) && v === 1) dias[k] = 1;
    // plano e férias gozadas: {plano:{ano:[{i,f,n}]}, gozo:{...}, regra}
    let pg = null;
    if (body.pg && typeof body.pg === "object") {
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
    const atualizado = Math.max(Date.now(), (atual.o.atualizado || 0) + 1);
    await env.FERIAS.put(id, JSON.stringify({ dias, pg, atualizado }));
    return json({ ok: true, dias: Object.keys(dias).length, atualizado });
  }
  return json({ erro: "Método não permitido." }, 405);
}

/* Calendário por subscrição (Google Calendar, iPhone, Outlook).
   A página gera o .ics com o motor de cálculo e envia-o para aqui; o Worker guarda-o no KV sob um
   identificador aleatório e serve-o em /cal/<id>.ics. O link não contém o código de sincronização
   e pode ser revogado (DELETE), ficando o antigo sem efeito.
   Chaves no KV: "calref:" + hash do código -> id;  "cal:" + id -> {ics, atualizado}. */
const CAL_ID_RE = /^[a-f0-9]{40}$/;
const CAL_MAX = 1500000;
function novoIdCal() { return [...crypto.getRandomValues(new Uint8Array(20))].map((b) => b.toString(16).padStart(2, "0")).join(""); }
async function calApi(request, env) {
  const code = codigoDoPedido(request);
  if (!code) return json({ erro: "Código inválido." }, 400);
  if (!env.FERIAS) return json({ erro: "Falta a ligação FERIAS (KV) no Worker." }, 503);
  const ref = "calref:" + (await hashHex("calendario:" + code));
  const base = new URL(request.url).origin;
  const link = (id) => base + "/cal/" + id + ".ics";
  const id = await env.FERIAS.get(ref);
  if (request.method === "GET") {
    if (!id) return json({ ativo: false });
    const v = await env.FERIAS.get("cal:" + id, "json");
    return json({ ativo: true, url: link(id), atualizado: v ? v.atualizado : null });
  }
  if (request.method === "DELETE") {
    if (id) { await env.FERIAS.delete("cal:" + id); await env.FERIAS.delete(ref); }
    return json({ ok: true });
  }
  if (request.method === "PUT") {
    if (!(await codigoExiste(code, env))) return json({ erro: "Código sem dados na app Vencimento." }, 403);
    const ics = await request.text();
    if (ics.length > CAL_MAX) return json({ erro: "Calendário demasiado grande." }, 413);
    if (!ics.startsWith("BEGIN:VCALENDAR\r\n") || !ics.trimEnd().endsWith("END:VCALENDAR")) return json({ erro: "Calendário inválido." }, 400);
    let usa = id;
    if (!usa) { usa = novoIdCal(); await env.FERIAS.put(ref, usa); }
    const atualizado = Date.now();
    await env.FERIAS.put("cal:" + usa, JSON.stringify({ ics, atualizado }));
    return json({ ok: true, url: link(usa), atualizado });
  }
  return json({ erro: "Método não permitido." }, 405);
}
async function calServir(id, env) {
  const v = CAL_ID_RE.test(id) && env.FERIAS ? await env.FERIAS.get("cal:" + id, "json") : null;
  if (!v) return new Response("Calendário não encontrado.", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8", ...SECURITY } });
  return new Response(v.ics, { headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'inline; filename="turnos-e-ferias.ics"', "Cache-Control": "public, max-age=900", ...SECURITY } });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/ferias") {
      try { return await feriasApi(request, env); } catch (e) { return json({ erro: "Erro no servidor." }, 500); }
    }
    if (url.pathname === "/api/cal") {
      try { return await calApi(request, env); } catch (e) { return json({ erro: "Erro no servidor." }, 500); }
    }
    const cal = url.pathname.match(/^\/cal\/([a-f0-9]{40})\.ics$/);
    if (cal && (request.method === "GET" || request.method === "HEAD")) return await calServir(cal[1], env);
    if (url.pathname === "/api/venc") {
      try {
        if (request.method !== "GET") return json({ erro: "Método não permitido." }, 405);
        const code = codigoDoPedido(request);
        if (!code) return json({ erro: "Código inválido." }, 400);
        return await lerVencimento(code, env);
      } catch (e) { return json({ erro: "Erro no servidor." }, 500); }
    }
    if (request.method !== "GET" && request.method !== "HEAD") return json({ erro: "Método não permitido." }, 405);
    const fonte = FONTES[url.pathname];
    if (fonte) return new Response(fonte, { headers: { "Content-Type": "font/woff2", "Cache-Control": "public, max-age=2592000", ...SECURITY } });
    if (url.pathname !== "/" && url.pathname !== "/index.html") return new Response("Não encontrado.", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8", ...SECURITY } });
    return new Response(HTML, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache", "Content-Security-Policy": CSP, ...SECURITY } });
  },
};
