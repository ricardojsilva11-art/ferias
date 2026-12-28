"use strict";
/* Treino: app pessoal. Dados no Supabase, através da função treino-api. Funciona sem rede e sincroniza depois. */
const API = "https://agtqgljlywfvsmrtoibh.supabase.co/functions/v1/treino-api";
const PROVA = "2027-01-17", LEVE = 145;

/* ---------- utilitários ---------- */
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const p2 = n => String(n).padStart(2, "0");
const iso = d => d.getFullYear() + "-" + p2(d.getMonth() + 1) + "-" + p2(d.getDate());
const hoje = () => iso(new Date());
const at = s => { const [y, m, d] = s.slice(0, 10).split("-").map(Number); return new Date(y, m - 1, d, 12); };
const add = (s, n) => { const d = at(s); d.setDate(d.getDate() + n); return iso(d); };
const segunda = s => add(s, -((at(s).getDay() + 6) % 7));
const dif = (a, b) => Math.round((at(b) - at(a)) / 864e5);
const dm = s => s.slice(8, 10) + "/" + s.slice(5, 7);
const DIAS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"], MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const nomeDia = s => s === hoje() ? "Hoje" : s === add(hoje(), 1) ? "Amanhã" : DIAS[at(s).getDay()];
const num = (v, n = 0) => v == null || isNaN(v) ? "—" : Number(v).toFixed(n).replace(".", ",");
const kg = v => num(v, v % 1 ? (v * 10 % 1 ? 2 : 1) : 0);
const hm = h => h == null ? "—" : (m => Math.floor(m / 60) + "h" + p2(m % 60))(Math.round(h * 60));
const media = a => { const b = a.filter(v => v != null); return b.length ? b.reduce((x, y) => x + y, 0) / b.length : null; };
const ritmo = r => { const s = Math.round(r.s / r.km); return Math.floor(s / 60) + ":" + p2(s % 60); };
const lerNum = v => { const n = parseFloat(String(v).replace(",", ".")); return isFinite(n) && n >= 0 ? n : null; };
const uid = () => crypto.randomUUID ? crypto.randomUUID() : ([1e7] + -1e3 + -4e3 + -8e3 + -1e11).replace(/[018]/g, c => (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16));
const guarda = { ler(k, d) { try { return JSON.parse(localStorage.getItem("treino:" + k)) ?? d; } catch { return d; } }, por(k, v) { try { v == null ? localStorage.removeItem("treino:" + k) : localStorage.setItem("treino:" + k, JSON.stringify(v)); return true; } catch { return false; } } };
const IC = { hoje: '<path d="M4 11l8-7 8 7v9H4z"/>', treinar: '<path d="M3 9v6M6 6v12M18 6v12M21 9v6M6 12h12"/>', corrida: '<path d="M4 19h16M5 15l4-5 4 3 6-8"/>', corpo: '<circle cx="12" cy="5" r="2.5"/><path d="M5 10h14M12 10v5M12 15l-3 6M12 15l3 6"/>', dados: '<path d="M5 20V11M12 20V4M19 20v-6"/>', ok: '<path d="M5 12l5 5 9-10"/>', cfg: '<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"/>' };
const svg = n => `<svg viewBox="0 0 24 24" aria-hidden="true">${IC[n]}</svg>`;
let avisoT;
const aviso = t => { const e = $("#aviso"); e.textContent = t; e.hidden = false; clearTimeout(avisoT); avisoT = setTimeout(() => e.hidden = true, 3500); };

/* ---------- estado e sincronização ---------- */
const VAZIO = { daily: [], runs: [], plan: [], routines: [], workouts: [], shifts: [], sync: null, turnos: {} };
let token = guarda.ler("token", null), D = { ...VAZIO, ...guarda.ler("dados", {}) }, fila = guarda.ler("fila", {}), ativo = guarda.ler("ativo", null);
let ui = { ecra: "hoje", modo: null, mus: null, per: "semana", sem: 0, vista: "7", sc: 0 }, aSinc = false, repetir = false, rede = null;
const CH = { workouts: "id", plan: "day", routines: "id" };
const semFila = () => !Object.values(fila).some(o => Object.keys(o).length);

async function api(corpo) {
  const r = await fetch(API, { method: "POST", headers: { "content-type": "application/json", ...(token ? { "x-treino": token } : {}) }, body: JSON.stringify(corpo), cache: "no-store" });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.erro || "O servidor falhou."), { status: r.status });
  return j;
}
/* escala da app Vencimento, lida pelo Worker desta página */
async function lerTurnos() {
  try { const r = await fetch("api/turnos", { method: "POST", headers: { "x-treino": token }, cache: "no-store" }), j = r.ok ? await r.json() : null; return Array.isArray(j?.shifts) ? j : null; } catch { return null; }
}
function muda(tipo, reg) {
  reg = { ...reg, updated_at: new Date().toISOString() };
  (fila[tipo] ??= {})[reg[CH[tipo]]] = reg;
  aplica(tipo, reg);
  if (!guarda.por("fila", fila)) aviso("Sem espaço no aparelho. Não feches a app antes de sincronizar.");
  guarda.por("dados", D); sinc();
}
function aplica(tipo, reg) {
  const k = CH[tipo], l = D[tipo].filter(x => x[k] !== reg[k]);
  if (!reg.deleted) l.push(reg);
  l.sort(tipo === "workouts" ? (a, b) => a.started_at < b.started_at ? 1 : -1 : tipo === "plan" ? (a, b) => a.day < b.day ? -1 : 1 : (a, b) => a.position - b.position);
  D[tipo] = l;
}
async function sinc() {
  if (!token) return;
  if (aSinc) { repetir = true; return; }
  aSinc = true;
  const env = JSON.parse(JSON.stringify(fila));
  try {
    const g = Object.fromEntries(Object.entries(env).map(([t, o]) => [t, Object.values(o)]));
    const [r, t] = await Promise.all([api({ acao: "dados", gravar: Object.values(g).some(a => a.length) ? g : null }), lerTurnos()]);
    for (const t in env) for (const id in env[t]) if (fila[t]?.[id]?.updated_at === env[t][id].updated_at) delete fila[t][id];
    D = { ...VAZIO, ...r, ...(t ? { shifts: t.shifts, turnos: { de: t.de, ate: t.ate, at: new Date().toISOString(), ok: true } } : { shifts: D.shifts, turnos: { ...D.turnos, ok: false } }) };
    for (const t in fila) for (const x of Object.values(fila[t])) aplica(t, x);
    guarda.por("fila", fila); guarda.por("dados", D); rede = true;
  } catch (e) {
    rede = false;
    if (e.status === 401) { token = null; guarda.por("token", null); aviso(e.message); }
    else if (e.status) aviso(e.message);
  }
  aSinc = false;
  if (repetir) { repetir = false; sinc(); }
  if (!ativo || ui.ecra !== "ativo") desenha();
}

