// "Cosa studiare" per una prova e il piano di studio. Niente modelli: contano le date, le parole del registro e i
// giorni liberi. Da `StudyGuide.kt` e `StudyPlanner.kt` di BCW per Android.

import { addDays, dayKey, daysBetween, groupBy, startOfDay, startOfWeek } from '../util.js';
import { subjectInSentence } from './names.js';
import { SchoolSubjects } from './subjects.js';
import { isActiveTest } from './summary.js';
import { isoWeekday, ruleText, sameDay, stem, topicWords, words } from './text.js';
import { commonStems, isSearchable, isStudyTopic, lessonTopic, testTopic } from './topic.js';

// MARK: - Cosa studiare

/** Che cosa cercare su un argomento, fuori dal registro. */
export const StudySearch = {
  video: { id: 'video', title: 'Video', icon: 'film' },
  exercises: { id: 'exercises', title: 'Esercizi', icon: 'edit' },
  notes: { id: 'notes', title: 'Appunti', icon: 'fileText' },
};

const MAX_MATERIALS = 12;
const MAX_SEARCHES = 4;

const maxDay = (...days) => days.filter(Boolean).reduce((a, b) => (a > b ? a : b), null);

const sameSubject = (event, id, name) => (event.subjectId != null && id != null ? event.subjectId === id
  : name != null && event.subjectName?.toLowerCase() === name.toLowerCase());

/** L'ultima prova della materia prima di questa: dall'agenda o, se lì non c'è, l'ultimo voto scritto. */
export function previousTest(test, agenda, grades) {
  const inAgenda = agenda.filter((e) => e.id !== test.id && isActiveTest(e) && e.day < test.day && sameSubject(e, test.subjectId, test.subjectName)).map((e) => e.day);
  const graded = grades.filter((g) => g.code === 'GRV0' && !g.canceled && g.subjectId === test.subjectId && g.date < addDays(test.day, -6)).map((g) => startOfDay(g.date));
  return maxDay(...inAgenda, ...graded);
}

/** Da quando servono le lezioni: il giorno dopo l'ultima prova, o al massimo tre mesi. */
export const studyStart = (test, previous, yearStart) => maxDay(previous ? addDays(previous, 1) : yearStart, yearStart, addDays(test.day, -92));

const personKey = (name) => words(name).sort().join(' ');

/**
 * Lezioni, compiti e materiale dall'ultima prova della stessa materia: `{ test, topic, previousTest, from, lessons,
 * homework, materials, grades, searches }`. In lezioni e materiale `isMentioned` = il testo della prova ne parla;
 * `grades`: i voti già presi su argomenti simili; `searches`: le parole da cercare, prese dal registro.
 */
export function studyGuide({ test, agenda, lessons, didactics, grades, subjects, yearStart, similar = new Set() }) {
  const previous = previousTest(test, agenda, grades);
  const from = studyStart(test, previous, yearStart);
  const topic = testTopic(test.notes);
  const mentioned = (text) => topic != null && commonStems(topic, text) > 0;

  // Più ore di seguito hanno spesso lo stesso argomento, scritto due volte.
  const seen = new Set();
  const own = lessons.filter((l) => l.day >= from && l.day < test.day && l.subjectId === test.subjectId && isStudyTopic(l.topic))
    .sort((a, b) => b.day - a.day || a.hour - b.hour)
    .filter((l) => {
      const key = words(l.topic).join(' ');
      return !seen.has(key) && seen.add(key);
    })
    .map((lesson) => ({ lesson, isMentioned: mentioned(lesson.topic) }));

  const homework = agenda.filter((e) => e.kind === 'homework' && e.day >= from && e.day <= test.day && sameSubject(e, test.subjectId, test.subjectName))
    .sort((a, b) => b.day - a.day);

  const teachers = new Set([...(subjects.find((s) => s.id === test.subjectId)?.teachers ?? []), test.authorName].filter((n) => n?.trim()).map(personKey));
  // Un docente con più materie mette tutto insieme: senza un argomento in comune contano le date,
  // e si lascia fuori ciò che nomina un'altra delle sue ("Fisica: termodinamica" per matematica).
  const names = new SchoolSubjects(subjects);
  const isOther = (text) => {
    const found = names.mentions(ruleText(text));
    return found.length > 0 && !found.some((m) => m.subjects.some((s) => s.id === test.subjectId));
  };
  const materials = didactics.filter((t) => teachers.has(personKey(t.name))).flatMap((teacher) => teacher.folders.flatMap((folder) => folder.contents.map((content) => {
    const name = content.name.replace(/_/g, ' ');
    const text = `${name} ${folder.name}`;
    return { teacher: teacher.name, folder: folder.name, content, text, isMentioned: mentioned(text) || own.some((l) => commonStems(l.lesson.topic, name) > 0) };
  }))).filter((m) => {
    if (m.isMentioned) return true;
    const shared = m.content.sharedAt && startOfDay(m.content.sharedAt);
    return !isOther(m.text) && !!shared && shared >= addDays(from, -7) && shared <= test.day;
  }).sort((a, b) => b.isMentioned - a.isMentioned || (b.content.sharedAt ?? 0) - (a.content.sharedAt ?? 0)).slice(0, MAX_MATERIALS);

  return { test, topic, previousTest: previous, from, lessons: own, homework, materials, grades: similarGrades(test, grades, similar).slice(0, 4), searches: searches(test, topic, own) };
}

