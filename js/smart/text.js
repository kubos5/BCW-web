// Funzioni intelligenti (4.2): testo, date e ore scritte dai docenti. Regole a mano, senza modelli né rete.
//
// I moduli di questa cartella sono gli stessi di BCW per Android (`data/smart`, da cui vengono) e dell'app iOS:
// le tre versioni devono leggere un testo allo stesso modo, quindi una regola si cambia in tutte e tre, con la
// sua prova (`test/smart`). I giorni sono `Date` a mezzanotte; gli intervalli nel testo `{ start, end }`, con
// `end` escluso.

import { addDays, normalized, startOfDay } from '../util.js';

// MARK: - Espressioni regolari

/** Tutte le corrispondenze di `regex` (con `g`): `{ start, end, value, groups }`. */
export function findAll(regex, text) {
  const out = [];
  for (const m of text.matchAll(regex)) out.push({ start: m.index, end: m.index + m[0].length, value: m[0], groups: m });
  return out;
}

/** La prima corrispondenza (senza `g`), o `null`. */
export function findFirst(regex, text) {
  const m = regex.exec(text);
  return m ? { start: m.index, end: m.index + m[0].length, value: m[0], groups: m } : null;
}

export const overlaps = (a, b) => a.start < b.end && b.start < a.end;

export const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// MARK: - Giorni

/** Giorni dall'inizio del 1970: per confronti e distanze che non dipendono dall'ora legale. */
export const epochDay = (d) => Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000);
export const sameDay = (a, b) => a != null && b != null && epochDay(a) === epochDay(b);
/** 1 = lunedì … 7 = domenica. */
export const isoWeekday = (d) => ((d.getDay() + 6) % 7) + 1;

/** Il giorno `y-m-d` (mese da 1), o `null` se non esiste (31 aprile). */
function makeDay(year, month, day) {
  const d = new Date(year, month - 1, day);
  return month >= 1 && month <= 12 && d.getMonth() === month - 1 && d.getDate() === day ? d : null;
}

// MARK: - Testo

/**
 * Testo pronto per le regole: minuscole, senza accenti e con un solo spazio tra le parole. Ha uno spazio
 * all'inizio e uno alla fine, così le regole trovano sempre il confine di una parola.
 */
