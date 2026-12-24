// La previsione della media, calcolata da BCW con la statistica e mai da un modello: il voto atteso viene dai voti
// recenti (che contano di più) e dalla tendenza, frenata quando i voti sono pochi; l'ampiezza dell'intervallo da quanto
// i voti sono stati diversi tra loro. Circa 8 volte su 10 la media finisce lì dentro.
// Da `AverageForecast.kt` di BCW per Android: stessi numeri a parità di voti.

import { GradeBook } from '../gradebook.js';

/** Con meno voti la previsione non direbbe niente. */
export const FORECAST_MINIMUM = 3;
const HALF_LIFE = 6;
/** Prima di conoscere i voti di qualcuno, due prove della stessa materia differiscono di circa un voto. */
const PRIOR_SD = 1;
const PRIOR_WEIGHT = 3;
const Z = 1.28;
/** Una materia può cambiare passo (argomento nuovo, docente nuovo): l'incertezza cresce con i voti che mancano. */
const PACE_SD = 0.06;
/** Quanto conta di più un voto su un argomento vicino a quello della prossima prova. */
const SIMILAR = 2.5;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const asGrade = (v) => clamp(v, 1, 10);
const sum = (list) => list.reduce((s, v) => s + v, 0);

/** I voti recenti contano di più, e quelli su argomenti vicini ancora di più. */
const weightsOf = (n, similar) => Array.from({ length: n }, (_, i) => 0.5 ** ((n - 1 - i) / HALF_LIFE) * (similar.has(i) ? SIMILAR : 1));

const counted = (grades) => grades.filter((g) => g.countsTowardAverage).sort((a, b) => a.date - b.date || a.id - b.id);

const near = (valid, similar) => new Set(valid.flatMap((g, i) => (similar.has(g.id) ? [i] : [])));

/**
 * Su quali voti si basa la previsione di una materia, con gli stessi pesi: `{ grades: [{ grade, importance, isSimilar }],
 * nextGrade, spread }`, dal più recente. `importance` = quanto pesa rispetto a quello che pesa di più.
 */
export function forecastBasis(grades, similar = new Set()) {
  const valid = counted(grades);
  if (valid.length < FORECAST_MINIMUM) return null;
  let close = near(valid, similar);
  if (close.size === valid.length) close = new Set();
  const next = nextGrade(valid.map((g) => g.value), close);
  const weights = weightsOf(valid.length, close);
  const top = Math.max(...weights);
  return {
    grades: valid.map((grade, i) => ({ grade, importance: weights[i] / top, isSimilar: close.has(i) })).reverse(),
    nextGrade: asGrade(next.mean + next.trend * 0.5),
    spread: next.sd,
  };
}

/** Il prossimo voto: `mean`, `trend`, `sd` (quanto varia un voto) e `meanSd` (quanto è incerta la media stimata). */
function nextGrade(values, similar = new Set()) {
  const n = values.length;
  const weights = weightsOf(n, similar);
  const total = sum(weights);
  const mean = sum(values.map((v, i) => v * weights[i])) / total;
  const center = sum(weights.map((w, i) => i * w)) / total;
  const spread = sum(weights.map((w, i) => w * (i - center) ** 2));
  const raw = spread > 0 ? sum(weights.map((w, i) => w * (i - center) * (values[i] - mean))) / spread : 0;
  // Con pochi voti una "tendenza" è quasi sempre un caso: si crede solo a una parte, che cresce con i voti.
  const trend = clamp(raw * (n / (n + 12)), -0.25, 0.25);
  const residuals = sum(weights.map((w, i) => w * (values[i] - mean - trend * (i - center)) ** 2));
  const effective = total * total / sum(weights.map((w) => w * w));
  const variance = (residuals * effective / (effective - 1) + PRIOR_WEIGHT * PRIOR_SD ** 2) / (total + PRIOR_WEIGHT);
  return { mean: asGrade(mean + trend * (n - 1 - center) * 0.5), trend, sd: Math.sqrt(variance), meanSd: Math.sqrt(variance / effective) };
}