/* ---------- cálculos ---------- */
const MUS = ["Peito", "Costas", "Ombro", "Ombro posterior", "Bíceps", "Tríceps", "Abdominais", "Lombar", "Quadríceps", "Posterior da coxa", "Glúteos", "Adutores", "Gémeos"];
const turno = d => D.shifts.find(s => s.day === d);
const nomeTurno = d => { const t = turno(d); return t ? t.turno + (t.inicio ? ", " + t.inicio + " às " + t.fim : "") : D.turnos?.ate && d >= D.turnos.de && d <= D.turnos.ate ? "Folga" : "Sem escala"; };
const hora = d => { const t = turno(d); return !t || !t.inicio || t.turno === "Tarde" ? "Treina de manhã" : "Treina depois das " + (t.turno === "Noite" ? "15:00" : t.fim); };
const plano = d => D.plan.find(p => p.day === d) || { day: d, km: 0, run: "", routine_id: "", note: "" };
const rotina = id => D.routines.find(r => r.id === id);
const diario = d => D.daily.find(x => x.day === d) || {};
const feitas = e => e.sets.filter(s => s.done);
const correu = d => (diario(d).corridas || 0) > 0;
const treinou = d => D.workouts.some(w => w.day === d) || (diario(d).forca || 0) > 0;
const kmEntre = (a, b) => D.daily.filter(d => d.day >= a && d.day <= b).reduce((s, d) => s + (d.km || 0), 0);
function musculos(seg) {
  const f = add(seg, 6), w = D.workouts.filter(x => x.day >= seg && x.day <= f).flatMap(x => x.exercises), r = D.routines.flatMap(x => x.exercises);
  return [...new Set([...MUS, ...r.map(e => e.muscle), ...w.map(e => e.muscle)])].filter(Boolean).map(m => ({ m, feitas: w.filter(e => e.muscle === m).reduce((s, e) => s + feitas(e).length, 0), plano: r.filter(e => e.muscle === m).reduce((s, e) => s + e.reps.length, 0) }));
}
const melhor = e => feitas(e).reduce((b, s) => !b || (s.kg || 0) > (b.kg || 0) || ((s.kg || 0) === (b.kg || 0) && s.reps > b.reps) ? s : b, null);
/* sessões anteriores de um exercício, da mais recente para a mais antiga */
const historico = (id, exceto) => D.workouts.filter(w => w.id !== exceto).map(w => ({ w, e: w.exercises.find(e => e.id === id && feitas(e).length) })).filter(x => x.e);
function sugestao(ex, exceto) {
  const h = historico(ex.id, exceto)[0];
  if (!h) return null;
  const s = feitas(h.e), alvo = ex.reps, cumpriu = s.length >= alvo.length && alvo.every((r, i) => s[i].reps >= r), c = Math.max(...s.map(x => x.kg || 0));
  if (!cumpriu) return { sobe: false, t: "Mantém a carga até cumprires todas as repetições." };
  return c ? { sobe: true, t: "Cumpriste tudo: experimenta " + kg(c + (c >= 20 ? 2.5 : 1)) + " kg." } : { sobe: true, t: "Cumpriste tudo: junta 1 ou 2 repetições." };
}
function resumo(seg) {
  const h = hoje(), fim = add(seg, 6), at_ = fim < h ? fim : h, dias = Array.from({ length: 7 }, (_, i) => add(seg, i)), r = [];
  const pg = dias.filter(d => plano(d).routine_id), fg = D.workouts.filter(w => w.day >= seg && w.day <= fim).length, wg = D.daily.filter(d => d.day >= seg && d.day <= fim).reduce((s, d) => s + (d.forca || 0), 0);
  const km = kmEntre(seg, fim), pk = dias.reduce((s, d) => s + (plano(d).km || 0), 0);
  r.push(["", `Musculação: ${Math.max(fg, wg)} treinos feitos` + (pg.length ? ` de ${pg.length} previstos.` : ".")]);
  r.push(["", `Corrida: ${num(km, 1)} km` + (pk ? ` de ${num(pk)} previstos.` : ".")]);
  const cor = D.runs.filter(x => x.day >= seg && x.day <= fim);
  for (const x of cor) if (x.leve != null && x.leve < 60 && !/firmes|ritmo|prova/i.test(plano(x.day).run)) { r.push(["lar", `A corrida de ${dm(x.day)} foi intensa: FC média ${x.fc}, só ${x.leve}% do tempo leve. Abranda até conseguires falar.`]); break; }
  if (cor.length && cor.every(x => x.leve >= 60)) r.push(["acc", "As corridas foram leves, como devem ser."]);
  if (fg) {
    const m = musculos(seg), falta = m.filter(x => x.plano && !x.feitas).map(x => x.m.toLowerCase());
    if (fim <= h && falta.length) r.push(["lar", "Ficou por treinar: " + falta.join(", ") + "."]);
    const sobe = [...new Set(D.workouts.filter(w => w.day >= seg && w.day <= fim).flatMap(w => w.exercises).filter(e => { const a = D.routines.flatMap(q => q.exercises).find(q => q.id === e.id); return a && sugestao(a)?.sobe; }).map(e => e.title))];
    if (sobe.length) r.push(["acc", "Podes subir a carga em: " + sobe.slice(0, 4).join(", ") + (sobe.length > 4 ? ` e mais ${sobe.length - 4}` : "") + "."]);
  } else if (wg) r.push(["lar", "O relógio registou musculação, mas não há cargas na app. Regista-as para veres a evolução."]);
  if (seg === segunda(h)) {
    const c = D.daily.filter(d => d.day >= add(at_, -28) && d.day < at_ && d.rhr != null), u = [...D.daily].reverse().find(d => d.day <= at_ && d.rhr != null), m = media(c.map(d => d.rhr));
    if (u && c.length >= 5 && u.day >= add(h, -1) && u.rhr >= m + 5) r.push(["lar", `Frequência em repouso ${num(u.rhr - m)} bpm acima da tua média. Se te sentires cansado, alivia hoje.`]);
  }
  return r;
}

/* ---------- valores nos gráficos (rato no PC, toque no telemóvel) ---------- */
let GR = {};
const marca = '<g class="alvo" visibility="hidden"><line y1="0" stroke="var(--mut)" stroke-dasharray="3 3"/><circle r="6.5" fill="none" stroke="var(--txt)" stroke-width="2"/></g>';
function escondeValor() { $("#valor").hidden = true; $$(".alvo").forEach(g => g.setAttribute("visibility", "hidden")); }
function mostraValor(ev) {
  const s = ev.target.closest?.("svg[data-g]"), g = s && GR[s.dataset.g];
  if (!g?.pts.length) return escondeValor();
  const b = s.getBoundingClientRect(), k = b.width / g.W, x = (ev.clientX - b.left) / k, p = g.pts.reduce((a, q) => Math.abs(q.x - x) < Math.abs(a.x - x) ? q : a);
  escondeValor();
  const m = $(".alvo", s), l = $("line", m), c = $("circle", m), v = $("#valor");
  m.setAttribute("visibility", "visible"); l.setAttribute("x1", p.x); l.setAttribute("x2", p.x); l.setAttribute("y2", g.base); c.setAttribute("cx", p.x); c.setAttribute("cy", p.y);
  v.innerHTML = `<b>${esc(p.v)}</b><span>${esc(p.t)}</span>`; v.hidden = false;
  const w = v.offsetWidth, h = v.offsetHeight, px = b.left + p.x * k, py = b.top + p.y * k;
  v.style.left = Math.max(8, Math.min(document.documentElement.clientWidth - w - 8, px - w / 2)) + "px";
  v.style.top = (py - h - 14 > 8 ? py - h - 14 : py + 16) + "px";
}
document.addEventListener("pointermove", ev => { if (ev.pointerType === "mouse" || ev.target.closest?.("svg[data-g]")) mostraValor(ev); });
document.addEventListener("pointerdown", mostraValor);
document.addEventListener("pointerleave", escondeValor);
addEventListener("scroll", escondeValor, { passive: true, capture: true });

