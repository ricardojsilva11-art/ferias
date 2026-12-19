// Regras de segurança do acesso ao Hoje (funções puras, testadas em scripts/test.mjs).

export const TENTATIVAS_POR_BLOQUEIO = 5;          // falhas seguidas antes de cada bloqueio
export const BLOQUEIO_BASE_MS = 15 * 60e3;         // 1.º bloqueio: 15 min
export const BLOQUEIO_MAX_MS = 24 * 3600e3;        // nunca mais de 24 h de cada vez
export const SESSAO_APP_MAX_INATIVA_MS = 90 * 864e5;     // sessão da app: cai ao fim de 90 dias sem uso
export const SESSAO_ATALHO_MAX_INATIVA_MS = 365 * 864e5; // chave do atalho MB WAY: 1 ano sem uso

/**
 * Estado das falhas: { n: falhas seguidas, nivel: bloqueios já aplicados, ate: fim do bloqueio (ms) }.
 * Aceita o formato antigo { n, ate }.
 */
export function normalizarFalhas(f) {
  return { n: Math.max(0, Number(f?.n) || 0), nivel: Math.max(0, Number(f?.nivel) || 0), ate: Math.max(0, Number(f?.ate) || 0) };
}

export function estaBloqueado(f, agora = Date.now()) {
  return normalizarFalhas(f).ate > agora;
}

/** Regista uma falha. A cada 5 falhas seguidas bloqueia, e cada bloqueio dura o dobro do anterior (15 min, 30 min, 1 h … até 24 h). */
export function registarFalha(f, agora = Date.now()) {
  const x = normalizarFalhas(f);
  const n = x.n + 1;
  if (n % TENTATIVAS_POR_BLOQUEIO !== 0) return { ...x, n, ate: 0 };
  const nivel = x.nivel + 1;
  const dur = Math.min(BLOQUEIO_MAX_MS, BLOQUEIO_BASE_MS * 2 ** (nivel - 1));
  return { n, nivel, ate: agora + dur };
}

export const FALHAS_ZERO = Object.freeze({ n: 0, nivel: 0, ate: 0 });

export function textoBloqueio(f, agora = Date.now()) {
  const min = Math.max(1, Math.ceil((normalizarFalhas(f).ate - agora) / 60e3));
  return min >= 120 ? `Demasiadas tentativas. Tenta daqui a ${Math.ceil(min / 60)} horas.` : `Demasiadas tentativas. Tenta daqui a ${min} minutos.`;
}

/** Código novo: pelo menos 8 caracteres, com letras e números, e sem ser uma repetição ou sequência óbvia. Devolve null se for aceite ou o motivo da recusa. */
export function problemaCodigoNovo(c) {
  const s = String(c || "");
  if (s.length < 8) return "O código tem de ter pelo menos 8 caracteres.";
  if (s.length > 128) return "O código é demasiado comprido (máximo 128).";
  if (!/\p{L}/u.test(s) || !/\p{N}/u.test(s)) return "O código tem de ter letras e números.";
  if (/^(.)\1+$/u.test(s)) return "O código não pode ser o mesmo carácter repetido.";
  const baixo = s.toLowerCase();
  if (["12345678", "abcd1234", "1234abcd", "password1", "qwerty123", "abc12345"].some(x => baixo.includes(x))) return "Esse código é demasiado fácil de adivinhar.";
  return null;
}

/** Um código já existente é considerado fraco se não cumprir as regras de um código novo. */
export const codigoFraco = c => problemaCodigoNovo(c) !== null;

export function sessaoExpirada(tipo, visto, agora = Date.now()) {
  const max = tipo === "atalho" ? SESSAO_ATALHO_MAX_INATIVA_MS : SESSAO_APP_MAX_INATIVA_MS;
  return agora - Number(visto || 0) > max;
}
