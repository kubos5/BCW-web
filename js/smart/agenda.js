// L'agenda del registro letta da BCW: verifiche segnate come eventi e viceversa, materie mancanti, prove spostate o
// annullate. Non cambia nulla sul registro e si rifà da capo a ogni aggiornamento, quindi se il docente corregge
// l'evento BCW lo segue. Le correzioni dell'utente vincono su tutto. Da `SmartAgenda.kt` di BCW per Android.
//
// Un evento letto in modo diverso dal registro ha `event.smart`:
//   { registerKind, registerDay, source: 'rules' | 'model' | 'user',
//     subjectInferred: la materia l'ha ricavata BCW, subjectOptions: le materie possibili se non si capisce quale,
//     hours: le ore scritte nel testo (`smartHours`),
//     change: null | { type: 'movedFrom', from } | { type: 'movedTo', to } | { type: 'postponed' } | { type: 'cancelled' }
//       | { type: 'notice', cancelled, to } (un avviso che parla dello spostamento di una prova),
//     question: null | { type: 'isTest' } | { type: 'isOnDay', day, lesson } (`lesson`: quel giorno c'è lezione di
//       quella materia, altrimenti il giorno è scritto nel testo) }
// Una correzione dell'utente è `{ kind, day, asIs, subjectId }` (`asIs`: com'è sul registro, senza interpretazioni).

import { copyEvent } from '../models.js';
import { entriesAtHours, isBreak, matchKey, subjectMatches } from '../timetable.js';
import { addDays, daysBetween, fmt, normalized, startOfWeek } from '../util.js';
import { readEvent, verdict } from './event-reader.js';
import { registerNameOf, schoolSubjects } from './subjects.js';
import { clauses, elided, sameDay, stem, topicWords, words } from './text.js';

export { entriesAtHours };

/** Tutto ciò che serve per leggere l'agenda. */
export const smartContext = (fields = {}) => ({
  today: new Date(),
  subjects: [],
  /** Gli eventi dell'orario di un giorno (senza bozza). */
  entries: () => [],
  isHoliday: () => false,
  corrections: new Map(),
  /** Il parere del modello sugli eventi su cui le regole non sono sicure: id → tipo. */
  guesses: new Map(),
  /** Le lezioni già lette, per capire di che materia parla un docente che ne ha più di una. */
  lessons: () => [],
  ...fields,
});

const makeInfo = (event, fields = {}) => ({
  registerKind: event.kind, registerDay: event.day, source: 'rules', subjectInferred: false, subjectOptions: [],
  hours: null, change: null, question: null, ...fields,
});
const infoOf = (event) => event.smart ?? makeInfo(event);
const only = (list) => (list.length === 1 ? list[0] : null);

export function readAgenda(events, context) {
  if (!events.length) return events;
  const subjects = schoolSubjects(context.subjects);
  const evidence = new SubjectEvidence(events, context);
  const readings = new Map();
  const list = events.map((event) => {
    if (context.corrections.get(event.id)?.asIs) return copyEvent(event, { smart: makeInfo(event, { source: 'user' }) });
    const reading = readEvent(event.notes, event.code, event.day);
    readings.set(event.id, reading);
    return readKind(event, reading, subjects, context, evidence);
  });
  applyChanges(list, readings, context);
  for (let i = 0; i < list.length; i += 1) list[i] = finish(list[i], readings.get(list[i].id), list, context);
  return list;
}

/**
 * Gli eventi su cui le regole non bastano, da far leggere al modello: `{ event, asksTest }`. `asksTest` = una prova
 * nominata senza essere sicuri che ci sia quel giorno; altrimenti un avviso di un docente che non dice cos'è ("Dante,
 * canti I-III"). Ciò che l'utente ha già corretto e le comunicazioni della scuola restano fuori.
 */
export function uncertainEvents(events, context) {
  const subjects = schoolSubjects(context.subjects);
  const evidence = new SubjectEvidence(events, context);
  return events.flatMap((event) => {
    const correction = context.corrections.get(event.id);
    if (correction?.asIs || correction?.kind) return [];
    const reading = readEvent(event.notes, event.code, event.day);
    const hasSubject = event.subjectName != null || teacherSubjects(event, subjects, evidence).length > 0;
    const v = verdict(reading, event.code, event.kind, hasSubject);
    if (v.question) return [{ event, asksTest: true }];
    if (v.kind === 'event' && reading.finding === 'none' && !reading.change && hasSubject && !reading.isAdministrative && topicWords(event.notes).length) return [{ event, asksTest: false }];
    return [];
  });
}