/* ---------- ecrãs ---------- */
const topo = (t, sub = "") => `<header class="topo"><div><h1>${t}</h1>${sub ? `<p class="mut" style="margin-top:6px">${sub}</p>` : ""}</div><button class="b ic" data-a="cfg" aria-label="Definições">${svg("cfg")}</button></header>`;
const linhasDia = d => { const p = plano(d), r = rotina(p.routine_id), o = []; if (p.run) o.push(`<div>${esc(p.run)}${correu(d) ? ' <span class="acc">feito</span>' : ""}</div>`); if (p.routine_id) o.push(`<div>${esc(r?.title || "Musculação")}${treinou(d) ? ' <span class="acc">feito</span>' : ""}</div>`); if (p.note) o.push(`<div class="mut peq">${esc(p.note)}</div>`); return o.join("") || "<div>Descanso</div>"; };
const diaH = (d, edita) => `<${edita ? `button type="button" data-a="dia" data-d="${d}"` : "div"} class="dia"><div><b>${nomeDia(d)}</b><div class="mut peq">${dm(d)}</div></div><div>${linhasDia(d)}<div class="mut peq">${esc(nomeTurno(d))}</div></div>${edita ? '<span class="acc peq">Mudar</span>' : "<span></span>"}</${edita ? "button" : "div"}>`;

function eHoje() {
  const h = hoje(), n = dif(h, PROVA), p = plano(h), r = rotina(p.routine_id), seg = add(segunda(h), ui.sem * 7);
  const rec = [["Sono", "sono", hm, 1], ["Frequência em repouso", "rhr", v => num(v) + " bpm", -1], ["HRV", "hrv", v => num(v) + " ms", 1]].map(([t, k, f, b]) => {
    const c = D.daily.filter(d => d[k] != null), u = c[c.length - 1]; if (!u) return `<div class="ln"><div>${t}</div><div class="val">—</div></div>`;
    const m = media(c.filter(d => d.day < u.day && d.day >= add(u.day, -28)).map(d => d[k])), s = m == null ? 0 : (u[k] - m) * b;
    return `<div class="ln"><div>${t}<div class="mut peq">${u.day === h ? "hoje" : dm(u.day)}${m == null ? "" : ", média " + f(m)}</div></div><div class="val ${s < 0 ? "lar" : s > 0 ? "acc" : ""}">${f(u[k])}</div></div>`;
  }).join("");
  const sy = D.sync, idade = sy ? (Date.now() - new Date(sy.at)) / 36e5 : 1e9, q = sy ? new Date(sy.at) : null;
  return topo(n > 0 ? `Faltam ${n} ${n === 1 ? "dia" : "dias"} para os 10 km` : n === 0 ? "É hoje. Boa prova!" : "Treino", DIAS[at(h).getDay()] + ", " + at(h).getDate() + " de " + MESES[at(h).getMonth()] + ". " + esc(nomeTurno(h)) + ".") +
  `<div class="g"><section class="c lim"><h2>Hoje</h2><div style="font-size:20px;font-weight:650;line-height:1.3">${linhasDia(h).replaceAll('class="acc"', "")}</div>${p.run || r ? `<p class="mut" style="margin-top:6px">${hora(h)}</p>` : ""}${ativo ? '<button class="b w" style="margin-top:14px" data-a="continuar">Continuar o treino em curso</button>' : r && !D.workouts.some(w => w.day === h) ? `<button class="b w" style="margin-top:14px" data-a="comecar" data-id="${esc(r.id)}">Começar treino</button>` : ""}</section>
  <section class="c"><h2>A seguir</h2>${[1, 2, 3].map(i => diaH(add(h, i))).join("")}</section>
  <section class="c"><h2>${ui.sem ? "Semana passada" : "A tua semana"}</h2>${resumo(seg).map(([c, t]) => `<div class="ln"><div class="${c}" style="font-weight:400">${esc(t)}</div></div>`).join("")}<button class="b t" data-a="sem">${ui.sem ? "Ver esta semana" : "Ver a semana passada"}</button></section>
  <section class="c"><h2>Recuperação</h2>${rec}<p class="mut peq" style="margin-top:8px">Comparada com a média dos 28 dias anteriores.</p></section></div>
  <p class="peq ${idade > 30 ? "lar" : "mut"}" style="margin-top:14px">${sy ? "Último envio do iPhone: " + (iso(q) === h ? "hoje" : dm(iso(q))) + " às " + p2(q.getHours()) + ":" + p2(q.getMinutes()) + "." : "Ainda não chegaram dados do iPhone."}${idade > 30 ? " Abre a Health Data Export e envia." : ""}</p>${rodape()}`;
}
const rodape = () => rede === false ? `<p class="peq lar" style="margin-top:6px">Sem ligação. ${semFila() ? "Estás a ver os últimos dados guardados." : "O que registaste fica guardado e é enviado depois."}</p>` : "";

function eTreinar() {
  return topo("Treinar") + (ativo ? `<section class="c lim" style="margin-bottom:12px"><h2>${esc(ativo.title)}</h2><p>Treino em curso.</p><button class="b w" style="margin-top:12px" data-a="continuar">Continuar</button></section>` : "") +
  `<div class="g">${D.routines.map(r => { const u = D.workouts.find(w => w.routine_id === r.id), n = r.exercises.reduce((s, e) => s + e.reps.length, 0); return `<section class="c"><h3>${esc(r.title)}</h3><p class="mut peq">${r.exercises.length} exercícios, ${n} séries. ${u ? "Última vez: " + dm(u.day) : "Ainda não registado"}</p><div class="acoes"><button class="b p" data-a="comecar" data-id="${esc(r.id)}" ${ativo ? "disabled" : ""}>Começar</button><button class="b" data-a="rotina" data-id="${esc(r.id)}">Editar</button></div></section>`; }).join("")}</div>
  <div class="acoes"><button class="b t" data-a="rotina" data-id="">Criar rotina</button></div>
  <section class="c" style="margin-top:12px"><h2>Treinos feitos</h2>${D.workouts.slice(0, 30).map(w => `<div class="ln"><div>${esc(w.title)}<div class="mut peq">${dm(w.day)}, ${w.exercises.reduce((s, e) => s + feitas(e).length, 0)} séries</div></div><button class="b" data-a="abrir" data-id="${esc(w.id)}">Abrir</button></div>`).join("") || '<p class="mut">Os treinos que terminares aparecem aqui.</p>'}</section>${rodape()}`;
}

