import assert from 'node:assert/strict';
import test from 'node:test';
import { allEqual, day, event as make, grade as makeGrade, plus } from './helpers.js';
import { GradeBook } from '../../js/gradebook.js';
import { forecastOverall, forecastSubject } from '../../js/smart/forecast.js';
import { shortSubject, subjectInSentence, SubjectNaming, subjectNameProposals } from '../../js/smart/names.js';
import { similarGrades, studyPlan, studySearchURL } from '../../js/smart/study.js';
import { checkedPhrase, daySummary, eventPhrase } from '../../js/smart/summary.js';
import { isSearchable, lessonTopic, testTopic } from '../../js/smart/topic.js';
import { dayKey, groupBy } from '../../js/util.js';

// Argomenti delle prove, riassunto della giornata, piano di studio e previsione della media.

const monday = day(2027, 1, 11);
const now = day(2027, 1, 11, 16);
const tomorrow = plus(monday, 1);

let nextId = 1;
const named = (name) => (name == null ? null : { id: [...name].reduce((h, c) => h * 31 + c.charCodeAt(0), 7) % 1_000_003, name });
const event = (kind, on, subject, notes = 'Verifica', extra = {}) => make({ id: (nextId += 1), on, notes, kind, subject: named(subject), ...extra });
const exam = (on, subject, notes = 'Verifica scritta') => event('test', on, subject, notes);
const grade = (value, on, subject = 'Matematica', period = 1) => makeGrade({ on, value, subject: named(subject), period });
const entry = (id, start, title) => ({ id, weekday: 2, start, end: start + 60, title, kind: 'lesson', subjectId: null });

test('argomenti', () => {
  allEqual(Object.entries({
    'Verifica scritta: il DNA e la sintesi proteica': 'Il DNA e la sintesi proteica',
    'Compito in classe di matematica sui logaritmi': 'Logaritmi',
    'Verifica di matematica': null,
    "Verifica di storia sulla guerra dei Trent'anni alla terza ora": "Guerra dei Trent'anni",
    'Verifica di fisica (dinamica), portare la calcolatrice': 'Dinamica',
    'Verifica di italiano. Argomenti: Petrarca e il Canzoniere': 'Petrarca e il Canzoniere',
    'Test di inglese unit 4 and 5': 'Unit 4 and 5',
    "Verifica di storia dell'arte: Giotto": 'Giotto',
    'Verifica di matematica il 20 gennaio sulle equazioni esponenziali': 'Equazioni esponenziali',
    'Interrogazione di filosofia per tutti': null,
    'Verifica orale su Kant': 'Kant',
    'Verifica scritta': null,
    'Verifica di latino: versione da Cesare': 'Versione da Cesare',
    'VERIFICA SCRITTA DI CHIMICA SULLA STECHIOMETRIA': 'STECHIOMETRIA',
    'Prova comune di matematica (disequazioni e parabola) dalle 8 alle 10': 'Disequazioni e parabola',
    'Verifica scienze: apparato digerente ed escretore': 'Apparato digerente ed escretore',
    "Lunedì verifica di geografia sull'Asia orientale": 'Asia orientale',
    'Test sui verbi irregolari': 'Verbi irregolari',
    'Interrogazioni programmate (gruppo 2)': null,
    'Verifica di diritto: art. 1-12 della Costituzione': 'Art. 1-12 della Costituzione',
    'Compito in classe di italiano: analisi del testo e tema argomentativo': 'Analisi del testo e tema argomentativo',
    'Verifica di informatica in laboratorio su array e cicli': 'Array e cicli',
  }), testTopic);
  assert.ok(!isSearchable('Capitolo 3 e 4'));
  assert.ok(isSearchable('Equazioni esponenziali'));
  allEqual([
    ['Introduzione ai logaritmi, esercizi pag. 34 n. 5', 'Logaritmi'], ['Spiegazione: equazioni logaritmiche. Correzione compiti.', 'Equazioni logaritmiche'],
    ['Verifica scritta di matematica', null], ['Supplenza', null],
  ], lessonTopic);
});

test('nomi delle materie', () => {
  allEqual([
    ['Lingua e cultura straniera (inglese)', 'Inglese'], ['Lingua e letteratura italiana', 'Italiano'], ['Scienze motorie e sportive', 'Educazione fisica'],
    ['Scienze naturali', 'Scienze'], ["DISEGNO E STORIA DELL'ARTE", 'Arte'], ['Arte', 'Arte'],
  ], shortSubject);
  allEqual([
    ["Storia dell'arte", "storia dell'arte"], ['Tecnologie e progettazione di sistemi informatici', 'TPSIT'], ['Topografia', 'topografia'], ['Matematica o Fisica', 'matematica o fisica'],
  ], subjectInSentence);
});

