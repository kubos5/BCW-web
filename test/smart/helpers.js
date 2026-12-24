// Comodità delle prove. I casi sono gli stessi dei test di BCW per Android (`app/src/test/…/data/smart`), con le frasi
// e i numeri uguali: se una regola cambia, si cambia la prova in tutte e tre le versioni. Nomi di docenti inventati.

import assert from 'node:assert/strict';
import { parseAgendaEvent, parseGrade } from '../../js/models.js';
import { dayKey } from '../../js/util.js';

process.env.TZ = 'Europe/Rome';

export const day = (y, m, d, hours = 0, minutes = 0) => new Date(y, m - 1, d, hours, minutes);
export const plus = (date, days) => { const d = new Date(date); d.setDate(d.getDate() + days); return d; };
const two = (n) => String(n).padStart(2, '0');

/** Un evento come arriva da Classeviva. `hour` nullo = tutto il giorno. */
export function agendaEvent({ id, on, text, subject = null, author = '', code = 'AGNT', hour = null }) {
  return parseAgendaEvent({
    evtId: id, evtCode: code, evtDatetimeBegin: `${dayKey(on)}T${two(hour ?? 0)}:00:00`, evtDatetimeEnd: `${dayKey(on)}T${two(hour == null ? 0 : hour + 1)}:00:00`,
    isFullDay: hour == null, notes: text, authorName: author.toUpperCase(), ...(subject ? { subjectId: subject.id, subjectDesc: subject.name.toUpperCase() } : {}),
  });
}

/** Un evento già letto, con il tipo deciso. */
export function event({ id, on, notes, kind, subject = null, author = 'Rossi Giorgio', isFullDay = false }) {
  const e = agendaEvent({ id, on, text: notes, author, hour: isFullDay ? null : 8 });
  return Object.assign(e, { kind, subjectId: subject?.id ?? null, subjectName: subject?.name ?? null, title: subject?.name ?? e.title });
}

let nextGrade = 1000;
export const grade = ({ id = (nextGrade += 1), on, value, subject, notes = null, component = 'Scritto', period = 1 }) => parseGrade({
  evtId: id, subjectId: subject.id, subjectDesc: subject.name, evtCode: 'GRV0', evtDate: dayKey(on), decimalValue: value, displayValue: String(value).replace('.', ','),
  notesForFamily: notes, color: 'green', periodPos: period, periodDesc: 'Trimestre', componentDesc: component,
});

let nextLesson = 1;
export const lesson = ({ on, hour = 1, hours = 1, subject, author, type = 'Lezione', topic = '' }) => ({
  id: (nextLesson += 1), day: on, code: 'LSF0', hour, duration: hours, classDescription: null, authorName: author, subjectId: subject.id, subjectName: subject.name, type, topic,
});

/** Confronta tutti i casi insieme, per vedere subito quali regole si sono rotte. */
export function allEqual(cases, read) {
  const wrong = cases.map(([text, expected]) => [text, expected, read(text)]).filter(([, a, b]) => a !== b).map(([t, a, b]) => `${t} → ${b} (atteso ${a})`);
  assert.equal(wrong.length, 0, wrong.join('\n'));
}
