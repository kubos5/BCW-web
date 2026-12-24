import assert from 'node:assert/strict';
import test from 'node:test';
import { agendaEvent, day as date, lesson, plus } from './helpers.js';
import { readAgenda, smartCaption, smartContext, uncertainEvents } from '../../js/smart/agenda.js';
import { elided } from '../../js/smart/text.js';
import { matchTests, Weekday } from '../../js/timetable.js';
import { dayKey } from '../../js/util.js';

// L'agenda letta da BCW: materie ricavate, prove spostate, giorni sbagliati e correzioni dell'utente.

const subject = (id, name, ...teachers) => ({ id, name, order: id, teachers });
const italian = subject(101, 'Italiano', 'Bianchi Laura');
const latin = subject(102, 'Lingua e cultura latina', 'Bianchi Laura');
const math = subject(103, 'Matematica', 'Rossi Giorgio');
const history = subject(106, 'Storia', 'Verdi Andrea');
const art = subject(109, "Disegno e storia dell'arte", 'Moretti Paolo');
const pe = subject(110, 'Scienze motorie e sportive', 'Conti Marco');
const subjects = [italian, latin, math, history, art, pe];

const today = date(2027, 1, 11); // lunedì
const day = (d) => date(2027, 1, d);

/** Lunedì mate, ita, storia · martedì ita, latino, arte · mercoledì mate, mate, storia · giovedì latino, ed. fisica · venerdì arte, mate. */
const week = { 1: [math, italian, history], 2: [italian, latin, art], 3: [math, math, history], 4: [latin, pe], 5: [art, math] };
const entries = (d) => (week[Weekday.of(d)] ?? []).map((s, i) => ({
  id: `${Weekday.of(d)}-${i}`, weekday: Weekday.of(d), start: 480 + i * 60, end: 540 + i * 60, title: s.name, subjectId: s.id, kind: 'lesson',
}));

const event = (id, on, text, own = null, { author = '', code = 'AGNT', hour = null } = {}) => agendaEvent({ id, on, text, subject: own, author, code, hour });

function read(events, { corrections = {}, guesses = {}, timetable = true } = {}) {
  const map = (o) => new Map(Object.entries(o).map(([k, v]) => [Number(k), v]));
  const list = readAgenda(events, smartContext({ today, subjects, entries: timetable ? entries : () => [], corrections: map(corrections), guesses: map(guesses) }));
  return Object.fromEntries(list.map((e) => [e.id, e]));
}
const sameDay = (a, b, message) => assert.equal(a && dayKey(a), b && dayKey(b), message);

test("la materia dal testo, dal docente o dall'orario", () => {
  const list = read([
    event(1, day(13), 'Verifica scritta', null, { author: 'Rossi Giorgio' }),
    event(2, day(18), 'Verifica di storia', null, { author: 'Rossi Giorgio' }),
    // La docente ha due materie: martedì ha italiano e latino, giovedì solo latino.
    event(3, day(14), 'Compito in classe', null, { author: 'Bianchi Laura' }),
    event(4, day(12), 'Compito in classe', null, { author: 'Bianchi Laura', hour: 9 }),
    event(5, day(12), 'Compito in classe', null, { author: 'Bianchi Laura' }),
    event(6, day(12), "Verifica di storia dell'arte sul Rinascimento"),
    event(7, day(14), 'Verifica ed. fisica'),
    event(8, day(12), 'Assemblea di classe', null, { author: 'Rossi Giorgio' }),
    event(9, day(19), 'Interrogazione su Cicerone, latino', null, { author: 'Bianchi Laura' }),
  ]);
  assert.equal(list[1].subjectName, 'Matematica');
  assert.equal(list[2].subjectName, 'Storia');
  assert.equal(list[3].subjectId, latin.id);
  assert.equal(list[4].subjectId, latin.id);
  assert.equal(list[5].subjectName, null);
  assert.equal(list[5].title, 'Italiano o Latino');
  assert.equal(list[6].subjectId, art.id);
  assert.equal(list[7].subjectId, pe.id);
  assert.equal(list[8].subjectName, null);
  assert.equal(list[9].subjectId, latin.id);
  assert.equal(list[1].smart.subjectInferred, true);
});