function eAtivo() {
  const w = ativo;
  return `<header class="topo"><div><h1 style="font-size:26px">${esc(w.title)}</h1><p class="mut" style="margin-top:6px">${w.ended_at ? "Feito a " + dm(w.day) : "Começou às " + new Date(w.started_at).toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit" })}</p></div><button class="b" data-a="fechar">Voltar</button></header>
  <div class="g">${w.exercises.map((e, i) => {
    const h = historico(e.id, w.id)[0], s = w.ended_at ? null : sugestao(e, w.id);
    return `<section class="c"><h3>${esc(e.title)}</h3><p class="mut peq">${esc(e.muscle)}${e.notes ? ". " + esc(e.notes) : ""}</p>${h ? `<p class="dica"><b>${dm(h.w.day)}:</b> ${esc(feitas(h.e).map(x => (x.kg ? kg(x.kg) + "×" : "") + x.reps).join(", "))}${s ? `<br><span class="${s.sobe ? "acc" : ""}">${s.t}</span>` : ""}</p>` : ""}
    <div class="cab"><span></span><span>kg</span><span>reps</span><span></span></div>${e.sets.map((x, j) => `<div class="serie"><span class="n">${j + 1}</span><input id="k${i}-${j}" data-i="${i}" data-j="${j}" data-c="kg" inputmode="decimal" autocomplete="off" aria-label="Série ${j + 1}, peso em kg" value="${x.kg == null ? "" : kg(x.kg)}" placeholder="${h ? kg((feitas(h.e)[j] || melhor(h.e)).kg || 0) : "kg"}"><input id="r${i}-${j}" data-i="${i}" data-j="${j}" data-c="reps" inputmode="numeric" autocomplete="off" aria-label="Série ${j + 1}, repetições" value="${x.reps ?? ""}" placeholder="${e.reps[j] ?? ""}"><button type="button" data-a="serie" data-i="${i}" data-j="${j}" aria-pressed="${!!x.done}" aria-label="Série ${j + 1} feita">${svg("ok")}</button></div>`).join("")}
    <div class="acoes" style="margin-top:6px"><button class="b t" data-a="mais" data-i="${i}">Juntar série</button>${e.sets.length > 1 ? `<button class="b t" data-a="menos" data-i="${i}">Tirar série</button>` : ""}</div></section>`;
  }).join("")}</div><div class="acoes"><button class="b t x" data-a="apagar">${w.ended_at ? "Apagar este treino" : "Cancelar treino"}</button></div>
  <div class="barra"><span class="rel" id="rel"></span><button class="b p" data-a="terminar">${w.ended_at ? "Guardar" : "Terminar treino"}</button></div>`;
}

function eCorrida() {
  const h = hoje(), seg = segunda(h), sem = []; let a = add(seg, -28); const pr = D.daily.length ? segunda(add(D.daily[0].day, 6)) : seg; if (a < pr) a = pr;
  const up = [...D.plan].reverse().find(p => p.km), f = up && up.day > h ? segunda(up.day) : seg;
  for (; a <= f && sem.length < 10; a = add(a, 7)) sem.push({ a, f: kmEntre(a, add(a, 6)), p: D.plan.filter(p => p.day >= a && p.day <= add(a, 6)).reduce((s, p) => s + (p.km || 0), 0) });
  const W = 340, H = 190, mx = Math.max(5, ...sem.map(s => Math.max(s.f, s.p))), l = W / sem.length, w = Math.min(44, l * .7), y = v => 160 - v / mx * 135;
  GR.semanas = { W, base: 160, pts: sem.map((s, i) => ({ x: (i + .5) * l, y: y(s.a > h ? s.p : s.f), v: s.a > h ? num(s.p) + " km previstos" : num(s.f, 1) + " km corridos", t: "Semana de " + dm(s.a) + (s.p && s.a <= h ? ", " + num(s.p) + " previstos" : "") })) };
  const g = `<svg class="graf" data-g="semanas" viewBox="0 0 ${W} ${H}" role="img" aria-label="Quilómetros por semana: ${sem.map(s => dm(s.a) + " " + num(s.f, 1) + " de " + num(s.p)).join("; ")}">${sem.map((s, i) => { const x = i * l + (l - w) / 2; return `${s.p ? `<rect x="${x}" y="${y(s.p)}" width="${w}" height="${160 - y(s.p)}" rx="4" fill="none" stroke="var(--mut)" stroke-width="1.5"/>` : ""}<rect x="${x + 4}" y="${y(s.f)}" width="${w - 8}" height="${160 - y(s.f)}" rx="2" fill="var(--acc)"/><text class="f" x="${x + w / 2}" y="${y(Math.max(s.f, s.p)) - 6}" text-anchor="middle">${s.a > h ? num(s.p) : num(s.f, s.f % 1 ? 1 : 0)}</text><text x="${x + w / 2}" y="180" text-anchor="middle">${dm(s.a)}</text>`; }).join("")}<line x1="0" x2="${W}" y1="160" y2="160" stroke="var(--linha)"/>${marca}</svg>`;
  const dias = Array.from({ length: 28 }, (_, i) => add(h, i)).filter((d, i) => i < 7 || D.plan.some(p => p.day >= d));
  return topo("Corrida", `Quase tudo leve: a conseguires falar e, por norma, abaixo de ${LEVE} bpm.`) + `<div class="g"><section class="c"><h2>Quilómetros por semana</h2><div class="leg"><span><i style="background:var(--acc)"></i>Corridos</span><span><i style="border-color:var(--mut)"></i>Previstos</span></div>${g}</section>
  <section class="c"><h2>As tuas corridas</h2><div class="rola"><table><thead><tr><th>Dia</th><th>km</th><th>min/km</th><th>FC</th><th>Leve</th></tr></thead><tbody>${D.runs.slice(0, 15).map(r => `<tr><td>${dm(r.day)}</td><td>${num(r.km, 2)}</td><td>${ritmo(r)}</td><td>${num(r.fc)}</td><td>${r.leve == null ? "—" : r.leve + "%"}</td></tr>`).join("") || '<tr><td colspan="5">Ainda não há corridas.</td></tr>'}</tbody></table></div><p class="mut peq" style="margin-top:8px">Leve: parte da corrida abaixo de ${LEVE} bpm.</p></section></div>
  <section class="c" style="margin-top:12px"><h2>Plano</h2>${dias.map(d => diaH(d, true)).join("")}</section>${rodape()}`;
}