const subject = (id, name, chosen = name) => ({ id, name: chosen, order: id, teachers: [], registerName: name });

test('nomi proposti', () => {
  const list = [
    subject(1, 'Lingua e letteratura italiana'), subject(2, 'Matematica'), subject(3, 'Scienze motorie e sportive'), subject(4, 'Scienze naturali'),
    subject(5, 'Scienze integrate (biologia)'), subject(6, "Disegno e storia dell'arte", 'Disegno'), subject(7, 'Tecniche di comunicazione e relazione'),
  ];
  // Due materie non finiscono con lo stesso nome, e quelle già rinominate restano come sono.
  assert.deepEqual([...subjectNameProposals(list, new Map([[7, 'Comunicazione']]))].sort(), [[1, 'Italiano'], [3, 'Educazione fisica'], [7, 'Comunicazione']]);
  // Nemmeno con quello di un'altra materia.
  assert.deepEqual([...subjectNameProposals(list, new Map([[7, 'Matematica']])).keys()].sort(), [1, 3]);
});

test('nomi scelti', () => {
  const naming = new SubjectNaming({ 'lingua e letteratura italiana': 'Italiano' });
  assert.equal(naming.of('LINGUA E LETTERATURA ITALIANA'), 'Italiano');
  assert.equal(naming.of('Storia'), 'Storia');
  const [s] = naming.subjects([{ id: 1, name: 'Lingua e letteratura italiana', teachers: [] }]);
  assert.deepEqual([s.name, s.registerName], ['Italiano', 'Lingua e letteratura italiana']);
  const events = naming.agenda([exam(monday, 'Lingua e letteratura italiana'), exam(monday, 'Storia')]);
  assert.deepEqual(events.map((e) => [e.subjectName, e.title, e.registerSubject ?? null]), [['Italiano', 'Italiano', 'Lingua e letteratura italiana'], ['Storia', 'Storia', null]]);
});

test('eventi raccontati', () => {
  allEqual(Object.entries({
    'ASSEMBLEA ISTITUTO': "un'assemblea di istituto",
    "Assemblea d'istituto dalle ore 10": "un'assemblea di istituto",
    'USCITA DIDATTICA AL MUSEO EGIZIO': "un'uscita didattica al museo egizio",
    'Uscita didattica a Torino, ritrovo ore 7:30': "un'uscita didattica a Torino",
    'Incontro con la Polizia postale in Aula Magna alle 11': 'un incontro con la Polizia postale in Aula Magna',
    'Scrutini primo quadrimestre': 'gli scrutini',
    Sciopero: 'uno sciopero',
    'Prova di evacuazione': 'una prova di evacuazione',
    'Autore in biblioteca': null,
  }), eventPhrase);
  // Le parole di un modello valgono solo se ci sono anche nell'evento; l'inizio e l'ora li aggiunge BCW.
  const cases = [
    ['un autore in biblioteca', 'AUTORE IN BIBLIOTECA', 'un autore in biblioteca'], ['un incontro con un famoso scrittore', 'AUTORE IN BIBLIOTECA', null],
    ['un autore in biblioteca alle 12', 'Autore in biblioteca alle 10', null], ["Domani c'è un autore in biblioteca alle ore 10", 'Autore in biblioteca ore 10', 'un autore in biblioteca'],
    ['0', 'Autore in biblioteca', null], ['Domani ci sarà un autore in biblioteca', 'Autore in biblioteca', null],
  ];
  for (const [answer, notes, expected] of cases) assert.equal(checkedPhrase(answer, notes), expected, answer);
});

test('riassunto di domani', () => {
  const list = daySummary({
    day: tomorrow, now, entries: [entry('A', 480, 'Italiano'), entry('B', 600, 'Matematica')],
    events: [exam(tomorrow, 'Matematica', 'Verifica di matematica sui logaritmi'), event('homework', tomorrow, 'Lingua e cultura latina', 'Versione')],
    nextTests: [exam(plus(monday, 3), 'Storia')],
  });
  assert.deepEqual(list, ["Domani c'è la verifica di matematica alle 10:00: logaritmi.", 'Resta il compito di latino.', "Giovedì c'è la verifica di storia."]);
});

