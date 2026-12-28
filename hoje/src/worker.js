// Worker "hoje": serve a app e a API que junta o dia a partir das outras apps.
import pagina from "../public/index.html";
import sw from "../public/sw.js";
import manifesto from "../public/manifest.webmanifest";
import icone192 from "../public/icon-192.png";
import icone512 from "../public/icon-512.png";
import iconeApple from "../public/apple-touch-icon.png";
import { montarResumo, hojeLisboa, PREFS_BASE } from "./logica.js";
import { estaBloqueado, registarFalha, textoBloqueio, FALHAS_ZERO, problemaCodigoNovo, codigoFraco, sessaoExpirada } from "./seguranca.js";

const SEG = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Frame-Options": "DENY",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
  "Cross-Origin-Opener-Policy": "same-origin"
};
const CSP = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; manifest-src 'self'; worker-src 'self'; base-uri 'none'; frame-ancestors 'none'";

const ESTATICOS = {
  "/": [pagina, "text/html; charset=utf-8"],
  "/index.html": [pagina, "text/html; charset=utf-8"],
  "/sw.js": [sw, "text/javascript; charset=utf-8"],
  "/manifest.webmanifest": [manifesto, "application/manifest+json"],
  "/icon-192.png": [icone192, "image/png"],
  "/icon-512.png": [icone512, "image/png"],
  "/apple-touch-icon.png": [iconeApple, "image/png"]
};

class Erro extends Error { constructor(estado, msg) { super(msg); this.estado = estado; } }
const json = (o, estado = 200) => new Response(JSON.stringify(o), { status: estado, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...SEG } });

