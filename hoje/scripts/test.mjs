// Testes da lógica do Hoje com dados de exemplo (node scripts/test.mjs)
import assert from "node:assert/strict";
import { montarResumo, miudosComigo, dinheiro, somaDias, PREFS_BASE } from "../src/logica.js";

const agora = new Date("2026-12-10T08:15:00Z"); // quinta, 08:15 em Lisboa
const escala = { "2026-12-09": { s: "N" }, "2026-12-10": { s: "N" }, "2026-12-11": { s: "N" }, "2026-12-13": { s: "-" }, "2026-12-15": { s: "T" } };
const ctx = {
  escala, horas: { M: ["06:30", "15:00"], T: ["14:45", "23:15"], N: ["23:00", "07:00"] },
  tarefas: [{ id: "t1", t: "Medicina do trabalho", data: "2026-12-10", hora: "12:30", feito: false }, { id: "t2", t: "Antiga", data: "2026-12-01", feito: false }, { id: "t3", t: "Feita", data: "2026-12-10", feito: true }],
  prazos: [{ id: "p1", nome: "Seguro do carro", data: "2026-12-15", rep: 12, aviso: 7 }],
  eventos: [
    { id: "e1", child: "noah", title: "Futebol", start: "18:45", end: "20:15", type: "atividade", weekdays: [2, 4, 5], from: "2026-11-13", until: "2027-06-30", skip: [] },
    { id: "e2", child: "gabriel", title: "Taekwondo", start: "23:30", end: "23:50", type: "atividade", weekdays: [4], from: "2026-11-13", until: "2027-06-30", skip: [] },
    { id: "e3", child: "afonso", title: "Matemática A", start: "13:30", end: "15:00", type: "escola", weekdays: [4], from: "2026-11-13", until: "2027-06-30" }
  ],
  pausas: [{ id: "natal", from: "2026-12-16", until: "2027-01-03", kids: ["afonso", "noah", "gabriel"], title: "Férias de Natal" }],
  finCfg: { incomeOffset: 1 },
  rendimentos: [{ month: "2026-11", net_cents: 300000 }],
  fixas: [{ id: "f1", name: "Renda", amount_cents: 100000, periodicity: "mensal", payment_day: 11, active: 1 }, { id: "f2", name: "Anual", amount_cents: 0, periodicity: "anual", payment_day: 13, start_month: "2025-12", active: 1 }, { id: "f3", name: "Outro mês", amount_cents: 0, periodicity: "anual", payment_day: 11, start_month: "2026-01", active: 1 }],
  creditos: [{ id: "c1", name: "Crédito auto", status: "ativo", installment_cents: 15954, payment_day: 20, balance_cents: 500000, initial_capital_cents: 1000000 }],
  objetivos: [{ id: "g1", name: "Entrada da casa", target_cents: 2000000, initial_cents: 500000, monthly_cents: 20000, active: 1 }],
  movPoupanca: [{ goal_id: "g1", amount_cents: 100000 }],
  gastos: [{ date: "2026-12-03", amount_cents: 5000, payment_method: "mbway" }, { date: "2026-12-10", amount_cents: 1250, payment_method: "mbway" }],
  movimentos: [{ id: "b1", date: "2026-12-04", amount_cents: -5000, kind: "saida" }, { id: "b2", date: "2026-12-05", amount_cents: -2000, kind: "saida" }],
  prefs: { ...PREFS_BASE, miudos: { ...PREFS_BASE.miudos, modo: "alternadas", inicio: "2026-12-07", ciclo: 14, comigo: 7 } },
  resolvidos: new Set()
};

