// Worker "treino": serve a página (pasta public/) e lê os turnos do Ricardo na app Vencimento.
// A base "vencimento" tem escalas de outras pessoas: só se lê o registo ligado ao Finance Control do dono
// (o mesmo critério da app Hoje) e só se devolvem dia, turno e horas. Nunca se escreve nestas bases.
const API = "https://agtqgljlywfvsmrtoibh.supabase.co/functions/v1/treino-api";
const TURNOS = { M: ["Manhã", "06:30", "15:00"], T: ["Tarde", "14:45", "23:15"], N: ["Noite", "23:00", "07:00"], TR: ["Formação", "08:00", "16:30"], FF: ["Voo de familiarização", "", ""], F: ["Férias", "", ""] };
const json = (o, status = 200) => Response.json(o, { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });

async function sessaoValida(token, env) {
  if (!/^[a-f0-9]{64}$/.test(token)) return false;
  const r = await fetch(env.API_URL || API, { method: "POST", headers: { "content-type": "application/json", "x-treino": token }, body: '{"acao":"sessao"}', signal: AbortSignal.timeout(8000) });
  if (r.status === 401) return false;
  if (!r.ok) throw new Error("treino-api respondeu " + r.status);
  return (await r.json()).ok === true;
}

async function turnos(env) {
  const u = await env.FIN.prepare("SELECT id FROM users ORDER BY created_at LIMIT 1").first();
  const s = u && await env.FIN.prepare("SELECT json_extract(value, '$.vencimentoToken') AS t FROM app_settings WHERE user_id = ?1 AND key = 'settings' AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT 1").bind(u.id).first();
  if (!/^[a-f0-9]{64}$/.test(s?.t || "")) throw new Error("sem ligação à app Vencimento");
  const r = await env.VENC.prepare("SELECT json_extract(dados, '$.dias') AS dias FROM estados WHERE id = ?1").bind(s.t).first();
  if (!r?.dias) throw new Error("escala não encontrada");
  const dias = JSON.parse(r.dias), chaves = Object.keys(dias).filter(k => /^\d{4}-\d{2}-\d{2}$/.test(k)).sort();
  return { shifts: chaves.filter(k => TURNOS[dias[k]?.s]).map(k => { const [turno, inicio, fim] = TURNOS[dias[k].s]; return { day: k, turno, inicio, fim }; }), de: chaves[0] || "", ate: chaves[chaves.length - 1] || "" };
}

export default {
  async fetch(req, env) {
    if (new URL(req.url).pathname !== "/api/turnos") return json({ erro: "Não encontrado." }, 404);
    if (req.method !== "POST") return json({ erro: "Método não permitido." }, 405);
    try {
      if (!await sessaoValida(req.headers.get("x-treino") || "", env)) return json({ erro: "Sessão terminada." }, 401);
      return json(await turnos(env));
    } catch (e) {
      console.error("turnos:", e.message);
      return json({ erro: "Não foi possível ler a escala." }, 502);
    }
  }
};
