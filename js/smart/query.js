// Una ricerca scritta a parole: "verifiche di matematica a gennaio", "voti sotto il 6". Le regole riconoscono cosa si
// cerca, la materia, i giorni e i voti; quello che resta (`words`) si cerca nei testi.
// Da `SmartQuery.kt` di BCW per Android.

import { periodContains } from '../models.js';
import { addDays, addMonths, capFirst, fmt, GradeFormat, schoolYear, startOfDay, startOfMonth, startOfWeek } from '../util.js';
import { shortSubject } from './names.js';
import { allowedTypos, editDistance, findAll, findFirst, SmartDates, stem, stopWords, words } from './text.js';

/** Le cose che si possono cercare, nell'ordine in cui si mostrano. */
export const SearchKind = {
  tests: { title: 'Verifiche', icon: 'test' },
  homework: { title: 'Compiti', icon: 'book' },
  events: { title: 'Eventi', icon: 'calendar' },
  grades: { title: 'Voti', icon: 'graduationCap' },
  lessons: { title: 'Lezioni', icon: 'bookText' },
  notices: { title: 'Bacheca', icon: 'megaphone' },
  files: { title: 'Materiale didattico', icon: 'folder' },
  notes: { title: 'Note', icon: 'messageAlert' },
  absences: { title: 'Assenze', icon: 'userX' },
};
export const searchKinds = Object.keys(SearchKind);

/** I voti che si cercano: "sotto il 6" = da 0 a 6 escluso. */
const range = (min, max, includesMin, includesMax) => ({ min, max, includesMin, includesMax });
export const inGradeRange = (r, value) => (r.min == null || (r.includesMin ? value >= r.min : value > r.min))
  && (r.max == null || (r.includesMax ? value <= r.max : value < r.max));

const letters = /\p{L}+/gu;
const NUMBER = '(\\d{1,2}(?:[.,]\\d{1,2})?|uno|due|tre|quattro|cinque|sei|sette|otto|nove|dieci)(½|\\+|-)?(?![\\p{L}\\d])';
const numberWords = ['uno', 'due', 'tre', 'quattro', 'cinque', 'sei', 'sette', 'otto', 'nove', 'dieci'];

const kindWords = Object.entries({
  tests: 'verific(?:a|he)(?: (?:scritt[ae]|oral[ei]))?|compit[oi] in classe|test|prov[ae] (?:scritt[ae]|oral[ei])|interrogazion[ei](?: programmat[ae])?',
  homework: 'compit[oi](?: (?:per|a) casa)?',
  events: 'event[oi]',
  grades: 'vot[oi]|valutazion[ei]|insufficienz[ae]|insufficient[ei]|sufficient[ei]',
  lessons: 'lezion[ei]|argoment[oi](?: (?:svolt[oi]|spiegat[oi]|fatt[oi]))?|spiegazion[ei]',
  notices: 'comunicazion[ei]|circolar[ei]|bacheca|avvis[oi]',
  files: 'material[ei](?: didattic[oi])?|file|dispens[ae]|slide|pdf',
  notes: 'not[ae](?: disciplinar[ei])?|annotazion[ei]|richiam[oi]',
  absences: 'assenz[ae]|assente|ritard[oi]|uscit[ae](?: anticipat[ae])?',
}).map(([kind, pattern]) => [kind, new RegExp(`\\b(?:${pattern})\\b`, 'g')]);

const u = (pattern) => new RegExp(pattern, 'u');
const oral = /\binterrogazion[ei]\b|\boral[ei]\b/;
const below = u(`\\b(?:(?:sotto|inferior[ei]|minor[ei]|piu bass[oi]|meno|al di sotto)(?: a| al| all'| di| del| dell'| il| l')? ?|(?:<) ?)${NUMBER}(?![\\d/])`);
const above = u(`(?:\\b(?:sopra|superior[ei]|maggior[ei]|piu alt[oi]|piu|oltre|al di sopra)(?: a| al| all'| di| del| dell'| il| l')? ?|(?:>) ?)${NUMBER}(?![\\d/])`);
const atLeast = u(`\\b(?:almeno|minimo|dal|dall'|da) ?(?:il |l'|un )?${NUMBER}(?: in su| in poi)?(?![\\d/])`);
const atMost = u(`\\b(?:al massimo|massimo|fino al|fino all'|fino a) ?(?:il |l'|un )?${NUMBER}(?: in giu)?(?![\\d/])`);
const between = u(`\\b(?:tra|fra|dal|da) (?:il |l'|un )?${NUMBER} (?:e|al|a|ed) (?:il |l'|un )?${NUMBER}(?![\\d/])`);
const exactly = u(`\\b(?:vot[oi]|preso|un|gli|i|l'|il) ?${NUMBER}(?![\\d/ª°]| ?(?:/|gennaio|febbraio|marzo|aprile|maggio|giugno|luglio|agosto|settembre|ottobre|novembre|dicembre))\\b`);
const alone = u(`(?<= )${NUMBER}(?= )`);
const failing = /\b(?:insufficienz[ae]|insufficient[ei])\b/;
const passing = /\bsufficient[ei]\b/;
const best = /\b(?:miglior[ei]?|(?:piu )?alt[oi])\b/;
const worst = /\b(?:peggior[ei]?|(?:piu )?bass[oi])\b/;

