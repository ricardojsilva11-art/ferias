// Lógica pura do Hoje: recebe os dados já lidos das outras apps e devolve o resumo dos dias.
// Não toca em bases de dados, para poder ser testada fora do Cloudflare.

export const FILHOS = {
  afonso: { nome: "Afonso", cor: "#FFB547" },
  noah: { nome: "Noah", cor: "#7CC4FF" },
  gabriel: { nome: "Gabriel", cor: "#F59ACB" }
};

export const HORAS_TURNO = { M: ["06:30", "15:00"], T: ["14:45", "23:15"], N: ["23:00", "07:00"] };
export const NOME_TURNO = { M: "Turno da manhã", T: "Turno da tarde", N: "Turno da noite" };
const DIAS_SEMANA = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];

export const PREFS_BASE = {
  miudos: { modo: "nao", inicio: "", ciclo: 14, comigo: 7, troca: "19:00", diasSemana: [], excecoes: {} },
  treino: { manha: "10:00", tarde: "15:00", duracao: 60 },
  mostrarEscola: false
};

/* ---------- datas ---------- */
export function hojeLisboa(agora = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Lisbon", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23"
  }).formatToParts(agora).map(x => [x.type, x.value]));
  return { data: `${p.year}-${p.month}-${p.day}`, hora: `${p.hour}:${p.minute}` };
}
export function somaDias(d, n) {
  const t = new Date(d + "T12:00:00Z");
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}
export function diaSemana(d) { return new Date(d + "T12:00:00Z").getUTCDay(); }
export function difDias(a, b) { return Math.round((new Date(b + "T12:00:00Z") - new Date(a + "T12:00:00Z")) / 864e5); }
export function minutos(h) { if (!h || !/^\d{1,2}:\d{2}$/.test(h)) return null; const [a, b] = h.split(":").map(Number); return a * 60 + b; }
export function hhmm(m) { m = ((m % 1440) + 1440) % 1440; return String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0"); }
function diasNoMes(mes) { const [a, m] = mes.split("-").map(Number); return new Date(Date.UTC(a, m, 0)).getUTCDate(); }
function mesMenos(mes, n) { const [a, m] = mes.split("-").map(Number); const t = new Date(Date.UTC(a, m - 1 - n, 1)); return t.toISOString().slice(0, 7); }

/* ---------- miúdos ---------- */
export function miudosComigo(prefs, d) {
  const m = prefs.miudos || {};
  if (m.excecoes && Object.prototype.hasOwnProperty.call(m.excecoes, d)) return !!m.excecoes[d];
  if (m.modo === "alternadas" && /^\d{4}-\d{2}-\d{2}$/.test(m.inicio || "")) {
    const ciclo = Math.max(2, Number(m.ciclo) || 14), comigo = Math.max(1, Math.min(ciclo - 1, Number(m.comigo) || 7));
    const k = ((difDias(m.inicio, d) % ciclo) + ciclo) % ciclo;
    return k < comigo;
  }
  if (m.modo === "dias") return (m.diasSemana || []).includes(diaSemana(d));
  return null; // não configurado
}
function ateQuando(prefs, d) {
  for (let i = 1; i <= 21; i++) {
    const x = somaDias(d, i);
    if (miudosComigo(prefs, x) === false) {
      const ultimo = somaDias(x, -1);
      if (i === 1) return "até hoje à noite";
      if (i === 2) return "até amanhã";
      return "até " + DIAS_SEMANA[diaSemana(ultimo)];
    }
  }
  return "";
}

/* ---------- turnos ---------- */
export function turnoDoDia(dias, d, horas) {
  const s = dias?.[d]?.s;
  if (!s || !horas[s]) return null;
  return { codigo: s, nome: NOME_TURNO[s] || "Turno", inicio: horas[s][0], fim: horas[s][1] };
}

/* Arcos do relógio (minutos do dia, 0–1440) */
function arcosDoDia({ turno, turnoOntem, prefs }) {
  const arcos = [];
  const add = (tipo, a, b, rot) => { if (a != null && b != null && b > a) arcos.push({ tipo, ini: a, fim: b, rotulo: rot }); };
  // turno de hoje (a noite parte à meia-noite)
  if (turno) {
    const a = minutos(turno.inicio), b = minutos(turno.fim);
    if (b > a) add("turno", a, b, turno.nome); else add("turno", a, 1440, turno.nome);
  }
  if (turnoOntem && minutos(turnoOntem.fim) < minutos(turnoOntem.inicio)) add("turno", 0, minutos(turnoOntem.fim), turnoOntem.nome + " (ontem)");
  // sono estimado
  let sono;
  if (turnoOntem?.codigo === "N") sono = [minutos(turnoOntem.fim) + 30, minutos(turnoOntem.fim) + 30 + 7 * 60];
  else if (turno?.codigo === "M") sono = [0, Math.max(0, minutos(turno.inicio) - 45)];
  else sono = [0, 8 * 60 + 30];
  // não sobrepor o sono a um turno
  const ocupado = arcos.filter(x => x.tipo === "turno");
  for (const o of ocupado) { if (sono[0] < o.fim && sono[1] > o.ini) { if (o.ini <= sono[0]) sono[0] = o.fim; else sono[1] = o.ini; } }
  add("sono", sono[0], sono[1], "Sono (estimado)");
  // treino
  const t = prefs.treino || PREFS_BASE.treino;
  const tarde = turno && (turno.codigo === "M" || turno.codigo === "N");
  let ini = minutos(tarde ? t.tarde : t.manha);
  if (ini != null) {
    let fim = ini + (Number(t.duracao) || 60);
    const choque = arcos.find(x => (x.tipo === "turno" || x.tipo === "sono") && ini < x.fim && fim > x.ini);
    if (choque) { ini = choque.fim + 30; fim = ini + (Number(t.duracao) || 60); }
    if (fim <= 1440 && !arcos.find(x => x.tipo === "turno" && ini < x.fim && fim > x.ini)) add("treino", ini, fim, "Treino");
  }
  return arcos.sort((a, b) => a.ini - b.ini);
}

/* ---------- atividades dos filhos ---------- */
function eventosFilhos(eventos, pausas, d, prefs) {
  const wd = diaSemana(d), lista = [];
  for (const e of eventos) {
    if (!e || !FILHOS[e.child]) continue;
    if (e.type === "escola" && !prefs.mostrarEscola) continue;
    let ok = false;
    if (e.date) ok = e.date === d;
    else if (Array.isArray(e.weekdays)) {
      const wds = e.weekdays.map(x => Number(x) % 7);
      ok = wds.includes(wd) && (!e.from || e.from <= d) && (!e.until || e.until >= d) && !(e.skip || []).includes(d);
      if (ok && e.type !== "outros") {
        const p = pausas.find(b => b.from <= d && b.until >= d && (b.kids || []).includes(e.child));
        if (p) ok = false;
      }
    }
    if (!ok) continue;
    lista.push({
      id: e.id, filho: e.child, nome: FILHOS[e.child].nome, cor: FILHOS[e.child].cor,
      titulo: e.title || "Atividade", ini: e.start || "", fim: e.end || "", local: e.location || "", tipo: e.type || ""
    });
  }
  return lista.sort((a, b) => (a.ini || "99").localeCompare(b.ini || "99"));
}

/* ---------- pendentes ---------- */
function proximaOcorrencia(data, rep, desde) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data || "")) return null;
  let x = data, n = Number(rep) || 0, guarda = 0;
  while (n > 0 && x < desde && guarda++ < 400) {
    const [a, m, dd] = x.split("-").map(Number);
    const t = new Date(Date.UTC(a, m - 1 + n, 1));
    const ult = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
    t.setUTCDate(Math.min(dd, ult));
    x = t.toISOString().slice(0, 10);
  }
  return x;
}