test('mai il nome del docente al posto della materia', () => {
  const civics = subject(120, 'Educazione civica', 'Rossi Giorgio', 'Bianchi Laura');
  const physics = subject(104, 'Fisica', 'Rossi Giorgio');
  const title = (e, own, { lessons = [], correction = null } = {}) => readAgenda([e], smartContext({
    today, subjects: own, corrections: new Map(correction ? [[e.id, correction]] : []), lessons: () => lessons,
  }))[0].title;
  const taught = (s, topic, author = s.teachers[0]) => lesson({ on: plus(today, -3), subject: s, author, topic });
  const giorgio = { author: 'Rossi Giorgio' };
  const pages = event(1, day(13), 'Studiare da pag 141 a pag 146\nPag 158 ex 34,37,43', null, giorgio);
  // Educazione civica ce l'hanno in tanti: conta solo se il testo la nomina.
  assert.equal(title(pages, [math, civics]), 'Matematica');
  assert.equal(title(event(2, day(13), 'Educazione civica: leggere pag. 30', null, giorgio), [math, civics]), 'Educazione civica');
  // Con due materie vere e nessun indizio si mostrano tutte e due, finché l'utente non sceglie.
  assert.equal(title(pages, [math, physics, civics]), 'Matematica o Fisica');
  assert.equal(title(pages, [math, physics, civics], { correction: { subjectId: physics.id } }), 'Fisica');
  // "Geometria" è matematica, e ciò di cui si è parlato a lezione dice il resto.
  assert.equal(title(event(3, day(13), 'Geometria Pag 155 ex 15,16', null, giorgio), [math, physics]), 'Matematica');
  const lessons = [taught(italian, 'Subordinate temporali e causali'), taught(latin, 'Il participio')];
  assert.equal(title(event(4, day(13), 'Grammatica: subordinate temporali es. 37 p. 645', null, { author: 'Bianchi Laura' }), [italian, latin], { lessons }), 'Italiano');
  // Un secondo nome scritto solo da una parte, o un docente che il registro non elenca tra quelli delle materie.
  assert.equal(title(event(5, day(13), 'Es. 3 pag. 4', null, { author: 'Rossi Giorgio Maria' }), [math]), 'Matematica');
  const signed = [taught(history, 'Napoleone', 'Neri Piero'), taught(history, 'Napoleone', 'Neri Piero')];
  assert.equal(title(event(6, day(13), 'Studiare pag. 90', null, { author: 'Neri Piero' }), [history], { lessons: signed }), 'Storia');
});

test('una verifica senza materia trova la sua lezione', () => {
  const matched = (e) => [...matchTests([e], entries(day(13))).matched.keys()];
  assert.deepEqual(matched(read([event(1, day(13), 'Verifica scritta', null, { author: 'Rossi Giorgio' })])[1]), ['3-0']);
  // L'ora scritta nel testo sceglie tra le due ore di matematica.
  assert.deepEqual(matched(read([event(2, day(13), 'Verifica alla seconda ora', math)])[2]), ['3-1']);
  // Senza materia né docente basta l'ora.
  assert.deepEqual(matched(read([event(3, day(13), 'Verifica alla terza ora')])[3]), ['3-2']);
  // Come prima della 4.2 quando il testo non dice nulla in più.
  assert.deepEqual(matched(event(4, day(13), 'Verifica', math)), ['3-0']);
});

