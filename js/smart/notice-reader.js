// Cerca nelle circolari le scadenze (moduli, pagamenti, adesioni) e gli appuntamenti. Le frasi con una data si dividono
// per ciò che dicono: "entro", "scadenza" e simili fanno una scadenza, le parole di ciò che succede a scuola un
// appuntamento. La data della circolare, quelle di leggi e protocolli e quelle passate non contano.
// Da `NoticeReader.kt` di BCW per Android.

import { addDays, capFirst, dayKey, fmt, schoolYear, startOfDay } from '../util.js';
import { findAll, findFirst, ruleText, sameDay, sentences, SmartDates, words } from './text.js';

/** Che cosa chiede una circolare per una data. */
export const NoticeAction = {
  pay: { title: 'Da pagare', icon: 'euro' },
  handIn: { title: 'Da consegnare', icon: 'signature' },
  join: { title: 'Adesione', icon: 'thumbsUp' },
  due: { title: 'Scadenza', icon: 'hourglass' },
  event: { title: 'Appuntamento', icon: 'calendar' },
};
const actionOrder = Object.keys(NoticeAction);
export const isDeadline = (d) => d.action !== 'event';

/*
 * Una data che conta trovata in una circolare: { day, to (l'ultimo giorno, per ciò che ne dura più di uno), time (minuti
 * dalla mezzanotte, o null), action, title ("Da pagare", "Uscita didattica", "Sciopero"…), amount ("€ 25", com'è scritto),
 * quote (la frase della circolare: chi legge deve poter controllare) }.
 */
export const noticeDateTitle = (d) => [d.title, d.amount].filter(Boolean).join(' · ');

const clockText = (minute) => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;

/** "Entro mercoledì 20 gennaio alle 12:00", "Venerdì 29 gennaio", "Dal 18 al 22 febbraio". */
export function noticeDateWhen(d) {
  const hour = d.time == null ? '' : ` alle ${clockText(d.time)}`;
  if (isDeadline(d)) return `Entro ${fmt.longDay(d.day).toLocaleLowerCase('it-IT')}${hour}`;
  if (d.to) return d.to.getMonth() === d.day.getMonth() ? `Dal ${d.day.getDate()} al ${fmt.dayMonth(d.to)}` : `Dal ${fmt.dayMonth(d.day)} al ${fmt.dayMonth(d.to)}`;
  return capFirst(fmt.longDay(d.day)) + hour;
}

/** Nell'elenco della Bacheca: "Entro 20 gen". */
export const noticeDateShort = (d) => (isDeadline(d) ? `Entro ${fmt.shortDay(d.day)}` : fmt.shortDay(d.day));

const MAX_DATES = 6;
const MAX_QUOTE = 220;
const MAX_SENTENCE = 1500;