// Solo eventi, verifiche, compiti e voti, con parole di tutti i giorni.
test('riassunto degli eventi', () => {
  const school = (notes, isFullDay = false) => event('event', tomorrow, null, notes, { isFullDay });
  const told = (events, phrases) => daySummary({ day: tomorrow, now, events, phrases });
  assert.deepEqual(told([school('ASSEMBLEA ISTITUTO')]), ["Domani c'è un'assemblea di istituto alle 8:00."]);
  assert.deepEqual(told([school('ASSEMBLEA ISTITUTO', true)]), ["Domani c'è un'assemblea di istituto."]);
  assert.deepEqual(told([exam(tomorrow, 'Storia'), school('Assemblea di classe')]), ["Domani c'è la verifica di storia.", "C'è anche un'assemblea di classe alle 8:00."]);
  assert.deepEqual(told([event('event', tomorrow, 'Storia', 'Correzione della verifica')]), ["Domani c'è la correzione della verifica di storia alle 8:00."]);
  const author = school('AUTORE IN BIBLIOTECA', true);
  assert.deepEqual(told([author]), [], 'Un evento che non si sa raccontare non si cita alla lettera');
  assert.deepEqual(told([author], new Map([[author.id, 'un autore in biblioteca']])), ["Domani c'è un autore in biblioteca."]);
  assert.deepEqual(told([event('homework', tomorrow, 'Lingua e cultura latina', 'Versione')]), ['Per domani resta il compito di latino.']);
});

test('riassunto degli altri giorni', () => {
  assert.deepEqual(daySummary({ day: tomorrow, now, nextTests: [exam(plus(monday, 3), 'Storia')] }), ['La prossima verifica è giovedì: storia.']);
  assert.deepEqual(daySummary({ day: monday, now, entries: [entry('A', 480, 'Storia')], events: [exam(monday, 'Storia')] }), ["Oggi c'era la verifica di storia."]);
  const friday = plus(monday, -3);
  assert.deepEqual(daySummary({ day: friday, now, grades: [grade(8, friday)] }), ['Venerdì 8 è arrivato un voto: 8 di matematica.']);
  assert.deepEqual(daySummary({ day: tomorrow, now }), []);
  // Una prova annullata non si annuncia.
  assert.deepEqual(daySummary({ day: tomorrow, now, events: [{ ...exam(tomorrow, 'Storia'), smart: { registerKind: 'test', change: { type: 'cancelled' } } }] }), []);
});

test('il piano distribuisce il lavoro', () => {
  const tests = [exam(plus(monday, 7), 'Matematica'), exam(plus(monday, 8), 'Storia'), exam(plus(monday, 9), 'Scienze')];
  const plan = studyPlan(tests, { today: monday });
  for (const t of tests) {
    const own = plan.sessions.filter((s) => s.test.id === t.id);
    assert.equal(own.length, 3);
    assert.equal(new Set(own.map((s) => dayKey(s.day))).size, 3, 'Una sessione al giorno per prova');
    assert.ok(own.every((s) => s.day < t.day && s.day >= monday));
    assert.equal(own[2].step, 'review');
  }
  assert.ok([...groupBy(plan.sessions, (s) => dayKey(s.day)).values()].every((list) => list.length <= 2), 'Troppo in un giorno');
  assert.deepEqual(plan.heavy.map((h) => h.tests.length), [3]);
  // Ripeterlo dà lo stesso piano.
  assert.deepEqual(studyPlan(tests, { today: monday }).sessions, plan.sessions);
});

test('il piano segue ciò che è fatto', () => {
  const t = exam(plus(monday, 4), 'Matematica');
  const plan = studyPlan([t], { today: monday, done: new Map([[t.id, new Set([plus(monday, -1), monday].map(dayKey))]]) });
  assert.deepEqual(plan.sessions.map((s) => s.isDone), [true, false]);
  assert.equal(plan.sessions[0].total, 3);
  // Il giorno prima resta comunque un ripasso, e i giorni liberi si saltano.
  assert.deepEqual(studyPlan([exam(tomorrow, 'Storia')], { today: monday }).sessions.map((s) => dayKey(s.day)), [dayKey(monday)]);
  const rest = studyPlan([exam(plus(monday, 8), 'Storia')], { today: monday, daysOff: new Set([6, 7]) });
  assert.ok(rest.sessions.every((s) => s.day.getDay() % 6 !== 0));
  assert.equal(rest.sessions.length, 3);
});

const run = (values, subjectName) => values.map((v, i) => grade(v, plus(monday, i), subjectName));