/** I voti già presi su argomenti simili: con una parola in comune, o indicati dal modello (`suggested`, id). */
export function similarGrades(test, grades, suggested = new Set()) {
  const topic = testTopic(test.notes);
  if (!topic) return [];
  return grades.filter((g) => g.subjectId === test.subjectId && !g.canceled && g.value != null && startOfDay(g.date) < test.day
    && (suggested.has(g.id) || [g.notes, g.skillDescription].some((t) => t && commonStems(topic, t) > 0))).sort((a, b) => b.date - a.date);
}

function searches(test, topic, lessons) {
  const subject = test.subjectName != null ? subjectInSentence(test.subjectName) : '';
  const out = [];
  const stems = (text) => new Set(topicWords(text).map(stem));
  const add = (text) => {
    // Lo stesso argomento detto due volte ("Logaritmi" e "Proprietà dei logaritmi") basta una volta sola, se è identico.
    const mine = stems(text);
    if (!mine.size || out.some((o) => [...mine].every((s) => stems(o).has(s)))) return;
    const has = words(text);
    out.push(subject && !words(subject).every((w) => has.includes(w)) ? `${text} ${subject}` : text);
  };
  if (topic && isSearchable(topic)) add(topic);
  for (const l of [...lessons].sort((a, b) => b.isMentioned - a.isMentioned)) {
    if (out.length >= MAX_SEARCHES) break;
    const t = lessonTopic(l.lesson.topic);
    if (t) add(t);
  }
  return out;
}

/** Le materie in cui ci si esercita: nelle altre servono domande, non esercizi. */
const exerciseSubjects = /\b(?:matematic|fisic|chimic|algebr|geometri|statistic|informatic|latin|grec|ingles|frances|tedesc|spagnol|economi|ragioneri|elettr|meccanic|topografi|disegn)/;

/** L'indirizzo di una ricerca, mai quello di una pagina o di un video: BCW non può sapere se esiste. */
export function studySearchURL(search, kind) {
  if (kind === 'video') return `https://www.youtube.com/results?${new URLSearchParams({ search_query: `${search} spiegazione` })}`;
  const what = kind === 'notes' ? 'riassunto schema pdf' : exerciseSubjects.test(ruleText(search)) ? 'esercizi svolti' : 'domande e risposte verifica';
  return `https://www.google.com/search?${new URLSearchParams({ q: `${search} ${what}` })}`;
}

// MARK: - Piano di studio

export const StudyStep = { learn: 'Studia', practice: 'Esercitati', review: 'Ripassa' };

/** Quanto avanti si guarda e quanti giorni prima si comincia a studiare. */
export const STUDY_HORIZON = 28;
const WINDOW = 8;
const HEAVY_WEEK = 3;
const shortTest = /\b(?:interrog|oral[ei]|quiz|test (?:sui|di) (?:vocab|verb)|dettato)/i;

export const sessionsFor = (test) => (shortTest.test(test.notes) ? 2 : 3);

/**
 * Distribuisce lo studio nei giorni prima delle prove: per ognuna due o tre sessioni nella settimana prima, nei giorni
 * più liberi, con l'ultima (il ripasso) il più vicino possibile. Si rifà ogni volta da oggi in avanti: ciò che non si è
 * fatto si sposta da solo. `done`: id della verifica → giorni ("aaaa-mm-gg") segnati come fatti; `daysOff`: giorni della
 * settimana (1 = lunedì) senza studio, se si può; `homework(giorno)`: quanti compiti da consegnare quel giorno.
 * `{ sessions: [{ test, day, step, number, total, isDone }], heavy, tests }`.
 */