// MARK: - Tipo e materia

function teacherSubjects(event, subjects, evidence) {
  const listed = subjects.byTeacher(event.authorName);
  return listed.length ? listed : evidence.taughtBy(event.authorName);
}

function readKind(event, reading, subjects, context, evidence) {
  const correction = context.corrections.get(event.id);
  const options = event.subjectName == null && event.subjectId == null ? inferSubject(event, subjects, context, evidence) : [];
  const inferred = (correction?.subjectId != null && context.subjects.find((s) => s.id === correction.subjectId)) || only(options);
  const hasSubject = event.subjectName != null || !!inferred || options.length > 0;
  const v = verdict(reading, event.code, event.kind, hasSubject);
  let { kind } = v;
  let question = v.question ? { type: 'isTest' } : null;
  let source = 'rules';
  const guess = context.guesses.get(event.id);
  // Una verifica deve essere scritta: dove il testo non ne parla il modello può solo riconoscere un compito.
  if (guess && (v.question || (guess === 'homework' && kind === 'event' && reading.finding === 'none' && !reading.change))) {
    kind = guess;
    question = null;
    source = 'model';
  }
  if (correction?.kind) {
    kind = correction.kind;
    question = null;
    source = 'user';
  }
  // La materia serve solo a compiti e verifiche: un'assemblea resta con il nome del docente.
  const named = kind !== 'event' || !!reading.change;
  const subject = named ? inferred : null;
  const unclear = named && !inferred ? options : [];
  const hours = kind === 'test' ? reading.hours : null;
  if (kind === event.kind && !subject && !unclear.length && !hours && !question && source === 'rules') return event;
  return copyEvent(event, {
    kind,
    subjectId: event.subjectId ?? subject?.id ?? null,
    subjectName: event.subjectName ?? (subject ? registerNameOf(subject) : null),
    smart: makeInfo(event, { source, subjectInferred: !!subject, subjectOptions: unclear, hours, question }),
  });
}

/**
 * La materia di un evento che sul registro non ce l'ha: dal testo, dal docente, dalla lezione di quell'ora o dagli
 * argomenti che la classe ha già fatto. Più di una se non si capisce quale; vuoto se non si sa nulla.
 */
function inferSubject(event, subjects, context, evidence) {
  const mentions = clauses(event.notes).flatMap((c) => subjects.mentions(c));
  const all = teacherSubjects(event, subjects, evidence);
  const narrowed = (options) => {
    if (options.length < 2) return options;
    // Un docente con più materie: quella che ha in orario quel giorno (o a quell'ora).
    const lessons = context.entries(event.day).filter((e) => !isBreak(e));
    const there = options.filter((s) => lessons.some((e) => matches(e, s)));
    if (there.length === 1) return there;
    const minute = event.begin.getHours() * 60 + event.begin.getMinutes();
    if (!event.isFullDay && minute !== 0) {
      const then = there.filter((s) => lessons.some((e) => e.start <= minute && minute < e.end && matches(e, s)));
      if (then.length === 1) return then;
    }
    const left = there.length ? there : options;
    const closest = evidence.closest(event, left);
    return closest ? [closest] : left;
  };
  // "Verifica di storia": lo dice il testo, anche se la scrive un altro docente.
  for (const mention of mentions) {
    if (!mention.direct) continue;
    const own = mention.subjects.filter((s) => all.includes(s));
    const found = narrowed(own.length ? own : mention.subjects);
    if (found.length === 1) return found;
  }
  const named = [...new Set(mentions.flatMap((m) => m.subjects))];
  if (all.length) {
    const mine = only(named.filter((s) => all.includes(s)));
    return mine ? [mine] : narrowed(subjects.own(all));
  }
  if (named.length === 1) return named;
  // Senza le materie del registro, il docente può essere scritto nell'orario.
  const author = normalized(event.authorName);
  if (!author) return [];
  const lessons = context.entries(event.day).filter((e) => !isBreak(e) && normalized(e.teacher) === author);
  if (new Set(lessons.map(matchKey)).size !== 1) return [];
  const [entry] = lessons;
  const subject = context.subjects.find((s) => s.id === entry.subjectId) ?? subjects.named(entry.title);
  return subject ? [subject] : [];
}