test('propone il giorno con la lezione', () => {
  // Martedì non c'è matematica: il giorno più vicino è mercoledì.
  const asked = read([event(1, day(12), 'Verifica di matematica', math)])[1];
  assert.equal(asked.smart.question.type, 'isOnDay');
  assert.equal(asked.smart.question.lesson, true);
  sameDay(asked.smart.question.day, day(13));
  sameDay(asked.day, day(12));
  assert.equal(read([event(1, day(13), 'Verifica di matematica', math)])[1].smart ?? null, null);
  // Senza orario non propone nulla.
  assert.equal(read([event(1, day(12), 'Verifica di matematica', math)], { timetable: false })[1].smart ?? null, null);
  // Risposte: sposta, oppure resta.
  const moved = read([event(1, day(12), 'Verifica', math)], { corrections: { 1: { day: day(13) } } })[1];
  sameDay(moved.day, day(13));
  assert.equal(moved.smart.change.type, 'movedFrom');
  sameDay(moved.smart.change.from, day(12));
  assert.equal(smartCaption(moved), 'Spostata da te · sul registro è il 12 gennaio');
  const kept = read([event(1, day(12), 'Verifica', math)], { corrections: { 1: { day: day(12) } } })[1];
  assert.equal(kept.smart.question, null);
  sameDay(kept.day, day(12));
});

test('una verifica spostata cambia giorno', () => {
  const list = read([event(1, day(13), 'Verifica di matematica', math), event(2, day(11), 'La verifica del 13 è spostata al 20', math)]);
  sameDay(list[1].day, day(20));
  assert.equal(list[1].kind, 'test');
  assert.equal(smartCaption(list[1]), 'Spostata dal 13 gennaio');
  assert.equal(list[2].kind, 'event');
  sameDay(list[2].day, day(11));
  assert.equal(smartCaption(list[2]), 'Avviso: verifica spostata al 20 gennaio');
});

test('se il registro ha già la verifica nuova, la vecchia è segnata come spostata', () => {
  const list = read([event(1, day(13), 'Verifica di matematica', math), event(2, day(20), 'Verifica di matematica', math), event(3, day(11), 'Verifica spostata dal 13 al 20', math)]);
  assert.equal(list[1].kind, 'event');
  sameDay(list[1].day, day(13));
  assert.equal(list[1].smart.change.type, 'movedTo');
  sameDay(list[1].smart.change.to, day(20));
  assert.equal(list[2].kind, 'test');
  assert.equal(list[2].smart.change.type, 'movedFrom');
  sameDay(list[2].smart.change.from, day(13));
  // Scritto nel giorno nuovo.
  const onNewDay = read([event(1, day(13), 'Verifica di matematica', math), event(2, day(20), 'Verifica di matematica spostata dal 13', math)]);
  assert.equal(onNewDay[1].kind, 'event');
  assert.equal(onNewDay[2].kind, 'test');
  sameDay(onNewDay[2].day, day(20));
});

test('verifica annullata, rinviata o corretta nello stesso evento', () => {
  const cancelled = read([event(1, day(13), 'Verifica di storia', history), event(2, day(11), 'La verifica di storia è annullata', history)]);
  assert.equal(cancelled[1].kind, 'event');
  assert.equal(cancelled[1].smart.change.type, 'cancelled');
  const own = read([event(1, day(13), 'Verifica di storia ANNULLATA', history)])[1];
  assert.equal(own.smart.change.type, 'cancelled');
  assert.equal(own.kind, 'event');
  assert.equal(read([event(1, day(13), 'Verifica di storia rinviata a data da destinarsi', history)])[1].smart.change.type, 'postponed');
  const rewritten = read([event(1, day(13), 'Verifica di storia spostata al 18', history)])[1];
  sameDay(rewritten.day, day(18));
  assert.equal(rewritten.kind, 'test');
});

test('con due verifiche possibili non tocca nulla', () => {
  const list = read([event(1, day(13), 'Verifica di matematica', math), event(2, day(15), 'Interrogazioni', math), event(3, day(11), 'Verifica rinviata', math)]);
  assert.equal(list[1].kind, 'test');
  assert.equal(list[2].kind, 'test');
  sameDay(list[1].day, day(13));
  // Un'altra materia non c'entra.
  const other = read([event(1, day(13), 'Verifica di storia', history), event(2, day(11), 'Verifica del 13 annullata', math)]);
  assert.equal(other[1].kind, 'test');
  assert.equal(other[1].smart ?? null, null);
});

