// Il riassunto della giornata: due o tre frasi su verifiche, compiti, eventi e voti, e nient'altro (niente assenze,
// ritardi, numero di lezioni). Le compongono le regole; un modello può solo dire con parole sue un evento che le regole
// non conoscono, e solo con le parole che ci sono nell'evento (`checkedPhrase`).
// Da `DaySummary.kt` ed `EventPhrase.kt` di BCW per Android.

import { isBreak, matchTests, TimeOfDay } from '../timetable.js';
import { addDays, capFirst, daysBetween, fmt, normalized, startOfDay } from '../util.js';
import { shortSubject, subjectInSentence } from './names.js';
import { findFirst, joined, lowerFirst, sameDay, sentences, stem, topicWords, words } from './text.js';
import { isSearchable, writtenTopic } from './topic.js';

/** Una prova che si farà davvero: non annullata, non rinviata e non spostata a un altro giorno. */
export const isActiveTest = (e) => e.kind === 'test' && !['cancelled', 'postponed', 'movedTo'].includes(e.smart?.change?.type);

const MAX_SENTENCES = 3;

/**
 * Le frasi di `day`. `entries`: l'orario di quel giorno, solo per dire a che ora è una prova; `events`: l'agenda di quel
 * giorno; `nextTests`: le prove dei giorni dopo, in ordine; `phrases`: come un modello racconta gli eventi che le regole
 * non conoscono (id → testo già controllato).
 */
export function daySummary({ day, now = new Date(), entries = [], events = [], isDone = () => false, nextTests = [], grades = [], phrases = new Map() }) {
  const today = startOfDay(now);
  const out = [];
  const add = (sentence) => { if (sentence && out.length < MAX_SENTENCES) out.push(sentence); };
  const lessons = entries.filter((e) => !isBreak(e));
  const isPast = day < today;
  // Le verifiche di oggi, finita la scuola, sono già passate.
  const isOver = isPast || (sameDay(day, today) && lessons.length > 0 && now.getHours() * 60 + now.getMinutes() >= Math.max(...lessons.map((e) => e.end)));
  // Il giorno si dice una volta sola, nella prima frase.
  const dayLabel = () => (out.length ? null : dayName(day, today));
  const tests = events.filter(isActiveTest);
  if (day <= today) add(gradesSentence(grades, dayLabel()));
  add(testsSentence(entries, tests, dayLabel(), isOver));
  add(eventsSentence(events, phrases, dayLabel(), isOver));
  add(homeworkSentence(day, events, isDone, dayLabel(), today));
  if (!isPast) add(nextSentence(day, nextTests, today, tests));
  return out;
}

/** "Domani c'è la verifica" oppure, dopo la prima frase, "C'è anche la verifica". */
const opening = (day, verb, also = false) => (day ? `${day} ${verb}` : capFirst(verb) + (also ? ' anche' : ''));

function testsSentence(entries, tests, day, isOver) {
  if (!tests.length) return null;
  const times = new Map();
  if (!isOver) for (const [id, list] of matchTests(tests, entries).matched) for (const t of list) times.set(t.id, entries.find((e) => e.id === id).start);
  if (tests.length > 1) {
    return `${opening(day, isOver ? "c'erano" : 'ci sono')} ${tests.length} verifiche: ${joined(tests.map((t) => subjectInSentence(t.title) + at(times.get(t.id))))}.`;
  }
  const [t] = tests;
  const topic = writtenTopic(t.notes);
  const shown = topic && isSearchable(topic) && topic.length <= 60 ? `: ${topic}` : '';
  return `${opening(day, isOver ? "c'era" : "c'è")} ${testNoun(t)}${at(times.get(t.id))}${shown}.`;
}

