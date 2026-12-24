import assert from 'node:assert/strict';
import test from 'node:test';
import { day, lesson as make, plus } from './helpers.js';
import { effectiveSubjects, sharedSubjects } from '../../js/smart/effective.js';
import { readAnswer, requestBody, serviceBase, serviceMessage } from '../../js/smart/engine/cloud.js';
import { fingerprint } from '../../js/smart/engine/fingerprint.js';
import * as prompts from '../../js/smart/engine/prompts.js';
import { SmartDebug, SmartTask, slotsOf } from '../../js/smart/engine/tuning.js';
import { TimetableEvidence } from '../../js/smart/evidence.js';
import { generateEntries } from '../../js/timetable.js';
import { groupBy } from '../../js/util.js';

// Cosa si chiede ai modelli, quanto ci si fida delle risposte e l'orario dalle lezioni.

const asObject = (map) => Object.fromEntries(map);

test('impronte uguali su iPhone, Android e web', () => {
  assert.equal(fingerprint(''), 'cbf29ce484222325');
  assert.equal(fingerprint('a'), 'af63dc4c8601ec8c');
  assert.equal(fingerprint('Sentirò chi manca sul capitolo 4'), '5f58241089547bd2');
});

test('avvisi', () => {
  assert.deepEqual(asObject(prompts.readClasses('1 V\n2 C\n3 E', 3)), { 0: 'test', 1: 'homework', 2: 'event' });
  assert.deepEqual(asObject(prompts.readClasses('Ecco:\n**1. V**\n- 2: e (uscita)', 2)), { 0: 'test', 1: 'event' }, "Anche con un po' di decorazioni");
  assert.deepEqual(asObject(prompts.readClasses('1 V\n1 E\n2 C\n9 V', 2)), { 1: 'homework' }, 'Due risposte diverse non valgono, i numeri inventati nemmeno');
  assert.equal(prompts.readClasses('Il primo avviso è una verifica, il secondo un compito.', 2).size, 0, 'Una spiegazione non è una risposta');
});

test('comunicazioni', () => {
  assert.deepEqual(asObject(prompts.readNoticeDates('1 E\n2 N\n3. P\n9 C', 3)), { 0: 'event', 2: 'pay' });
  assert.equal(prompts.readNoticeDates('Non ci sono scadenze.\n1 E\n1 P', 1).size, 0);
});

test('parole vicine', () => {
  assert.deepEqual(prompts.readRelated('fotosintesi, clorofilla, Cloroplasti, piante', 'come mangiano le piante'), ['fotosintesi', 'clorofilla', 'cloroplasti']);
  assert.deepEqual(prompts.readRelated('Ecco le parole che potrebbero comparire nei testi giusti', 'piante'), [], 'Una frase non è una parola da cercare');
  const many = Array.from({ length: 30 }, (_, i) => `parola${String.fromCharCode(97 + ((i + 1) % 26), 97 + Math.floor((i + 1) / 26))}`);
  assert.equal(prompts.readRelated(many.join(', '), 'x').length, 10, 'Mai più di 10');
});

test('frasi degli eventi', () => {
  const notes = ['AUTORE IN BIBLIOTECA', 'Raccolta alimentare Caritas', 'Conteggio ore'];
  assert.deepEqual(asObject(prompts.readPhrases('1. un autore in biblioteca\n2 una festa di carnevale\n3 0', notes)), { 0: 'un autore in biblioteca', 1: '', 2: '' });
  assert.deepEqual(asObject(prompts.readPhrases("1. 1. Domani c'è un autore in biblioteca.", notes)), { 0: 'un autore in biblioteca' });
  assert.ok(prompts.phrasesPrompt(notes).endsWith('1. AUTORE IN BIBLIOTECA\n2. Raccolta alimentare Caritas\n3. Conteggio ore'), 'Tutti gli avvisi, numerati');
});