test('il giorno scritto nel testo', () => {
  const asks = read([event(1, day(11), 'Verifica di matematica mercoledì 20', math)])[1];
  assert.equal(asks.smart.question.type, 'isOnDay');
  assert.equal(asks.smart.question.lesson, false);
  sameDay(asks.smart.question.day, day(20));
  // Se quel giorno la verifica c'è già, è solo un avviso.
  const notice = read([event(1, day(11), 'Verifica di matematica mercoledì 20', math), event(2, day(20), 'Verifica', math)]);
  assert.equal(notice[1].kind, 'event');
  assert.equal(notice[2].kind, 'test');
});

test("le correzioni dell'utente vincono", () => {
  const raw = event(1, day(13), 'Correzione della verifica', math);
  assert.equal(raw.kind, 'test');
  assert.equal(read([raw])[1].kind, 'event');
  const asIs = read([raw], { corrections: { 1: { asIs: true } } })[1];
  assert.equal(asIs.kind, 'test');
  assert.equal(smartCaption(asIs), "Com'è sul registro");
  const chosen = read([raw], { corrections: { 1: { kind: 'homework' } } })[1];
  assert.equal(chosen.kind, 'homework');
  assert.equal(smartCaption(chosen), 'Corretto da te · sul registro è una verifica');
});

test('il modello decide solo dove le regole non sono sicure', () => {
  const doubtful = event(1, day(13), 'Orale', math);
  assert.equal(read([doubtful])[1].smart.question.type, 'isTest');
  const guessed = read([doubtful], { guesses: { 1: 'test' } })[1];
  assert.equal(guessed.kind, 'test');
  assert.equal(smartCaption(guessed), 'Riconosciuto dal modello · sul registro è un evento');
  const sure = event(2, day(13), 'Correzione della verifica', math);
  assert.equal(read([sure], { guesses: { 2: 'test' } })[2].kind, 'event');
});

test("chi non ha bisogno di niente resta com'era", () => {
  const plain = [
    event(1, day(13), 'Verifica di matematica', math), event(2, day(13), 'Esercizi pag. 20', math, { code: 'AGHW' }), event(3, day(13), 'Uscita didattica', null, { author: 'Rossi Giorgio' }),
  ];
  const list = read(plain);
  plain.forEach((e) => assert.equal(list[e.id], e));
});

test('articoli davanti ai giorni', () => {
  assert.equal(elided('Spostata dal 8 gennaio'), "Spostata dall'8 gennaio");
  assert.equal(elided('spostata al 11 gennaio'), "spostata all'11 gennaio");
  assert.equal(elided('Spostata dal 18 gennaio'), 'Spostata dal 18 gennaio');
});

test('al modello vanno solo i dubbi', () => {
  const monday = date(2026, 12, 14);
  const own = [math, history];
  const of = (id, text, s = math, author = 'Rossi Giorgio') => event(id, monday, text, s, { author });
  const doubt = of(1, "Orale sulla guerra dei Trent'anni", history);
  const terse = of(2, 'Dante, canti I-III', history);
  const rest = [of(3, 'Verifica scritta sui logaritmi'), of(4, 'Assemblea di istituto', null, 'Segreteria'), of(5, 'La verifica è rinviata')];
  const context = (fields = {}) => smartContext({ today: monday, subjects: own, ...fields });
  assert.deepEqual(uncertainEvents([doubt, terse, ...rest], context()).map((u) => [u.event.id, u.asksTest]), [[1, true], [2, false]]);
  assert.equal(uncertainEvents([doubt], context({ corrections: new Map([[1, { kind: 'event' }]]) })).length, 0, "Ciò che ha deciso l'utente non si chiede");
  // La risposta del modello vale finché l'utente non dice altro.
  const answered = readAgenda([doubt, terse], context({ guesses: new Map([[1, 'test'], [2, 'homework']]) }));
  assert.deepEqual(answered.map((e) => e.kind), ['test', 'homework']);
  assert.ok(answered.every((e) => e.smart.source === 'model' && !e.smart.question));
  // Dove il testo non parla di una prova, il modello non può inventarla.
  assert.equal(readAgenda([terse], context({ guesses: new Map([[2, 'test']]) }))[0].kind, 'event');
});