function eventsSentence(events, phrases, day, isOver) {
  const told = [];
  for (const e of events) {
    if (e.kind !== 'event' || e.notice || e.smart?.change) continue;
    const phrase = eventPhrase(e.notes) ?? phrases.get(e.id);
    if (!phrase) continue;
    const text = phraseWithSubject(phrase, e.subjectName);
    const minute = e.begin.getHours() * 60 + e.begin.getMinutes();
    if (told.length < 2 && !told.some((x) => x.text === text)) told.push({ text, minute: e.isFullDay || isOver || !minute ? null : minute });
  }
  if (!told.length) return null;
  const isPlural = told.length > 1 || isPluralPhrase(told[0].text);
  const verb = isOver ? (isPlural ? "c'erano" : "c'era") : isPlural ? 'ci sono' : "c'è";
  return `${opening(day, verb, true)} ${joined(told.map((x) => x.text + (told.length === 1 ? at(x.minute) : '')))}.`;
}

function homeworkSentence(day, events, isDone, label, today) {
  const homework = events.filter((e) => e.kind === 'homework');
  const left = homework.filter((e) => !isDone(e));
  if (!homework.length) return null;
  const names = joined([...new Set(left.map((e) => subjectInSentence(e.title)))]);
  // I compiti dimenticati settimane fa non servono più a nessuno.
  if (day < today) {
    if (!left.length || day <= addDays(today, -8)) return null;
    return left.length === 1 ? `Il compito di ${names} non è segnato come fatto.` : `I compiti di ${names} non sono segnati come fatti.`;
  }
  const forDay = label ? ` per ${lowerFirst(label)}` : '';
  if (!left.length) return homework.length === 1 ? `Il compito${forDay} è già fatto.` : `I compiti${forDay} sono già tutti fatti.`;
  const what = left.length === 1 ? 'resta il compito' : `restano ${left.length} compiti`;
  return `${label ? `Per ${lowerFirst(label)} ${what}` : capFirst(what)} di ${names}.`;
}

function gradesSentence(all, day) {
  const grades = all.filter((g) => !g.canceled);
  if (!grades.length) return null;
  const told = (g) => `${g.displayValue} di ${subjectInSentence(g.subjectName)}`;
  if (grades.length === 1) return `${opening(day, 'è arrivato')} un voto: ${told(grades[0])}.`;
  return `${opening(day, 'sono arrivati')} ${grades.length} voti: ${joined(grades.slice(0, 4).map(told))}.`;
}

function nextSentence(day, nextTests, today, tests) {
  const next = nextTests.filter((t) => isActiveTest(t) && t.day > day);
  if (!next.length) return null;
  if (!tests.length) {
    const same = next.filter((t) => sameDay(t.day, next[0].day));
    const when = dayInSentence(next[0].day, today);
    return same.length === 1 ? `La prossima verifica è ${when}: ${subjectInSentence(next[0].title)}.`
      : `Le prossime verifiche sono ${when}: ${joined(same.map((t) => subjectInSentence(t.title)))}.`;
  }
  const soon = next.filter((t) => t.day <= addDays(day, 7));
  if (!soon.length) return null;
  return soon.length === 1 ? `${capFirst(dayInSentence(soon[0].day, today))} c'è ${testNoun(soon[0])}.` : `Nei sette giorni dopo ci sono altre ${soon.length} verifiche.`;
}

// MARK: - Pezzi di frase

function testNoun(t) {
  const isOral = /\b(?:interrog|oral)/i.test(t.notes) && !/\b(?:verific|scritt)/i.test(t.notes);
  return (isOral ? "l'interrogazione" : 'la verifica') + (t.subjectName != null ? ` di ${subjectInSentence(t.subjectName)}` : '');
}

/** " alle 10:00"; mezzogiorno si dice in cifre come il resto. */
const at = (minute) => (minute == null ? '' : ` alle ${TimeOfDay.string(minute).replace(/^0/, '')}`);

function dayName(day, today) {
  const n = daysBetween(today, day);
  if (n >= -1 && n <= 1) return ['Ieri', 'Oggi', 'Domani'][n + 1];
  return n >= 2 && n <= 6 ? fmt.weekdayLong(day) : fmt.weekdayLongDay(day);
}

/** Il giorno dentro a una frase: "domani", "giovedì", "giovedì 14 gennaio". */
export function dayInSentence(day, today = new Date()) {
  const n = daysBetween(today, day);
  if (n === 0) return 'oggi';
  if (n === 1) return 'domani';
  return (n >= 2 && n <= 6 ? fmt.weekdayLong(day) : fmt.longDay(day)).toLocaleLowerCase('it-IT');
}