export const ruleText = (text) => ` ${normalized(text).replace(/[’‘`]/g, "'").replace(/\s+/g, ' ')} `;

/** Le abbreviazioni con il punto dopo cui la frase continua ("pag. 12", "verif. di storia"). */
const abbreviations = /\b(?:pag|pagg|pg|pgg|p|pp|es|ess|ex|exx|eser|eserc|n|nn|num|cap|capp|par|parr|verif|ver|interr|prof|prof\.ssa|ssa|sig|dott|ecc|ed|sc|st|lab|mat|ita|ing|fil|fis|art|max|min|ca|a|c|s|rec|circ|prot|ss|v|lgs|d)$/;
const numberAtEnd = /(?:^|\s)\d{1,2}$/;

/** Le frasi di un testo com'è scritto: divise dagli a capo, dai punti e dai punti e virgola. */
export function sentences(text) {
  const out = [];
  for (const line of String(text ?? '').split(/[\n\r]/)) {
    const lower = line.toLowerCase();
    const t = lower.length === line.length ? lower : line;
    let start = 0;
    for (let i = 0; i < t.length; i += 1) {
      const c = t[i];
      // Un punto finisce la frase solo se dopo c'è uno spazio e prima non c'è un'abbreviazione o un numero ("2. ").
      const ends = c === ';' || c === '!' || c === '?'
        || (c === '.' && (i + 1 >= t.length || /\s/.test(t[i + 1])) && !abbreviations.test(t.slice(start, i)) && !numberAtEnd.test(t.slice(start, i)));
      if (ends) {
        out.push(line.slice(start, i));
        start = i + 1;
      }
    }
    out.push(line.slice(start));
  }
  return out.map((s) => s.trim()).filter(Boolean);
}

/** Le frasi di un testo, già pronte per le regole. */
export const clauses = (text) => sentences(text).map(ruleText);

/** Le parole di un testo, senza accenti, maiuscole e punteggiatura. */
export const words = (text) => normalized(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** Parole che non dicono nulla dell'argomento, da saltare nei confronti. */
export const stopWords = new Set((
  'a ad ai al alla alle allo anche c che chi ci col come con cui d da dai dal dalla dalle dallo de degli dei del della delle dello '
  + 'di e ed fra gli ha hanno i il in io l la le lo ma mi ne nei nel nella nelle nello no non o per piu poi pro qui se si sia '
  + 'su sua sue sui sul sulla sulle sullo suo suoi tra tutta tutte tutti tutto un una uno vi the of and to for an'
).split(' '));

/** Le parole che contano per l'argomento: niente articoli, preposizioni, numeri da soli. */
export const topicWords = (text) => words(text).filter((w) => w.length > 2 && !stopWords.has(w) && !/^\d+$/.test(w));

/**
 * La radice di una parola italiana quanto basta per i confronti: toglie l'ultima vocale e le desinenze del
 * plurale, così "equazioni" ed "equazione" o "logaritmi" e "logaritmo" sono la stessa parola.
 */
export function stem(word) {
  if (word.length <= 4) return word;
  for (const ending of ['zioni', 'zione', 'sioni', 'sione']) if (word.endsWith(ending)) return word.slice(0, -ending.length) + ending.slice(0, 4);
  let w = word;
  while (w.length > 3 && 'aeiou'.includes(w[w.length - 1])) w = w.slice(0, -1);
  // "logiche"/"logica", "alberghi"/"albergo".
  if (w.length > 3 && w.endsWith('ch')) w = w.slice(0, -1);
  if (w.length > 3 && w.endsWith('gh')) w = w.slice(0, -1);
  return w;
}

/** Errori di battitura tra due parole (scambi compresi), fermandosi appena superano `max`. */
export function editDistance(a, b, max) {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let beforePrevious = new Array(b.length + 1).fill(0);
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  let current = new Array(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i += 1) {
    current[0] = i;
    let best = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, beforePrevious[j - 2] + 1);
      current[j] = v;
      best = Math.min(best, v);
    }
    if (best > max) return max + 1;
    [beforePrevious, previous, current] = [previous, current, beforePrevious];
  }
  return previous[b.length];
}

/** Quanti errori di battitura si perdonano in una parola di questa lunghezza. */
export const allowedTypos = (length) => (length < 4 ? 0 : length < 8 ? 1 : 2);

export function almostEqual(a, b) {
  const allowed = allowedTypos(Math.min(a.length, b.length));
  return allowed === 0 ? a === b : editDistance(a, b, allowed) <= allowed;
}

/** "dal 8 gennaio" → "dall'8 gennaio", "al 11" → "all'11". */
export const elided = (s) => s.replace(/\b([Dd]al|[Aa]l|[Dd]el) (8|11)\b/g, "$1l'$2");

/** "storia, latino e matematica" (e "storia ed epica"): un elenco a parole. */
export function joined(list) {
  if (list.length < 2) return list[0] ?? '';
  const last = list[list.length - 1];
  return `${list.slice(0, -1).join(', ')}${/^e/i.test(last) ? ' ed ' : ' e '}${last}`;
}

export const lowerFirst = (s) => (s ? s.charAt(0).toLocaleLowerCase('it-IT') + s.slice(1) : s);

// MARK: - Date

const months = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
const shortMonths = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
const weekdays = ['lunedi', 'martedi', 'mercoledi', 'giovedi', 'venerdi', 'sabato', 'domenica'];
const shortWeekdays = ['lun', 'mar', 'mer', 'gio', 'ven', 'sab', 'dom'];

const WEEKDAY = "(lunedi|martedi|mercoledi|giovedi|venerdi|sabato|domenica|lun|mar|mer|gio|ven|sab|dom)\\.?'?";
const MONTH = '(gennaio|febbraio|marzo|aprile|maggio|giugno|luglio|agosto|settembre|ottobre|novembre|dicembre|gen|feb|mar|apr|mag|giu|lug|ago|sett|set|ott|nov|dic)\\b\\.?';
const PREPOSITION = "(entro e non oltre|entro|previst[aeio] (?:per )?|fissat[aeio] (?:per )?|a partire dal|dall'|dal|dalla|dall|da|del|dell'|della|di|all'|al|alla|a|fino al|per|il giorno|giorno|il|la|l'|nel)";

const numeric = /(?<![\d/.,-])(\d{1,2})([/.-])(\d{1,2})(?:\2(\d{4}|\d{2}))?(?![\d/]|[.,-]\d)/g;
const named = new RegExp(`(?<![\\d/.,-])(\\d{1,2}|primo)[°º^]? ?(?:di )?${MONTH}(?: ?'?(\\d{4}))?`, 'g');
const weekdayAndDay = new RegExp(`\\b${WEEKDAY},? (\\d{1,2})(?![\\d/:.,-]\\d|\\d|[ªa°^]? ?ora\\b)`, 'g');
const bareDay = /\b(il giorno|giorno|entro il|entro l'|entro|dal|al|del|il|per il|fino al|dall'|all'|dell'|l') ?(\d{1,2})(?![\d/:%€-]|[.,]\d|[ªa°^]\b| ?(?:ora|ore|euro|min|alunn|student|pagin|eserciz|domand|punt|ann[io]|giorni))/g;
const weekdayAlone = new RegExp(`\\b(?:(prossim[ao]|scors[ao]) )?${WEEKDAY}\\b(?: (prossim[ao]|scors[ao]))?`, 'g');
const relative = /\b(dopodomani|domani|oggi|ieri)\b/g;
const weekdayBefore = new RegExp(` ?\\b${WEEKDAY},?$`);
const prepositionBefore = new RegExp(`\\b${PREPOSITION}$`);
const elidedBefore = /(?:^|[\s(])(l'|all'|dell'|dall')$/;
const listBefore = /(?:es|ess|eserciz\w*|pag|pagg|pagin\w*|n|nn|num|cap|frazion\w*|vot\w*|e|,)\.? ?$/;
const exerciseBefore = /\b(?:es|ess|eserciz\w*|pag|pagg|pagin\w*|cap|frazion\w*|vot\w*)\b/;

/**
 * Le date scritte in un testo italiano: "12/01", "lunedì 12 gennaio", "il 12", "giovedì prossimo", "domani".
 * Senza mese o anno vale il giorno più vicino a quello di partenza. Il testo dev'essere passato da `ruleText`.
 */
export const SmartDates = {
  months,
  weekdays,

  /** 1 = gennaio. */
  month(name) {
    const n = name.replace(/\.+$/, '');
    const i = months.indexOf(n);
    if (i >= 0) return i + 1;
    const s = shortMonths.indexOf(n.slice(0, 3));
    return s >= 0 ? s + 1 : null;
  },

  /** 1 = lunedì. */
  weekday(name) {
    const n = name.replace(/[.']+$/, '');
    const i = weekdays.indexOf(n);
    if (i >= 0) return i + 1;
    const s = shortWeekdays.indexOf(n);
    return s >= 0 ? s + 1 : null;
  },

  /** Il giorno e il mese più vicini a `base`, tra l'anno prima e quello dopo. */
  nearest(day, month, base) {
    const y = base.getFullYear();
    return closest([makeDay(y - 1, month, day), makeDay(y, month, day), makeDay(y + 1, month, day)].filter(Boolean),
      (d) => Math.abs(epochDay(d) - epochDay(base)));
  },

  /**
   * `[{ start, end, from, to, preposition, explicit }]`: uno o più giorni e dove erano scritti. `preposition` è la
   * parola subito prima ("dal", "al", "entro"…); `explicit` se c'era anche il mese o una data relativa: non è solo "il 12".
   */
  find(text, base) {
    const found = [];
    const add = (m, day, explicit, prep = prepositionOf(text, m.start)) => {
      if (day && !found.some((d) => overlaps(d, m))) found.push({ start: m.start, end: m.end, from: day, to: day, preposition: prep, explicit });
    };
    for (const m of findAll(named, text)) {
      const d = m.groups[1] === 'primo' ? 1 : +m.groups[1];
      const month = SmartDates.month(m.groups[2]);
      if (!month) continue;
      add(m, m.groups[3] ? makeDay(+m.groups[3], month, d) : SmartDates.nearest(d, month, base), true);
    }
    for (const m of findAll(numeric, text)) {
      const d = +m.groups[1];
      const month = +m.groups[3];
      const y = m.groups[4] ? +m.groups[4] : null;
      // "8.30" e "2-3" sono orari o intervalli: con il punto o il trattino serve anche l'anno.
      if (m.groups[2] !== '/' && y == null) continue;
      // "es. 3/4" e "pag. 12/13" non sono date.
      const before = text.slice(0, m.start);
      if (y == null && listBefore.test(before) && exerciseBefore.test(before)) continue;
      add(m, y != null ? makeDay(y < 100 ? 2000 + y : y, month, d) : SmartDates.nearest(d, month, base), true);
    }
    for (const m of findAll(weekdayAndDay, text)) add(m, nearestDay(+m.groups[2], SmartDates.weekday(m.groups[1]), base), true);
    for (const m of findAll(bareDay, text)) {
      const d = +m.groups[2];
      if (d < 1 || d > 31) continue;
      add({ start: m.end - m.groups[2].length, end: m.end }, nearestDay(d, null, base), false, m.groups[1]);
    }
    for (const m of findAll(relative, text)) add(m, addDays(startOfDay(base), { oggi: 0, domani: 1, ieri: -1, dopodomani: 2 }[m.groups[1]]), true);
    for (const m of findAll(weekdayAlone, text)) {
      const name = m.groups[2];
      // "mar" e "sab" da soli sono troppo corti per essere sicuri; "sabato" e "domenica" bastano.
      if (name.length < 4) continue;
      const w = SmartDates.weekday(name);
      if (!w) continue;
      // "martedì 19 gennaio" è già la data che segue.
      if (found.some((d) => d.start >= m.end && d.start - m.end <= 2 && !text.slice(m.end, d.start).trim())) continue;
      const past = (m.groups[1] ?? '').startsWith('scors') || (m.groups[3] ?? '').startsWith('scors');
      let day = startOfDay(base);
      do day = addDays(day, past ? -1 : 1); while (isoWeekday(day) !== w);
      add(m, day, true);
    }
    return found.sort((a, b) => a.start - b.start);
  },
};

export const isSingleDay = (d) => sameDay(d.from, d.to);

function closest(list, distance) {
  let best = null;
  for (const d of list) if (!best || distance(d) < distance(best)) best = d;
  return best;
}

/** Il giorno del mese più vicino a `base` (meglio se dopo), se serve del giorno della settimana indicato. */
function nearestDay(day, weekday, base) {
  const options = [-2, -1, 0, 1, 2].map((m) => {
    const start = new Date(base.getFullYear(), base.getMonth() + m, 1);
    return makeDay(start.getFullYear(), start.getMonth() + 1, day);
  }).filter((d) => d && (weekday == null || isoWeekday(d) === weekday));
  // Nei testi della scuola si parla più spesso di giorni che devono venire.
  return closest(options, (d) => {
    const n = epochDay(d) - epochDay(base);
    return n < 0 ? -2 * n : n;
  });
}

/** La preposizione prima della data, anche con il giorno della settimana in mezzo: "entro lunedì 12 gennaio". */
function prepositionOf(text, start) {
  let before = text.slice(0, start).trimEnd();
  const w = findFirst(weekdayBefore, before);
  if (w) before = before.slice(0, w.start).trimEnd();
  return (prepositionBefore.exec(before)?.[1] ?? elidedBefore.exec(before)?.[1] ?? null)?.trim() ?? null;
}

// MARK: - Ore di lezione

const ordinals = ['prima', 'seconda', 'terza', 'quarta', 'quinta', 'sesta', 'settima', 'ottava'];
const roman = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii'];
const numbers = { due: 2, tre: 3, 2: 2, 3: 3, quattro: 4, 4: 4 };
const ORDINAL = '(?:prima|seconda|terza|quarta|quinta|sesta|settima|ottava|[1-8] ?[a°^ª]|viii|vii|vi|iv|v|iii|ii|i)';
const ordinal = new RegExp(ORDINAL, 'g');
const singleHour = new RegExp(`\\b(${ORDINAL})((?: ?(?:,|e|-|/) ?${ORDINAL})*) ?ora\\b`, 'g');
const firstHours = /\bprime (due|tre|quattro|2|3|4) ore\b/;
const lastHours = /\bultime (due|tre|quattro|2|3|4) ore\b/;
const lastHour = /\bultima ora\b/;
const clock = /\b(?:ore|h|alle|dalle|dalle ore|alle ore) ?(\d{1,2})(?:[:.,](\d{2}))?(?!\d|\/)/;

function hourNumber(token) {
  const t = token.trim();
  const i = ordinals.indexOf(t);
  if (i >= 0) return i + 1;
  if (/^\d/.test(t)) return +t[0];
  const r = roman.indexOf(t);
  return r >= 0 ? r + 1 : null;
}

/**
 * Le ore della giornata scritte in un testo ("alla terza ora", "2ª e 3ª ora", "ultime due ore"):
 * `{ fromStart, fromEnd, minute }`, con le ore contate dall'inizio (1 = prima), quante dalla fine e i minuti
 * dalla mezzanotte ("ore 10"); `null` se non ce ne sono. Le lezioni di quelle ore: `entriesAtHours`.
 */
export function smartHours(text) {
  const hours = new Set();
  for (const m of findAll(singleHour, text)) {
    for (const token of [m.groups[1], ...findAll(ordinal, m.groups[2]).map((x) => x.value)]) {
      const n = hourNumber(token);
      if (n) hours.add(n);
    }
  }
  const first = firstHours.exec(text);
  if (first) for (let i = 1; i <= (numbers[first[1]] ?? 1); i += 1) hours.add(i);
  const end = lastHours.exec(text);
  const fromEnd = end ? numbers[end[1]] ?? 0 : lastHour.test(text) ? 1 : 0;
  let minute = null;
  if (!hours.size && !fromEnd) {
    const c = clock.exec(text);
    if (c) {
      const h = +c[1];
      const min = c[2] ? +c[2] : 0;
      if (h >= 7 && h <= 18 && min < 60) minute = h * 60 + min;
    }
  }
  if (!hours.size && !fromEnd && minute == null) return null;
  return { fromStart: [...hours].sort((a, b) => a - b), fromEnd, minute };
}