const wordKey = (name) => [...new Set(words(name))].sort().join(' ');

/** Ciò che agenda e lezioni dicono già di docenti e materie. Si prepara solo se serve. */
class SubjectEvidence {
  constructor(events, context) {
    this.events = events;
    this.context = context;
    this.vocabulary = new Map();
  }

  get byId() { return (this._byId ??= new Map(this.context.subjects.map((s) => [s.id, s]))); }
  get lessons() { return (this._lessons ??= this.context.lessons().filter((l) => this.byId.has(l.subjectId))); }

  get teachers() {
    if (this._teachers) return this._teachers;
    const seen = new Map();
    const note = (author, id) => {
      const key = wordKey(author);
      if (!key || !this.byId.has(id)) return;
      if (!seen.has(key)) seen.set(key, new Map());
      seen.get(key).set(id, (seen.get(key).get(id) ?? 0) + 1);
    };
    for (const e of this.events) note(e.authorName, e.subjectId);
    // Chi sostituisce un collega firma con la materia del collega: una volta sola non basta.
    for (const l of this.lessons) if (!/supplenza/i.test(l.type)) note(l.authorName, l.subjectId);
    this._teachers = new Map([...seen].map(([key, counts]) => [key, [...counts].filter(([, n]) => n >= 2).map(([id]) => this.byId.get(id))]));
    return this._teachers;
  }

  /** Le materie con cui un docente ha già firmato, se il registro non lo elenca tra quelli delle materie. */
  taughtBy(author) { return this.teachers.get(wordKey(author)) ?? []; }

  stemsOf(subject) {
    if (!this.vocabulary.has(subject.id)) {
      const out = new Set();
      for (const e of this.events) if (e.subjectId === subject.id) for (const s of topicStems(e.notes)) out.add(s);
      for (const l of this.lessons) if (l.subjectId === subject.id) for (const s of topicStems(l.topic)) out.add(s);
      this.vocabulary.set(subject.id, out);
    }
    return this.vocabulary.get(subject.id);
  }

  /** La materia in cui si è già parlato di ciò che dice l'evento, se è una sola ("subordinate temporali": italiano, non latino). */
  closest(event, options) {
    const stems = [...topicStems(event.notes)];
    if (!stems.length) return null;
    const scores = options.map((s) => [s, stems.filter((x) => this.stemsOf(s).has(x)).length]).sort((a, b) => b[1] - a[1]);
    return scores[0][1] > 0 && scores[0][1] >= 2 * scores[1][1] ? scores[0][0] : null;
  }
}

/** Le radici delle parole che dicono di cosa si parla: "pagina", "esercizi" e "studiare" ci sono in tutte le materie. */
const topicStems = (text) => new Set(topicWords(text).map(stem).filter((s) => s.length >= 4 && !everyday.has(s)));

const everyday = new Set((
  'pagina pagine esercizio esercizi numero numeri capitolo paragrafo paragrafi scheda schede libro testo quaderno appunti fotocopia compito compiti casa classe studiare studio leggere lettura '
  + 'svolgere svolto fare fatto finire completare terminare ripassare ripasso rivedere imparare tradurre scrivere rispondere domande domanda preparare preparazione portare consegnare consegna verifica verifiche interrogazione '
  + 'interrogazioni prova prove test scritta scritto orale recupero simulazione correzione spiegazione introduzione lezione lezioni teoria esempio esempi unita modulo argomento argomenti programma prima seconda terza primo secondo '
  + 'terzo ultimo ultima nuovo nuova parte generale oggi domani settimana prossima prossimo lunedi martedi mercoledi giovedi venerdi sabato domenica gennaio febbraio marzo aprile maggio giugno settembre ottobre novembre dicembre '
  + 'attivita laboratorio esercitazione analisi conclusione continuazione inizio approfondimento gruppo gruppi alunni studenti assenti video materiale classroom solo tutti anche dopo durante quanto fino questo questa sono'
).split(' ').map(stem));