const r = montarResumo(ctx, agora);
assert.equal(r.hoje, "2026-12-10");
const d0 = r.dias[0];
assert.equal(d0.turno.codigo, "N");
assert.ok(d0.turnoOntem, "a noite de ontem acaba hoje às 07:00");
const turnos = d0.arcos.filter(a => a.tipo === "turno");
assert.deepEqual(turnos.map(a => [a.ini, a.fim]), [[0, 420], [1380, 1440]]);
const sono = d0.arcos.find(a => a.tipo === "sono");
assert.deepEqual([sono.ini, sono.fim], [450, 870], "dorme depois da noite");
const treino = d0.arcos.find(a => a.tipo === "treino");
assert.ok(treino && treino.ini >= 870, "treino à tarde depois de dormir: " + JSON.stringify(treino));
assert.equal(d0.miudos.comigo, true);
assert.equal(d0.miudos.ate, "até domingo");
assert.deepEqual(d0.eventos.map(e => e.titulo), ["Futebol", "Taekwondo"], "aulas escondidas por omissão");
const textos = d0.pendentes.map(p => p.texto);
assert.ok(textos.some(t => t.includes("Taekwondo") && t.includes("quem leva")), "conflito com o turno da noite");
assert.ok(!textos.some(t => t.includes("Futebol") && t.includes("quem leva")), "futebol não choca");
assert.ok(textos.some(t => t.includes("Medicina")), "tarefa de hoje");
assert.ok(textos.some(t => t.includes("Antiga") && t.includes("atrasada")), "tarefa atrasada");
assert.ok(!textos.some(t => t.includes("Feita")));
assert.ok(textos.some(t => t.includes("Seguro do carro: faltam 5 dias")));
assert.ok(textos.some(t => t.startsWith("Daqui a 3 dias sai: Anual")));
assert.ok(!textos.some(t => t.includes("Outro mês")));
assert.ok(textos.some(t => t.startsWith("Amanhã sai: Renda")));
assert.deepEqual(r.tarefas.map(t => t.id), ["t2", "t1"], "lista só as tarefas por fazer, por data");
assert.equal(r.prazos[0].prox, "2026-12-15");
// férias escolares escondem atividades
const d17 = r.dias.find(d => d.data === "2026-12-17");
assert.equal(d17.pausaEscolar, "Férias de Natal");
assert.equal(d17.eventosTodos.length, 0);
// alternadas
assert.equal(miudosComigo(ctx.prefs, "2026-12-14"), false);
assert.equal(miudosComigo(ctx.prefs, "2026-12-21"), true);
assert.equal(miudosComigo({ miudos: { modo: "nao" } }, "2026-12-14"), null);
assert.equal(miudosComigo({ miudos: { modo: "nao", excecoes: { "2026-12-14": true } } }, "2026-12-14"), true);
// dinheiro: 3000 − 1000 − 159,54 − 200 − gastos antes de hoje (50 + 20; os 50 do extrato são o mesmo gasto do atalho)
const din = dinheiro(ctx, "2026-12-10");
assert.equal(din.gastoMes, 5000 + 2000 + 1250);
const livre = 300000 - 100000 - 15954 - 20000 - 7000;
assert.equal(din.porDia, Math.floor(livre / 22));
assert.equal(din.podesHoje, Math.floor(livre / 22) - 1250);
// poupança e créditos
assert.equal(r.objetivos[0].atual, 600000);
assert.equal(r.creditos[0].pago, 0.5);
// a pendente resolvida desaparece
const id = d0.pendentes[0].id;
const r2 = montarResumo({ ...ctx, resolvidos: new Set([id]) }, agora);
assert.ok(!r2.dias[0].pendentes.some(p => p.id === id));
// turno da manhã: treino à tarde, sono antes
const ctxM = { ...ctx, escala: { "2026-12-10": { s: "M" } } };
const dm = montarResumo(ctxM, agora).dias[0];
assert.deepEqual(dm.arcos.map(a => a.tipo), ["sono", "turno", "treino"]);
assert.equal(dm.arcos.find(a => a.tipo === "treino").ini, 15 * 60, "treino às 15:00, logo a seguir ao turno");
// folga: treino de manhã
const df = montarResumo({ ...ctx, escala: {} }, agora).dias[0];
assert.equal(df.arcos.find(a => a.tipo === "treino").ini, 600);
assert.equal(somaDias("2026-12-31", 1), "2027-01-01");
// transferências entre contas e prestações (classificadas no Finance Control) não são gasto
{
  const ctxT = { ...ctx, movimentos: [...ctx.movimentos,
    { id: "b3", date: "2026-12-06", amount_cents: -59500, kind: "transferencia" },
    { id: "b4", date: "2026-12-06", amount_cents: -15954, kind: "credito" },
    { id: "b5", date: "2026-12-06", amount_cents: -10000, kind: "poupanca" }] };
  assert.equal(dinheiro(ctxT, "2026-12-10").gastoMes, din.gastoMes);
}
console.log("Todos os testes passaram.");

// ---------- segurança do acesso ----------
import { registarFalha, estaBloqueado, FALHAS_ZERO, problemaCodigoNovo, codigoFraco, sessaoExpirada, normalizarFalhas } from "../src/seguranca.js";
{
  const t0 = 1_000_000_000_000;
  let f = FALHAS_ZERO;
  for (let i = 0; i < 4; i++) f = registarFalha(f, t0);
  assert.equal(estaBloqueado(f, t0), false, "4 falhas ainda não bloqueiam");
  f = registarFalha(f, t0);
  assert.equal(estaBloqueado(f, t0), true, "5.ª falha bloqueia");
  assert.equal(f.ate - t0, 15 * 60e3, "1.º bloqueio 15 min");
  for (let i = 0; i < 5; i++) f = registarFalha(f, t0);
  assert.equal(f.ate - t0, 30 * 60e3, "2.º bloqueio 30 min");
  for (let k = 0; k < 10; k++) for (let i = 0; i < 5; i++) f = registarFalha(f, t0);
  assert.equal(f.ate - t0, 24 * 3600e3, "teto de 24 h");
  assert.deepEqual(normalizarFalhas({ n: 3, ate: 0 }), { n: 3, nivel: 0, ate: 0 }, "formato antigo");
  // um PIN de 4 dígitos passa a precisar de anos: no 1.º dia só há ~35 tentativas
  let g = FALHAS_ZERO, t = t0, tent = 0;
  while (t < t0 + 864e5) { if (estaBloqueado(g, t)) { t = g.ate; continue; } g = registarFalha(g, t); tent++; }
  assert.ok(tent <= 40, "tentativas no 1.º dia: " + tent);

  assert.ok(problemaCodigoNovo("1234"));
  assert.ok(problemaCodigoNovo("12345678"));
  assert.ok(problemaCodigoNovo("abcdefgh"), "só letras");
  assert.ok(problemaCodigoNovo("xx12345678yy"), "sequência óbvia");
  assert.equal(problemaCodigoNovo("Gabriel2015!"), null);
  assert.equal(codigoFraco("2468"), true);
  assert.equal(codigoFraco("noah7afonso3"), false);
  assert.equal(sessaoExpirada("app", t0 - 91 * 864e5, t0), true);
  assert.equal(sessaoExpirada("app", t0 - 10 * 864e5, t0), false);
  assert.equal(sessaoExpirada("atalho", t0 - 200 * 864e5, t0), false);
}
console.log("segurança: ok");