// MARK: - Eventi raccontati

const CORRECTION = 'la correzione della verifica';
/** "un'assemblea di istituto" dopo "c'è", "gli scrutini" dopo "ci sono". */
const isPluralPhrase = (text) => /^(?:i|gli|le|dei|degli|delle|due|tre) /i.test(text);
/** "La correzione della verifica" senza la materia non dice quale. */
const phraseWithSubject = (text, subject) => (text === CORRECTION && subject != null ? `${text} di ${subjectInSentence(shortSubject(subject))}` : text);

/** Gli eventi di una scuola: come cominciano (dopo `normalized`), come si dicono e se il resto del testo serve. */
const kinds = [
  ["assemblea (?:di |d'|dell'|d’)?istituto", "un'assemblea di istituto"], ['assemblea (?:di |della )?classe', "un'assemblea di classe"],
  ['assemblea sindacale', "un'assemblea sindacale"], ['assemblea', "un'assemblea", true],
  ['consiglio (?:di |della )?classe', 'il consiglio di classe'], ["consiglio (?:di |d')?istituto", 'il consiglio di istituto'],
  ['collegio (?:dei )?docenti', 'il collegio dei docenti'], ['scrutin[io]', 'gli scrutini', true],
  ['uscita (?:didattica|scolastica|sul territorio)', "un'uscita didattica", true], ['(?:uscita anticipata|si esce prima)', "un'uscita anticipata", true],
  ['(?:entrata|ingresso) posticipat[ao]', "un'entrata posticipata", true], ['uscita', "un'uscita", true],
  ["viaggio (?:di |d')istruzione", 'il viaggio di istruzione', true], ['viaggio', 'un viaggio', true], ['gita', 'la gita', true],
  ['visita guidata', 'una visita guidata', true], ['visita', 'una visita', true], ['sciopero', 'uno sciopero', true],
  ['incontro', 'un incontro', true], ['conferenza', 'una conferenza', true], ['seminario', 'un seminario', true], ['riunione', 'una riunione', true],
  ['colloqui[o]? orale', ''], ['colloqui', 'i colloqui', true], ['ricevimento', 'il ricevimento', true],
  ['spettacolo teatrale', 'uno spettacolo teatrale', true], ['spettacolo', 'uno spettacolo', true], ['(?:a )?teatro', 'uno spettacolo a teatro'],
  ['(?:al )?cinema', 'un film al cinema'], ['(?:proiezione|visione) (?:del |di un )?film', 'la visione di un film'], ['concerto', 'un concerto', true], ['mostra', 'una mostra', true],
  ['open day', "l'open day"], ['(?:attivita di |incontro di |giornata di )?orientamento', "l'orientamento", true], ['(?:attivita di |attivita )?pcto', "un'attività di PCTO"],
  ['corso (?:di |sulla |sul )?(?:sicurezza)', 'il corso sulla sicurezza'], ['corso', 'un corso', true], ['sportello', 'lo sportello', true], ['progetto', 'un progetto', true],
  ["(?:prova|prove|simulazione) (?:di |d')?evacuazione", 'una prova di evacuazione'], ['(?:prov[ae] )?invalsi|prov[ae] invalsi', 'le prove INVALSI'],
  ['olimpiadi', 'le olimpiadi', true], ['torneo', 'un torneo', true], ['gara', 'una gara', true], ['gare', 'le gare', true], ['festa', 'una festa', true],
  ['elezioni', 'le elezioni', true], ['fot[oa] di classe', 'la foto di classe'], ['premiazione', 'una premiazione', true], ['laboratorio', 'un laboratorio', true],
  ['(?:correzione|riconsegna|consegna|restituzione) (?:della |delle |dei |del |in classe )*(?:verific[ah]e?|compit[oi] in classe)(?: corrett[ei])?', CORRECTION],
  ['esame', 'un esame', true], ['lezione', 'una lezione', true], ['supplenza', ''], ['commemorazione', 'una commemorazione', true], ['giornata', 'la giornata', true],
].map(([pattern, text, hasTail = false]) => ({ regex: new RegExp(`^(?:- |• )?(?:${pattern})(?![\\p{L}\\p{N}])`, 'u'), text, hasTail }));
/** Il resto del testo entra nella frase solo se si lega da sé: "al museo egizio", "con la polizia postale". */
const phraseTail = /^ (?:a|ad|al|alla|allo|ai|agli|alle|con|coi|col|di|del|della|dello|dei|degli|delle|in|nel|nella|sul|sulla|sui|sugli|sulle|su|per|presso|da|dal|dalla) \S|^ (?:all'|dell'|d'|sull'|nell'|dall')\S/;
/** Orari e giorni stanno già nell'evento. */
const phraseTime = /(?:\s*[(,–-]?\s*)\b(?:(?:dalle|alle|dall'|all'|dal|dalla|alla|dell[ae]|nella|fino alle)? ?(?:ore|h\.?) ?\d.*|(?:dalle|alle|fino alle) \d.*|(?:alla|dalla|nella|durante la|in) (?:prim|second|terz|quart|quint|sest|ultim|\d)\S* or[ae].*|(?:di |del |il |per )?(?:oggi|domani|(?:luned|marted|mercoled|gioved|venerd)[iì]|sabato|domenica)(?![\p{L}\p{N}_]).*|(?:il|del|dal) \d{1,2}.*)$/iu;
const MAX_PHRASE = 60;

/** Come si dice un evento secondo le regole; `null` se il testo non è di quelli che si conoscono. */
export function eventPhrase(notes) {
  // I due punti e le parentesi aprono i dettagli.
  const sentence = sentences(notes)[0]?.replace(/^[\s\-•*]+|[\s\-•*]+$/g, '').replace(/\s+/g, ' ');
  if (!sentence) return null;
  // Tutto maiuscolo sarebbe un urlo in mezzo alla frase.
  const text = /\p{Ll}/u.test(sentence) ? sentence : sentence.toLowerCase();
  const plain = normalized(text).replace(/’/g, "'");
  for (const kind of kinds) {
    const m = findFirst(kind.regex, plain);
    if (!m) continue;
    if (!kind.text) return null;
    if (!kind.hasTail || plain.length !== text.length) return kind.text;
    const rest = text.slice(m.end).split(/[:(;–,!]/)[0].replace(phraseTime, '').trimEnd();
    const plainRest = ` ${normalized(rest).replace(/’/g, "'")}`;
    return phraseTail.test(plainRest) && kind.text.length + rest.length <= MAX_PHRASE ? kind.text + rest : kind.text;
  }
  return null;
}

/**
 * La frase di un modello, se dice solo cose che ci sono nell'evento: ogni parola che conta deve venire dal testo
 * e i numeri devono essere gli stessi. `null` altrimenti.
 */
export function checkedPhrase(answer, notes) {
  const text = lowerFirst(answer.trim().replace(/^["«». ]+|["«». ]+$/g, '').replace(/’/g, "'")
    // "Domani c'è un incontro": il modello a volte ripete l'inizio della frase.
    .replace(/^(?:domani )?(?:c'è|ci sono) /i, '').replace(phraseTime, ''));
  if (text.length < 6 || text.length > MAX_PHRASE + 10 || /[.:;!?\n]/.test(text)) return null;
  if (!/^(?:un|uno|una|il|lo|la|i|gli|le|dei|degli|delle|due|tre) \S|^(?:un'|l')\S/.test(normalized(text))) return null;
  const source = words(notes);
  const known = source.map(stem);
  const isKnown = (word) => {
    const root = stem(word);
    return known.some((k) => k === root || (root.length >= 4 && k.length >= 4 && (k.startsWith(root) || root.startsWith(k))));
  };
  // Si guarda la risposta intera: chi inventa un'ora può avere inventato anche il resto.
  if (words(answer).some((w) => /^\d+$/.test(w) && !source.includes(w))) return null;
  const meaningful = topicWords(text);
  return meaningful.length && meaningful.every(isKnown) ? text : null;
}