function pendentesDoDia(ctx, d, eHoje, eventos, turno, turnoOntem, comigo) {
  const p = [];
  // conflitos: atividade dos miúdos durante o turno
  if (comigo) {
    const ocup = [];
    if (turno) { const a = minutos(turno.inicio), b = minutos(turno.fim); ocup.push(b > a ? [a, b] : [a, 1440]); }
    if (turnoOntem && minutos(turnoOntem.fim) < minutos(turnoOntem.inicio)) ocup.push([0, minutos(turnoOntem.fim)]);
    for (const e of eventos) {
      const a = minutos(e.ini); if (a == null) continue;
      const b = minutos(e.fim) ?? a + 60;
      if (ocup.some(([x, y]) => a < y && b > x)) p.push({ id: `conflito:${e.id}:${d}`, tipo: "conflito", cor: "#FFB547", texto: `${e.ini} ${e.nome}, ${e.titulo}. Estás no turno: quem leva?` });
    }
  }
  // tarefas
  for (const t of ctx.tarefas) {
    if (t.del || t.feito || !t.data) continue;
    if (t.data === d || (eHoje && t.data < d)) {
      const atrasada = t.data < d;
      p.push({ id: `tarefa:${t.id}`, tipo: "tarefa", cor: atrasada ? "#FF8A7A" : "#C6F432", texto: (t.hora ? t.hora + " " : "") + t.t + (atrasada ? " (atrasada)" : "") });
    }
  }
  // prazos a chegar
  for (const z of ctx.prazos) {
    if (z.del) continue;
    const prox = proximaOcorrencia(z.data, z.rep, d); if (!prox) continue;
    const falta = difDias(d, prox), aviso = Number(z.aviso) || 7;
    if (falta >= 0 && falta <= aviso) p.push({ id: `prazo:${z.id}:${prox}`, tipo: "prazo", cor: "#FFB547", texto: falta === 0 ? `${z.nome}: termina hoje` : `${z.nome}: faltam ${falta} dia${falta > 1 ? "s" : ""}` });
  }
  return p.filter(x => !ctx.resolvidos.has(x.id));
}

