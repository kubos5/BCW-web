import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { day } from './helpers.js';
import { Reminders } from '../../js/reminders.js';
import { isDeadline, noticeDateShort, noticeDateTitle, noticeDateWhen, readNotice } from '../../js/smart/notice-reader.js';
import { reminderEvent } from '../../js/smart/notices.js';
import { pdfText } from '../../js/smart/pdf-text.js';
import { dayKey } from '../../js/util.js';

// Le scadenze dalle circolari: frasi come le scrivono le segreterie, con date che contano e date che no.

const published = day(2027, 1, 12);
const read = (text, title = 'Circolare', on = published) => readNotice(title, [text], on);
const short = (d) => `${d.getDate()}/${d.getMonth() + 1}`;
const time = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
/** "20/1 Da pagare € 25", una riga per data. */
const lines = (text, title, on) => read(text, title, on).dates.map((d) => `${short(d.day)}${d.to ? `-${short(d.to)}` : ''}${d.time != null ? ` ${time(d.time)}` : ''} ${d.title}${d.amount ? ` ${d.amount}` : ''}`);
const check = (expected, ...args) => assert.deepEqual(lines(...args), expected);

const trip = `Milano, 12 gennaio 2027
Prot. n. 1234/C27 del 11/01/2027
Agli studenti e alle famiglie delle classi terze
Oggetto: uscita didattica al Museo della Scienza
Si comunica che venerdì 29 gennaio 2027 le classi terze parteciperanno all'uscita didattica al Museo della Scienza e della Tecnologia. La quota di partecipazione è di € 25,00 e va versata tramite PagoPA entro il 20 gennaio 2027.
L'autorizzazione firmata va consegnata al coordinatore entro e non oltre lunedì 18 gennaio.
Il Dirigente scolastico`;
const tripDates = ['18/1 Da consegnare', '20/1 Da pagare € 25', '29/1 Uscita didattica'];

test('uscita', () => {
  check(tripDates, trip, 'Circ. 45 – Uscita didattica al Museo della Scienza');
  const [first, second] = read(trip).dates;
  assert.equal(first.quote, "L'autorizzazione firmata va consegnata al coordinatore entro e non oltre lunedì 18 gennaio");
  assert.equal(noticeDateWhen(first), 'Entro lunedì 18 gennaio');
  assert.equal(noticeDateShort(first), 'Entro 18 gen');
  assert.equal(noticeDateTitle(second), 'Da pagare · € 25');
});

test('scadenze', () => {
  check(['22/1 12:00 Adesione'], 'Le adesioni devono pervenire in segreteria... Chi è interessato può iscriversi compilando il modulo Google entro le ore 12:00 di venerdì 22 gennaio.');
  check(['30/1 Adesione'], 'Le iscrizioni ai corsi pomeridiani sono aperte dal 18 al 30 gennaio.');
  check(['10/2 Da pagare € 100', '10/3 Da pagare € 250,50'], "L'acconto di € 100 va versato entro il 10 febbraio, il saldo di 250,50 euro entro il 10 marzo.");
  check(['5/2 Da consegnare'], 'Si prega di riconsegnare il tagliando firmato. Scadenza per la consegna del tagliando: 05/02/2027.');
  check(['31/1 Scadenza'], 'Il termine ultimo è fissato al 31 gennaio.');
  check(['15/5 Da pagare'], 'Il contributo volontario va versato entro il 15 maggio.', 'Circolare', day(2026, 10, 10));
  check(['20/1 Da consegnare', '22/1 Da pagare € 25', '29/1 Uscita didattica'], "Chi partecipa all'uscita del 29 gennaio deve consegnare l'autorizzazione entro il 20 gennaio e versare 25 euro entro il 22.");
});