const deadline = /\bentro\b(?! \d+ (?:giorn|ore|minut))|\bnon oltre\b|\bscaden\w+|\bscad(?:e|ono|ra|ranno)\b|(?<!\bal )(?<!\ba )\btermine\b(?! dell[ea] (?:lezion|attivit))|\bultimo giorno\b|\bchiusura dell[ea] (?:iscrizion|adesion|domand)|\bimprorogabil/;
const deadlineAfter = /^,? ?\(?(?:(?:e|sara) (?:il |la |l')?(?:termine|scadenza|ultimo giorno)\b|scad|termine ultimo|ultimo giorno)/;
const until = /\bfino (?:al?\b|all')[^,]*$|\b(?:al\b|all') ?(?:\w+ )?$/;
const fromBefore = /\b(?:dal?\b|dall'|dalle (?:ore )?[\d:.,]+ del\b) ?(?:giorno )?(?:\w+ )?$/;
const through = /^[°º^]?,? ?(?:\w+ )?(?:fino )?(?:al?\b|all'|alle (?:ore )?[\d:.,]+ del\b) ?(?:giorno )?(?:\w+ )?$/;
/** "15-19 marzo". */
const dashed = new RegExp(`(?:\\bdal )?(?<![\\d/.-])(\\d{1,2}) ?[-–] ?(\\d{1,2}) (?=(?:${SmartDates.months.join('|')})\\b)`, 'g');
/** "Il corso si conclude il 30 aprile": la fine di una cosa che dura non è un appuntamento. */
const ending = /\b(?:conclu\w+|terminer\w+|finir\w+)\b[^,]{0,14}$/;
const handIn = /\b(?:ri)?consegn|\brestitu|\bpresentare\b|\bpresentat[aeio]\b|\bfar pervenire|\bpervenire/;
const pay = /\bpagament|\bpagar|\bpagat|\bversa(?:re|ment|t[aeio]|ndo)|\bquot[ae]\b|\bpagopa|\bbonific|\bbollettin|\bacconto|\bsaldo\b|\bcaparra/;
const cash = /\bquot[ae]\b|\bsomm[ae]\b|\bimport[oi]\b|\bsaldo\b|\bacconto\b|\bcontribut/;
const form = /\bautorizzazion|\btagliand|\bmodul[oi]\b|\bfirmat|\bcertificat[oi]\b|\bdocumentazion|\bliberatori|\bricevut[ae]\b/;
const join = /\badesion|\baderi|\biscri[vtz]|\bprenota|\bcandidatur/;
const answer = /\bregistrar|\bcompila|\bdomand[ae]\b|\bconfermar|\bsegnalar|\bcomunicar|\bpartecipazione\b|\bintend\w+ partecip/;
const held = /\bsi (?:svolg|terr|effettu|riun)|\bavr(?:a|anno) (?:luogo|inizio)|\b(?:e|sono|sara|saranno|resta|stat[aeio]) (?:convocat|indett|fissat|previst|programmat|organizzat|proclamat)|\bpartecip(?:er|an)|\bavra inizio|\binizier|\bin programma\b|\bappuntamento\b|\bsar(?:a|anno) (?:present[ei] )?(?:a scuola|in istituto)/;

/** Come chiamare un appuntamento, dalla parola più precisa alla più generica. */
const kinds = [
  [/\bscioper/, 'Sciopero'],
  [/\bentr\w+ (?:alle|dopo)\b.{0,40}\busci\w+ (?:alle|dopo)/, 'Orario diverso'],
  [/\buscit\w+ anticipat|\b(?:uscira|usciranno) (?:alle|dopo|in anticipo)|\blezioni terminer\w+|\btermine anticipat/, 'Uscita anticipata'],
  [/\b(?:entrat|ingress)\w+ (?:posticipat|ritardat)|\bentrer(?:a|anno) alle/, 'Entrata posticipata'],
  [/\b(?:scuola|istituto|plesso|sede|edificio|uffici)\b.{0,30}\bchius|\bchiusura (?:della scuola|dell'istituto|del plesso|della sede|prefestiv|straordinari|pomeridian)/, 'Scuola chiusa'],
  [/\bsospension\w+ (?:dell\w+|di) (?:lezion|attivit)|\blezioni.{0,20}\bsospes/, 'Niente lezioni'],
  [/\b(?:lezioni|attivita didattic\w+) riprender|\bripresa dell[ea] lezion/, 'Rientro a scuola'],
  [/\bviagg\w+ (?:d'|di )?istruzion|\bgit[ae]\b|\bsoggiorn|\bstage linguistic|\bscambi\w* cultural|\bsettimana bianca/, "Viaggio d'istruzione"],
  [/\buscit\w+ (?:didattic|sul territorio|a |al|di istruzion|d'istruzion|del|prevista)|\bvisit[ae] (?:guidat|didattic|al|d'istruzion|di istruzion|a )/, 'Uscita didattica'],
  [/\bassemble/, 'Assemblea'],
  [/\bcolloqui|\bricevimento\b/, 'Colloqui'],
  [/\bconsigl\w+ (?:di class|di istitut|d'istitut)/, 'Consiglio di classe'],
  [/\belezion|\bsi voter|\bvotazion/, 'Elezioni'],
  [/\bolimpiad|\bgiochi\b|\bgar[ae]\b|\btorne[oi]\b|\bcampionat|\bcorsa campestre/, 'Gara'],
  [/\bsimulazion/, 'Simulazione'],
  [/\binvalsi\b/, 'Prove Invalsi'],
  [/\besam[ei]\b/, 'Esame'],
  [/\bspettacol|\bteatr|\bproiezion|\bcinema\b|\bconcert[oi]\b/, 'Spettacolo'],
  [/\bopen day\b|\borientament|\bscuola aperta\b/, 'Orientamento'],
  [/\bscrutin|\bpagell/, 'Pagelle'],
  [/(?<!\bin )(?<!\bnel )\bcors[oi]\b|\brecuper|\blaborator/, 'Corso'],
  [/\bsportell/, 'Sportello'],
  [/\briunion/, 'Riunione'],
  [/\bincontr[oi]\b/, 'Incontro'],
  [/\bconferenz|\bconvegn|\bseminar|\bwebinar|\bmanifestazion|\bcelebrazion|\bmostra\b|\bfesta\b|\bevento\b/, 'Evento'],
];

/** "Prot. n. 1234 del", "la circolare 41 del", "D.M. 5": la data di un altro documento. */
const reference = /\b(?:circ\w*|prot\w*|not[ae]|decret\w*|d\. ?m|dm|d\. ?l(?:gs)?|dl(?:gs)?|d\. ?p\. ?[rc](?:\. ?m)?|dp[rc]m?|legg[ei]|l\.|deliber\w*|ordinanz\w*|regolament\w*|verbal\w*|ccnl|c\.c\.n\.l|contratt\w*|accord\w*|comunicazion\w*|avvis[oi])\b\.?[^,;]{0,40}?\b(?:del|dell'|in data|n\.? ?\d+\/?\d*)? ?$/;
/** L'intestazione: "Milano, 12 gennaio 2027", "Roma, lì 12/01/2027". */
const letterhead = /^ ?(?:[a-z']+(?: [a-z']+){0,3}(?:,| li'?)(?: li'?)?|data:?|in data) ?$/;
const clock = /\b(?:(?:ore|h) ?(\d{1,2})(?:[:.,](\d{2}))?|(?:alle|dalle) (\d{1,2})[:.](\d{2}))(?!\d|\/)/;
const money = /(?:€|\beuro\b|\beur\b)\s*(\d{1,3}(?:\.\d{3})+|\d{1,5})(?:[.,](\d{2})(?!\d))?|(?<![\d.,/])(\d{1,3}(?:\.\d{3})+|\d{1,5})(?:[.,](\d{2}))?(?:,=)?\s*(?:€|euro\b|eur\b)/gi;
const listGap = /^[°º^]? ?(?:al?|all'|e|ed|o|,|-)(?: il| al| giorno)?(?: \w+)? ?$/;

const kindOf = (text) => kinds.find(([regex]) => regex.test(text))?.[1] ?? null;

function actionOf(text) {
  // "La quota va consegnata al rappresentante".
  if (handIn.test(text)) return cash.test(text) && !form.test(text) ? 'pay' : 'handIn';
  if (pay.test(text)) return 'pay';
  if (join.test(text)) return 'join';
  if (form.test(text)) return 'handIn';
  return answer.test(text) ? 'join' : null;
}

const amounts = (sentence) => findAll(money, sentence).flatMap(({ groups }) => {
  const whole = Number((groups[1] ?? groups[3]).replace(/\./g, ''));
  const cents = groups[2] ?? groups[4];
  return whole > 0 ? [`€ ${whole}${!cents || cents === '00' ? '' : `,${cents}`}`] : [];
});
const only = (list) => (list.length === 1 ? list[0] : null);

const uniqueBy = (list, keyOf) => {
  const seen = new Set();
  return list.filter((x) => !seen.has(keyOf(x)) && seen.add(keyOf(x)));
};

/**
 * `texts`: il testo della comunicazione e quello degli allegati. `published` è il giorno della circolare: le date senza
 * anno partono da lì. Restituisce `{ dates, doubts }`: le date sicure e le frasi con una data su cui le regole non sanno
 * che dire.
 */
export function readNotice(title, texts, published) {
  const start = startOfDay(published);
  const titleKind = kindOf(ruleText(title));
  const found = [];
  const doubts = [];
  // Una tabella senza punteggiatura può essere una "frase" lunghissima.
  const all = [...texts.flatMap(sentences).flatMap((s) => (s.length > MAX_SENTENCE ? s.match(new RegExp(`[\\s\\S]{1,${MAX_SENTENCE}}`, 'g')) : [s])), title];
  for (const s of all) readSentence(s, titleKind, start, found, doubts);
  // Un solo importo in tutta la circolare è quello da pagare.
  const price = only([...new Set(all.flatMap(amounts))]);
  const priced = found.map((d) => (d.action === 'pay' && !d.amount ? { ...d, amount: price } : d));
  // La stessa data torna spesso (nel titolo, nel testo e nell'allegato): vale la prima volta.
  const dates = uniqueBy(priced, (d) => `${dayKey(d.day)}|${isDeadline(d) ? d.action : ''}`)
    .filter((d, _, list) => d.action !== 'due' || !list.some((x) => sameDay(x.day, d.day) && isDeadline(x) && x.action !== 'due'));
  return {
    dates: [...dates.filter(isDeadline), ...dates.filter((d) => !isDeadline(d))].slice(0, MAX_DATES)
      .sort((a, b) => a.day - b.day || actionOrder.indexOf(a.action) - actionOrder.indexOf(b.action)),
    doubts: uniqueBy(doubts.filter((d) => !dates.some((x) => sameDay(x.day, d.day))), (d) => dayKey(d.day)).slice(0, MAX_DATES),
  };
}

function readSentence(sentence, titleKind, published, found, doubts) {
  const text = ruleText(sentence).replace(dashed, 'dal $1 al $2 ');
  const mentions = SmartDates.find(text, published);
  if (!mentions.length) return;
  const days = resolveDays(text, mentions, published);
  let i = 0;
  while (i < mentions.length) {
    const m = mentions[i];
    const previous = i > 0 ? mentions[i - 1].end : 0;
    const first = i;
    let last = i;
    const before = text.slice(previous, m.start);
    let day = days[i];
    let to = null;
    // "Dal 18 al 22 febbraio": un periodo solo.
    const between = fromBefore.test(before) && i + 1 < mentions.length ? text.slice(m.end, mentions[i + 1].start) : '';
    if (between && through.test(between)) {
      to = days[i + 1];
      last = i + 1;
    }
    const after = text.slice(mentions[last].end, mentions[last + 1]?.start ?? text.length);
    i = last + 1;
    const written = /\d/.test(text.slice(m.start, m.end));
    if (!day || (previous === 0 && letterhead.test(before) && !after.trim()) || reference.test(before) || (!to && ending.test(before))) continue;
    const near = before + after;
    const asked = actionOf(near) ?? actionOf(text);
    const isPeriod = !!to || until.test(before);
    const isDue = deadline.test(before) || deadlineAfter.test(after) || (isPeriod && asked && !kindOf(near)) || (isPeriod && asked === 'join');
    // "Il sabato" o "domani" contano solo come scadenza ("entro venerdì").
    if (!written && !isDue) continue;
    if (isDue && to) [day, to] = [to, null];
    if (day < published || (sameDay(day, published) && !isDue)) continue;
    if (to && to <= day) to = null;
    const event = kindOf(near) ?? (held.test(near) ? kindOf(text) ?? titleKind ?? NoticeAction.event.title : null);
    const time = !isDue ? hourOf(after) ?? hourOf(before) : last > first ? hourOf(between) : hourOf(before) ?? hourOf(after.slice(0, 20));
    const make = (action, title, amount = null) => ({ day, to, time: to ? null : time, action, title, amount, quote: quoteOf(sentence, m.start / text.length) });
    const ownPrices = amounts(sentence);
    const price = only(ownPrices) ?? only(amounts(before)) ?? only(amounts(near));
    const task = (a) => make(a, NoticeAction[a].title, a === 'pay' ? price : null);
    if (isDue) found.push(task(asked ?? 'due'));
    else if (event) found.push(make('event', event));
    else if (asked === 'pay' || asked === 'handIn') found.push(task(asked));
    else if (kindOf(text)) found.push(make('event', kindOf(text)));
    // Una riga di una tabella non dice abbastanza nemmeno a un modello.
    else if (m.explicit && words(sentence).filter((w) => w.length > 2 && !/\d/.test(w)).length >= 5) doubts.push(make('due', titleKind ?? NoticeAction.event.title));
  }
}

/** I giorni delle date trovate: quelle senza mese prendono quello della data dopo, quelle senza anno vengono dopo la circolare. */
function resolveDays(text, mentions, published) {
  const { end } = schoolYear(published);
  const out = mentions.map((m) => m.from);
  const inMonth = (year, month, day) => {
    const d = new Date(year, month, day);
    return d.getDate() === day ? d : null;
  };
  for (let i = mentions.length - 1; i >= 0; i -= 1) {
    const m = mentions[i];
    let day = m.from;
    const next = out[i + 1];
    if (!m.explicit && next && listGap.test(text.slice(m.end, mentions[i + 1].start))) {
      // "Dal 18 al 22 febbraio", "il 18 e il 22 febbraio".
      const same = inMonth(next.getFullYear(), next.getMonth(), m.from.getDate());
      const month = new Date(next.getFullYear(), next.getMonth() - 1, 1);
      day = (same && same <= next ? same : null) ?? inMonth(month.getFullYear(), month.getMonth(), m.from.getDate()) ?? day;
    }
    if (day < addDays(published, -15) && !/\d{4}|\/\d{2}\/\d{2}\b/.test(text.slice(m.start, m.end))) {
      const later = new Date(day.getFullYear() + 1, day.getMonth(), day.getDate());
      out[i] = later <= end ? later : null;
    } else out[i] = day;
  }
  return out;
}

/** Minuti dalla mezzanotte. */
function hourOf(text) {
  const m = clock.exec(text);
  if (!m) return null;
  const h = Number(m[1] ?? m[3]);
  const min = Number(m[2] ?? m[4] ?? 0);
  return h >= 6 && h <= 23 && min <= 59 ? h * 60 + min : null;
}

/** La frase com'è scritta; se è lunga, il pezzo attorno alla data. */
function quoteOf(sentence, at) {
  const s = sentence.replace(/\s+/g, ' ').trim().replace(/^[•\-· ]+/, '');
  if (s.length <= MAX_QUOTE) return s;
  const center = Math.floor(s.length * at);
  let from = Math.min(Math.max(center - Math.floor(MAX_QUOTE * 2 / 3), 0), s.length - MAX_QUOTE);
  let to = from + MAX_QUOTE;
  if (from > 0) {
    const space = s.indexOf(' ', from);
    if (space >= 0 && space < center) from = space + 1;
  }
  if (to < s.length) {
    const space = s.lastIndexOf(' ', to);
    if (space > center) to = space;
  }
  return (from > 0 ? '…' : '') + s.slice(from, to) + (to < s.length ? '…' : '');
}
