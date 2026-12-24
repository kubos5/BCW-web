// La materia effettiva di ogni ora, prima di ricavarne l'orario. Una supplenza o un'attività di tutti (educazione civica,
// orientamento, sorveglianza…) si registra nell'ora di un docente che di solito insegna altro: qui quell'ora torna alla
// materia del suo docente. Di chi è l'ora lo dice chi ci insegna di solito la propria materia; le attività di tutti si
// riconoscono dal nome e da come si usano: le registrano in tanti e nessuno ne fa la sua materia. Una di queste resta
// nell'orario solo se quel docente non insegna altro e l'ora non è di nessun altro.
// Da `EffectiveSubjects.kt` di BCW per Android.

import { lessonKey, roundHalfAway, Weekday } from '../timetable.js';
import { dayKey, daysBetween, groupBy } from '../util.js';
import { isCoverLesson, isSharedSubject, registerNameOf, SchoolSubjects } from './subjects.js';
import { words } from './text.js';

/** Le settimane recenti contano di più, come in `generateEntries`. */
const HALF_LIFE_WEEKS = 4;
/** Un'attività di tutti conta meno di una lezione vera per dire di chi è l'ora. */
const SHARED_WEIGHT = 0.5;
/** Sotto questa parte delle settimane una materia capitata a quell'ora è un caso, non la materia dell'ora. */
const CHANCE = 0.2;
/** Da quanti docenti in su una materia può essere un'attività di tutti, e quanta parte al massimo ne fanno i primi due. */
const MANY_TEACHERS = 4;
const FEW_HANDS = 0.6;

const sum = (list) => [...list].reduce((s, v) => s + v, 0);
const bump = (map, key, amount) => map.set(key, (map.get(key) ?? 0) + amount);
const entryMax = (map) => [...map].reduce((a, b) => (b[1] > a[1] ? b : a));
const getOrAdd = (map, key, make) => {
  if (!map.has(key)) map.set(key, make());
  return map.get(key);
};

const teacherOf = (l) => [...new Set(words(l.authorName))].sort().join(' ');
export const lessonHoursOf = (l) => (l.hour <= 0 ? [] : Array.from({ length: Math.max(1, roundHalfAway(l.duration)) }, (_, i) => l.hour + i));
const subjectOf = (l) => ({ id: l.subjectId, name: l.subjectName });

/** Quanto ha insegnato un docente a un'ora: ognuna delle sue materie (`own`) e le attività di tutti (`shared`). */
const owned = (o) => sum(o.own.values());

