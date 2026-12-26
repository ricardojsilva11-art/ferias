import { createClient } from "npm:@supabase/supabase-js@2.49.1";

// API da app Treino. Todo o acesso passa por aqui: as tabelas estão fechadas ao público.
const ORIGIN = Deno.env.get("TREINO_ORIGIN") || "https://treino.ricardo-j-silva11.workers.dev";
const ICS = /^https:\/\/ferias\.ricardo-j-silva11\.workers\.dev\/cal\/[a-f0-9]{40}\.ics$/;
const MAX = 2_000_000;
const cors = { "Access-Control-Allow-Origin": ORIGIN, "Access-Control-Allow-Headers": "content-type, x-treino", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Max-Age": "86400", "Vary": "Origin", "Cache-Control": "no-store" };
const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: cors });
const enc = new TextEncoder();
const hex = (b: ArrayBuffer | Uint8Array) => Array.from(new Uint8Array(b as ArrayBuffer), (x) => x.toString(16).padStart(2, "0")).join("");
const sha = async (s: string) => hex(await crypto.subtle.digest("SHA-256", enc.encode(s)));
const rnd = (n: number) => hex(crypto.getRandomValues(new Uint8Array(n)));
const same = (a: string, b: string) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };
async function derive(code: string, salt: string) {
  const k = await crypto.subtle.importKey("raw", enc.encode(code), "PBKDF2", false, ["deriveBits"]);
  return hex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: enc.encode(salt), iterations: 210_000 }, k, 256));
}
function weak(c: string): string | null {
  if (c.length < 8) return "O código tem de ter pelo menos 8 caracteres.";
  if (c.length > 128) return "O código é demasiado comprido.";
  if (!/\p{L}/u.test(c) || !/\p{N}/u.test(c)) return "O código tem de ter letras e números.";
  if (/12345678|abcd1234|1234abcd|password|qwerty|abc12345/i.test(c)) return "Esse código é demasiado fácil de adivinhar.";
  return null;
}
type Shift = { day: string; turno: string; inicio: string; fim: string };
export function readIcs(text: string): Shift[] {
  const out: Shift[] = [];
  for (const ev of text.replace(/\r?\n[ \t]/g, "").split("BEGIN:VEVENT").slice(1)) {
    const get = (k: string) => ev.match(new RegExp("^" + k + "[^:\\r\\n]*:(.*)$", "m"))?.[1].trim() || "";
    const name = get("SUMMARY"), a = get("DTSTART"), b = get("DTEND");
    const turno = /manh/i.test(name) ? "Manhã" : /tarde/i.test(name) ? "Tarde" : /noite/i.test(name) ? "Noite" : /f[ée]rias/i.test(name) ? "Férias" : "";
    if (!turno || !/^\d{8}/.test(a)) continue;
    const d = (s: string) => s.slice(0, 4) + "-" + s.slice(4, 6) + "-" + s.slice(6, 8), h = (s: string) => (s.length > 8 ? s.slice(9, 11) + ":" + s.slice(11, 13) : "");
    if (a.length === 8) {
      const end = b.length === 8 ? new Date(d(b) + "T12:00:00Z") : new Date(new Date(d(a) + "T12:00:00Z").getTime() + 864e5);
      for (let t = new Date(d(a) + "T12:00:00Z"), i = 0; t < end && i < 60; t = new Date(t.getTime() + 864e5), i++) out.push({ day: t.toISOString().slice(0, 10), turno, inicio: "", fim: "" });
    } else out.push({ day: d(a), turno, inicio: h(a), fim: h(b) });
  }
  return out;
}

if (import.meta.main) Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return reply({ erro: "Método não permitido." }, 405);
  const text = await req.text();
  if (text.length > MAX) return reply({ erro: "Pedido demasiado grande." }, 413);
  let body: Record<string, any>;
  try { body = JSON.parse(text); } catch { return reply({ erro: "Pedido inválido." }, 400); }
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false, autoRefreshToken: false } });
  const rpc = async (fn: string, args: Record<string, unknown> = {}) => { const { data, error } = await db.rpc(fn, args); if (error) throw new Error(fn + ": " + error.message); return data; };

  try {
    if (body.acao === "entrar" || body.acao === "ativar") {
      const code = String(body.codigo || "").slice(0, 200), novo = String(body.novo || "");
      if (body.acao === "ativar") { const w = weak(novo); if (w) return reply({ erro: w }, 400); }
      const a = await rpc("treino_tentativa");
      if (a.locked_until) { const m = Math.max(1, Math.ceil((new Date(a.locked_until).getTime() - Date.now()) / 6e4)); return reply({ erro: `Demasiadas tentativas. Tenta daqui a ${m} minutos.` }, 429); }
      const token = rnd(32);
      if (body.acao === "ativar") {
        if (!a.setup_hash || !same(await sha(code.trim().toUpperCase()), a.setup_hash)) return reply({ erro: "O código de ativação não está certo ou já foi usado." }, 401);
        const salt = rnd(16);
        await rpc("treino_entrar", { p_token: await sha(token), p_hash: await derive(novo, salt), p_salt: salt });
      } else {
        if (!a.code_hash) return reply({ erro: "A app ainda não foi ativada." }, 401);
        if (!same(await derive(code, a.code_salt), a.code_hash)) return reply({ erro: "O código não está certo." }, 401);
        await rpc("treino_entrar", { p_token: await sha(token) });
      }
      return reply({ token });
    }

    const tk = await sha(req.headers.get("x-treino") || "");
    if (!(await rpc("treino_sessao", { p_token: tk }))) return reply({ erro: "Sessão terminada. Entra outra vez." }, 401);

    if (body.acao === "sair") { await rpc("treino_sair", { p_token: tk }); return reply({ ok: true }); }
    if (body.acao === "calendario") {
      const url = String(body.url || "").trim().replace(/^webcal:/, "https:");
      if (!ICS.test(url)) return reply({ erro: "O link tem de ser o do calendário da app Férias e trocas." }, 400);
      const r = await fetch(url, { signal: AbortSignal.timeout(15000), redirect: "error" });
      if (!r.ok) return reply({ erro: "A app Férias não encontrou esse calendário." }, 400);
      const s = readIcs(await r.text());
      if (!s.length) return reply({ erro: "Esse calendário não tem turnos." }, 400);
      await rpc("treino_turnos", { p_url: url, p_shifts: s });
      return reply({ turnos: s.length });
    }
    if (body.acao === "dados") {
      if (body.gravar) await rpc("treino_gravar", { p: body.gravar });
      let c = await rpc("treino_turnos");
      if (c.ics_url && ICS.test(c.ics_url) && (!c.updated_at || Date.now() - new Date(c.updated_at).getTime() > 3 * 36e5)) {
        try {
          const r = await fetch(c.ics_url, { signal: AbortSignal.timeout(8000), redirect: "error" });
          const s = r.ok ? readIcs(await r.text()) : [];
          if (s.length) c = await rpc("treino_turnos", { p_shifts: s });
        } catch (e) { console.warn("calendário não lido", String(e)); }
      }
      const lim = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10), a = lim(-120), b = lim(120);
      return reply({ ...(await rpc("treino_dados")), shifts: c.shifts.filter((x: Shift) => x.day >= a && x.day <= b), turnos: { ligado: !!c.ics_url, at: c.updated_at } });
    }
    return reply({ erro: "Pedido desconhecido." }, 400);
  } catch (e) {
    console.error(String(e));
    return reply({ erro: "O servidor falhou. Tenta outra vez." }, 500);
  }
});