function matches(entry, subject) {
  if (entry.subjectId != null) return entry.subjectId === subject.id;
  const key = matchKey(entry);
  return [registerNameOf(subject), subject.name].some((name) => {
    const n = normalized(name);
    return n === key || (key.length >= 4 && n.includes(key));
  });
}

// MARK: - Spostamenti

function sameSubject(a, b) {
  if (a.subjectId != null && b.subjectId != null) return a.subjectId === b.subjectId;
  if (a.subjectName != null && b.subjectName != null) return normalized(a.subjectName) === normalized(b.subjectName);
  return !!a.authorName && normalized(a.authorName) === normalized(b.authorName);
}

/** Le stesse ore in un altro giorno. */
function onDay(event, day) {
  const days = daysBetween(event.day, day);
  return { begin: addDays(event.begin, days), end: addDays(event.end, days) };
}

const withInfo = (event, info, changes = {}) => copyEvent(event, { ...changes, smart: { ...infoOf(event), ...info } });

/**
 * Applica gli avvisi "la verifica del 12 è spostata al 19": sposta la prova a cui si riferiscono o, se quel giorno il
 * registro ha già quella nuova, segna la vecchia come spostata. Solo quando la prova è una sola: con due possibili non
 * tocca nulla.
 */
function applyChanges(list, readings, context) {
  for (let i = 0; i < list.length; i += 1) {
    const notice = list[i];
    const change = readings.get(notice.id)?.change;
    // L'utente ha già detto che cos'è questo evento.
    if (!change || context.corrections.get(notice.id)?.kind) continue;
    const target = change.to;
    const tests = list.flatMap((e, j) => (j !== i && e.kind === 'test' && !e.smart?.change && sameSubject(e, notice) && !context.corrections.get(e.id)?.day ? [j] : []));
    const onTarget = target ? tests.find((j) => sameDay(list[j].day, target)) ?? null : null;
    let old = change.from ? only(tests.filter((j) => sameDay(list[j].day, change.from)))
      // Senza il giorno di prima: la prova più vicina, se è una sola nelle tre settimane dopo l'avviso.
      : only(tests.filter((j) => {
        const days = daysBetween(notice.day, list[j].day);
        return j !== onTarget && !(target && sameDay(list[j].day, target)) && days >= 0 && days <= 21;
      }));
    if (old === onTarget) old = null;
    const isSelf = !!target && sameDay(target, notice.day);
    if (old != null && (onTarget != null || isSelf)) {
      // Il registro ha già la prova nuova: la vecchia non c'è più.
      list[old] = withInfo(list[old], { change: { type: 'movedTo', to: target }, question: null }, { kind: 'event' });
      list[i] = isSelf && onTarget == null ? asTest(notice, list[old].day) : noticed(notice, change);
      if (onTarget != null) list[onTarget] = withInfo(list[onTarget], { change: { type: 'movedFrom', from: list[old].day } });
    } else if (old != null && target) {
      const event = list[old];
      list[old] = withInfo(event, { change: { type: 'movedFrom', from: event.day }, question: null }, onDay(event, target));
      list[i] = noticed(notice, change);
    } else if (old != null) {
      list[old] = withInfo(list[old], { change: { type: change.cancelled ? 'cancelled' : 'postponed' }, question: null }, { kind: 'event' });
      list[i] = noticed(notice, change);
    // Nessuna prova a cui riferirsi: l'evento è la prova stessa, con il testo aggiornato dal docente.
    } else if (onTarget != null) list[i] = noticed(notice, change);
    else if (isSelf) list[i] = asTest(notice, change.from);
    else if (target && !tests.some((j) => sameDay(list[j].day, change.from ?? notice.day))) list[i] = asTest(copyEvent(notice, onDay(notice, target)), change.from ?? notice.day);
    else if (!target) list[i] = withInfo(notice, { change: { type: change.cancelled ? 'cancelled' : 'postponed' }, question: null });
    else list[i] = noticed(notice, change);
  }
}

const noticed = (event, change) => withInfo(event, { change: { type: 'notice', cancelled: change.cancelled, to: change.to }, question: null }, { kind: 'event' });