test('nomi brevi', () => {
  const names = ['Tecniche di comunicazione e relazione', 'Laboratorio di tecnologie musicali', 'Teoria, analisi e composizione', 'Esecuzione e interpretazione'];
  assert.deepEqual(asObject(prompts.readSubjectNames('Ecco i nomi:\n1. comunicazione\n2. **Tecnologie musicali**\n3 Musica\n4 Musica', names)), { 0: 'Comunicazione', 1: 'Tecnologie musicali' });
  assert.deepEqual(asObject(prompts.readSubjectNames('1. 1. Tecniche di comunicazione e relazione - Comunicazione', names)), { 0: 'Comunicazione' }, 'Il nome dopo quello del registro');
  assert.equal(prompts.readSubjectNames('4 Esecuzione e interpretazione musicale', names).size, 0, 'Un nome più lungo non serve');
});

test('numeri', () => {
  assert.deepEqual([...prompts.readNumbers('1, 3', 4)], [0, 2]);
  for (const answer of ['0', '1, 2, 3, 4', 'Le prove 1 e 3 perché…']) assert.equal(prompts.readNumbers(answer, 4).size, 0, answer);
});

test('le domande hanno il posto per i dati, e una graffa in un avviso resta una graffa', () => {
  for (const task of Object.keys(SmartTask)) assert.ok(slotsOf(task).length > 0, task);
  assert.ok(prompts.classifyPrompt(['Leggere {avvisi} e {frasi}']).endsWith('1. Leggere {avvisi} e {frasi}'));
  assert.equal(SmartDebug.mark('events'), '');
  SmartDebug.setValue('batch', 5);
  assert.match(SmartDebug.mark('events'), /^~/);
  assert.equal(SmartDebug.mark('search'), '');
  assert.ok(SmartDebug.isChanged('events') && !SmartDebug.isChanged('search'));
  SmartDebug.restore('events');
  assert.ok(SmartDebug.isDefault);
});

// MARK: - Orario

const monday = day(2026, 12, 14);
const settings = { firstHourStart: 480, hourLength: 60, weeks: 6, breaks: [] };
const weeks = (n) => Array.from({ length: n }, (_, i) => i + 1);

test("l'orario con il modello: una lettera per ora, solo tra le materie che a quell'ora ci sono state", () => {
  const [math, history, science] = [{ id: 1, name: 'Matematica' }, { id: 2, name: 'Storia' }, { id: 3, name: 'Scienze' }];
  const lesson = (week, hour, subject) => make({ on: plus(monday, -7 * week), hour, subject, author: 'Rossi Giorgio' });
  // Prima ora sempre matematica; alla seconda da due settimane scienze al posto di storia; alla terza una supplenza sola.
  const lessons = [...weeks(6).flatMap((w) => [lesson(w, 1, math), lesson(w, 2, w <= 2 ? science : history)]), lesson(3, 3, history)];
  const evidence = new TimetableEvidence(lessons, monday);
  const prompt = evidence.prompt(1);
  assert.ok(prompt.includes('A = Matematica (docente 1)\nB = Storia (docente 1)\nC = Scienze (docente 1)'), prompt);
  assert.ok(prompt.includes('ora 1: A 6 su 6; ultime 3 settimane: A A A\nora 2: B 4 su 6, C 2 su 6; ultime 3 settimane: B C C\nora 3: nessuna lezione 5 su 6, B 1 su 6; ultime 3 settimane: B - -'), prompt);
  assert.ok(!prompt.includes('Rossi'), 'Al modello va un numero, non il nome del docente');
  const titles = (answer) => generateEntries(lessons, settings, monday, answer == null ? undefined : evidence.choices(1, answer)).entries.map((e) => [e.start, e.title]);
  const chosen = [[480, 'Matematica'], [540, 'Scienze']];
  assert.deepEqual(titles('1 A\n2 C\n3 -'), chosen);
  assert.deepEqual(titles('1A\n2C\n3-'), chosen, 'Anche scritta attaccata');
  assert.deepEqual(titles('1 -\n2 A\n3 A'), titles(), "Una materia di tutte le settimane non sparisce, e una mai vista a quell'ora non compare");
  assert.deepEqual(titles("Il lunedì c'è matematica alla prima ora."), titles(), 'Una risposta a parole non vale');
});

