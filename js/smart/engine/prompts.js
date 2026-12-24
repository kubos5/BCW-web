// Le domande per i modelli che scrivono (i testi sono in `SmartTask`) e come si leggono le risposte. Le risposte sono
// lettere, numeri o parole singole: ciò che non è nel formato chiesto si butta via, così un modello non può inventare
// voti o date che poi BCW mostra. Le due che diventano testo si controllano: come si dice un evento (`checkedPhrase`,
// solo parole che ci sono già) e i nomi delle materie, che valgono solo dopo che l'utente li ha visti. Da
// `SmartPrompts.kt` di BCW per Android.

import { capFirst, fmt, groupBy } from '../../util.js';
import { checkedPhrase } from '../summary.js';
import { stopWords, topicWords, words } from '../text.js';
import { SLOT, SmartDebug, SmartDetail } from './tuning.js';

const clean = (text) => String(text).replace(/\s+/g, ' ').trim().slice(0, SmartDebug.value('textLength'));
const numbered = (items) => items.map((t, i) => `${i + 1}. ${clean(t)}`).join('\n');
/** La domanda con i dati al loro posto. Si riempie in un passaggio solo: una graffa in un avviso resta una graffa. */
const ask = (task, data) => SmartDebug.prompt(task).replace(SLOT, (slot) => data[slot.slice(1, -1)] ?? slot);

/** Le righe "numero lettera" di una risposta, per posizione (da 0). Un numero ripetuto con due lettere diverse non vale. */
function readLetters(regex, answer, count) {
  const found = groupBy([...answer.matchAll(regex)].map((m) => [Number(m[1]) - 1, m[2].toUpperCase()]).filter(([i]) => i >= 0 && i < count), ([i]) => i);
  return new Map([...found].map(([i, list]) => [i, new Set(list.map(([, letter]) => letter))]).filter(([, letters]) => letters.size === 1).map(([i, letters]) => [i, [...letters][0]]));
}

/** Un avviso dell'agenda come lo legge il modello: di serie solo il testo, che basta (il resto si accende dal menu di debug). */
export function promptEvent(e, isRemote) {
  const shows = (detail) => SmartDebug.shows(detail) && !(SmartDetail[detail].local && isRemote);
  const about = [
    shows('eventSubject') && e.subjectName, shows('eventTeacher') && e.authorName, shows('eventTime') && `${fmt.weekdayLongDay(e.day)}, ${e.timeDescription}`,
  ].filter(Boolean);
  return about.length ? `${about.join(' · ')}: ${e.notes}` : e.notes;
}

export const classifyPrompt = (notes) => ask('events', { avvisi: numbered(notes) });

const answerLine = /^[^\p{L}\p{N}_]*(\d{1,2})[^\p{L}\p{N}_]+([VCE])(?![\p{L}\p{N}_])/gimu;
const kindOf = { V: 'test', C: 'homework', E: 'event' };

/** Il tipo di ogni avviso, per posizione. */
export const readClasses = (answer, count) => new Map([...readLetters(answerLine, answer, count)].map(([i, letter]) => [i, kindOf[letter]]));

export const noticeDatesPrompt = (title, sentences) => ask('notices', {
  titolo: SmartDebug.shows('noticeTitle') ? clean(title).replaceAll('"', "'") : '…', frasi: numbered(sentences),
});

const noticeLine = /^[^\p{L}\p{N}_]*(\d{1,2})[^\p{L}\p{N}_]+([PCIEN])(?![\p{L}\p{N}_])/gimu;
const actionOf = { P: 'pay', C: 'handIn', I: 'join', E: 'event' };

/** Che cosa chiede ogni frase, per posizione; "N" e le risposte doppie restano fuori. */
export const readNoticeDates = (answer, count) => new Map([...readLetters(noticeLine, answer, count)].filter(([, letter]) => letter !== 'N').map(([i, letter]) => [i, actionOf[letter]]));

export const relatedPrompt = (query) => ask('search', { ricerca: clean(query).replaceAll('"', "'") });

/** Le parole da cercare insieme a quelle dell'utente. */
export function readRelated(answer, query) {
  const asked = new Set(topicWords(query));
  const found = answer.split('\n').filter((l) => l.trim()).slice(0, 12).flatMap((l) => l.split(/[,;]/)).map((t) => words(t))
    // Una spiegazione ("Ecco le parole che…") non è una parola da cercare.
    .filter((list) => list.length <= 3 && list.some((w) => !stopWords.has(w))).map((list) => list.join(' '))
    .filter((t) => t.length >= 4 && t.length <= 40 && !asked.has(t));
  return [...new Set(found)].slice(0, 10);
}