/** `direction`: 1 se la media sale, -1 se scende, 0 se resta lì. */
const makeForecast = (expected, half, current, newGrades, trend, similar) => ({
  low: asGrade(expected - half), high: asGrade(expected + half), expected, current,
  /** Quanti voti in più si sono contati. */
  newGrades,
  /** Di quanto cambia in media un voto rispetto a quello prima: positivo = i voti stanno salendo. */
  trend,
  /** I voti su argomenti vicini alla prossima prova, che contano di più. */
  similarGrades: similar,
  direction: Math.abs(expected - current) < 0.08 ? 0 : expected > current ? 1 : -1,
});

const weightOf = (g) => ((g.weight ?? 1) > 0 ? g.weight ?? 1 : 1);

/** La media di una materia dopo altri `count` voti. `similar` = i voti (id) su argomenti vicini alla prossima prova. */
export const forecastSubject = (grades, count, weighted, similar = new Set()) => withVariance(grades, count, weighted, similar)?.forecast ?? null;

function withVariance(grades, count, weighted, similar) {
  const valid = counted(grades);
  if (valid.length < FORECAST_MINIMUM || count < 1) return null;
  const current = GradeBook.average(valid, weighted);
  if (current == null) return null;
  const values = valid.map((g) => g.value);
  const next = nextGrade(values);
  const close = near(valid, similar);
  // Solo il primo voto che arriva è su quell'argomento: gli altri si stimano come sempre.
  const first = !close.size || close.size === valid.length ? next : nextGrade(values, close);
  const weights = sum(valid.map((g) => (weighted ? weightOf(g) : 1)));
  const extra = weighted ? weights / valid.length : 1;
  const future = Array.from({ length: count }, (_, i) => asGrade((i === 0 ? first : next).mean + next.trend * (i + 1) * 0.5));
  const share = extra * count / (weights + extra * count);
  const expected = current * (1 - share) + (sum(future) / count) * share;
  // Il caso di ogni voto si compensa con gli altri, l'errore sulla stima no.
  const variance = share ** 2 * (next.sd ** 2 / count + next.meanSd ** 2 + (PACE_SD * (1 + count)) ** 2);
  const half = Math.max(Z * Math.sqrt(variance), 0.05);
  return { forecast: makeForecast(expected, half, current, count, next.trend, first === next ? 0 : close.size), variance };
}

/**
 * La media generale, con il modo di calcolo scelto. `upcoming` (id della materia → voti) dice quanti voti aspettarsi;
 * le materie con pochi voti restano come sono.
 */
export function forecastOverall(book, period, upcoming, similar = new Set()) {
  const current = book.average(period);
  if (current == null) return null;
  let expected = 0;
  let variance = 0;
  let added = 0;
  let trend = 0;
  let similarUsed = 0;
  let total = 0;
  for (const s of book.subjects(period)) {
    if (s.average == null) continue;
    const count = upcoming.get(s.subjectId) ?? 0;
    const result = withVariance(s.grades, count, book.weighted, similar);
    const own = s.grades.filter((g) => g.countsTowardAverage).length;
    // Nella media di tutti i voti una materia pesa quanto i voti che ha.
    const weight = book.mode === 'subjectAverages' ? 1 : own + (result ? count : 0);
    expected += (result?.forecast.expected ?? s.average) * weight;
    variance += (result?.variance ?? 0) * weight * weight;
    total += weight;
    if (result) {
      added += count;
      similarUsed += result.forecast.similarGrades;
      trend += result.forecast.trend * count;
    }
  }
  if (!added || total <= 0) return null;
  return makeForecast(expected / total, Math.max(Z * Math.sqrt(variance) / total, 0.05), current, added, trend / added, similarUsed);
}

/** Quanti voti aspettarsi in una materia: le prove già in agenda, ma almeno uno. */
export const expectedGrades = (testsInAgenda) => clamp(testsInAgenda, 1, 5);