const MONTHS = '(gennaio|febbraio|marzo|aprile|maggio|giugno|luglio|agosto|settembre|ottobre|novembre|dicembre)';
const LEAD = "(?:(?:a|ad|di|d'|in|del|nel|nel mese di|del mese di|per|durante|da|dal|dall'|entro|fino a|fino al|dopo|prima di|dopo il|prima del|il) ?)";
const dateAfter = new RegExp(`^ (?:di )?(?:${MONTHS}|giorni|settiman|mes|ore)`);
const leadBefore = new RegExp(`${LEAD}+$`);
const monthRange = new RegExp(`\\b(?:tra|fra|da|dal) ${MONTHS} (?:e|ed|a|ad|al) ${MONTHS}(?: (\\d{4}))?\\b`);
const month = new RegExp(`\\b((?:a partire da|da|dopo|prima di|entro|fino ad?) )?(?:(?:a|ad|di|in|nel mese di|del mese di|per|durante) )?${MONTHS}(?: (\\d{4}))?\\b`);
const week = /\b(?:(?:di|in|per|nella|della|durante la|la) )?(?:(quest[ao]|prossim[ao]|scors[ao]) settimana|settimana (prossima|scorsa|passata))\b/;
const monthly = /\b(?:(?:di|in|per|nel|del|il) )?(?:(questo|prossimo|scorso) mese|mese (prossimo|scorso|passato))\b/;
const lastDays = /\b(?:(?:di|in|negli|nelle|nell'|degli|delle|dell'|gli|le|l') ?)?(ultim[ioae]|prossim[ioae]) ?(\d{1,3}|due|tre|quattro|cinque|sei|dieci)? (giorni|settimane|settimana|mesi|mese)\b/;
const coming = /\b(?:prossim[ioae]|futur[ioae]|in arrivo|in programma|da fare|che mancano|che ho ancora)\b/;
const gone = /\b(?:passat[ioae]|scors[ioae]|precedent[ei]|vecchi[eo]?|gia fatt[ioae]|ultim[ioae])\b/;
const term = /\b(?:(?:di|in|del|nel|nell'|dell'|per il|il) ?)?(?:(primo|secondo|terzo|ultimo|1|2|3|i|ii|iii)[°º^]? )?(trimestre|quadrimestre|pentamestre|periodo)\b/;
const span = /\b(?:dal|da|tra il|fra il|tra|fra)\b.{0,3}$/;

/** Parole della domanda, non di quello che si cerca. */
const filler = new Set((
  'mostra mostrami cerca cercami trova trovami dammi fammi vedere voglio vorrei quali quale quando quanto quanti quante dove cosa come perche ho hai abbiamo avuto preso presi fatto fatti fatta fatte sono '
  + 'stato stata stati state era erano ci tutto tutti tutte tutta mio mia miei mie nostro nostri registro classe prof professore professoressa docente insegnante della sulla riguardo circa '
  + "quest questo questa questi queste anno scolastico mi mia c'e ce qual parla parlato spiegato spiegata spiegati studiato studiata studiati programma programmate programmati svolto svolti svolta trattato giorno giorni verso piu meno "
  + 'ultimo ultimi ultima ultime prossimo prossimi prossima prossime'
).split(' '));

/** Le parole che le regole conoscono: non sono errori di battitura, e gli errori si correggono con loro. */
const vocabulary = new Set([...(
  'verifica verifiche interrogazione interrogazioni compito compiti evento eventi voto voti valutazione valutazioni insufficienza insufficienze insufficienti insufficiente sufficienti sufficiente lezione lezioni argomento argomenti '
  + 'spiegazione comunicazione comunicazioni circolare circolari bacheca avviso avvisi materiale materiali didattico dispensa dispense slide nota note disciplinare disciplinari annotazione annotazioni richiamo richiami '
  + 'assenza assenze ritardo ritardi uscita uscite anticipata anticipate scritto scritta scritte orale orali prova prove gennaio febbraio marzo aprile maggio giugno luglio agosto settembre ottobre novembre dicembre '
  + 'lunedi martedi mercoledi giovedi venerdi sabato domenica oggi domani dopodomani ieri settimana settimane mese mesi giorni questa questo prossima prossimo prossime prossimi scorsa scorso ultimi ultime ultimo ultima '
  + 'trimestre quadrimestre pentamestre primo secondo sotto sopra inferiori superiori maggiori minori almeno massimo migliori peggiori '
  + 'matematica fisica italiano latino greco inglese francese tedesco spagnolo storia geografia filosofia scienze chimica biologia informatica diritto economia religione musica arte disegno tecnologia motorie ginnastica '
  + 'programmate programmata casa arrivo'
).split(' '), ...stopWords, ...filler]);

/** Lo stesso giorno `n` mesi dopo, o l'ultimo del mese se non c'è (31 marzo → 28 febbraio). */
function sameDayOfMonth(day, n) {
  const last = addDays(addMonths(day, n + 1), -1);
  return new Date(last.getFullYear(), last.getMonth(), Math.min(day.getDate(), last.getDate()));
}

/** Minuscole senza accenti, una lettera per lettera: le posizioni restano quelle del testo. */
export function fold(text) {
  let out = '';
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if ('’‘`'.includes(c)) out += "'";
    else if (c < '\x80') out += c.toLowerCase();
    else out += (c.normalize('NFD')[0].toLowerCase()[0] ?? c);
  }
  return out;
}

/**
 * Corregge gli errori di battitura con le parole del registro (`known`: parola → quante volte): una parola che c'è già,
 * o che è l'inizio di un'altra (si sta ancora scrivendo), resta com'è.
 */
export function correctTypos(query, known) {
  const knownWords = [...known.keys()];
  return query.replace(/\p{L}{4,}/gu, (original) => {
    const word = fold(original);
    if (vocabulary.has(word) || known.has(word) || [...vocabulary].some((w) => w.startsWith(word)) || knownWords.some((w) => w.includes(word))) return original;
    // "Funziona" non è "funzioni" scritto male: è la stessa parola con un'altra desinenza, e si trova lo stesso.
    const root = stem(word);
    if (knownWords.some((w) => w.length >= 5 && stem(w) === root)) return original;
    const allowed = allowedTypos(word.length);
    let found = null;
    let bestScore = Infinity;
    const consider = (candidate, bonus) => {
      if (candidate.length < 4 || (candidate[0] !== word[0] && candidate.length < 6)) return;
      const d = editDistance(word, candidate, allowed);
      if (d <= allowed && d - bonus < bestScore) [found, bestScore] = [candidate, d - bonus];
    };
    for (const w of vocabulary) consider(w, 0.5);
    for (const [w, count] of known) consider(w, Math.min(count, 20) * 0.02);
    return found ?? original;
  });
}

const isWord = (w) => !filler.has(w) && !stopWords.has(w);
const blank = (text, ranges) => {
  let out = text;
  for (const r of [...ranges].sort((a, b) => b.start - a.start)) out = `${out.slice(0, r.start)} ${out.slice(r.end)}`;
  return out;
};
const squeezed = (text) => text.replace(/\s+/g, ' ').trim();

/**
 * `text`: il testo letto, con gli errori corretti e uno spazio prima e dopo; `onlyOral`: solo interrogazioni e voti
 * orali; `gradeOrder`: dal voto più alto (1) o dal più basso (-1); `terms`: i pezzi capiti, da mostrare e da togliere
 * (`{ label, icon, ranges }`); `phrase`: il testo da cercare tale e quale (con la ricerca a frasi spenta, o se nella
 * frase non c'è altro); `corrections`: parola corretta → quella scritta.
 */
export class SmartQuery {
  constructor(fields) {
    Object.assign(this, { text: '', kinds: [], subjects: [], from: null, to: null, grades: null, onlyOral: false, gradeOrder: 0, words: [], terms: [], phrase: null, corrections: new Map() }, fields);
  }

  /** La ricerca di prima della 4.2: il testo così com'è. */
  static plain(query) { return new SmartQuery({ text: ` ${query.trim()} `, phrase: query.trim() }); }

  get corrected() { return this.corrections.size > 0; }
  get hasFilters() { return this.kinds.length > 0 || this.subjects.length > 0 || !!this.from || !!this.to || !!this.grades; }

  /** Il testo da scrivere nel campo dopo aver tolto un pezzo. */
  without(t) { return squeezed(blank(this.text, t.ranges)); }

  /**
   * Ciò che resta della frase senza i pezzi capiti ("lezioni su come funziona il cuore"): si cerca per significato. Con le
   * parole dell'utente: un modello ne conosce molte più del registro, e una "corretta" potrebbe essere giusta.
   */
  get meaning() {
    if (!this.words.length) return '';
    return squeezed(blank(this.text, this.terms.flatMap((t) => t.ranges)).replace(letters, (w) => this.corrections.get(w) ?? w));
  }

  /** Le stesse parole senza filtri: quando nessuna cosa risponde a tutta la frase. */
  loose() { return new SmartQuery({ text: this.text, words: words(this.text).filter(isWord) }); }
}

export function parseQuery(query, subjects, periods, today, known = new Map()) {
  const clean = squeezed(query);
  const fixed = correctTypos(clean, known);
  // La correzione cambia parole intere, una per una.
  const written = clean.match(letters) ?? [];
  const corrections = new Map(fixed === clean ? [] : (fixed.match(letters) ?? []).map((w, i) => [w, written[i]]).filter(([a, b]) => a !== b));
  const text = ` ${fixed} `;
  // Le parti già lette diventano spazi, così nessuna regola le legge due volte.
  let rest = fold(text);
  const full = rest;
  const terms = [];
  const take = (m) => { rest = rest.slice(0, m.start) + ' '.repeat(m.end - m.start) + rest.slice(m.end); };
  const understood = (label, icon, m) => {
    terms.push({ label, icon, ranges: [{ start: m.start, end: m.end }] });
    take(m);
  };

  // Cosa si cerca.
  const kinds = new Set();
  let onlyOral = false;
  let grades = null;
  for (const [kind, regex] of kindWords) {
    for (const m of findAll(regex, rest)) {
      // "compiti in classe" è già una verifica; "nota" dentro "nota 7" non succede.
      kinds.add(kind);
      if (oral.test(m.value)) onlyOral = true;
      if (kind === 'grades') {
        if (failing.test(m.value)) grades = range(null, 6, false, false);
        else if (passing.test(m.value)) grades = range(6, null, true, false);
      }
      let label = SearchKind[kind].title;
      if (onlyOral && kind === 'tests') label = 'Interrogazioni';
      else if (kind === 'absences' && m.value.startsWith('ritard')) label = 'Ritardi';
      else if (kind === 'absences' && m.value.startsWith('uscit')) label = 'Uscite';
      else if (failing.test(m.value)) label = 'Insufficienze';
      if (terms.some((t) => t.label === label)) take(m);
      else understood(label, SearchKind[kind].icon, m);
    }
  }
  // "voti orali": l'aggettivo dopo.
  const adjective = kinds.has('grades') ? findFirst(oral, rest) : null;
  if (adjective) {
    onlyOral = true;
    understood('Orali', 'person', adjective);
  }

  // I voti: "sotto il 6". I numeri vicino a un mese sono giorni.
  if ((!kinds.size || kinds.has('grades')) && !grades) {
    const valueOf = (m, i) => {
      const token = m.groups[i];
      const base = /^\d/.test(token) ? Number(token.replace(',', '.')) : numberWords.indexOf(token) + 1;
      const v = base + ({ '½': 0.5, '+': 0.25, '-': -0.25 }[m.groups[i + 1]] ?? 0);
      return v >= 0 && v <= 10 ? v : null;
    };
    const use = (regex, label, make) => {
      const m = findFirst(regex, rest);
      if (!m || dateAfter.test(rest.slice(m.end))) return false;
      const a = valueOf(m, 1);
      const b = m.groups[3] == null ? a : valueOf(m, 3);
      if (a == null || b == null) return false;
      grades = make(a, b);
      kinds.add('grades');
      understood(label(GradeFormat.short(a), GradeFormat.short(b)), 'target', m);
      return true;
    };
    const single = (a) => (Number.isInteger(a) ? range(a - 0.25, a + 0.75, true, false) : range(a, a, true, true));
    const explicit = kinds.has('grades');
    // eslint-disable-next-line no-unused-expressions
    use(below, (a) => `Sotto il ${a}`, (a) => range(null, a, false, false))
      || use(above, (a) => `Sopra il ${a}`, (a) => range(a, null, false, false))
      || (explicit && (
        use(between, (a, b) => `Da ${a} a ${b}`, (a, b) => range(Math.min(a, b), Math.max(a, b), true, true))
        || use(atMost, (a) => `Fino a ${a}`, (a) => range(null, a, false, true))
        || use(atLeast, (a) => `Almeno ${a}`, (a) => range(a, null, true, false))
        || use(alone.test(rest) ? alone : exactly, (a) => `Voto ${a}`, single)));
  }
  let gradeOrder = 0;
  if (kinds.has('grades')) {
    const high = findFirst(best, rest);
    const low = high ? null : findFirst(worst, rest);
    if (high) {
      gradeOrder = 1;
      understood('Dal più alto', 'trendingUp', high);
    } else if (low) {
      gradeOrder = -1;
      understood('Dal più basso', 'trendingDown', low);
    }
  }

  // Quando.
  const past = ['grades', 'lessons', 'notes', 'absences', 'notices', 'files'];
  const dates = readDates(rest, today, periods, kinds.size > 0 && [...kinds].every((k) => past.includes(k)));
  if (dates) understood(dates.label, 'calendar', dates.at);

  // La materia.
  const mentions = subjects.mentions(rest);
  for (const m of mentions) understood(m.subjects.length === 1 ? shortSubject(m.subjects[0].name) : capFirst(text.slice(m.start, m.end).trim()), 'bookText', m);

  const left = words(rest).filter((w) => isWord(w) && (w.length > 1 || /\d/.test(w)));
  const result = new SmartQuery({
    text, kinds: [...kinds], subjects: [...new Set(mentions.flatMap((m) => m.subjects))], from: dates?.from ?? null, to: dates?.to ?? null, grades, onlyOral, gradeOrder,
    words: left, terms: terms.sort((a, b) => a.ranges[0].start - b.ranges[0].start), corrections,
  });
  // Solo parole vuote ("la", "come"): si cerca il testo com'è.
  if (!result.hasFilters && !left.length) result.phrase = clean;
  return result.hasFilters || full.trim() ? result : SmartQuery.plain(query);
}

/** `{ from, to, label, at }` (`at`: dov'era scritto), o `null`. */
function readDates(text, now, periods, looksBack) {
  const today = startOfDay(now);
  const year = schoolYear(today);
  // Un mese senza anno è quello dell'anno scolastico in corso.
  const first = (name, y) => {
    const m = SmartDates.months.indexOf(name);
    return new Date(y ? Number(y) : m >= 8 ? year.start.getFullYear() : year.start.getFullYear() + 1, m, 1);
  };
  const endOfMonth = (d) => addDays(addMonths(d, 1), -1);
  const dated = (from, to, label, at) => ({ from, to, label, at });
  const ordered = (a, b, label, at) => (a <= b ? dated(a, b, label, at) : dated(b, a, label, at));

  let m = findFirst(monthRange, text);
  if (m) return ordered(first(m.groups[1], m.groups[3]), endOfMonth(first(m.groups[2], m.groups[3])), `${capFirst(m.groups[1])} – ${m.groups[2]}`, m);
  m = findFirst(term, text);
  if (m) {
    const list = periods.filter((p) => p.start && p.end).sort((a, b) => a.start - b.start);
    const n = { primo: 0, 1: 0, i: 0, secondo: 1, 2: 1, ii: 1, terzo: 2, 3: 2, iii: 2, ultimo: list.length - 1 }[m.groups[1]];
    const period = n != null ? list[n] : list.find((p) => p.name.toLowerCase().includes(m.groups[2])) ?? list.find((p) => periodContains(p, today));
    if (period) return dated(startOfDay(period.start), startOfDay(period.end), period.name, m);
  }
  const shift = (w) => (w.startsWith('pross') ? 1 : w.startsWith('quest') ? 0 : -1);
  m = findFirst(week, text);
  if (m) {
    const n = shift(m.groups[1] ?? m.groups[2]);
    const start = addDays(startOfWeek(today), 7 * n);
    return dated(start, addDays(start, 6), ['Settimana scorsa', 'Questa settimana', 'Settimana prossima'][n + 1], m);
  }
  m = findFirst(monthly, text);
  if (m) {
    const start = addMonths(startOfMonth(today), shift(m.groups[1] ?? m.groups[2]));
    return dated(start, endOfMonth(start), capFirst(SmartDates.months[start.getMonth()]), m);
  }
  m = findFirst(lastDays, text);
  if (m) {
    const n = (Number(m.groups[2]) || { due: 2, tre: 3, quattro: 4, cinque: 5, sei: 6, dieci: 10 }[m.groups[2]] || 1) * (m.groups[1].startsWith('pross') ? 1 : -1);
    const other = m.groups[3].startsWith('giorn') ? addDays(today, n) : m.groups[3].startsWith('sett') ? addDays(today, 7 * n) : sameDayOfMonth(today, n);
    return ordered(today, other, capFirst(m.value.trim().replace(/^(?:di|in|negli|nelle|degli|delle|gli|le|nell'|dell'|l') ?/, '')), m);
  }

  // Giorni precisi: "il 12 gennaio", "dal 3 al 10 dicembre", "lunedì".
  const days = SmartDates.find(text, today).filter((d) => d.explicit || (d.preposition && /\b(?:dal|al|entro|del|il|giorno)\b/.test(d.preposition)));
  if (days.length) {
    const dayOf = (d) => {
      // "lunedì" da solo, cercando qualcosa di già successo, è quello passato.
      const at = text.slice(d.start, d.end);
      return !/\d/.test(at) && SmartDates.weekdays.some((w) => at.includes(w)) && looksBack && d.from > today ? addDays(d.from, -7) : d.from;
    };
    const [a, b] = days;
    const at = { start: findFirst(leadBefore, text.slice(0, a.start))?.start ?? a.start, end: a.end };
    const start = dayOf(a);
    const lead = a.preposition ?? '';
    const lower = text.slice(0, a.start).trimEnd();
    if (b && (lead.startsWith('da') || span.test(`${lower} `))) {
      // "dal 3 al 10 dicembre": il mese è scritto una volta sola.
      const end = dayOf(b);
      let from = start;
      if (!a.explicit) {
        const same = new Date(end.getFullYear(), end.getMonth(), start.getDate());
        if (same.getMonth() === end.getMonth()) from = same > end ? sameDayOfMonth(same, -1) : same;
      }
      const [x, y] = from <= end ? [from, end] : [end, from];
      return dated(x, y, `${fmt.shortDay(from)} – ${fmt.shortDay(end)}`, { start: at.start, end: b.end });
    }
    if (lead.startsWith('dal') || lead.startsWith('a partire') || /\bdopo(?: il)?$/.test(lower)) return dated(start, null, `Dal ${fmt.dayMonth(start)}`, at);
    if (lead.startsWith('entro') || lead.startsWith('fino') || /\b(?:prima del?|entro|fino al?)$/.test(lower)) return dated(null, start, `Fino al ${fmt.dayMonth(start)}`, at);
    return dated(start, start, fmt.relativeDayName(start), at);
  }
  m = findFirst(month, text);
  if (m) {
    const name = m.groups[2];
    const a = first(name, m.groups[3]);
    const lead = m.groups[1] ?? '';
    if (lead.startsWith('da') || lead.startsWith('a partire')) return dated(a, null, `Da ${name}`, m);
    if (lead.startsWith('dopo')) return dated(addMonths(a, 1), null, `Dopo ${name}`, m);
    if (lead.startsWith('prima')) return dated(null, addDays(a, -1), `Prima di ${name}`, m);
    if (lead.startsWith('entro') || lead.startsWith('fino')) return dated(null, endOfMonth(a), `Fino a ${name}`, m);
    return dated(a, endOfMonth(a), capFirst(name) + (m.groups[3] ? ` ${m.groups[3]}` : ''), m);
  }
  m = findFirst(coming, text);
  if (m) return dated(today, null, 'Da oggi in poi', m);
  // "gli ultimi voti" non è un filtro: sono già in ordine dal più recente.
  m = findFirst(gone, text);
  if (m && !m.value.startsWith('ultim')) return dated(null, addDays(today, -1), 'Già passati', m);
  return null;
}