// L'orario generato usa sempre la materia del docente di quell'ora, non l'attività registrata al suo posto.
const start = day(2026, 11, 30);
const ids = new Map();
const subjectOf = (name) => {
  if (!ids.has(name)) ids.set(name, 100 + ids.size);
  return { id: ids.get(name), name };
};
const lesson = (week, hour, author, subject, { on = 0, type = 'Lezione', hours = 1 } = {}) => make({ on: plus(start, on - 7 * week), hour, hours, author, subject: subjectOf(subject), type });
const many = (count, hour, author, subject, on = 0) => weeks(count).map((w) => lesson(w, hour, author, subject, { on }));
/** Le materie dell'orario per giorno e ora ("1.2" = lunedì, seconda ora). */
const timetable = (lessons, subjects = []) => Object.fromEntries([...groupBy(
  generateEntries(effectiveSubjects(lessons, subjects, start), settings, start).entries, (e) => `${e.weekday}.${(e.start - 480) / 60 + 1}`,
)].map(([k, list]) => [k, list.map((e) => e.title).sort().join('+')]));

test("la sua materia a quell'ora", () => {
  // Lunedì alla prima il docente di matematica ha fatto educazione civica quattro volte su sei.
  const lessons = [...weeks(6).map((w) => lesson(w, 1, 'Bianchi Anna', w <= 4 ? 'Educazione civica' : 'Matematica')), ...many(6, 2, 'Verdi Luca', 'Storia')];
  assert.deepEqual(timetable(lessons), { 1.1: 'Matematica', 1.2: 'Storia' });
});

test('la sua materia nelle altre ore', () => {
  // Sempre educazione civica a quell'ora, ma la docente nelle altre insegna italiano (e qualche volta storia).
  const lessons = [
    ...many(6, 1, 'Bianchi Anna', 'Educazione civica'), ...many(6, 1, 'Bianchi Anna', 'Italiano', 1), ...many(6, 2, 'Bianchi Anna', 'Italiano', 1), ...many(6, 1, 'Bianchi Anna', 'Storia', 2),
  ];
  assert.equal(timetable(lessons)['1.1'], 'Italiano');
  // Senza altre lezioni nel periodo lo dice l'elenco delle materie del registro.
  const subjects = [{ id: 1, name: 'Educazione civica', order: 0, teachers: ['Bianchi Anna'] }, { id: 2, name: 'Fisica', order: 1, teachers: ['Bianchi Anna'] }];
  assert.deepEqual(timetable(many(6, 1, 'Bianchi Anna', 'Educazione civica'), subjects), { 1.1: 'Fisica' });
});

test('un docente sostituito', () => {
  // La docente di storia è stata sostituita quattro volte su sei: due supplenze con la materia del supplente, due con civica.
  const lessons = [
    ...[5, 6].map((w) => lesson(w, 3, 'Verdi Luca', 'Storia')), ...[1, 2].map((w) => lesson(w, 3, 'Neri Carlo', 'Diritto', { type: 'Supplenza' })),
    ...[3, 4].map((w) => lesson(w, 3, 'Neri Carlo', 'Educazione civica')), ...many(6, 1, 'Neri Carlo', 'Diritto', 1),
  ];
  assert.deepEqual(timetable(lessons), { 1.3: 'Storia', 2.1: 'Diritto' });
  assert.deepEqual([...new Set(effectiveSubjects(lessons, [], start).filter((l) => l.subjectName === 'Storia').map((l) => l.authorName))], ['Verdi Luca']);
});