const CORPO = "M0 40 L8 40 L10 56 L28 63 Q45 68 47 90 L52 130 L59 170 L55 186 L47 183 L42 142 L35 106 L31 130 L29 158 L35 195 L33 250 L32 290 L28 340 L36 354 L11 354 L12 300 L8 250 L3 190 L0 188 Z", DELT = "M26 65 Q44 70 45 91 L36 93 Q35 76 26 65 Z", BR = "M37 97 L46 95 L50 124 L42 130 Z";
const PARTES = [[95, "Frente", { "Peito": "M1 72 L23 68 Q34 78 32 93 Q18 104 1 98 Z", "Ombro": DELT, "Bíceps": BR, "Abdominais": "M1 102 L16 104 L15 158 L1 178 Z", "Quadríceps": "M10 190 L32 184 Q35 222 30 252 L16 252 Z", "Adutores": "M3 188 L8 190 L15 250 L10 250 Z" }], [245, "Costas", { "Costas": "M1 64 L23 67 L34 94 L28 126 L1 138 Z", "Ombro posterior": DELT, "Tríceps": BR, "Lombar": "M1 142 L27 130 L28 155 L1 163 Z", "Glúteos": "M1 167 L29 159 Q36 178 33 194 L4 200 Z", "Posterior da coxa": "M5 204 L33 198 Q34 230 30 254 L12 254 Z", "Gémeos": "M12 264 L31 264 Q32 292 27 320 L14 320 Z" }]];
const OP = n => n >= 12 ? 1 : n >= 6 ? .6 : n ? .3 : 0;
function eCorpo() {
  const h = hoje(), sg = segunda(h), pri = D.workouts.reduce((a, w) => w.day < a ? w.day : a, h), nS = Math.round(dif(segunda(pri), sg) / 7);
  ui.sc = Math.max(-nS, Math.min(0, ui.sc));
  const ini = ui.vista === "7" ? add(h, -6) : add(sg, ui.sc * 7), fim = add(ini, 6), nT = (a, b) => D.workouts.filter(w => w.day >= a && w.day <= b).length, trs = n => n + (n === 1 ? " treino" : " treinos");
  const comPlano = D.plan.some(p => p.day >= ini && p.day <= fim), rel = D.daily.filter(d => d.day >= ini && d.day <= fim).reduce((s, d) => s + (d.forca || 0), 0), fg = nT(ini, fim);
  const m = musculos(ini).filter(x => comPlano || x.feitas || MUS.includes(x.m)), modo = comPlano ? ui.modo || "feitas" : "feitas", mx = Math.max(1, ...m.map(x => x.feitas)), v = Object.fromEntries(m.map(x => [x.m, x[modo]]));
  const fig = `<svg viewBox="0 0 340 388" role="img" aria-label="Corpo, séries ${modo === "feitas" ? "feitas" : "previstas"}: ${m.map(x => esc(x.m) + " " + x[modo]).join(", ")}">${PARTES.map(([x, t, ps]) => `<g transform="translate(${x},6)">${[1, -1].map(f => `<path d="${CORPO}" transform="scale(${f},1)" fill="var(--bg)" stroke="var(--linha)"/>`).join("")}<ellipse cy="21" rx="15" ry="20" fill="var(--bg)" stroke="var(--linha)"/>${Object.entries(ps).map(([n, d]) => `<g data-a="mus" data-m="${n}" style="cursor:pointer">${[1, -1].map(f => `<path d="${d}" transform="scale(${f},1)" fill="var(--f)" fill-opacity="${OP(v[n])}" stroke="${ui.mus === n ? "var(--txt)" : v[n] ? "var(--card)" : "var(--mut)"}" stroke-width="${ui.mus === n ? 2 : v[n] ? 1.5 : .8}"/>`).join("")}</g>`).join("")}<text x="0" y="378" text-anchor="middle">${t}</text></g>`).join("")}</svg>`;
  const ids = [...new Map([...D.workouts].reverse().flatMap(w => w.exercises).map(e => [e.id, e])).values()].filter(e => !ui.mus || e.muscle === ui.mus);
  const car = ids.map(e => { const h = historico(e.id).reverse(); if (!h.length) return ""; const b = h.map(x => melhor(x.e)), u = b[b.length - 1], p = b[0], dk = (u.kg || 0) - (p.kg || 0), dr = u.reps - p.reps, ks = b.map(x => x.kg || x.reps), a = Math.min(...ks), z = Math.max(...ks);
    const lin = b.length > 1 ? `<svg viewBox="0 0 90 30" width="90" height="30" aria-hidden="true"><polyline fill="none" stroke="var(--acc)" stroke-width="2" points="${ks.map((k, i) => (3 + i * 84 / (ks.length - 1)) + "," + (z === a ? 15 : 26 - (k - a) / (z - a) * 22)).join(" ")}"/></svg>` : "";
    return `<div class="ln"><div>${esc(e.title)}<div class="mut peq">Melhor série: ${u.kg ? kg(u.kg) + " kg × " + u.reps : u.reps + " reps"}. ${h.length} ${h.length === 1 ? "treino" : "treinos"}${b.length > 1 ? ", " + (dk ? (dk > 0 ? "+" : "−") + kg(Math.abs(dk)) + " kg" : dr ? (dr > 0 ? "+" : "−") + Math.abs(dr) + " reps" : "igual") + " desde o início" : ""}</div></div>${lin}</div>`; }).join("");
  const nav = ui.vista === "7" ? "" : `<div class="nsem"><button class="b ic" data-a="sc" data-v="-1" aria-label="Semana anterior" ${ui.sc <= -nS ? "disabled" : ""}>‹</button><select data-sc aria-label="Escolher semana">${Array.from({ length: nS + 1 }, (_, i) => { const a = add(sg, -7 * i), z = add(a, 6); return `<option value="${-i}" ${-i === ui.sc ? "selected" : ""}>${i ? dm(a) + " a " + dm(z) : "Esta semana"}: ${trs(nT(a, z))}</option>`; }).join("")}</select><button class="b ic" data-a="sc" data-v="1" aria-label="Semana seguinte" ${ui.sc >= 0 ? "disabled" : ""}>›</button></div>`;
  return topo("Corpo", `Séries de ${dm(ini)} a ${dm(fim)}, no músculo principal de cada exercício.`) + `<div class="seg"><button data-a="vista" data-v="7" aria-pressed="${ui.vista === "7"}">Últimos 7 dias</button><button data-a="vista" data-v="sem" aria-pressed="${ui.vista === "sem"}">Por semana</button></div>${nav}
  ${rel > fg ? `<p class="mut peq" style="margin:0 0 12px">O relógio registou ${trs(rel)} de musculação nestes dias, mas só ${fg === 1 ? "1 tem" : fg + " têm"} exercícios registados. Só esses contam aqui.</p>` : ""}${comPlano ? `<div class="seg"><button data-a="modo" data-v="feitas" aria-pressed="${modo === "feitas"}">Feito</button><button data-a="modo" data-v="plano" aria-pressed="${modo === "plano"}">Plano do PT</button></div>` : ""}
  <div class="g corpo"><section class="c">${fig}<div class="leg" style="justify-content:center">${[["0", 0], ["1 a 5", 1], ["6 a 11", 6], ["12 ou mais", 12]].map(([t, n]) => `<span><i style="${n ? `background:var(--f);opacity:${OP(n)}` : "border-color:var(--mut)"}"></i>${t}</span>`).join("")}</div></section>
  <section class="c"><h2>${comPlano ? "Feitas e previstas" : "Séries feitas"}</h2>${m.map(x => `<button class="mus" data-a="mus" data-m="${esc(x.m)}" aria-pressed="${ui.mus === x.m}"><span>${esc(x.m)}</span><span class="tr"><i style="width:${comPlano ? x.plano ? Math.min(100, 100 * x.feitas / x.plano) : x.feitas ? 100 : 0 : 100 * x.feitas / mx}%"></i></span><span>${x.feitas}${comPlano ? " / " + x.plano : ""}</span></button>`).join("")}</section></div>
  <section class="c" style="margin-top:12px"><h2>Cargas: ${esc(ui.mus || "todos os músculos")}</h2>${car || '<p class="mut">As cargas aparecem quando registares treinos.</p>'}</section>${rodape()}`;
}

