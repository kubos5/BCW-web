// Le risposte di un modello condivise con l'account BCW (`smartReadings` nelle impostazioni sincronizzate): chi ha un
// modello le manda, chi non ce l'ha le usa. Formato uguale nelle tre versioni di BCW (AGENTS.md di BCW per Android,
// sezione 3.4); mai testi del registro, solo una lettera o gli id dei voti:
//   { events:  { "<id evento>": "<impronta>|<aaaa-mm-gg>|V" },                    V verifica, C compito, E altro
//     similar: { "<id evento>": "<impronta>|<aaaa-mm-gg>|<id voto> <id voto>" },   vuoto = nessun voto
//     notices: { "<pubId>":     "<impronta>|<aaaa-mm-gg>|P-E" } }                  una lettera per frase in dubbio
// L'impronta è quella del testo letto: se il docente lo cambia, la risposta non vale più. Il giorno dice quando si può
// buttare. Ciò che non si riconosce (altri tipi, voci fatte male) resta dov'è.

import { addDays, dayKey, parseDate } from '../../util.js';
import { fingerprint } from './fingerprint.js';

/** Quante risposte si tengono, per tipo. */
const LIMITS = { events: 300, similar: 100, notices: 100 };
const KEPT_DAYS = 30;

const eventLetters = { test: 'V', homework: 'C', event: 'E' };
const actionLetters = { pay: 'P', handIn: 'C', join: 'I', event: 'E' };
const inverse = (map) => Object.fromEntries(Object.entries(map).map(([k, v]) => [v, k]));
const kindOfLetter = inverse(eventLetters);
const actionOfLetter = inverse(actionLetters);

const isRecord = (v) => v != null && typeof v === 'object' && !Array.isArray(v);

/** Ciò che si accetta dal server: anche tipi di risposta che questa versione non conosce, ma non troppo lungo. */
export const isValidReadings = (v) => isRecord(v) && Object.values(v).every(isRecord) && JSON.stringify(v).length <= 64_000;

/** Una voce divisa nelle sue parti, o `null` se non è fatta così. */
function parse(entry) {
  const m = typeof entry === 'string' ? /^([0-9a-f]{1,16})\|(\d{4}-\d{2}-\d{2})\|([^|]*)$/.exec(entry) : null;
  return m && parseDate(m[2]) ? { mark: m[1], day: m[2], answer: m[3] } : null;
}

/** La risposta su un testo; `null` se non c'è o se il testo è cambiato. */
export function readingOf(readings, type, id, text) {
  const entry = parse(readings?.[type]?.[id]);
  return entry && entry.mark === fingerprint(text) ? entry.answer : null;
}

export const readEventKind = (readings, event) => kindOfLetter[readingOf(readings, 'events', event.id, event.notes.trim())] ?? null;

/** Gli id dei voti su argomenti vicini a quelli di una prova (`Set`), o `null` se nessun modello li ha cercati. */
export function readSimilar(readings, test) {
  const answer = readingOf(readings, 'similar', test.id, test.notes.trim());
  if (answer == null || !/^(?:-?\d+(?: -?\d+)*)?$/.test(answer)) return null;
  return new Set(answer ? answer.split(' ').map(Number) : []);
}

const quotesText = (doubts) => doubts.map((d) => d.quote).join('\n');

/** Che cosa chiede ogni frase in dubbio di una comunicazione (posizione → azione), o `null`. */
export function readNoticeActions(readings, noticeID, doubts) {
  const answer = readingOf(readings, 'notices', noticeID, quotesText(doubts));
  if (answer == null || answer.length !== doubts.length || !/^[PCIE-]*$/.test(answer)) return null;
  return new Map([...answer].flatMap((letter, i) => (actionOfLetter[letter] ? [[i, actionOfLetter[letter]]] : [])));
}

const entry = (text, day, answer) => `${fingerprint(text)}|${dayKey(day)}|${answer}`;

/** Una risposta da condividere: `{ type, id, text, day, answer }`. */
export const eventReading = (event, kind) => ({ type: 'events', id: event.id, text: event.notes.trim(), day: event.day, answer: eventLetters[kind] });
export const similarReading = (test, ids) => ({ type: 'similar', id: test.id, text: test.notes.trim(), day: test.day, answer: [...ids].join(' ') });
export const noticeReading = (noticeID, doubts, actions) => ({
  type: 'notices', id: noticeID, text: quotesText(doubts), day: doubts.map((d) => d.to ?? d.day).reduce((a, b) => (a > b ? a : b)),
  answer: doubts.map((_, i) => actionLetters[actions.get(i)] ?? '-').join(''),
});

/**
 * Le risposte condivise con in più quelle nuove; lo stesso oggetto se non cambia niente. Una risposta diversa già
 * condivisa sullo stesso testo resta, se quella di qui non è appena arrivata (`fresh`, gli id): due modelli si
 * correggerebbero a vicenda per sempre.
 */
export function withReadings(readings, added, fresh = new Set(), today = new Date()) {
  const next = { ...(isRecord(readings) ? readings : {}) };
  let changed = false;
  for (const a of added) {
    const shared = readingOf(next, a.type, a.id, a.text);
    if (a.answer == null || a.day < addDays(today, -KEPT_DAYS) || shared === a.answer || (shared != null && !fresh.has(a.id))) continue;
    next[a.type] = { ...(isRecord(next[a.type]) ? next[a.type] : {}), [a.id]: entry(a.text, a.day, a.answer) };
    changed = true;
  }
  return changed ? pruned(next, today) : readings;
}

/** Senza le risposte su giorni passati da un mese e, se sono troppe, senza le più vecchie. */
function pruned(readings, today) {
  const limit = dayKey(addDays(today, -KEPT_DAYS));
  const out = { ...readings };
  for (const [type, max] of Object.entries(LIMITS)) {
    if (!isRecord(out[type])) continue;
    const dayOf = (e) => parse(e)?.day ?? '9999';
    const kept = Object.entries(out[type]).filter(([, e]) => dayOf(e) >= limit).sort((a, b) => (dayOf(a[1]) < dayOf(b[1]) ? 1 : -1)).slice(0, max);
    out[type] = Object.fromEntries(kept);
  }
  return out;
}

/**
 * Unione risposta per risposta: rispetto all'ultima sincronizzazione (`before`) vince ciò che è cambiato qui, il resto è
 * del server; ciò che è stato tolto qui e non è cambiato là resta tolto.
 */
export function mergeReadings(before, local, remote) {
  const [b, l, r] = [before, local, remote].map((v) => (isRecord(v) ? v : {}));
  const merge = (was, mine, theirs) => (mine === was ? theirs : mine === undefined && theirs !== was ? theirs : mine);
  const out = {};
  for (const type of new Set([...Object.keys(l), ...Object.keys(r)])) {
    if (!isRecord(l[type] ?? {}) || !isRecord(r[type] ?? {})) {
      out[type] = r[type] ?? l[type];
      continue;
    }
    const [was, mine, theirs] = [b[type], l[type], r[type]].map((v) => (isRecord(v) ? v : {}));
    out[type] = {};
    for (const id of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
      const value = merge(was[id], mine[id], theirs[id]);
      if (value !== undefined) out[type][id] = value;
    }
  }
  return out;
}
