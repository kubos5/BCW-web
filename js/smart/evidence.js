// Le lezioni registrate (già passate da `effectiveSubjects`) messe in modo che un modello possa ricavarne l'orario: per
// ogni giorno della settimana e ora, la materia di ogni settimana. Il modello risponde con una lettera e può scegliere
// solo tra le materie che a quell'ora ci sono state davvero; dove non risponde, o dice il contrario di ciò che si vede
// quasi ogni settimana, decide l'algoritmo (`generateEntries`). Da `TimetableEvidence.kt` di BCW per Android.

import { lessonKey, Weekday } from '../timetable.js';
import { dayKey, daysBetween, groupBy } from '../util.js';
import { lessonHoursOf } from './effective.js';
import { readTimetable, timetablePrompt } from './engine/prompts.js';
import { isSharedSubject } from './subjects.js';

const MAX_WEEKS = 10;
/** Una materia che c'è quasi ogni settimana: un modello non può toglierla. */
const SURE = 0.75;
/** Vista una volta tanto tempo fa: una supplenza. */
const RARE = 0.15;

const sameKeys = (a, b) => a.length === b.length && a.every((k) => b.includes(k));

export class TimetableEvidence {
  constructor(lessons, today = new Date()) {
    this.names = new Map();
    /** Chi insegna ogni materia. Al modello va un numero, mai il nome. */
    this.teachers = new Map();
    /** Giorno → ora → `{ weeks: [[materie]], share, free }`: `share` = quanto pesa ogni materia da 0 a 1 (le settimane recenti contano di più), `free` lo stesso per le settimane senza lezione. */
    this.slots = new Map();
    const byDay = [...groupBy(lessons.filter((l) => l.hour > 0), (l) => dayKey(l.day)).values()].sort((a, b) => a[0].day - b[0].day);
    const byWeekday = [...groupBy(byDay, (list) => Weekday.of(list[0].day))].sort((a, b) => a[0] - b[0]);
    for (const [weekday, all] of byWeekday) {
      const days = all.slice(-MAX_WEEKS);
      const taught = days.map((list) => {
        const hours = new Map();
        for (const l of list) {
          const key = lessonKey(l);
          this.names.set(key, l.subjectName);
          if (l.authorName) {
            if (!this.teachers.has(key)) this.teachers.set(key, new Map());
            this.teachers.get(key).set(l.authorName, (this.teachers.get(key).get(l.authorName) ?? 0) + 1);
          }
          for (const h of lessonHoursOf(l)) hours.set(h, [...new Set([...(hours.get(h) ?? []), key])]);
        }
        return hours;
      });
      const weights = days.map(([l]) => 0.5 ** (Math.max(0, daysBetween(l.day, today)) / 7 / 4));
      const total = weights.reduce((s, w) => s + w, 0);
      const slots = new Map();
      for (const hour of [...new Set(taught.flatMap((t) => [...t.keys()]))].sort((a, b) => a - b)) {
        const weeks = taught.map((t) => t.get(hour) ?? []);
        const share = (counts) => weeks.reduce((s, w, i) => s + (counts(w) ? weights[i] : 0), 0) / total;
        slots.set(hour, { weeks, share: new Map([...new Set(weeks.flat())].map((key) => [key, share((w) => w.includes(key))])), free: share((w) => !w.length) });
      }
      this.slots.set(weekday, slots);
    }
  }

  get weekdays() { return [...this.slots.keys()]; }

  /** Le lettere delle materie di un giorno, in ordine di comparsa. */
  letters(weekday) { return [...new Set([...this.slots.get(weekday).values()].flatMap((s) => s.weeks.flat()))].slice(0, 26); }

  prompt(weekday) {
    const keys = this.letters(weekday);
    const letter = (i) => String.fromCharCode(65 + i);
    const hours = [...this.slots.get(weekday)].map(([hour, slot]) => [hour, slot.weeks.map((week) => week.map((k) => keys.indexOf(k)).filter((i) => i >= 0).map(letter).join('+') || '-')]);
    const main = keys.map((k) => [...(this.teachers.get(k) ?? [])].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0] ?? null);
    const numbers = [...new Set(main.filter(Boolean))];
    const subjects = keys.map((k, i) => ({ letter: letter(i), name: this.names.get(k), teacher: main[i] ? numbers.indexOf(main[i]) + 1 : null, isShared: isSharedSubject(this.names.get(k)) }));
    return timetablePrompt(Weekday.lower(weekday), subjects, hours);
  }

  /** Le ore decise dalla risposta, per `generateEntries`: "giorno|ora" → materie. */
  choices(weekday, answer) {
    const keys = this.letters(weekday);
    const out = new Map();
    for (const [hour, picked] of readTimetable(answer)) {
      const slot = this.slots.get(weekday).get(hour);
      const chosen = picked.map((c) => keys[c.charCodeAt(0) - 65]);
      if (!slot || chosen.includes(undefined)) continue;
      const best = Math.max(...slot.share.values());
      // Le ultime settimane sono tutte uguali: l'orario è quello, anche se prima era diverso.
      const recent = slot.weeks.slice(-3);
      const settled = slot.weeks.length > 3 && recent[0].length === 1 && recent.every((w) => sameKeys(w, recent[0])) && !isSharedSubject(this.names.get(recent[0][0])) ? recent[0] : null;
      const isPlausible = settled ? sameKeys([...new Set(chosen)], settled)
        : !chosen.length ? best < SURE
          : chosen.every((k) => (slot.share.get(k) ?? 0) >= Math.max(best >= SURE ? best / 2 : RARE, slot.free / 2));
      if (isPlausible) out.set(`${weekday}|${hour}`, chosen);
    }
    return out;
  }
}