function eDados() {
  const h = hoje(), d28 = D.daily.filter(d => d.day > add(h, -28)), cor = { "Manhã": "#4C9BE8", "Tarde": "#F28C38", "Noite": "#A48BF0", "Folga": "var(--acc)", "Férias": "#2BB894", "Formação": "#E86FA3", "Voo de familiarização": "#E86FA3" }, tn = d => turno(d)?.turno || "Folga";
  const W = 340, l = W / Math.max(1, d28.length);
  const g = (k, f, t, bar) => { const c = d28.filter(d => d[k] != null); if (!c.length) return ""; const v = c.map(d => d[k]), a = bar ? 0 : Math.min(...v) - 3, z = Math.max(...v) + (bar ? 0 : 3), y = x => 84 - (x - a) / (z - a || 1) * 74, X = d => (d28.indexOf(d) + .5) * l, un = { rhr: " bpm", hrv: " ms", peso: " kg" }[k] || "";
    GR[k] = { W, base: 84, pts: c.map(d => ({ x: X(d), y: y(d[k]), v: f(d[k]) + un, t: DIAS[at(d.day).getDay()] + " " + dm(d.day) + ", " + tn(d.day).toLowerCase() })) };
    return `<h3 style="margin-top:14px;display:flex;justify-content:space-between">${t}<span class="mut peq" style="font-weight:400">${f(Math.min(...v))} a ${f(Math.max(...v))}</span></h3><svg class="graf" data-g="${k}" viewBox="0 0 ${W} 104" role="img" aria-label="${t}: ${c.map(d => dm(d.day) + " " + f(d[k])).join(", ")}">${bar ? "" : `<polyline fill="none" stroke="var(--mut)" stroke-opacity=".55" stroke-width="1.5" points="${c.map(d => X(d) + "," + y(d[k])).join(" ")}"/>`}${c.map(d => bar ? `<rect x="${X(d) - Math.min(9, l * .35)}" y="${y(d[k])}" width="${Math.min(18, l * .7)}" height="${84 - y(d[k])}" rx="2" fill="${cor[tn(d.day)]}"/>` : `<circle cx="${X(d)}" cy="${y(d[k])}" r="4" fill="${cor[tn(d.day)]}"/>`).join("")}${d28.map((d, i) => (d28.length - 1 - i) % Math.ceil(d28.length / 7) ? "" : `<text x="${Math.min(W - 16, Math.max(16, (i + .5) * l))}" y="100" text-anchor="middle">${dm(d.day)}</text>`).join("")}${marca}</svg>`; };
  const pt = ["Manhã", "Tarde", "Noite", "Folga", "Férias", "Formação"].map(t => { const a = D.turnos?.ate ? D.daily.filter(d => d.day >= D.turnos.de && d.day <= D.turnos.ate && tn(d.day) === t) : []; return a.length ? `<tr><td>${t}</td><td>${a.filter(d => d.sono != null).length}</td><td>${hm(media(a.map(d => d.sono)))}</td><td>${num(media(a.map(d => d.rhr)))}</td><td>${num(media(a.map(d => d.hrv)))}</td></tr>` : ""; }).join("");
  const gr = {}; for (const d of D.daily) (gr[ui.per === "semana" ? segunda(d.day) : d.day.slice(0, 7)] ??= []).push(d);
  const pe = Object.keys(gr).sort().reverse().slice(0, 14).map(k => { const a = gr[k], b = a.filter(d => d.day < h), m = x => media(b.map(d => d[x])), v = a.filter(d => d.vo2 != null).pop(); return `<tr><td>${ui.per === "semana" ? dm(k) + " a " + dm(add(k, 6)) : MESES[k.slice(5) - 1] + " " + k.slice(0, 4)}</td><td>${num(media(a.map(d => d.peso)), 1)}</td><td>${num(media(a.map(d => d.gordura)), 1)}</td><td>${num(media(a.map(d => d.magra)), 1)}</td><td>${num(a.reduce((s, d) => s + (d.km || 0), 0), 1)}</td><td>${a.reduce((s, d) => s + (d.forca || 0), 0)}</td><td>${num(m("passos"))}</td><td>${num(m("kcal"))}</td><td>${hm(m("sono"))}</td><td>${num(m("rhr"))}</td><td>${v ? num(v.vo2, 1) : "—"}</td></tr>`; }).join("");
  return topo("Dados") + `<div class="g"><section class="c"><h2>Últimos 28 dias</h2><div class="leg">${[...new Set(d28.map(d => tn(d.day)))].map(t => `<span><i style="background:${cor[t]}"></i>${t}</span>`).join("")}</div>${g("sono", hm, "Sono", 1)}${g("rhr", num, "Frequência em repouso (bpm)")}${g("hrv", num, "HRV (ms)")}${g("peso", v => num(v, 1), "Peso (kg)")}</section>
  <section class="c"><h2>Médias por turno</h2><div class="rola"><table><thead><tr><th>Turno</th><th>Noites</th><th>Sono</th><th>FC rep.</th><th>HRV</th></tr></thead><tbody>${pt || '<tr><td colspan="5">Sem dados.</td></tr>'}</tbody></table></div><p class="mut peq" style="margin-top:8px">Cada noite conta para o turno do dia em que acordaste. Com menos de 10 noites, a diferença pode ser acaso.</p></section></div>
  <section class="c" style="margin-top:12px"><h2>Evolução</h2><div class="seg"><button data-a="per" data-v="semana" aria-pressed="${ui.per === "semana"}">Semanas</button><button data-a="per" data-v="mes" aria-pressed="${ui.per === "mes"}">Meses</button></div><div class="rola"><table><thead><tr><th>Período</th><th>Peso</th><th>Gordura %</th><th>Massa magra</th><th>km</th><th>Musc.</th><th>Passos</th><th>Kcal</th><th>Sono</th><th>FC rep.</th><th>VO₂</th></tr></thead><tbody>${pe}</tbody></table></div><p class="mut peq" style="margin-top:8px">Médias diárias, sem contar o dia de hoje.${D.daily.some(d => d.peso != null) ? "" : " Ainda não chegou nenhum peso do iPhone."}</p></section>${rodape()}`;
}

function eEntrar(ativar) {
  return `<main class="entrada"><h1>Treino</h1><p class="mut" style="margin-top:8px">${ativar ? "Primeira vez: usa o código de ativação e escolhe o teu código pessoal." : "Entra com o teu código pessoal."}</p><form id="fe" data-ativar="${ativar ? 1 : ""}">
  ${ativar ? `<label>Código de ativação<input id="ca" autocomplete="off" autocapitalize="characters" required></label><label>O teu código novo (8 ou mais, com letras e números)<input id="cn" type="password" autocomplete="new-password" required></label><label>Repete o código novo<input id="cr" type="password" autocomplete="new-password" required></label>` : `<label>Código<input id="ce" type="password" autocomplete="current-password" required></label>`}
  <p class="erro" id="err" role="alert"></p><button class="b p w">${ativar ? "Ativar" : "Entrar"}</button></form><button class="b t" style="margin-top:10px" data-a="trocaentrada">${ativar ? "Já tenho código pessoal" : "Tenho um código de ativação"}</button></main>`;
}

const ECRAS = { hoje: ["Hoje", eHoje], treinar: ["Treinar", eTreinar], corrida: ["Corrida", eCorrida], corpo: ["Corpo", eCorpo], dados: ["Dados", eDados] };
let ativar = false, ultimo = "";
function desenha() {
  const app = $("#app"); escondeValor();
  if (!token) { if (!$("#fe") || ($("#fe").dataset.ativar === "1") !== ativar) app.innerHTML = eEntrar(ativar); return; }
  const k = ui.ecra + (ativo?.id || ""), y = k === ultimo ? scrollY : 0; ultimo = k;
  const rol = $$(".rola").map(e => e.scrollLeft);
  if (ui.ecra === "ativo" && ativo) app.innerHTML = `<main>${eAtivo()}</main>`;
  else { if (ui.ecra === "ativo") ui.ecra = "treinar"; app.innerHTML = `<main>${D.sync || D.routines.length ? ECRAS[ui.ecra][1]() : '<p class="espera">' + (rede === false ? "Sem ligação e ainda sem dados guardados." : "A carregar os teus dados…") + "</p>"}</main><nav>${Object.entries(ECRAS).map(([e, [t]]) => `<button data-a="ecra" data-v="${e}" ${ui.ecra === e ? 'aria-current="page"' : ""}>${svg(e)}${t}</button>`).join("")}</nav>`; }
  $$(".rola").forEach((e, i) => e.scrollLeft = rol[i] || 0); scrollTo(0, y); relogio();
}