test('previsione', () => {
  assert.equal(forecastSubject(run([7, 7]), 1, false), null);
  const steady = forecastSubject(run([7, 7, 7, 7, 7, 7]), 2, false);
  assert.ok(Math.abs(steady.expected - 7) < 0.01);
  assert.equal(steady.direction, 0);
  assert.ok(steady.low < 7 && steady.high > 7 && steady.high - steady.low < 0.8, JSON.stringify(steady));
  assert.equal(forecastSubject(run([5, 5.5, 6, 7, 7.5, 8]), 2, false).direction, 1);
  // Voti molto diversi: un intervallo più largo.
  const wild = forecastSubject(run([4, 9, 5, 9.5, 4, 9]), 2, false);
  assert.ok(wild.high - wild.low > steady.high - steady.low);
  const book = new GradeBook([...run([7, 7, 7, 7, 7]), ...run([9, 9, 9, 9], 'Storia')], [], 'subjectAverages');
  const overall = forecastOverall(book, null, new Map([[named('Matematica').id, 1], [named('Storia').id, 1]]));
  assert.ok(Math.abs(overall.expected - 8) < 0.01);
  assert.equal(overall.newGrades, 2);
  assert.equal(forecastOverall(book, null, new Map()), null);
});

// L'intervallo promette circa 8 volte su 10: si controlla con studenti inventati di ogni tipo.
test('la previsione è onesta', () => {
  let state = 42;
  const random = () => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
  const gaussian = () => Math.sqrt(-2 * Math.log(random())) * Math.cos(2 * Math.PI * random());
  const trials = 4000;
  let inside = 0;
  for (let i = 0; i < trials; i += 1) {
    const [level, sd, drift] = [5 + random() * 4, 0.4 + random() * 1.1, gaussian() * 0.06];
    const known = 3 + Math.floor(random() * 8);
    const future = 1 + Math.floor(random() * 4);
    const values = Array.from({ length: known + future }, (_, k) => Math.min(10, Math.max(1, Math.round((level + drift * k + gaussian() * sd) * 4) / 4)));
    const f = forecastSubject(values.slice(0, known).map((value, k) => ({ id: k, value, date: plus(monday, k), countsTowardAverage: true })), future, false);
    const average = values.reduce((s, v) => s + v, 0) / values.length;
    if (average >= f.low && average <= f.high) inside += 1;
  }
  assert.ok(inside / trials >= 0.76 && inside / trials <= 0.9, `Dentro l'intervallo: ${inside / trials}`);
});

test('i voti su argomenti simili contano di più', () => {
  const math = named('Matematica');
  const list = [[5, 'Funzioni esponenziali'], [8, 'Geometria'], [5, 'Logaritmi'], [8, 'Statistica'], [8, 'Geometria solida']].map(([value, notes], i) => (
    makeGrade({ id: i + 1, on: plus(monday, i - 60), value, notes, subject: math })));
  const plain = forecastSubject(list, 1, false);
  const near = forecastSubject(list, 1, false, new Set([1, 3]));
  assert.ok(near.expected < plain.expected, `${plain.expected} → ${near.expected}`);
  assert.equal(near.similarGrades, 2);
  assert.ok(Math.abs(forecastSubject(list, 1, false, new Set([1, 2, 3, 4, 5])).expected - plain.expected) < 0.0001, 'Se sono tutti simili non cambia nulla');
  const t = exam(monday, 'Matematica', 'Verifica sui logaritmi');
  assert.deepEqual(similarGrades(t, list).map((g) => g.id), [3]);
  assert.deepEqual(similarGrades(t, list, new Set([1])).map((g) => g.id), [3, 1], 'Il modello ne aggiunge altri');
});

test('ricerche per studiare', () => {
  const query = (text, kind) => decodeURIComponent(studySearchURL(text, kind).split('=').pop().replace(/\+/g, ' '));
  assert.equal(query('proprietà dei logaritmi matematica', 'video'), 'proprietà dei logaritmi matematica spiegazione');
  assert.equal(query('proprietà dei logaritmi matematica', 'exercises'), 'proprietà dei logaritmi matematica esercizi svolti');
  // In storia non ci sono esercizi svolti: servono domande.
  assert.equal(query("guerra dei Trent'anni storia", 'exercises'), "guerra dei Trent'anni storia domande e risposte verifica");
  assert.equal(query("guerra dei Trent'anni storia", 'notes'), "guerra dei Trent'anni storia riassunto schema pdf");
});
