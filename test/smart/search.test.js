import assert from 'node:assert/strict';
import test from 'node:test';
import { day, event, grade, lesson } from './helpers.js';
import { SmartQuery } from '../../js/smart/query.js';
import { SearchIndex } from '../../js/smart/search.js';
import { dayKey } from '../../js/util.js';

// La ricerca a frasi: cosa si cerca, quando, di che materia, con quali voti, e gli errori di battitura.

const today = day(2026, 12, 9);
const subjects = [
  { id: 1, name: 'Matematica', order: 0, teachers: ['Rossi Giorgio'] }, { id: 2, name: 'Storia', order: 1, teachers: ['Bianchi Anna'] },
  { id: 3, name: 'Lingua e cultura inglese', order: 2, teachers: ['Smith Laura'] }, { id: 4, name: 'Scienze naturali', order: 3, teachers: ['Verdi Luca'] },
  { id: 5, name: 'Fisica', order: 4, teachers: ['Rossi Giorgio'] },
];
const [math, history, english, , physics] = subjects;
const periods = [
  { id: 1, position: 1, code: 'Q1', name: 'Trimestre', start: day(2026, 9, 1), end: day(2026, 12, 23) },
  { id: 2, position: 2, code: 'Q3', name: 'Pentamestre', start: day(2027, 1, 7), end: day(2027, 6, 8) },
];
const taught = (id, on, topic) => Object.assign(lesson({ on, subject: history, author: 'Bianchi Anna', topic }), { id });

const index = new SearchIndex({
  agenda: [
    event({ id: 1, on: day(2027, 1, 14), notes: 'Verifica sui logaritmi', subject: math, kind: 'test' }),
    event({ id: 2, on: day(2026, 12, 15), notes: 'Verifica sulle funzioni esponenziali', subject: math, kind: 'test' }),
    event({ id: 3, on: day(2026, 12, 11), notes: 'Interrogazione sulla rivoluzione francese', subject: history, kind: 'test' }),
    event({ id: 4, on: day(2027, 1, 12), notes: 'Esercizi pag. 120', subject: math, kind: 'homework' }),
    event({ id: 5, on: day(2026, 11, 10), notes: 'Verifica di storia', kind: 'test' }),
  ],
  grades: [
    grade({ id: 1, on: day(2026, 10, 5), value: 5.5, subject: math, notes: 'Verifica sulle disequazioni' }), grade({ id: 2, on: day(2026, 11, 5), value: 7, subject: math }),
    grade({ id: 3, on: day(2026, 11, 20), value: 4, subject: physics }), grade({ id: 4, on: day(2026, 10, 20), value: 8.5, subject: history, component: 'Orale' }),
    grade({ id: 5, on: day(2026, 12, 1), value: 6, subject: english }),
  ],
  lessons: [taught(1, day(2026, 10, 14), 'La rivoluzione francese: gli Stati generali'), taught(2, day(2026, 11, 3), 'Napoleone')],
  subjects, periods,
});

const parse = (query) => index.parse(query, today);
const keys = (docs) => docs.map((d) => d.key);
const ids = (query) => index.search(parse(query), today).flatMap(([, docs]) => keys(docs));

test('frasi', () => {
  const cases = {
    'verifiche di matematica a gennaio': ['a1'], 'Verifiche di matematica': ['a2', 'a1'], interrogazioni: ['a3'], 'voti sotto il 6': ['g3', 'g1'],
    'voti di matematica insufficienti': ['g1'], insufficienze: ['g3', 'g1'], "voti sopra l'8": ['g4'], 'voti orali': ['g4'], 'voti tra 6 e 7': ['g5', 'g2'],
    'voti da 6 in su': ['g5', 'g2', 'g4'], 'i miei voti migliori': ['g4', 'g2', 'g5', 'g1', 'g3'], 'compiti di gennaio': ['a4'], 'verifiche di storia a novembre': ['a5'],
    // Quello che resta si cerca nei testi: anche al singolare, e nell'ordine che si vuole.
    logaritmo: ['a1'], 'quando abbiamo fatto la rivoluzione francese': ['a3', 'l1'], 'lezioni di storia di ottobre': ['l1'],
    'verifiche di questa settimana': ['a3'], 'verifiche della prossima settimana': ['a2'], astronomia: [],
  };
  for (const [query, expected] of Object.entries(cases)) assert.deepEqual(ids(query), expected, query);
});