/* ---------- tudo junto ---------- */
export function montarResumo(ctx, agora = new Date(), nDias = 8) {
  const { data: hoje, hora } = hojeLisboa(agora);
  const prefs = { ...PREFS_BASE, ...ctx.prefs, miudos: { ...PREFS_BASE.miudos, ...(ctx.prefs?.miudos || {}) }, treino: { ...PREFS_BASE.treino, ...(ctx.prefs?.treino || {}) } };
  const horas = { ...HORAS_TURNO, ...(ctx.horas || {}) };
  const dias = [];
  for (let i = -1; i < nDias; i++) {
    const d = somaDias(hoje, i);
    const turno = turnoDoDia(ctx.escala, d, horas), turnoOntem = turnoDoDia(ctx.escala, somaDias(d, -1), horas);
    const comigo = miudosComigo(prefs, d);
    const todos = eventosFilhos(ctx.eventos, ctx.pausas, d, prefs);
    const eventos = comigo === false ? [] : todos;
    const pausa = ctx.pausas.find(b => b.from <= d && b.until >= d);
    dias.push({
      data: d, semana: DIAS_SEMANA[diaSemana(d)],
      turno, turnoOntem: turnoOntem && minutos(turnoOntem.fim) < minutos(turnoOntem.inicio) ? turnoOntem : null,
      folga: !turno && !!ctx.escala?.[d],
      miudos: { comigo, ate: comigo ? ateQuando(prefs, d) : "" },
      pausaEscolar: pausa ? pausa.title : null,
      arcos: arcosDoDia({ turno, turnoOntem, prefs }),
      eventos, eventosTodos: todos,
      pendentes: i < 0 ? [] : pendentesDoDia(ctx, d, i === 0, eventos, turno, turnoOntem, comigo)
    });
  }
  return {
    gerado: agora.getTime(), hoje, hora,
    prefs, horas,
    dias: dias.slice(1),
    tarefas: ctx.tarefas.filter(t => !t.del && !t.feito).sort((a, b) => (a.data + (a.hora || "")).localeCompare(b.data + (b.hora || ""))),
    prazos: ctx.prazos.filter(z => !z.del).map(z => ({ ...z, prox: proximaOcorrencia(z.data, z.rep, hoje) })).sort((a, b) => (a.prox || "9").localeCompare(b.prox || "9")),
    fontes: ctx.fontes || {}
  };
}