/* ---------- segurança ---------- */
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
const aleatorio = n => hex(crypto.getRandomValues(new Uint8Array(n)));
const sha256 = async s => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
async function pbkdf2(codigo, sal) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(codigo), "PBKDF2", false, ["deriveBits"]);
  return hex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: new TextEncoder().encode(sal), iterations: 100000 }, k, 256));
}
function iguais(a, b) { if (a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; }

let preparado = false;
async function preparar(env) {
  if (preparado) return;
  await env.HOJE.batch([
    env.HOJE.prepare("CREATE TABLE IF NOT EXISTS cfg (k TEXT PRIMARY KEY, v TEXT NOT NULL, upd INTEGER NOT NULL)"),
    env.HOJE.prepare("CREATE TABLE IF NOT EXISTS sessoes (id TEXT PRIMARY KEY, tipo TEXT NOT NULL, nome TEXT, criado INTEGER NOT NULL, visto INTEGER NOT NULL)"),
    env.HOJE.prepare("CREATE TABLE IF NOT EXISTS resolvidos (id TEXT PRIMARY KEY, data TEXT NOT NULL, upd INTEGER NOT NULL)"),
    env.HOJE.prepare("CREATE TABLE IF NOT EXISTS itens (id TEXT PRIMARY KEY, tipo TEXT NOT NULL, v TEXT NOT NULL, upd INTEGER NOT NULL)")
  ]);
  preparado = true;
}
async function lerCfg(env, k) { const r = await env.HOJE.prepare("SELECT v FROM cfg WHERE k = ?1").bind(k).first(); return r ? JSON.parse(r.v) : null; }
async function gravarCfg(env, k, v) { await env.HOJE.prepare("INSERT INTO cfg (k, v, upd) VALUES (?1, ?2, ?3) ON CONFLICT(k) DO UPDATE SET v = excluded.v, upd = excluded.upd").bind(k, JSON.stringify(v), Date.now()).run(); }

async function sessao(req, env, tipos = ["app"], chaveUrl = "") {
  const m = (req.headers.get("Authorization") || "").match(/^Bearer ([a-f0-9]{64})$/) || (/^[a-f0-9]{64}$/.test(chaveUrl) ? [null, chaveUrl] : null);
  if (!m) throw new Erro(401, "Sessão em falta.");
  const id = await sha256(m[1]);
  const s = await env.HOJE.prepare("SELECT tipo, visto FROM sessoes WHERE id = ?1").bind(id).first();
  if (!s || !tipos.includes(s.tipo)) throw new Erro(401, "Sessão inválida. Volta a entrar.");
  if (sessaoExpirada(s.tipo, s.visto)) {
    await env.HOJE.prepare("DELETE FROM sessoes WHERE id = ?1").bind(id).run();
    throw new Erro(401, "A sessão expirou por falta de uso. Volta a entrar.");
  }
  s.id = id;
  if (Date.now() - s.visto > 36e5) await env.HOJE.prepare("UPDATE sessoes SET visto = ?2 WHERE id = ?1").bind(id, Date.now()).run();
  return s;
}
/* confere o código com bloqueio progressivo (5 falhas → 15 min, depois 30 min, 1 h … até 24 h) */
async function verificarCodigo(env, c, codigo) {
  const falhas = (await lerCfg(env, "falhas")) || FALHAS_ZERO;
  if (estaBloqueado(falhas)) throw new Erro(429, textoBloqueio(falhas));
  if (!codigo || !iguais(await pbkdf2(codigo, c.sal), c.hash)) {
    const nova = registarFalha(falhas);
    await gravarCfg(env, "falhas", nova);
    if (estaBloqueado(nova)) throw new Erro(429, textoBloqueio(nova));
    throw new Erro(401, "Código errado.");
  }
  await gravarCfg(env, "falhas", FALHAS_ZERO);
}
async function novaSessao(env, tipo, nome) {
  const token = aleatorio(32);
  await env.HOJE.prepare("INSERT INTO sessoes (id, tipo, nome, criado, visto) VALUES (?1, ?2, ?3, ?4, ?4)").bind(await sha256(token), tipo, nome || "", Date.now()).run();
  return token;
}

/* ---------- leitura das outras apps (só SELECT) ---------- */
const parse = (s, f = null) => { try { return JSON.parse(s); } catch { return f; } };
async function tentar(fn, fontes, nome) {
  try { const r = await fn(); fontes[nome] = "ok"; return r; }
  catch (e) { console.error(nome, e); fontes[nome] = "erro"; return null; }
}

async function lerContexto(env) {
  const fontes = {};
  const [fin, assinaturas, itens, filhos, hoje] = await Promise.all([
    tentar(() => lerFinance(env), fontes, "finance"),
    tentar(() => lerCarteira(env), fontes, "carteira"),
    tentar(() => lerItens(env), fontes, "itens"),
    tentar(() => lerFilhos(env), fontes, "filhos"),
    tentar(() => lerHoje(env), fontes, "hoje")
  ]);
  const vencId = fin?.finCfg?.vencimentoToken || env.VENC_ID || "";
  const escala = await tentar(() => lerEscala(env, vencId), fontes, "vencimento");
  return {
    fontes,
    escala: escala || {},
    tarefas: itens?.tarefas || [], prazos: itens?.prazos || [], assinaturas: assinaturas || [],
    eventos: filhos?.eventos || [], pausas: filhos?.pausas || [],
    finCfg: fin?.finCfg || {}, rendimentos: fin?.rendimentos || [], fixas: fin?.fixas || [], creditos: fin?.creditos || [],
    objetivos: fin?.objetivos || [], movPoupanca: fin?.movPoupanca || [], gastos: fin?.gastos || [], movimentos: fin?.movimentos || [],
    prefs: hoje?.prefs || PREFS_BASE, resolvidos: hoje?.resolvidos || new Set()
  };
}

async function lerEscala(env, vencId) {
  if (!/^[a-f0-9]{64}$/.test(vencId)) throw new Error("Sem ligação à app Vencimento.");
  const r = await env.VENC.prepare("SELECT json_extract(dados, '$.dias') AS dias FROM estados WHERE id = ?1").bind(vencId).first();
  return parse(r?.dias, {}) || {};
}

/* assinaturas da Carteira: só essa lista, da conta principal (a que tem mais movimentos) */
async function lerCarteira(env) {
  const c = await lerCfg(env, "carteira");
  const r = await env.CART.prepare("SELECT json_extract(v, '$.assinaturas') AS a FROM estado WHERE k LIKE 'st:%' AND (?1 = '' OR substr(k, 1, length(?1)) = ?1) ORDER BY json_array_length(v, '$.ops') DESC LIMIT 1").bind(c?.prefixo || "").first();
  return (parse(r?.a, []) || []).filter(x => x && !x.del);
}

/* tarefas e prazos da própria app */
async function lerItens(env) {
  const r = await env.HOJE.prepare("SELECT tipo, v FROM itens").all();
  const out = { tarefas: [], prazos: [] };
  for (const x of r.results) { const v = parse(x.v); if (v) (x.tipo === "prazo" ? out.prazos : out.tarefas).push(v); }
  return out;
}
const DATA = /^\d{4}-\d{2}-\d{2}$/;
const dataValida = d => DATA.test(d || "") && !Number.isNaN(Date.parse(d)) && new Date(d + "T00:00:00Z").toISOString().slice(0, 10) === d;
async function gravarItem(env, b) {
  const tipo = b.tipo === "prazo" ? "prazo" : "tarefa";
  const id = /^[a-z0-9-]{1,60}$/i.test(b.id || "") ? b.id : crypto.randomUUID();
  if (b.apagar) { await env.HOJE.prepare("DELETE FROM itens WHERE id = ?1").bind(id).run(); return { ok: true, id }; }
  const nome = String(b.nome || "").trim().slice(0, 160);
  if (!nome) throw new Erro(400, "Escreve o nome.");
  if (!dataValida(b.data)) throw new Erro(400, "Escolhe uma data válida.");
  const v = tipo === "prazo"
    ? { id, nome, data: b.data, rep: [0, 1, 3, 6, 12].includes(Number(b.rep)) ? Number(b.rep) : 0, aviso: Math.max(1, Math.min(120, Math.round(Number(b.aviso)) || 7)) }
    : { id, t: nome, data: b.data, hora: /^([01]\d|2[0-3]):[0-5]\d$/.test(b.hora || "") ? b.hora : "", feito: false };
  await env.HOJE.prepare("INSERT INTO itens (id, tipo, v, upd) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(id) DO UPDATE SET tipo = excluded.tipo, v = excluded.v, upd = excluded.upd").bind(id, tipo, JSON.stringify(v), Date.now()).run();
  return { ok: true, id };
}

async function lerFilhos(env) {
  const r = await env.FILHOS.prepare("SELECT id, data, updated FROM docs WHERE id LIKE 'events:%' OR id LIKE 'breaks:%' ORDER BY updated").all();
  const porId = new Map();
  for (const x of r.results) { const v = parse(x.data); if (v) porId.set(x.id, v); }
  const eventos = [], pausas = [];
  for (const [id, v] of porId) {
    if (v.deleted || v.del) continue;
    if (id.startsWith("events:")) eventos.push(v); else pausas.push(v);
  }
  return { eventos, pausas };
}

async function lerFinance(env) {
  const u = await env.FIN.prepare("SELECT id FROM users ORDER BY created_at LIMIT 1").first();
  if (!u) throw new Error("Finance Control sem utilizador.");
  const uid = u.id;
  const { data: hoje } = hojeLisboa();
  const desde = hoje.slice(0, 7) + "-01";
  const q = (sql, ...p) => env.FIN.prepare(sql).bind(uid, ...p).all().then(x => x.results);
  const [cfg, rendimentos, fixas, creditos, objetivos, movPoupanca, gastos, movimentos] = await Promise.all([
    env.FIN.prepare("SELECT value FROM app_settings WHERE user_id = ?1 AND key = 'settings' AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT 1").bind(uid).first(),
    q("SELECT month, net_cents FROM income WHERE user_id = ?1 AND deleted_at IS NULL"),
    q("SELECT id, name, amount_cents, periodicity, payment_day, start_month, end_month, active, credit_id FROM fixed_expenses WHERE user_id = ?1 AND deleted_at IS NULL"),
    q("SELECT id, name, status, installment_cents, payment_day, balance_cents, initial_capital_cents, remaining_months, sort_order FROM credits WHERE user_id = ?1 AND deleted_at IS NULL"),
    q("SELECT id, name, target_cents, initial_cents, monthly_cents, deadline, active FROM savings_goals WHERE user_id = ?1 AND deleted_at IS NULL"),
    q("SELECT goal_id, amount_cents FROM savings_movements WHERE user_id = ?1 AND deleted_at IS NULL"),
    q("SELECT date, amount_cents, payment_method, transaction_id FROM variable_expenses WHERE user_id = ?1 AND deleted_at IS NULL AND date >= ?2", desde),
    q("SELECT id, date, amount_cents, kind, fixed_expense_id, credit_id, goal_id FROM bank_transactions WHERE user_id = ?1 AND deleted_at IS NULL AND date >= ?2", desde)
  ]);
  return { uid, finCfg: parse(cfg?.value, {}) || {}, rendimentos, fixas, creditos, objetivos, movPoupanca, gastos, movimentos };
}

async function lerHoje(env) {
  const prefs = await lerCfg(env, "prefs");
  const corte = new Date(Date.now() - 40 * 864e5).toISOString().slice(0, 10);
  const r = await env.HOJE.prepare("SELECT id FROM resolvidos WHERE data >= ?1").bind(corte).all();
  return { prefs: prefs || PREFS_BASE, resolvidos: new Set(r.results.map(x => x.id)) };
}

/* ---------- gasto vindo do atalho do MB WAY ---------- */
function lerValor(v) {
  if (typeof v === "number") return Math.round(v * 100);
  const s = String(v || "").replace(/[€\s]/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", ".");
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n * 100) : NaN;
}
async function registarGasto(env, corpo) {
  const cents = lerValor(corpo.valor);
  if (!Number.isFinite(cents) || cents <= 0 || cents > 1e7) throw new Erro(400, "Valor inválido.");
  const u = await env.FIN.prepare("SELECT id FROM users ORDER BY created_at LIMIT 1").first();
  if (!u) throw new Erro(500, "Finance Control sem utilizador.");
  const nota = String(corpo.nota || "").trim().slice(0, 160);
  const { data } = hojeLisboa();
  // categoria pelas regras do próprio Finance Control, se a nota coincidir com alguma
  let categoria = null;
  if (nota) {
    const regras = await env.FIN.prepare("SELECT pattern, category_id FROM category_rules WHERE user_id = ?1 AND deleted_at IS NULL AND category_id IS NOT NULL").bind(u.id).all();
    const r = regras.results.find(x => x.pattern && nota.toLowerCase().includes(String(x.pattern).toLowerCase()));
    if (r) categoria = r.category_id;
  }
  const id = crypto.randomUUID(), agora = Date.now();
  await env.FIN.prepare(`INSERT INTO variable_expenses (id, user_id, created_at, updated_at, server_ts, version, description, amount_cents, category_id, date, payment_method, notes)
    VALUES (?1, ?2, ?3, ?3, ?3, 1, ?4, ?5, ?6, ?7, 'mbway', ?8)`).bind(id, u.id, agora, nota || "MB WAY", cents, categoria, data, "Registado pelo atalho do iPhone (app Hoje)").run();
  return { ok: true, id, valor: cents, data };
}

/* ---------- API ---------- */
async function lerCorpo(req) {
  if (Number(req.headers.get("Content-Length") || 0) > 64 * 1024) throw new Erro(413, "Pedido demasiado grande.");
  const t = await req.text();
  if (t.length > 64 * 1024) throw new Erro(413, "Pedido demasiado grande.");
  if (!t) return {};
  const j = parse(t);
  if (j && typeof j === "object") return j;
  return { valor: t.trim() };
}

async function api(req, env, url) {
  await preparar(env);
  const p = url.pathname, m = req.method;

  if (p === "/api/estado" && m === "GET") {
    const c = await lerCfg(env, "codigo");
    return json({ temCodigo: !!c });
  }
  if (p === "/api/entrar" && m === "POST") {
    const b = await lerCorpo(req);
    const codigo = String(b.codigo || "").slice(0, 256);
    if (!codigo) throw new Erro(400, "Escreve o código.");
    const c = await lerCfg(env, "codigo");
    if (!c) {
      // primeira utilização: o código novo tem de ser forte
      const prob = problemaCodigoNovo(codigo);
      if (prob) throw new Erro(400, prob);
      const sal = aleatorio(16);
      await gravarCfg(env, "codigo", { sal, hash: await pbkdf2(codigo, sal), fraco: false });
    } else {
      await verificarCodigo(env, c, codigo);
      const fraco = codigoFraco(codigo);
      if (c.fraco !== fraco) await gravarCfg(env, "codigo", { ...c, fraco });
    }
    return json({ token: await novaSessao(env, "app", String(b.dispositivo || "").slice(0, 80)), codigoFraco: codigoFraco(codigo) });
  }

  if (p === "/api/gasto" && m === "POST") {
    // o atalho do iPhone pode mandar a chave e o valor no próprio endereço (?chave=…&valor=…)
    await sessao(req, env, ["app", "atalho"], url.searchParams.get("chave") || "");
    const corpo = await lerCorpo(req);
    if (corpo.valor == null || corpo.valor === "") corpo.valor = url.searchParams.get("valor");
    if (!corpo.nota && url.searchParams.get("nota")) corpo.nota = url.searchParams.get("nota");
    return json(await registarGasto(env, corpo));
  }

  const s = await sessao(req, env);

  if (p === "/api/seguranca" && m === "GET") {
    const c = await lerCfg(env, "codigo");
    const n = await env.HOJE.prepare("SELECT COUNT(*) AS n FROM sessoes WHERE tipo = 'app'").first();
    return json({ codigoFraco: !!c?.fraco, sessoes: n?.n || 0 });
  }
  if (p === "/api/codigo" && m === "POST") {
    // mudar o código: pede o atual, valida o novo e termina as sessões dos outros aparelhos
    const b = await lerCorpo(req);
    const c = await lerCfg(env, "codigo");
    if (!c) throw new Erro(400, "Ainda não há código definido.");
    await verificarCodigo(env, c, String(b.atual || "").slice(0, 256));
    const novo = String(b.novo || "");
    const prob = problemaCodigoNovo(novo);
    if (prob) throw new Erro(400, prob);
    const sal = aleatorio(16);
    await gravarCfg(env, "codigo", { sal, hash: await pbkdf2(novo, sal), fraco: false });
    await env.HOJE.prepare("DELETE FROM sessoes WHERE tipo = 'app' AND id <> ?1").bind(s.id).run();
    return json({ ok: true });
  }
  if (p === "/api/sair-todos" && m === "POST") {
    await env.HOJE.prepare("DELETE FROM sessoes WHERE tipo = 'app' AND id <> ?1").bind(s.id).run();
    return json({ ok: true });
  }

  if (p === "/api/hoje" && m === "GET") {
    const ctx = await lerContexto(env);
    return json(montarResumo(ctx));
  }
  if (p === "/api/prefs" && m === "PUT") {
    const b = await lerCorpo(req);
    const atual = (await lerCfg(env, "prefs")) || PREFS_BASE;
    const novo = { ...atual };
    if (b.miudos && typeof b.miudos === "object") {
      const x = b.miudos;
      novo.miudos = {
        modo: ["nao", "alternadas", "dias"].includes(x.modo) ? x.modo : "nao",
        inicio: /^\d{4}-\d{2}-\d{2}$/.test(x.inicio || "") ? x.inicio : "",
        ciclo: Math.max(2, Math.min(56, Number(x.ciclo) || 14)),
        comigo: Math.max(1, Math.min(55, Number(x.comigo) || 7)),
        troca: /^\d{2}:\d{2}$/.test(x.troca || "") ? x.troca : "19:00",
        diasSemana: Array.isArray(x.diasSemana) ? x.diasSemana.map(Number).filter(n => n >= 0 && n <= 6) : [],
        excecoes: Object.fromEntries(Object.entries(x.excecoes || {}).filter(([k]) => /^\d{4}-\d{2}-\d{2}$/.test(k)).slice(-200).map(([k, v]) => [k, !!v]))
      };
    }
    if (b.treino && typeof b.treino === "object") {
      const h = v => /^\d{2}:\d{2}$/.test(v || "") ? v : null;
      novo.treino = { manha: h(b.treino.manha) || "10:00", tarde: h(b.treino.tarde) || "15:00", duracao: Math.max(15, Math.min(240, Number(b.treino.duracao) || 60)) };
    }
    if ("mostrarEscola" in b) novo.mostrarEscola = !!b.mostrarEscola;
    await gravarCfg(env, "prefs", novo);
    return json({ ok: true, prefs: novo });
  }
  if (p === "/api/item" && m === "POST") return json(await gravarItem(env, await lerCorpo(req)));
  if (p === "/api/resolver" && m === "POST") {
    const b = await lerCorpo(req);
    const id = String(b.id || "").slice(0, 200);
    if (!id) throw new Erro(400, "Falta o pendente.");
    if (b.desfazer) await env.HOJE.prepare("DELETE FROM resolvidos WHERE id = ?1").bind(id).run();
    else await env.HOJE.prepare("INSERT OR REPLACE INTO resolvidos (id, data, upd) VALUES (?1, ?2, ?3)").bind(id, hojeLisboa().data, Date.now()).run();
    // uma tarefa resolvida fica mesmo feita (não volta a aparecer como atrasada)
    if (id.startsWith("tarefa:")) await env.HOJE.prepare("UPDATE itens SET v = json_set(v, '$.feito', json(?2)), upd = ?3 WHERE id = ?1 AND tipo = 'tarefa'").bind(id.slice(7), b.desfazer ? "false" : "true", Date.now()).run();
    return json({ ok: true });
  }
  if (p === "/api/token-atalho" && m === "POST") {
    await env.HOJE.prepare("DELETE FROM sessoes WHERE tipo = 'atalho'").run();
    return json({ token: await novaSessao(env, "atalho", "Atalho MB WAY") });
  }
  if (p === "/api/sair" && m === "POST") {
    const t = (req.headers.get("Authorization") || "").slice(7);
    await env.HOJE.prepare("DELETE FROM sessoes WHERE id = ?1").bind(await sha256(t)).run();
    return json({ ok: true });
  }
  throw new Erro(404, "Rota desconhecida.");
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname.startsWith("/api/")) {
      try { return await api(req, env, url); }
      catch (e) {
        if (e instanceof Erro) return json({ erro: e.message }, e.estado);
        console.error(e);
        return json({ erro: "Erro no servidor." }, 500);
      }
    }
    if (req.method !== "GET" && req.method !== "HEAD") return new Response("Método não permitido", { status: 405, headers: SEG });
    const f = ESTATICOS[url.pathname];
    if (!f) return new Response("Não encontrado", { status: 404, headers: SEG });
    const h = { "Content-Type": f[1], "Cache-Control": "no-cache", ...SEG };
    if (f[1].startsWith("text/html")) h["Content-Security-Policy"] = CSP;
    return new Response(f[0], { headers: h });
  }
};
