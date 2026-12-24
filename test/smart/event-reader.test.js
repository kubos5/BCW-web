import assert from 'node:assert/strict';
import test from 'node:test';
import { agendaEvent, day } from './helpers.js';
import { readEvent, verdict } from '../../js/smart/event-reader.js';
import { ruleText, SmartDates, smartHours } from '../../js/smart/text.js';
import { dayKey } from '../../js/util.js';

// Le frasi dei docenti, come si trovano nell'agenda, e come devono essere lette dalle sole regole.

const tuesday = day(2027, 1, 12);
const math = { id: 103, name: 'Matematica' };

function read(text, { code = 'AGNT', subject = true } = {}) {
  const e = agendaEvent({ id: 1, on: tuesday, text, code, subject: subject ? math : null, author: 'Rossi Giorgio', hour: 9 });
  return verdict(readEvent(e.notes, e.code, e.day), e.code, e.kind, subject);
}

function check(expected, texts, options) {
  const wrong = texts.map((t) => [t, read(t, options)]).filter(([, v]) => v.kind !== expected || v.question).map(([t, v]) => `«${t}» → ${v.kind}${v.question ? ' (chiede)' : ''}`);
  assert.equal(wrong.length, 0, `Attesi ${expected}:\n${wrong.join('\n')}`);
}

function checkAsks(texts, options) {
  const wrong = texts.map((t) => [t, read(t, options)]).filter(([, v]) => !v.question).map(([t, v]) => `«${t}» → ${v.kind} senza chiedere`);
  assert.equal(wrong.length, 0, wrong.join('\n'));
}

test('verifiche e interrogazioni', () => {
  check('test', [
    'Verifica di matematica', 'VERIFICA SCRITTA: equazioni di secondo grado', 'Verif. sui logaritmi', 'verifica orale', 'Verifiche orali',
    'Compito in classe', 'Compito di matematica su cap. 3 e 4', 'Tema in classe', 'Versione in classe di Cicerone', 'Dettato in classe',
    'Interrogazioni programmate: Rossi, Bianchi', 'Interrogazione', 'Interrogati: Verdi, Neri, Gialli pag. 20-30', 'Interrogo i volontari',
    'Interrogherò chi manca', 'Test sul capitolo 5', 'Test', 'TEST DI GRAMMATICA', "Test d'ingresso", 'Prova scritta', 'Prova orale',
    'Prova pratica di laboratorio', 'Prova strutturata sui moduli 1 e 2', 'Prove parallele', 'Prova comune di matematica', 'Prova di recupero',
    'Prova di matematica', 'Simulazione prima prova', 'Prima prova scritta comune', "Simulazione della seconda prova dell'esame di Stato",
    'Simulazione 2ª prova', 'Simulazione del colloquio orale', 'Written test unit 4', 'Reading test', 'Listening exam', 'Klassenarbeit',
    'Quiz valutato sulla cellula', 'Orale di storia', 'Scritto di latino', 'Studiare cap. 3 e 4\nVerifica scritta alla terza ora',
    'Portare la calcolatrice. Verifica', 'Verifica di disegno: portare squadra e compasso', 'Verifica: ripassare tutto il programma',
    'Recupero verifica di matematica per gli assenti', 'Ricordo la verifica capitoli 1-3', 'Verifica (recupero assenti)',
    'Verifica formativa sulle disequazioni', 'Tema', 'Tema di italiano', 'TEMA ARGOMENTATIVO', 'Tema su Manzoni', 'Compito', 'Compito matematica',
    'Compito sulle disequazioni', 'Prova sui verbi irregolari', 'Verifica pag. 30-45 ed esercizi', 'Interrogazione da pag 20 a pag 30',
  ]);
});

// Pagine ed esercizi, comunque siano scritti, sono un compito: le prime due un modello le leggeva come verifiche.
test('pagine ed esercizi sono compiti', () => {
  check('homework', [
    'Geometria Pag 155 ex 15,16', 'Grammatica: subordinate temporali, causali e finali es. 37 p. 645 ess. 42, 43 e 49 pp. 651-653',
    'Studiare da pag 141 a pag 146\nPag 158 ex 34,37,43,44,47,55', 'Esercizi in preparazione alla verifica: dal 24 al 28, 37, dal 44 al 48, 51',
    'Algebra es 12-15', 'Storia cap. 5 e 6', 'Unità 3 pagine 40-42', 'Letteratura pp.120-125', 'Analisi logica: eserc. n. 4 e 5', 'Versione n. 12',
    'Per casa la scheda sui volumi', 'Correzione della verifica. Per casa es. 5 pag. 90', 'Tema da consegnare pag. 12', 'Compito sul libro pag. 30',
    'Compito pag. 23 n. 4', 'Ripasso cap. 3', 'Argomenti da studiare: pag. 30',
  ]);
  // Anche se BCW non sa di che materia sono.
  check('homework', ['Pag 155 ex 15,16', 'Es. 37 e 38 p. 645'], { subject: false });
  // Una lezione raccontata, un'aula o una classe non sono compiti.
  check('event', [
    'Spiegazione cap. 5, pag. 90-95', 'Correzione esercizi pag. 30', 'Lezione in aula 12', 'Assemblea con la ex 5C', 'Uscita didattica, ritrovo ore 8 al binario 3',
  ]);
  checkAsks(['Orale da pag. 20 a pag. 30']);
});