export function studyPlan(tests, { today: now = new Date(), done = new Map(), daysOff = new Set(), homework = () => 0, startsTomorrow = false } = {}) {
  const today = startOfDay(now);
  const coming = tests.filter((t) => isActiveTest(t) && t.day > today && t.day <= addDays(today, STUDY_HORIZON)).sort((a, b) => a.day - b.day || a.id - b.id);
  const sessions = [];
  const load = new Map();
  const bump = (key) => load.set(key, (load.get(key) ?? 0) + 1);
  const doneDays = (test) => done.get(test.id) ?? new Set();
  for (const test of coming) for (const key of doneDays(test)) bump(key);

  for (const test of coming) {
    const testKey = dayKey(test.day);
    const todayKey = dayKey(today);
    const finished = [...doneDays(test)].filter((k) => k < testKey && k <= todayKey).sort();
    const total = Math.max(sessionsFor(test), finished.length);
    const possible = [];
    for (let day = maxDay(startsTomorrow ? addDays(today, 1) : today, addDays(test.day, -WINDOW)); day < test.day; day = addDays(day, 1)) if (!finished.includes(dayKey(day))) possible.push(day);
    // I giorni liberi si usano solo se senza di loro non resta nessun giorno.
    const kept = possible.filter((d) => !daysOff.has(isoWeekday(d)));
    const free = kept.length ? kept : possible;
    const chosen = [];
    for (let i = Math.min(total - finished.length, free.length); i > 0; i -= 1) {
      let best = null;
      let bestCost = Infinity;
      for (const day of free) {
        const cost = chosen.includes(day) ? Infinity : sessionCost(day, test, load.get(dayKey(day)) ?? 0, chosen, homework);
        if (cost < bestCost) [best, bestCost] = [day, cost];
      }
      if (!best) break;
      chosen.push(best);
      bump(dayKey(best));
    }
    const days = [...finished, ...chosen.map(dayKey)].sort();
    days.forEach((key, i) => {
      const step = i === days.length - 1 && days.length > 1 ? 'review' : i === 0 ? 'learn' : 'practice';
      const [y, m, d] = key.split('-').map(Number);
      sessions.push({ test, day: new Date(y, m - 1, d), step, number: i + 1, total: days.length, isDone: finished.includes(key) });
    });
  }
  // Le sessioni fatte nei giorni passati restano nel conto, ma non nel piano.
  const shown = sessions.filter((s) => s.day >= today).sort((a, b) => a.day - b.day || a.isDone - b.isDone || a.test.day - b.test.day || a.test.id - b.test.id);
  return { sessions: shown, heavy: heavyPeriods(coming, today), tests: coming };
}

/** Più basso = giorno migliore. La prima sessione che si mette è il ripasso, subito prima della prova; le altre si allontanano tra loro. */
function sessionCost(day, test, load, chosen, homework) {
  const distance = daysBetween(day, test.day);
  let position = (distance - 1) * 1.6;
  if (chosen.length) {
    const gap = Math.min(...chosen.map((d) => Math.abs(daysBetween(day, d))));
    // Un giorno di pausa tra due sessioni aiuta a ricordare; troppo presto si dimentica.
    position = (gap < 2 ? 1.2 : 0) + Math.abs(distance - 1 - chosen.length * 2) * 0.35;
  }
  return position + load * load * 0.9 + load * 0.9 + Math.min(homework(addDays(day, 1)), 4) * 0.35;
}

/** Le settimane con tante prove, o i giorni che ne hanno più di una: `{ from, tests, isOneDay }`. */
export function heavyPeriods(tests, today) {
  const out = [];
  const byWeek = groupBy(tests.filter((t) => isActiveTest(t) && t.day >= today).sort((a, b) => a.day - b.day), (t) => dayKey(startOfWeek(t.day)));
  for (const list of byWeek.values()) {
    const isOneDay = list.every((t) => sameDay(t.day, list[0].day));
    if (list.length >= HEAVY_WEEK) out.push({ from: startOfWeek(list[0].day), tests: list, isOneDay });
    else {
      const day = [...groupBy(list, (t) => dayKey(t.day)).values()].find((l) => l.length >= 2);
      if (day) out.push({ from: day[0].day, tests: day, isOneDay: true });
    }
  }
  return out;
}