test('appuntamenti', () => {
  check(['22/1 Sciopero'], "Si informa che per l'intera giornata del 22 gennaio 2027 è stato proclamato uno sciopero del personale docente e ATA.", 'Sciopero del comparto scuola');
  check(['21/1 15:00 Colloqui'], 'I colloqui generali con le famiglie si terranno giovedì 21 gennaio dalle ore 15:00 alle ore 18:00.');
  check(["8/2-12/2 Viaggio d'istruzione"], "Il viaggio d'istruzione a Praga si svolgerà dall'8 al 12 febbraio 2027.");
  check(["8/2-12/2 Viaggio d'istruzione"], 'Gita sulla neve da lunedì 8 a venerdì 12 febbraio: seguirà il programma.');
  check(['26/1 10:00 Gara'], 'La prima fase si svolgerà il 26 gennaio alle ore 10 in aula magna.', 'Olimpiadi di matematica');
  assert.deepEqual(lines('Venerdì 5 febbraio le lezioni termineranno alle ore 11:00.').map((l) => l.replace(' 11:00', '')), ['5/2 Uscita anticipata']);
  check(['8/2-9/2 Niente lezioni'], 'Si ricorda la sospensione delle lezioni dal 8 al 9 febbraio per il carnevale.');
});

test('date che non contano', () => {
  check([], 'Vista la circolare n. 12 del 10 novembre e il D.M. 5 febbraio 1998, si ricorda il divieto di fumo.');
  check([], "Roma, lì 13/01/2027\nIl decreto del 3 marzo 2026 resta valido per l'a.s. 2026/27.");
  check([], 'Le verifiche si svolgono di norma il sabato. Gli alunni escono alle 13.15, esercizi 12/13.');
  check([], 'Il ritiro va fatto entro 5 giorni dalla comunicazione.');
  // Una data che le regole non sanno spiegare resta un dubbio, non una scadenza.
  const reading = read('Le famiglie riceveranno maggiori informazioni sul progetto lettura il 28 gennaio attraverso il sito della scuola.');
  assert.equal(reading.dates.length, 0);
  assert.deepEqual(reading.doubts.map((d) => dayKey(d.day)), ['2027-01-28']);
});

// Frasi scritte sul modello delle circolari di tutti i giorni: titoli, elenchi, periodi, orari, più importi.
test('altre circolari', () => {
  check(['23/1 Adesione', '1/2 Corso'], 'Si informano gli studenti che sono aperte le iscrizioni ai corsi Cambridge. I corsi avranno inizio lunedì 1 febbraio 2027 e termineranno il 30 aprile. Le domande dovranno essere inviate entro sabato 23 gennaio a segreteria@example.it.');
  check(['26/1 Assemblea'], "Martedì 26 gennaio p.v. è indetta l'assemblea d'istituto. Al termine dell'assemblea gli studenti potranno lasciare la scuola.");
  check(['8/2 Niente lezioni', '9/2 Niente lezioni', '10/2 Rientro a scuola'], 'Come da delibera del Consiglio di Istituto del 28 giugno 2026, le lezioni saranno sospese lunedì 8 e martedì 9 febbraio 2027. Le lezioni riprenderanno mercoledì 10 febbraio.');
  check(['15/2 Da pagare € 230', '10/3 18:00 Riunione', "15/3-19/3 Viaggio d'istruzione"], "I partecipanti al viaggio d'istruzione a Vienna (15-19 marzo 2027) sono invitati a versare il saldo di € 230,00 entro e non oltre il 15/02/2027. Riunione informativa il 10 marzo alle ore 18:00 in aula magna.");
  check(['10/2 20:00 Adesione'], 'Le iscrizioni alle classi prime si effettuano dalle ore 8:00 del 13 gennaio alle ore 20:00 del 10 febbraio 2027 sul portale Unica.');
  check(['18/1 Da pagare € 14', '21/1 Spettacolo'], 'Le classi 3A e 3B si recheranno al Teatro Carcano il 21/01. Costo del biglietto 14 €. La quota va consegnata al rappresentante di classe entro lunedì.');
  check(['1/3-31/3 Prove Invalsi'], 'Le prove si svolgeranno dal 1° al 31 marzo 2027.', 'Prove INVALSI');
  check(['28/2 Da pagare'], 'Il termine per il versamento della quota assicurativa di € 7,50 e del contributo di € 80,00 è fissato al 28/02/2027.');
});

