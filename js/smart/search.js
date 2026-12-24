// Tutto il registro pronto per la ricerca. Si costruisce una volta sola quando cambiano i dati; poi ogni lettera scritta
// costa pochi millisecondi. Da `SearchIndex.kt` di BCW per Android.

import { AbsenceKind, NoteCategory } from '../models.js';
import { dayKey, groupBy, startOfDay } from '../util.js';
import { fold, inGradeRange, parseQuery, searchKinds } from './query.js';
import { registerNameOf, SchoolSubjects } from './subjects.js';
import { epochDay, findAll, ruleText, stem, topicWords, words } from './text.js';

const wholeWord = /(?<![\p{L}\d])[\p{L}\d]{4,}(?![\p{L}\d'’])/gu;
const oral = /interrog|\boral/i;
const agendaKinds = { test: 'tests', homework: 'homework', event: 'events' };
const isAgenda = (kind) => kind === 'tests' || kind === 'homework' || kind === 'events';

/**
 * Una cosa che si può trovare. `content`: il testo che dice di cosa parla; `details`: il resto in cui si cerca (materia,
 * docente, categoria). Un file di Materiale didattico ha per `item` `{ teacher, folder, content }`.
 */
function makeDoc(kind, item, key, content, details, day, subjectId, extra = {}) {
  const text = fold([content, ...details].filter((t) => t != null).join(' \n '));
  const own = words(text);
  return {
    kind, item, key, content, day: day ? startOfDay(day) : null, subjectId: subjectId ?? null, isOral: false, value: null, ...extra,
    text, words: own, stems: new Set(own.map(stem)),
    /** Un'assenza o "vedi allegato" non parlano di niente. */
    isMeaningful: kind !== 'absences' && topicWords(content).length > 0,
  };
}

export class SearchIndex {
  constructor({ agenda = [], grades = [], notices = [], notes = [], didactics = [], lessons = [], absences = [], subjects = [], periods = [] }) {
    this.periods = periods;
    this.school = new SchoolSubjects(subjects);
    const docs = [];
    for (const e of agenda) docs.push(makeDoc(agendaKinds[e.kind], e, `a${e.id}`, e.notes, [e.subjectName, e.authorName], e.day, e.subjectId, { isOral: oral.test(e.notes) }));
    for (const g of grades) {
      docs.push(makeDoc('grades', g, `g${g.id}`, [g.notes, g.skillDescription].filter(Boolean).join('. '), [g.subjectName, g.kind, g.teacherName, g.displayValue], g.date, g.subjectId,
        { isOral: /oral/i.test(g.kind), value: g.value }));
    }
    const seen = new Set();
    for (const l of lessons) {
      const key = `${dayKey(l.day)}|${l.subjectId}|${l.topic}`;
      if (!l.topic.trim() || seen.has(key)) continue;
      seen.add(key);
      docs.push(makeDoc('lessons', l, `l${l.id}`, l.topic, [l.subjectName, l.authorName], l.day, l.subjectId));
    }
    for (const n of notices) if (!n.isDeleted) docs.push(makeDoc('notices', n, `n${n.id}`, n.title, [n.category, ...n.attachments.map((a) => a.fileName)], n.publishedAt, null));
    for (const t of didactics) {
      const own = this.school.byTeacher(t.name);
      for (const f of t.folders) {
        const named = own.length === 1 ? own : this.school.mentions(ruleText(f.name))[0]?.subjects ?? [];
        for (const c of f.contents) {
          docs.push(makeDoc('files', { teacher: t, folder: f.name, content: c }, `f${c.id}`, `${f.name}: ${c.name.replace(/_/g, ' ')}`, [t.name], c.sharedAt, named.length === 1 ? named[0].id : null));
        }
      }
    }
    for (const n of notes) docs.push(makeDoc('notes', n, `o${n.category}${n.id}`, n.text, [n.authorName, NoteCategory[n.category]?.singular], n.date, null));
    for (const a of absences) docs.push(makeDoc('absences', a, `b${a.id}`, `${AbsenceKind[a.kind].title} ${a.justificationReason ?? ''}`, [], a.date, null));
    this.docs = docs;

    /** Le parole del registro e quante volte compaiono: servono a correggere gli errori di battitura. */
    this.known = new Map();
    const count = (w) => this.known.set(w, (this.known.get(w) ?? 0) + 1);
    // "Trent'anni" non insegna la parola "trent": altrimenti "treno" sembrerebbe un errore.
    for (const d of docs) for (const m of findAll(wholeWord, d.text)) count(m.value);
    for (const s of subjects) for (const w of [s.name, registerNameOf(s), ...s.teachers].flatMap(words)) if (w.length >= 4) count(w);
  }

  parse(query, today = new Date()) { return parseQuery(query, this.school, this.periods, today, this.known); }

  /** Le cose trovate, `[[tipo, risultati]]`, già in ordine: prima le più vicine a oggi, i voti e le lezioni dal più recente. */
  search(query, today = new Date()) {
    const found = groupBy(this.docs.filter((d) => this.matches(d, query)), (d) => d.kind);
    return searchKinds.filter((k) => found.has(k)).map((k) => [k, sorted(found.get(k), query, today)]);
  }

  /** I filtri della frase, senza le parole: servono anche alla ricerca per significato. */
  passesFilters(doc, q) {
    if (q.kinds.length && !q.kinds.includes(doc.kind)) return false;
    if ((q.from || q.to) && (!doc.day || (q.from && doc.day < q.from) || (q.to && doc.day > q.to))) return false;
    if (q.grades && doc.kind === 'grades' && (doc.value == null || !inGradeRange(q.grades, doc.value))) return false;
    if (q.onlyOral && (doc.kind === 'tests' || doc.kind === 'grades') && !doc.isOral) return false;
    if (q.subjects.length && !q.subjects.some((s) => s.id === doc.subjectId)) {
      // Un evento senza materia, una circolare o una nota possono nominarla nel testo.
      if (doc.subjectId != null || !this.school.mentions(ruleText(doc.content)).some((m) => m.subjects.some((s) => q.subjects.includes(s)))) return false;
    }
    return true;
  }

  matches(doc, q) {
    if (q.phrase != null) return doc.text.includes(fold(q.phrase));
    return this.passesFilters(doc, q) && q.words.every((w) => doc.text.includes(w) || (w.length > 4 && doc.stems.has(stem(w))));
  }

  /**
   * Le cose che contengono almeno una delle parole suggerite da un modello. Una parola rara conta più di una comune;
   * quelle che stanno ovunque ("verifica", "libro") non dicono niente e si saltano.
   */
  byAnyWord(q, suggested, max) {
    const scores = new Map();
    for (const word of suggested.map(fold)) {
      const having = this.docs.filter((d) => hasWord(d, word));
      if (!having.length || having.length > Math.max(6, this.docs.length / 6)) continue;
      const weight = Math.log(this.docs.length + 1) - Math.log(having.length);
      for (const d of having) if (d.isMeaningful && this.passesFilters(d, q)) scores.set(d, (scores.get(d) ?? 0) + weight);
    }
    return [...scores].sort((a, b) => b[1] - a[1] || (b[0].day ?? 0) - (a[0].day ?? 0)).slice(0, max).map(([d]) => d);
  }
}

/** La parola intera (o la stessa con un'altra desinenza), non un pezzo di un'altra: "arte" non è in "parte". */
const hasWord = (doc, word) => (word.includes(' ') ? ` ${doc.words.join(' ')} `.includes(` ${word} `)
  : doc.words.includes(word) || (word.length > 4 && doc.stems.has(stem(word))));

/** Dello stesso tipo, o tutti dell'agenda. */
export function sorted(list, q, today = new Date()) {
  const { kind } = list[0];
  if (kind === 'grades' && q.gradeOrder) return list.filter((d) => d.value != null).sort((a, b) => (b.value - a.value) * q.gradeOrder);
  if (isAgenda(kind)) {
    if (q.from && q.to) return [...list].sort((a, b) => a.day - b.day);
    const distance = (d) => Math.abs(epochDay(d.day) - epochDay(today));
    return [...list].sort((a, b) => distance(a) - distance(b));
  }
  return [...list].sort((a, b) => (b.day ?? 0) - (a.day ?? 0));
}