export function effectiveSubjects(lessons, subjects = [], today = new Date()) {
  const everyone = sharedSubjects(lessons, subjects);
  // In una supplenza la materia registrata può essere quella del supplente.
  const isDoubtful = (l) => everyone.has(lessonKey(l)) || isCoverLesson(l.type);
  const doubtful = lessons.filter(isDoubtful);
  if (!doubtful.length) return lessons;
  const sure = lessons.filter((l) => !isDoubtful(l));

  const examples = new Map(sure.map((l) => [lessonKey(l), l]));
  const slots = new Map();
  const taught = new Map();
  const names = new Map();
  const weight = (l) => 0.5 ** (Math.max(0, daysBetween(l.day, today)) / 7 / HALF_LIFE_WEEKS);
  const slotOf = (l, hour) => `${Weekday.of(l.day)}|${hour}`;
  const owner = (l, hour) => getOrAdd(getOrAdd(slots, slotOf(l, hour), () => new Map()), teacherOf(l), () => ({ own: new Map(), shared: 0 }));
  for (const l of sure) {
    const teacher = teacherOf(l);
    names.set(teacher, l.authorName);
    bump(getOrAdd(taught, teacher, () => new Map()), lessonKey(l), weight(l));
    for (const hour of lessonHoursOf(l)) bump(owner(l, hour).own, lessonKey(l), weight(l));
  }
  for (const l of doubtful) {
    if (!names.has(teacherOf(l))) names.set(teacherOf(l), l.authorName);
    for (const hour of lessonHoursOf(l)) owner(l, hour).shared += weight(l);
  }

  let register = null;
  /** La materia di un docente nelle altre ore, o secondo il registro. */
  const elsewhere = (teacher) => {
    if (!teacher) return null;
    if (taught.has(teacher)) return subjectOf(examples.get(entryMax(taught.get(teacher))[0]));
    register ??= new SchoolSubjects(subjects);
    const known = register.own(register.byTeacher(names.get(teacher))).find((s) => !isSharedSubject(registerNameOf(s)));
    return known ? { id: known.id, name: known.name } : null;
  };
  /** Di chi è un'ora e che materia è: prima chi ce l'ha davvero, poi la materia che il docente insegna altrove. */
  const decided = new Map();
  const decide = (slot) => getOrAdd(decided, slot, () => {
    const owners = [...slots.get(slot)];
    const total = sum(owners.map(([, o]) => owned(o) + o.shared));
    const score = ([, o]) => owned(o) + o.shared * SHARED_WEIGHT;
    const best = (list) => {
      if (!list.length) return null;
      const [teacher, o] = list.reduce((a, b) => (score(b) > score(a) ? b : a));
      return { author: names.get(teacher), subject: subjectOf(examples.get(entryMax(o.own)[0])) };
    };
    const real = best(owners.filter(([, o]) => o.own.size && owned(o) >= CHANCE * total));
    if (real) return real;
    for (const [teacher] of [...owners].sort((a, b) => score(b) - score(a))) {
      const subject = elsewhere(teacher);
      if (subject) return { author: names.get(teacher), subject };
    }
    return best(owners.filter(([, o]) => o.own.size));
  });

  const taken = new Set(sure.flatMap((l) => lessonHoursOf(l).map((h) => `${dayKey(l.day)}|${h}`)));
  return [...sure, ...doubtful.flatMap((l) => (
    // Insieme a una lezione vera (sostegno, codocenza) l'ora ha già la sua materia.
    lessonHoursOf(l).filter((h) => !taken.has(`${dayKey(l.day)}|${h}`)).map((hour) => {
      const piece = { ...l, hour, duration: 1 };
      const slot = slotOf(l, hour);
      // Se quell'ora si è sempre fatta in supplenza, la materia registrata è l'unica che si conosce.
      if (!everyone.has(lessonKey(l)) && ![...slots.get(slot).values()].some((o) => o.own.size)) return piece;
      const real = decide(slot);
      return real ? { ...piece, authorName: real.author, subjectId: real.subject.id, subjectName: real.subject.name } : piece;
    })))];
}

/** Le materie che non sono di nessuno, per nome o perché le registrano in tanti che di solito insegnano altro. */
export function sharedSubjects(lessons, subjects) {
  const registerNames = new Map(subjects.map((s) => [s.id, registerNameOf(s)]));
  const counts = new Map();
  for (const l of lessons) if (!isCoverLesson(l.type)) bump(getOrAdd(counts, teacherOf(l), () => new Map()), lessonKey(l), 1);
  const main = new Map([...counts].map(([teacher, own]) => [teacher, entryMax(own)[0]]));
  return new Set([...groupBy(lessons, lessonKey)].filter(([key, [first]]) => {
    if (isSharedSubject(registerNames.get(first.subjectId) ?? first.subjectName) || isSharedSubject(first.subjectName)) return true;
    const byTeacher = [...counts].filter(([, own]) => own.has(key)).map(([teacher, own]) => [teacher, own.get(key)]).sort((a, b) => b[1] - a[1]);
    const total = sum(byTeacher.map(([, n]) => n));
    return byTeacher.length >= MANY_TEACHERS && sum(byTeacher.slice(0, 2).map(([, n]) => n)) < FEW_HANDS * total
      && sum(byTeacher.filter(([t]) => main.get(t) === key).map(([, n]) => n)) * 2 < total;
  }).map(([key]) => key));
}