test('promemoria', () => {
  const [handIn, , visit] = read(trip).dates;
  const reminder = (date, noticeTitle = 'Circ. 45 – Uscita didattica') => reminderEvent({ noticeID: 5000, noticeTitle, date });
  assert.deepEqual(Reminders.content([reminder(handIn)], false), { title: 'Entro domani: da consegnare', body: 'Circ. 45 – Uscita didattica' });
  assert.equal(Reminders.content([reminder(handIn)], true).title, 'Domani: 1 promemoria della Bacheca');
  assert.equal(Reminders.content([reminder(visit)], false).title, 'Domani: uscita didattica');
  const homework = { kind: 'homework', title: 'Fisica', notes: 'Esercizi' };
  assert.deepEqual(Reminders.content([homework, reminder(handIn, 'Circ. 45')], false), { title: 'Compiti per domani', body: 'Fisica: Esercizi\nDa consegnare: Circ. 45' });
  assert.equal(Reminders.content([{ ...homework, kind: 'test' }, homework, reminder(handIn)], true).title, 'Domani: 1 verifica, 1 compito e 1 promemoria della Bacheca');
  // Ogni data ha il suo promemoria, anche nella stessa circolare.
  assert.equal(new Set(read(trip).dates.map((d) => reminder(d).id)).size, 3);
});

test('ora e frase lunga', () => {
  const long = "Si comunica a tutti gli studenti delle classi quarte e quinte interessati ai percorsi per le competenze trasversali e per l'orientamento, compresi quelli che hanno già partecipato lo scorso anno alle attività proposte dai partner, che le domande vanno presentate entro le ore 13.30 del 3 febbraio 2027 all'indirizzo di posta della segreteria didattica";
  const [d, ...others] = read(long).dates;
  assert.equal(others.length, 0);
  assert.equal(d.time, 13 * 60 + 30);
  assert.ok(isDeadline(d) && d.quote.length <= 224 && d.quote.startsWith('…') && d.quote.includes('3 febbraio 2027'), d.quote);
});

// I PDF: uno scritto da LibreOffice (caratteri con la loro tabella) e uno con i caratteri semplici.
test('circolari in PDF', () => {
  const file = (name) => new Uint8Array(readFileSync(new URL(`../resources/${name}`, import.meta.url)));
  for (const name of ['circolare-libreoffice.pdf', 'circolare-semplice.pdf']) {
    const text = pdfText(file(name));
    assert.ok(text.includes('Oggetto: uscita didattica al Museo della Scienza\n'), text);
    check(['18/1 Da consegnare', '20/1 Da pagare € 25', '29/1 Uscita didattica'], text);
  }
  assert.ok(pdfText(file('circolare-semplice.pdf')).includes('prof.ssa Perché Città'), 'Le lettere con l\'accento');
  // Un file .p7m è il PDF dentro alla busta della firma.
  const signed = new Uint8Array([...Buffer.from('0\u0082\u0001busta', 'latin1'), ...file('circolare-libreoffice.pdf'), ...Buffer.from('firma obj endobj')]);
  assert.ok(pdfText(signed).includes('entro e non oltre lunedì 18 gennaio'));
});

test('PDF rovinati', () => {
  const text = (s) => pdfText(new TextEncoder().encode(s));
  assert.equal(text(''), '');
  assert.equal(text('Non è un PDF'), '');
  assert.equal(text('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 1 0 R/Kids[1 0 R]>>endobj trailer<</Root 1 0 R>>'), '');
  const good = readFileSync(new URL('../resources/circolare-libreoffice.pdf', import.meta.url));
  let seed = 7;
  const random = (n) => {
    seed = (seed * 48271) % 2147483647;
    return seed % n;
  };
  for (let round = 0; round < 150; round += 1) {
    const bytes = new Uint8Array(good.subarray(0, round % 3 ? good.length : random(good.length)));
    for (let i = random(60); i >= 0; i -= 1) if (bytes.length) bytes[random(bytes.length)] = random(256);
    assert.equal(typeof pdfText(bytes), 'string');
  }
});