test('eventi che nominano una verifica senza esserlo', () => {
  check('event', [
    'Correzione della verifica', 'Correzione verifica di matematica', 'Riconsegna delle verifiche', 'Consegna verifiche corrette',
    'Restituzione compiti in classe', 'Visione della verifica', 'Risultati della verifica', 'Simulazione di evacuazione', 'Prova di evacuazione',
    'Prova evacuazione ore 10', 'Prova generale dello spettacolo di Natale', 'Esame Cambridge B2 First', 'Esami di certificazione DELF',
    "Test di ammissione all'università", 'Test di orientamento', 'Prove INVALSI', 'Verificare di aver restituito i moduli',
    'Verifica dei documenti per la gita', 'Assemblea di classe', 'Esercitazione in vista della verifica', 'Ripasso in vista della verifica',
    'Spiegazione per la verifica', 'Riportare la verifica firmata', 'Verifica da far firmare ai genitori', 'Colloqui con i genitori',
    'Corso di recupero di matematica', 'Sportello di recupero', 'Uscita didattica', 'Calendario delle verifiche del pentamestre',
    "Commissione d'esame: incontro informativo", 'Consiglio di classe', 'Tampone: test antigenico',
  ]);
});

test('compiti segnati come eventi o come verifiche', () => {
  check('homework', [
    'Studiare per la verifica', 'Studiare in vista della verifica di venerdì', "Ripassare per l'interrogazione",
    'Esercizi in preparazione alla verifica', 'Esercizi pag. 34 n. 5, 6, 7', 'Es. 12 a pag. 40', 'Leggere il capitolo 5', 'Compiti: pag 23',
    'Completare la scheda', 'Portare il libro di testo', 'Finire gli esercizi iniziati in classe', 'Studiare da pag. 100 a pag. 120',
    'Tradurre la versione n. 12', 'Consegnare la relazione di laboratorio', 'Preparare la verifica', 'Guardare il video su YouTube',
    'Ripassare gli argomenti della verifica', 'Correggere gli errori della verifica', 'Per lunedì: leggere il canto V',
    'Studiare cap. 4. Correzione verifica',
  ]);
});

test('moduli e quote restano eventi', () => {
  check('event', ["Portare l'autorizzazione firmata", 'Consegnare il modulo per la gita', 'Consegnare la quota di 20 euro', 'Portare i documenti per lo stage']);
});

test('i compiti del registro diventano verifiche solo se lo sono per prima cosa', () => {
  check('test', ['Verifica sui logaritmi', 'Compito in classe di matematica', 'Interrogazione'], { code: 'AGHW' });
  check('homework', ['Studiare per la verifica', 'Esercizi pag. 30', 'Correzione della verifica a casa', 'Ripassare', 'Studiare cap 4'], { code: 'AGHW' });
  checkAsks(['Studiare cap. 3, verifica'], { code: 'AGHW' });
});

test('se non è sicura chiede', () => {
  checkAsks([
    'Orale', 'Scritto', 'Recupero', 'Presentazioni orali', 'Esposizione dei gruppi', 'Quiz', 'Listening', 'Valutazione', 'Prova', 'Compito di realtà',
    'Esame', 'Simulazione', 'Attività con voto', 'Argomenti della verifica: cap. 1-3',
  ]);
});

test('senza una materia non chiede e non inventa compiti', () => {
  const options = { subject: false };
  assert.equal(read('Orale', options).kind, 'event');
  assert.ok(!read('Orale', options).question);
  assert.equal(read('Portare la merenda', options).kind, 'event');
  // Una verifica scritta chiaramente lo è comunque.
  assert.equal(read('Verifica di storia', options).kind, 'test');
});

const change = (text) => readEvent(text, 'AGNT', tuesday).change;