test('giorni e periodi', () => {
  const range = (q) => { const { from, to } = parse(q); return [from && dayKey(from), to && dayKey(to)]; };
  const cases = {
    'voti da ottobre a dicembre': ['2026-10-01', '2026-12-31'], 'compiti dal 3 al 10 dicembre': ['2026-12-03', '2026-12-10'], "cosa c'è il 12 gennaio": ['2027-01-12', '2027-01-12'],
    'voti del trimestre': ['2026-09-01', '2026-12-23'], 'verifiche del secondo periodo': ['2027-01-07', '2027-06-08'], 'compiti per domani': ['2026-12-10', '2026-12-10'],
    "voti dell'ultimo mese": ['2026-11-09', '2026-12-09'], 'voti degli ultimi 7 giorni': ['2026-12-02', '2026-12-09'], 'voti da novembre': ['2026-11-01', null],
    'voti fino a ottobre': [null, '2026-10-31'],
    // Cercando voti "lunedì" è quello passato, cercando compiti è il prossimo.
    'voti di lunedì': ['2026-12-07', '2026-12-07'], 'compiti di lunedì': ['2026-12-14', '2026-12-14'], 'prossime verifiche': ['2026-12-09', null], 'esercizi pagina 12': [null, null],
  };
  for (const [query, expected] of Object.entries(cases)) assert.deepEqual(range(query), expected, query);
});

test('errori di battitura', () => {
  assert.deepEqual(ids('verfiche di matemaitca a genaio'), ['a1']);
  assert.ok(parse('verfiche di matemaitca').corrected);
  assert.deepEqual(ids('logarimti'), ['a1']);
  assert.deepEqual(ids('rivoluzone'), ['a3', 'l1']);
  // Una parola ancora a metà non è un errore, e una che non c'è non diventa un'altra.
  for (const q of ['logar', 'matem', 'interrog', 'verif', 'rivol', 'astronomia']) assert.ok(!parse(q).corrected, q);
});

test('i pezzi capiti', () => {
  const q = parse('verifiche di matematica a gennaio');
  assert.deepEqual(q.terms.map((t) => t.label), ['Verifiche', 'Matematica', 'Gennaio']);
  assert.equal(q.without(q.terms[2]), 'verifiche di matematica');
  assert.equal(q.without(q.terms[0]), 'di matematica a gennaio');
  assert.deepEqual(parse('voti sotto il 6').terms.map((t) => t.label), ['Voti', 'Sotto il 6']);
  // Con la ricerca a frasi spenta conta il testo com'è.
  assert.equal(SmartQuery.plain(' sotto il 6 ').phrase, 'sotto il 6');
  assert.equal(parse('la').phrase, 'la');
});

test('il significato', () => {
  assert.equal(parse('lezioni su come funziona il cuore').meaning, 'su come funziona il cuore', 'Senza i pezzi capiti');
  assert.equal(parse('lezioni napoleon').meaning, 'napoleon', "Con le parole dell'utente, non con quelle corrette");
  const thirty = new SearchIndex({ agenda: [event({ id: 9, on: today, notes: "La guerra dei Trent'anni", subject: history, kind: 'test' })], subjects, periods });
  assert.ok(!thirty.parse('treno a vapore', today).corrected, '"Trent\'anni" non insegna la parola "trent"');
  assert.equal(parse('verifiche di matematica a gennaio').meaning, '', "Solo filtri: non c'è niente da cercare per significato");
  const query = parse('la caduta del re');
  assert.deepEqual(keys(index.byAnyWord(query, ['rivoluzione francese', 'stati generali', 'parte'], 6)), ['l1', 'a3']);
  assert.equal(index.byAnyWord(query, ['arti'], 6).length, 0, "Una parola dentro un'altra non conta");
  assert.deepEqual(keys(index.byAnyWord(parse('verifiche sulla caduta del re'), ['rivoluzione'], 6)), ['a3'], 'I filtri della frase restano');
});