/* ---------- treino em curso ---------- */
let descanso = 0, bloqueio = null;
const grava = () => { if (!guarda.por("ativo", ativo)) aviso("Sem espaço no aparelho: o treino pode perder-se."); };
async function acordado(on) { try { if (on && !bloqueio) { bloqueio = await navigator.wakeLock?.request("screen"); bloqueio?.addEventListener("release", () => bloqueio = null); } else if (!on) { await bloqueio?.release(); bloqueio = null; } } catch { bloqueio = null; } }
function relogio() {
  const e = $("#rel"); if (!e || !ativo) return;
  const r = Math.ceil((descanso - Date.now()) / 1000);
  if (r > 0) e.textContent = "Descanso " + Math.floor(r / 60) + ":" + p2(r % 60);
  else if (descanso && r > -4) e.textContent = "Próxima série";
  else { const n = ativo.exercises.reduce((s, x) => s + feitas(x).length, 0), t = ativo.exercises.reduce((s, x) => s + x.sets.length, 0); e.textContent = n + " de " + t + " séries"; }
}
setInterval(relogio, 500);
function comecar(id) {
  const r = rotina(id); if (!r) return;
  ativo = { id: uid(), routine_id: r.id, title: r.title, day: hoje(), started_at: new Date().toISOString(), ended_at: null, exercises: r.exercises.map(e => ({ id: e.id, title: e.title, muscle: e.muscle, notes: e.notes, rest: e.rest, reps: e.reps, sets: e.reps.map(() => ({ kg: null, reps: null, done: false })) })) };
  descanso = 0; grava(); ui.ecra = "ativo"; acordado(true); desenha();
}
function serie(i, j) {
  const e = ativo.exercises[i], s = e.sets[j];
  if (!s.done) {
    const h = historico(e.id, ativo.id)[0], ant = j ? e.sets[j - 1] : null;
    if (s.kg == null) s.kg = ant?.done ? ant.kg : h ? (feitas(h.e)[j] || melhor(h.e)).kg : null;
    if (s.reps == null) s.reps = e.reps[j] ?? ant?.reps ?? null;
    if (s.reps == null) { aviso("Escreve as repetições."); return; }
    s.done = true; if (!ativo.ended_at) descanso = Date.now() + (e.rest || 90) * 1000;
  } else s.done = false;
  grava(); desenha();
}
async function terminar() {
  const n = ativo.exercises.reduce((s, e) => s + feitas(e).length, 0);
  if (!n) { aviso("Marca pelo menos uma série como feita."); return; }
  const falta = ativo.exercises.reduce((s, e) => s + e.sets.filter(x => !x.done).length, 0);
  if (falta && !ativo.ended_at && !await pergunta("Terminar o treino?", `Ficam ${falta} séries por fazer. Só as feitas são guardadas.`, "Terminar")) return;
  const w = { ...ativo, ended_at: ativo.ended_at || new Date().toISOString(), exercises: ativo.exercises.map(e => ({ ...e, sets: feitas(e) })).filter(e => e.sets.length) };
  ativo = null; guarda.por("ativo", null); descanso = 0; acordado(false); ui.ecra = "treinar"; muda("workouts", w); desenha(); aviso("Treino guardado.");
}

/* ---------- janelas ---------- */
const janela = $("#janela");
function abre(html, fn) { janela.innerHTML = html; janela.onclose = null; janela.showModal(); fn?.(); }
function pergunta(t, p, ok, mau) { return new Promise(res => { abre(`<h2 id="jt">${esc(t)}</h2><p>${esc(p)}</p><div class="acoes"><button class="b ${mau ? "x" : "p"}" value="1">${esc(ok)}</button><button class="b" value="">Voltar</button></div>`); let v = false; $$("button", janela).forEach(b => b.onclick = () => { v = !!b.value; janela.close(); }); janela.onclose = () => { if (!janela.open) res(v); }; }); }
function jDia(d) {
  const p = plano(d);
  abre(`<h2 id="jt">${nomeDia(d)}, ${dm(d)}</h2><p class="mut peq">${esc(nomeTurno(d))}</p><form id="fd"><label>Corrida<input id="pr" maxlength="200" value="${esc(p.run)}" placeholder="Ex.: 5 km leves"></label><label>Quilómetros<input id="pk" inputmode="decimal" value="${p.km ? kg(p.km) : ""}"></label><label>Ginásio<select id="pg"><option value="">Sem ginásio</option>${D.routines.map(r => `<option value="${esc(r.id)}" ${r.id === p.routine_id ? "selected" : ""}>${esc(r.title)}</option>`).join("")}</select></label><label>Nota<input id="pn" maxlength="200" value="${esc(p.note)}"></label><div class="acoes"><button class="b p">Guardar</button><button class="b" type="button" data-f>Voltar</button></div></form>`, () => {
    $("[data-f]", janela).onclick = () => janela.close();
    $("#fd").onsubmit = e => { e.preventDefault(); let k = lerNum($("#pk").value); const run = $("#pr").value.trim(); if (k == null) k = lerNum(run.match(/(\d+(?:[.,]\d+)?)\s*km/i)?.[1]) || 0; muda("plan", { day: d, km: k, run: run || (k ? kg(k) + " km" : ""), routine_id: $("#pg").value, note: $("#pn").value.trim() }); janela.close(); desenha(); };
  });
}
function jRotina(id) {
  const r = JSON.parse(JSON.stringify(rotina(id) || { id: uid(), position: D.routines.length + 1, title: "", exercises: [] }));
  const le = () => { r.title = $("#rt").value.trim(); $$(".exed", janela).forEach((x, i) => { const e = r.exercises[i]; e.title = $("[data-c=t]", x).value.trim(); e.muscle = $("[data-c=m]", x).value; e.reps = $("[data-c=r]", x).value.split(/[^\d]+/).filter(Boolean).map(Number).filter(n => n > 0 && n < 1000).slice(0, 12); e.rest = lerNum($("[data-c=d]", x).value) || 90; e.notes = $("[data-c=n]", x).value.trim(); }); };
  const pinta = () => {
    const y = janela.scrollTop;
    janela.innerHTML = `<h2 id="jt">Rotina</h2><p class="mut peq">Se o teu PT mudar o plano, altera aqui. Os treinos já feitos não mudam.</p><label>Nome<input id="rt" value="${esc(r.title)}"></label>${r.exercises.map((e, i) => `<div class="exed"><label style="margin-top:0">Exercício<input id="xt${i}" data-c="t" value="${esc(e.title)}"></label><label>Músculo<select id="xm${i}" data-c="m">${MUS.map(m => `<option ${m === e.muscle ? "selected" : ""}>${m}</option>`).join("")}</select></label><label>Repetições de cada série<input id="xr${i}" data-c="r" inputmode="text" value="${e.reps.join(", ")}" placeholder="12, 12, 10, 8"></label><label>Descanso em segundos<input id="xd${i}" data-c="d" inputmode="numeric" value="${e.rest || 90}"></label><label>Notas<input id="xn${i}" data-c="n" value="${esc(e.notes)}"></label><div class="acoes"><button class="b" data-x="sobe" data-i="${i}" ${i ? "" : "disabled"}>Subir</button><button class="b x" data-x="tira" data-i="${i}">Tirar</button></div></div>`).join("")}<p class="erro" id="err" role="alert"></p><div class="acoes"><button class="b" data-x="junta">Juntar exercício</button><button class="b p" data-x="guarda">Guardar</button><button class="b" data-x="sai">Voltar</button></div>`;
    janela.scrollTop = y;
    $$("[data-x]", janela).forEach(b => b.onclick = () => { const a = b.dataset.x, i = +b.dataset.i; if (a === "sai") return janela.close(); le(); if (a === "junta") r.exercises.push({ id: uid(), title: "", muscle: "Peito", reps: [12, 12, 12], rest: 90, notes: "" }); if (a === "tira") r.exercises.splice(i, 1); if (a === "sobe") r.exercises.splice(i - 1, 0, ...r.exercises.splice(i, 1)); if (a === "guarda") { const er = !r.title ? "Dá um nome à rotina." : !r.exercises.length ? "Junta pelo menos um exercício." : r.exercises.some(e => !e.title || !e.reps.length) ? "Cada exercício precisa de nome e repetições." : ""; if (er) { $("#err").textContent = er; return; } muda("routines", r); janela.close(); desenha(); return; } pinta(); });
  };
  abre(""); pinta();
}
function jCfg() {
  abre(`<h2 id="jt">Definições</h2><h3>Turnos</h3><p class="mut peq">${D.turnos?.ate ? "Vêm sozinhos da app Vencimento. Escala até " + dm(D.turnos.ate) + "/" + D.turnos.ate.slice(0, 4) + (D.turnos.ok ? "." : ". Agora não consegui ler a escala: estás a ver a última cópia, de " + dm(iso(new Date(D.turnos.at))) + ".") : "Ainda não consegui ler a escala da app Vencimento. Toca em Atualizar agora."}</p>
  <h3 style="margin-top:22px">Os teus dados</h3><div class="acoes" style="margin-top:8px"><button class="b" id="ce1">Exportar cópia</button><button class="b" id="cs">Atualizar agora</button></div><h3 style="margin-top:22px">Este aparelho</h3><div class="acoes" style="margin-top:8px"><button class="b x" id="cx">Sair e apagar daqui</button><button class="b" id="cv">Voltar</button></div>`, () => {
    $("#cv").onclick = () => janela.close();
    $("#cs").onclick = () => { janela.close(); sinc(); aviso("A atualizar…"); };
    $("#ce1").onclick = () => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify(D, null, 1)], { type: "application/json" })); a.download = "treino-" + hoje() + ".json"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
    $("#cx").onclick = async () => { janela.close(); if (!await pergunta("Sair deste aparelho?", semFila() && !ativo ? "Os teus dados continuam guardados no servidor." : "Há registos por enviar que se vão perder.", "Sair", true)) return; api({ acao: "sair" }).catch(() => { }); token = null; D = { ...VAZIO }; fila = {}; ativo = null; ["token", "dados", "fila", "ativo"].forEach(k => guarda.por(k, null)); ativar = false; desenha(); };
  });
}