test('spostamenti e annullamenti', () => {
  const d = (month, n) => dayKey(day(2027, month, n));
  const moved = (from, to) => ({ cancelled: false, from, to });
  const cancelled = (from) => ({ cancelled: true, from, to: null });
  const cases = {
    'La verifica del 12 è spostata al 19': moved(d(1, 12), d(1, 19)),
    'Verifica spostata dal 12 al 19 gennaio': moved(d(1, 12), d(1, 19)),
    'Verifica di matematica spostata al 19/01': moved(null, d(1, 19)),
    'Verifica rinviata a giovedì': moved(null, d(1, 14)),
    "L'interrogazione di giovedì 14 è rimandata a lunedì 18": moved(d(1, 14), d(1, 18)),
    'Verifica rinviata a data da destinarsi': moved(null, null),
    'Verifica annullata': cancelled(null),
    'La verifica del 14 è annullata': cancelled(d(1, 14)),
    'La verifica del 14 non si farà ma sarà recuperata il 20': moved(d(1, 14), d(1, 20)),
    'Compito in classe del 28 posticipato al 3 febbraio': moved(d(1, 28), d(2, 3)),
    'La verifica prevista per il 12 si terrà il 15': moved(d(1, 12), d(1, 15)),
    'Verifica di storia.\nRinviata al 19': moved(null, d(1, 19)),
    'Non ci sarà la verifica': cancelled(null),
  };
  const key = (x) => (x ? dayKey(x) : null);
  for (const [text, expected] of Object.entries(cases)) {
    const c = change(text);
    assert.deepEqual(c && { cancelled: c.cancelled, from: key(c.from), to: key(c.to) }, expected, text);
  }
});

test('non sono spostamenti', () => {
  for (const t of [
    'Uscita anticipata alle 12, verifica di storia', 'Verifica di storia', 'Correzione della verifica spostata', 'Lezione sospesa per sciopero',
    'Verifica sulla guerra fredda e il disarmo del 1987',
  ]) assert.equal(change(t) ?? null, null, t);
});

test('la data scritta accanto alla verifica', () => {
  const announced = (t) => {
    const d = readEvent(t, 'AGNT', tuesday).announcedDay;
    return d ? dayKey(d) : null;
  };
  assert.equal(announced('Verifica di storia il 20 gennaio'), '2027-01-20');
  assert.equal(announced('Mercoledì 20: verifica di storia'), '2027-01-20');
  for (const t of ['Verifica di storia il 12 gennaio', 'Verifica di storia: argomenti dal 15 dicembre', 'Verifica sulla Shoah e il 27 gennaio 1945', 'Verifica pag. 20-30, es. 3/4']) assert.equal(announced(t), null, t);
});

test('le ore della giornata', () => {
  const hours = (t) => smartHours(ruleText(t));
  const some = (list = [], fromEnd = 0, minute = null) => ({ fromStart: list, fromEnd, minute });
  const cases = {
    'Verifica alla terza ora': some([3]), 'Verifica 3ª ora': some([3]), 'Compito in classe 2ª e 3ª ora': some([2, 3]), 'III ora: verifica': some([3]),
    'Verifica nelle prime due ore': some([1, 2]), 'Tema nelle ultime due ore': some([], 2), "Interrogazione all'ultima ora": some([], 1),
    'Verifica ore 10:10': some([], 0, 610), 'Verifica alle 9': some([], 0, 540), "Verifica di un'ora": null, 'Verifica pag. 10': null,
  };
  for (const [text, expected] of Object.entries(cases)) assert.deepEqual(hours(text), expected, text);
});

const found = (text, on = tuesday) => SmartDates.find(ruleText(text), on);
const days = (text, on) => found(text, on).map((d) => dayKey(d.from).slice(5));

test('date in italiano', () => {
  const cases = {
    'al 19': ['01-19'], 'il 19/01': ['01-19'], 'martedì 19 gennaio': ['01-19'], '19 gen.': ['01-19'], '1° febbraio': ['02-01'], 'primo febbraio': ['02-01'],
    giovedì: ['01-14'], 'martedì prossimo': ['01-19'], 'martedì scorso': ['01-05'], 'domani o dopodomani': ['01-13', '01-14'], 'dal 12 al 19': ['01-12', '01-19'],
    'il 22 dicembre': ['12-22'], 'a lunedì 18': ['01-18'],
  };
  for (const [text, expected] of Object.entries(cases)) assert.deepEqual(days(text), expected, text);
  // Il giorno più vicino, anche nel mese dopo.
  assert.deepEqual(days('al 3', day(2027, 1, 28)), ['02-03']);
  assert.equal(dayKey(found('15/01/2028')[0].from), '2028-01-15');
});

test('numeri che non sono date', () => {
  for (const t of [
    'pag. 12', 'es. 3/4', 'pag. 20 es. 3/4 e 5/6', 'alle 8:30', 'cap. 3 e 4', 'il 50% dei punti', '20 pagine', 'la 3ª ora', '20 euro', 'del 1987', 'ore 10.30',
  ]) assert.deepEqual(days(t), [], t);
});

test('preposizioni', () => {
  assert.deepEqual(found('Consegnare entro lunedì 18 gennaio il modulo del 5 gennaio').map((d) => d.preposition), ['entro', 'del']);
});