test("un'attività riconosciuta dall'uso", () => {
  // "Settimana della memoria" non è in nessun elenco: la registrano cinque docenti che insegnano altro.
  const names = ['Italiano', 'Matematica', 'Inglese', 'Scienze', 'Arte'];
  const regular = names.flatMap((s, i) => many(6, 1, `Docente ${s}`, s, i).slice(3));
  const common = names.flatMap((s, i) => many(3, 1, `Docente ${s}`, 'Settimana della memoria', i));
  assert.deepEqual(timetable([...regular, ...common]), Object.fromEntries(names.map((s, i) => [`${i + 1}.1`, s])));
  // Una materia vera resta sua anche se qualche supplente l'ha registrata.
  const math = [...many(6, 1, 'Docente Matematica', 'Matematica'), ...['Italiano', 'Inglese', 'Arte'].map((s, i) => lesson(i + 1, 4, `Docente ${s}`, 'Matematica', { on: 3 }))];
  assert.equal(sharedSubjects([...math, ...regular], []).size, 0);
});

test('lezioni che restano come sono', () => {
  const lessons = [...many(6, 1, 'Bianchi Anna', 'Italiano'), ...many(6, 2, 'Bianchi Anna', 'Storia'), ...many(6, 3, 'Verdi Luca', 'Religione')];
  assert.equal(effectiveSubjects(lessons, [], start), lessons, 'Senza attività di tutti le lezioni restano come sono');
  // Un docente che ha solo educazione civica, in un'ora che non è di nessun altro.
  assert.deepEqual(timetable(many(6, 1, 'Neri Carlo', 'Educazione civica')), { 1.1: 'Educazione civica' });
  // Il sostegno insieme alla lezione non aggiunge una materia; con una lezione di due ore resta la prima, l'altra è della sua materia.
  assert.deepEqual(timetable([...many(6, 1, 'Bianchi Anna', 'Italiano'), ...many(6, 1, 'Gialli Eva', 'Sostegno')]), { 1.1: 'Italiano' });
  const long = [...many(6, 1, 'Bianchi Anna', 'Italiano'), ...many(2, 2, 'Bianchi Anna', 'Italiano'), ...[3, 4, 5, 6].map((w) => lesson(w, 2, 'Bianchi Anna', 'Educazione civica', { hours: 2 }))];
  assert.deepEqual(timetable(long), { 1.1: 'Italiano', 1.2: 'Italiano', 1.3: 'Italiano' });
  // Un'ora sempre fatta in supplenza: la materia registrata è l'unica che si conosce.
  assert.deepEqual(timetable(weeks(6).map((w) => lesson(w, 1, 'Neri Carlo', 'Latino', { type: 'Supplenza' }))), { 1.1: 'Latino' });
});

test('indirizzo del servizio', () => {
  assert.equal(serviceBase('https://api.esempio.com/v1/'), 'https://api.esempio.com/v1');
  assert.equal(serviceBase(' api.esempio.com/v1/chat/completions '), 'https://api.esempio.com/v1');
  // La chiave non viaggia in chiaro.
  for (const wrong of ['http://api.esempio.com/v1', 'https://utente:password@api.esempio.com/v1', 'prova', '']) assert.equal(serviceBase(wrong), null, wrong);
});

test('risposte del servizio', () => {
  const body = requestBody('modello', 'Domanda', 50, false);
  assert.equal(body.model, 'modello');
  assert.equal(body.max_tokens, 50);
  assert.equal(requestBody('modello', 'Domanda', 50, true).max_tokens, undefined);
  assert.equal(readAnswer('{"choices":[{"message":{"role":"assistant","content":"1 V"}}]}'), '1 V');
  assert.equal(readAnswer('<html>'), null);
  assert.ok(serviceMessage(401, 'api.esempio.com').includes('chiave'));
  assert.ok(serviceMessage(429, 'api.esempio.com').includes('limite'));
});