/* ---------- eventos ---------- */
document.addEventListener("click", async ev => {
  const b = ev.target.closest("[data-a]"); if (!b || janela.contains(b)) return;
  const { a, v, id, m, d } = b.dataset, i = +b.dataset.i, j = +b.dataset.j;
  if (a === "ecra") { ui.ecra = v; ultimo = ""; desenha(); }
  else if (a === "cfg") jCfg();
  else if (a === "trocaentrada") { ativar = !ativar; desenha(); }
  else if (a === "sem") { ui.sem = ui.sem ? 0 : -1; desenha(); }
  else if (a === "vista") { ui.vista = v; ui.sc = 0; ui.modo = null; desenha(); }
  else if (a === "sc") { ui.sc += +v; ui.modo = null; desenha(); }
  else if (a === "modo") { ui.modo = v; desenha(); }
  else if (a === "per") { ui.per = v; desenha(); }
  else if (a === "mus") { ui.mus = ui.mus === m ? null : m; desenha(); }
  else if (a === "dia") jDia(d);
  else if (a === "rotina") jRotina(id);
  else if (a === "comecar") comecar(id);
  else if (a === "continuar") { ui.ecra = "ativo"; if (!ativo.ended_at) acordado(true); desenha(); }
  else if (a === "abrir") { if (ativo) { aviso("Termina primeiro o treino em curso."); return; } ativo = JSON.parse(JSON.stringify(D.workouts.find(w => w.id === id))); ui.ecra = "ativo"; desenha(); }
  else if (a === "fechar") { if (ativo.ended_at) { ativo = null; guarda.por("ativo", null); } ui.ecra = "treinar"; desenha(); }
  else if (a === "serie") serie(i, j);
  else if (a === "mais") { const e = ativo.exercises[i]; e.sets.push({ kg: null, reps: null, done: false }); grava(); desenha(); }
  else if (a === "menos") { ativo.exercises[i].sets.pop(); grava(); desenha(); }
  else if (a === "terminar") terminar();
  else if (a === "apagar") { const f = ativo.ended_at; if (!await pergunta(f ? "Apagar este treino?" : "Cancelar o treino?", "As séries registadas perdem-se.", f ? "Apagar" : "Cancelar treino", true)) return; const w = ativo; ativo = null; guarda.por("ativo", null); acordado(false); ui.ecra = "treinar"; if (f) muda("workouts", { ...w, deleted: true }); desenha(); }
});
document.addEventListener("input", ev => { const t = ev.target; if (t.dataset?.c && ativo && !janela.contains(t)) { const s = ativo.exercises[t.dataset.i].sets[t.dataset.j], n = lerNum(t.value); s[t.dataset.c] = t.dataset.c === "reps" && n != null ? Math.round(n) : n; grava(); } });
document.addEventListener("submit", async ev => {
  if (ev.target.id !== "fe") return; ev.preventDefault();
  const b = $("#fe button"), er = $("#err"), at = ev.target.dataset.ativar === "1"; er.textContent = "";
  if (at && $("#cn").value !== $("#cr").value) { er.textContent = "Os dois códigos novos não são iguais."; return; }
  b.disabled = true;
  try { const r = await api(at ? { acao: "ativar", codigo: $("#ca").value, novo: $("#cn").value } : { acao: "entrar", codigo: $("#ce").value }); token = r.token; guarda.por("token", token); guarda.por("usado", true); ativar = false; desenha(); sinc(); }
  catch (e) { er.textContent = e.status ? e.message : "Sem ligação à internet."; b.disabled = false; }
});
addEventListener("online", sinc);
document.addEventListener("change", e => { if (e.target.matches("[data-sc]")) { ui.sc = +e.target.value; ui.modo = null; desenha(); } });
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") { sinc(); if (ui.ecra === "ativo" && ativo && !ativo.ended_at) acordado(true); } });
if (ativo && !ativo.ended_at) ui.ecra = "ativo";
desenha(); sinc();
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => { });
