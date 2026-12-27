import { createClient } from "npm:@supabase/supabase-js@2.49.1";

// API da app Treino. Todo o acesso passa por aqui: as tabelas estão fechadas ao público.
const ORIGIN = Deno.env.get("TREINO_ORIGIN") || "https://treino.ricardo-j-silva11.workers.dev";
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
Deno.serve(async (req: Request) => {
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
    if (body.acao === "sessao") return reply({ ok: true });
    if (body.acao === "dados") {
      if (body.gravar) await rpc("treino_gravar", { p: body.gravar });
      return reply(await rpc("treino_dados"));
    }
    return reply({ erro: "Pedido desconhecido." }, 400);
  } catch (e) {
    console.error(String(e));
    return reply({ erro: "O servidor falhou. Tenta outra vez." }, 500);
  }
});