const asTest = (event, from) => withInfo(event, {
  change: from && !sameDay(from, event.day) ? { type: 'movedFrom', from } : null,
  question: null,
  registerDay: event.smart?.registerDay ?? event.day,
}, { kind: 'test' });

// MARK: - Giorno

/** Il giorno scelto dall'utente e le domande sul giorno (scritto nel testo, o senza lezione in orario). */
function finish(event, reading, all, context) {
  if (!reading) return event;
  const correction = context.corrections.get(event.id);
  const chosen = correction?.day;
  if (chosen) {
    const info = infoOf(event);
    return copyEvent(event, {
      ...(sameDay(chosen, event.day) ? {} : onDay(event, chosen)),
      smart: {
        ...info, source: 'user', question: info.question?.type === 'isTest' ? info.question : null,
        change: sameDay(chosen, info.registerDay) ? null : { type: 'movedFrom', from: info.registerDay },
      },
    });
  }
  if (event.kind !== 'test' || event.smart?.question || event.smart?.change || daysBetween(context.today, event.day) < 0) return event;
  const announced = reading.announcedDay;
  if (announced) {
    const twin = all.some((e) => e.id !== event.id && e.kind === 'test' && sameDay(e.day, announced) && sameSubject(e, event));
    // La prova di quel giorno c'è già: questo è solo un avviso.
    return twin && !correction?.kind ? noticed(event, { cancelled: false, to: announced })
      : withInfo(event, { question: { type: 'isOnDay', day: announced, lesson: false } });
  }
  const lesson = lessonDay(event, all, context);
  return lesson ? withInfo(event, { question: { type: 'isOnDay', day: lesson, lesson: true } }) : event;
}

/** Il giorno più vicino con una lezione della materia, se nel giorno della verifica non c'è. */
function lessonDay(test, all, context) {
  if (test.subjectId == null && test.subjectName == null) return null;
  const hasLesson = (day) => context.entries(day).some((e) => !isBreak(e) && subjectMatches(e, test));
  if (hasLesson(test.day)) return null;
  // Con l'orario ancora da finire la proposta sarebbe a caso.
  const monday = startOfWeek(test.day);
  const days = [0, 1, 2, 3, 4, 5, 6].filter((i) => context.entries(addDays(monday, i)).some((e) => !isBreak(e)));
  if (days.length < 3) return null;
  const fits = (day) => daysBetween(context.today, day) >= 0 && !context.isHoliday(day) && hasLesson(day)
    && !all.some((e) => e.id !== test.id && e.kind === 'test' && sameDay(e.day, day) && sameSubject(e, test));
  for (let distance = 1; distance <= 6; distance += 1) {
    for (const day of [addDays(test.day, distance), addDays(test.day, -distance)]) if (fits(day)) return day;
  }
  return null;
}

// MARK: - Didascalia

const withArticle = (s) => (/^(?:8|11) /.test(s) ? `l'${s}` : `il ${s}`);
const registerNames = { test: 'una verifica', homework: 'un compito', event: 'un evento' };
const sourceNames = { user: 'Corretto da te', model: 'Riconosciuto dal modello', rules: 'Riconosciuto da BCW' };

/** Che cosa ha cambiato BCW in un evento letto in modo diverso dal registro; `null` se non c'è niente da dire. */
export function smartCaption(event) {
  const info = event.smart;
  if (!info) return null;
  const c = info.change;
  if (c?.type === 'movedFrom') return info.source === 'user' ? `Spostata da te · sul registro è ${withArticle(fmt.dayMonth(c.from))}` : elided(`Spostata dal ${fmt.dayMonth(c.from)}`);
  if (c?.type === 'movedTo') return elided(`Spostata al ${fmt.dayMonth(c.to)}`);
  if (c?.type === 'postponed') return "Rinviata, il nuovo giorno non c'è ancora";
  if (c?.type === 'cancelled') return 'Annullata';
  if (c?.type === 'notice') return c.cancelled ? 'Avviso: verifica annullata' : c.to ? elided(`Avviso: verifica spostata al ${fmt.dayMonth(c.to)}`) : 'Avviso: verifica rinviata';
  if (event.kind === info.registerKind) return info.source === 'user' ? "Com'è sul registro" : null;
  return `${sourceNames[info.source]} · sul registro è ${registerNames[info.registerKind]}`;
}