/** Una risposta per riga: "1 testo", anche con il numero ripetuto ("1. 1. testo"). */
const textLine = /^[^\p{L}\p{N}_\n]*(\d{1,2})[^\S\n]*[.):–-]*[^\S\n]+(?:\1[^\S\n]*[.):–-]*[^\S\n]+)?(.+)$/gmu;
function readLines(answer, count) {
  const found = groupBy([...answer.matchAll(textLine)].map((m) => [Number(m[1]) - 1, m[2].trim()]).filter(([i]) => i >= 0 && i < count), ([i]) => i);
  return new Map([...found].filter(([, list]) => list.length === 1).map(([i, list]) => [i, list[0][1]]));
}

export const phrasesPrompt = (notes) => ask('phrases', { avvisi: numbered(notes) });

/** Le frasi, per posizione, solo se non dicono niente in più dell'avviso; '' se il modello non sa che dire. */
export const readPhrases = (answer, notes) => new Map([...readLines(answer, notes.length)].map(([i, text]) => [i, checkedPhrase(text, notes[i]) ?? '']));

export const subjectNamesPrompt = (names) => ask('subjects', { materie: numbered(names) });

/** I nomi, per posizione: più corti di quelli del registro, di poche parole e senza doppioni. */
export function readSubjectNames(answer, names) {
  // A volte il modello ripete il nome lungo: "Lingua inglese - Inglese".
  const found = [...readLines(answer, names.length)].map(([i, t]) => [i, capFirst(t.split(/ - | – |->|→| diventa |: /).pop().replace(/^[ "«».*]+|[ "«».*]+$/g, ''))])
    .filter(([i, t]) => t.length >= 2 && t.length <= 24 && t.length < names[i].length && words(t).length >= 1 && words(t).length <= 3 && /^[\p{L} '’.]+$/u.test(t));
  const times = groupBy(found, ([, t]) => t.toLowerCase());
  return new Map(found.filter(([, t]) => times.get(t.toLowerCase()).length === 1));
}

/**
 * Un giorno della settimana per volta: vedi `TimetableEvidence`. `subjects`: `{ letter, name, teacher, isShared }`, con il
 * numero (non il nome) del docente; `isShared`: si fa nelle ore di tutti. Le settimane vanno già contate: i modelli
 * piccoli contando le lettere di una riga sbagliano.
 */
export const timetablePrompt = (weekday, subjects, hours) => ask('timetable', {
  giorno: weekday,
  materie: subjects.map((s) => `${s.letter} = ${clean(s.name)}${s.teacher && SmartDebug.shows('timetableTeacher') ? ` (docente ${s.teacher})` : ''}${
    s.isShared && SmartDebug.shows('timetableShared') ? ": attività, non è la materia dell'ora" : ''}`).join('\n'),
  ore: hours.map(([hour, weeks]) => {
    const counts = [...groupBy(weeks, (l) => l)].map(([l, list]) => [l, list.length]).sort((a, b) => b[1] - a[1]);
    return `ora ${hour}: ${counts.map(([l, n]) => `${l === '-' ? 'nessuna lezione' : l} ${n} su ${weeks.length}`).join(', ')}; ultime 3 settimane: ${weeks.slice(-3).join(' ')}`;
  }).join('\n'),
});

const hourLine = /^\W*(?:ora )?(\d{1,2})[^\w-]*([A-Z](?:[ ,+/&]*[A-Z])?|-)\s*$/gim;

/** Le lettere per ora; vuoto = nessuna lezione. Un'ora con due risposte non vale. */
export function readTimetable(answer) {
  const found = groupBy([...answer.replaceAll('–', '-').matchAll(hourLine)].map((m) => [Number(m[1]), [...new Set(m[2].toUpperCase().match(/[A-Z]/g) ?? [])]]), ([hour]) => hour);
  return new Map([...found].filter(([, list]) => list.length === 1).map(([hour, list]) => [hour, list[0][1]]));
}

export const similarPrompt = (topic, subject, past) => ask('similar', {
  materia: SmartDebug.shows('similarSubject') ? subject : 'una materia', argomento: clean(topic), prove: numbered(past),
});

/** I numeri scelti, da 0. */
export function readNumbers(answer, count) {
  // Una risposta che non comincia con un numero è una spiegazione: meglio non fidarsi.
  const line = answer.split('\n').find((l) => l.trim())?.trim();
  if (!line || !/^\W*\d/.test(line)) return new Set();
  const numbers = new Set((line.match(/\d+/g) ?? []).map(Number).filter((n) => n >= 1 && n <= count).map((n) => n - 1));
  // "Tutte" non aiuta.
  return numbers.size === count && count > 2 ? new Set() : numbers;
}
