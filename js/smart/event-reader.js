// Legge il testo di un evento dell'agenda con regole scritte a mano, senza modelli: funziona su tutti i browser,
// senza rete, e dà sempre la stessa risposta. Quando non è sicuro lo dice (`unsure`).
// Da `EventReader.kt` di BCW per Android.

import { HOMEWORK_MODULE_CODE } from '../models.js';
import { addDays, dayKey } from '../util.js';
import { clauses, epochDay, findAll, findFirst, isSingleDay, overlaps, ruleText, sameDay, SmartDates, smartHours, words } from './text.js';

const ADJECTIVES = "(?:scritt\\w+|oral\\w+|pratic\\w+|struttur\\w+|semi ?-?struttur\\w+|grafic\\w+|comun[ei]|parallel\\w+|espert\\w+|d'ascolto|di ascolto|di comprensione|di laboratorio|di recupero|di competenz\\w+|d'ingresso|di ingresso|in classe|a crocette|a risposta \\w+|valutat\\w+|sommativ\\w+|finale)";
const SUBJECTS = 'matematica|italiano|latino|greco|inglese|francese|tedesco|spagnolo|storia|filosofia|fisica|scienze|chimica|biologia|informatica|diritto|economia|arte|disegno|musica|geografia';
const ABOUT = "(?:sul?|sull[ae']|su[ig]|sugli)";

/** Verifiche, interrogazioni e compiti in classe, nei modi in cui li scrivono i docenti. */
const TEST_NOUN = '\\b(?:'
  + 'verific(?:a|he)\\b'
  + '|verif\\.?(?= )'
  + '|compit[oi] in classe'
  + "|compito (?:scritto )?(?:di |d'|in )(?!(?:realta|casa|gruppo|oggi|domani|ieri|vista|preparazion))"
  + `|compito (?=(?:${SUBJECTS}|${ABOUT}(?! (?:libro|quaderno|foglio|classroom|drive|registro)\\b))\\b)|(?<=^ )compito (?=$)`
  + '|(?:tema|versione|dettato|problema|relazione) in classe'
  + `|(?<=^ )tema (?=$|(?:di |d')(?:${SUBJECTS}|attualita)\\b|argomentativ|scritt|storico|${ABOUT}\\b)(?!.*\\b(?:per casa|a casa|da (?:consegnare|fare|finire|svolgere|scrivere))\\b)`
  + '|interrogazion[ei]|interroghe?r\\w+|interrogh?[oi]\\b|interrogat[ieoa]\\b|interroga\\b'
  + `|test\\b|prov[ae] ${ADJECTIVES}|prov[ae] (?:di |d')(?=(?:${SUBJECTS})\\b)|prov[ae] (?=${ABOUT}\\b)`
  + "|simulazion[ei] (?:della |delle |dell'|di |d'|del )?(?:(?:prima|seconda|terza|1|2|i|ii)[°ªa^]? )?(?:prov[ae]\\b|esame|maturita|colloquio|orale)"
  + '|(?:written|oral|reading|listening|speaking|grammar|vocabulary|unit|progress|final|mid-?term|english|class) (?:test|exam|assessment)s?'
  + '|schularbeit|klassenarbeit|klausur|examen (?:escrito|oral)|controle (?:ecrit|oral)'
  + "|quiz (?:valutat\\w+|con voto)|(?:oral[ei]|scritt[oi]) (?:di |d')(?!recuper)"
  + '|esame (?:scritto|orale|di recupero)|colloquio orale'
  + ')';
const testNouns = new RegExp(TEST_NOUN, 'g');
const testNoun = new RegExp(TEST_NOUN);

/** Parole che da sole non bastano. */
const doubtfulNouns = new RegExp(
  '\\b(?:oral[ei]|scritt[oi]|parziale|quiz|listening|speaking|use of english|esposizion[ei]|recuper[oi]|con voto|valutazion[ei]|valutat[oiae]|a voto|dettato|'
  + 'esame|esami|simulazion[ei]|prova|accertament[oi]|controllo (?:quadern\\w+|appunt\\w+|compit\\w+)|colloqui[oi]?|presentazion[ei] (?:oral[ei]|in classe|dei lavori|dei progetti)|compito di realta)\\b', 'g');

/** Prove che non sono di una materia: evacuazione, certificazioni, orientamento, esame di Stato. */
const NOT_SCHOOL_TEST = "\\b(?:simulazion[ei]|prov[ae]|esercitazion[ei]) (?:pratic\\w+ )?(?:di |d'|dell'|della |del )?(?:evacuazion|terremot|sismic|incendi|antincendio|emergenz|sgomber|volo|impresa|coro|general|costum|teatral|microfon|audio)\\w*"
  + "|\\b(?:esam[ei]|test|prov[ae]|simulazion[ei]|certificazion[ei]) (?:di |del |della |per |per il |per la |d'|dell'|scritt\\w+ |oral\\w+ |esame )*(?:certificazion|cambridge|pet\\b|ket\\b|first\\b|fce\\b|cae\\b|ielts|toefl|delf|dalf|dele\\b|goethe|fit in|trinity|ecdl|icdl|eipass|hsk|patent|abilitazion|ammission|idoneita|integrativ|privatist|universit|orientament|orientativ|attitudinal|tolc|sierologic|antigen|covid|rapid|tampon|alcol|invalsi)\\w*"
  + "|\\bverific(?:a|he) (?:dei |delle |di |del |degli |della |dell')?(?:presen|document|pagament|autorizz|iscriz|green|versament|dat[io]\\b|contatt|password|credenzial|attestat|funzionament|impiant|apprendiment)\\w*"
  + "|\\besam[ei] di stato\\b|\\bcommission[ei] d'esame\\b|\\bcalendario (?:degli |delle )?(?:esam|prov|scrutin|verific)\\w+|\\bprov[ae] invalsi\\b|\\binvalsi\\b"
  + '|\\b(?:cors[oi]|sportell[oi]|attivita|lezion[ei]|ore) di recuper[oi]\\b|\\bcolloqui[oi]? (?:con |dei |coi |per |individual|scuola|genitor|docent|famigl|settimanal|generali)\\w*|\\brecuper[oi] (?:ore|orari\\w*|lezion\\w+|delle ore|del \\w+)\\b';
const notSchoolTests = new RegExp(NOT_SCHOOL_TEST, 'g');
const notSchoolTest = new RegExp(NOT_SCHOOL_TEST);

/** La prova è lo scopo, non l'evento: "studiare per la verifica", "in vista del compito in classe". */
const purposeBefore = new RegExp(
  '(?:\\bper|\\bx|\\bin vista|\\bprima (?=d)|\\bdopo|\\bpre|preparazion\\w+|preparar\\w+|\\bripass\\w+(?: general\\w+)?|esercitazion\\w+|allenament\\w+|esercizi\\w*|\\bcirca|\\bdurante|\\bmaterial[ei]|\\bspiegazion\\w+|\\binformazion\\w+)'
  + "(?: ?(?:l'|la|le|il|i|lo|gli|alla|alle|al|ai|all'|della|delle|dell'|del|dei|di|a|una|un|prossim[aeoi]|eventual[ei]|tipo|futur\\w+))* ?$");

/** Parla di una prova già fatta. */
const doneBefore = new RegExp(
  '(?:\\bcorrezion\\w+|\\bcorregg\\w+|\\briconsegna\\w*|\\brestituzion\\w+|\\brestituit\\w+|\\bconsegna\\w*|\\bvision\\w+|\\brisultat\\w+|\\besit[oi]|\\bvot[oi]|\\bfirm\\w+|\\brevision\\w+|\\briportare|\\brifare|\\bsvolgimento|\\bsoluzion\\w+|\\bcommento|\\banalisi|\\brivedere|\\bportare)'
  + "(?: (?:l'|la|le|il|i|gli|alla|alle|al|ai|all'|della|delle|dell'|del|dei|di|a casa|voti|error[ei]|firmat\\w+|in classe|e|consegna|ultim[aei]|scors[aei]|collettiva|prima|seconda|terza))* ?$");
const doneAfter = /^(?:[^,:]{0,40}? )?(?:corrett[aeio]|gia (?:fatt|svolt)\w+|da (?:firmare|far firmare|correggere|riportare|riconsegnare)|firmat[aeio]|consegnat[aeio] (?:e|ai|agli|corrett)|svolt[aeio] (?:ieri|oggi|il|la scorsa))\b/;

/** Gli argomenti di una prova: di solito sta nel giorno della prova, ma non è detto. */
const topicsBefore = /(?:\bargoment\w+|\bprogramma|\bscaletta|\bcontenut\w+|\bdomande)(?: (?:l'|la|le|il|della|delle|dell'|del|dei|di|per))* ?$/;
const negatedBefore = /(?:\bnon (?:ci sara|c'e|ci saranno|ci sono|si (?:fa|fara|svolge|svolgera|terra|tiene)|faremo|facciamo)|\bniente|\bnessuna?)(?: piu)?(?: (?:l'|la|le|il|una?|nessuna?|alcuna))* ?$/;

/** Eventi della classe o della scuola: quello che segue nella stessa frase non è una prova. */
const eventHead = /^ (?:- |• )?(?:assemblea|consigli[oi] di|collegio|riunion[ei]|uscita|gita|visita|viaggio|incontro|conferenza|sciopero|vacanz[ae]|festa|open day|orientamento|spettacolo|teatro|cinema|colloqui con|ricevimento|scrutin[io]|entrata|ingresso|lezione sospesa|sospensione|pcto|corso|sportello|progetto)\b/;

const changeVerb = /\b(?:spostat[aeio]|sposto|spostiamo|si spostano?|spostamento|posticipat[aeio]|posticip[oa]|rinviat[aeio]|rinvio|rinvia|rimandat[aeio]|anticipat[aeio]|anticip[oa]|slittat[aeio]|slitta(?:no)?|differit[aeio]|riprogrammat[aeio]|fissata nuovamente)\b/;
const cancelVerb = /\b(?:annullat[aeio]|annullo|annullamento|cancellat[aeio]|sospes[aeio]|salta(?:no|ta|te)?|revocat[aeio]|non (?:si )?(?:svolgera|fara|terra|svolge|fa|tiene)(?:nno)?|non (?:ci )?sara(?:nno)?|non c'e piu|non e piu)\b/;
const heldOn = /\bprevist[aei] .*\bsi (?:terra|svolgera|fara)(?:nno)?\b/;
const replacementAfter = /\b(?:ma|bensi|si (?:fara|svolgera|terra)|sara|recuper\w+|spostat\w+|rinviat\w+)\b/g;
/** "Uscita anticipata alle 12" non sposta la verifica che la segue. */
const earlyLeaving = /\b(uscit|entrat|usciamo|esc)\w* (?:e )?(?:anticipat|posticipat)\w*/g;
const undecided = /\bdestinar|\bdefinir|\bdecider|\bstabilir|\bconcordar/;

const homeworkHead = new RegExp(
  '^ (?:[-•*>] ?|\\d+[.)] )?(?:(?:per|x|entro) [^:,]{2,28}[:,] ?)?(?:compiti?(?: (?:di|per|a|x) [^:]{2,30})?:|compiti (?:per|di|a casa|assegnati|del)|compiti\\b'
  + '|(?:da )?(?:studiare|leggere|svolgere|fare|completare|finire|terminare|ripassare|rivedere|imparare|tradurre|scrivere|ricopiare|copiare|rispondere|risolvere|preparare|portare|memorizzare|riassumere|guardare|disegnare|consegnare|stampare)\\b'
  + '|studia(?:te)?\\b|leggete\\b|leggi\\b|completa(?:te)?\\b|eserciz\\w+|ess?\\. ?(?:da |n|pag|\\d)|pagg?\\.? ?\\d|pagin[ae] \\d|studio (?:di|del|dei|delle|della|individuale)|capitol[oi] \\d|cap\\.? ?\\d|corregg\\w+|riassunto\\b|consegna (?:di |della |del |delle |dei )?(?:relazion|tem[ai]|elaborat|ricerc|compit|progett|scheda|schede|tavol|lavor|esercizi))');

/** Pagine, capitoli ed esercizi, comunque li abbrevi il docente: "pag 155", "pp. 651-653", "ess. 42, 43", "ex 15,16". */
const pages = /\b(?:pagg?|pgg?|pagin[ae]|pp|capp?|capitol[oi]|parr?|paragraf[oi]|sched[ae]|version[ei])\.? ?(?:n\w*[.°]? ?)?\d|\bp\. ?\d|\bp ?\d{2,3}\b|§ ?\d/;
const exercises = /\b(?:ess?|eserc?|eserciz\w+)\.?:? ?(?:(?:da|dal|dall'|pagg?\.?|n\w*[.°]?) ?)*\d|\bexx?\.?:? ?(?:n\w*[.°]? ?)?\d+(?![a-z\d])|\b(?:compiti|esercizi) a casa\b|\bper casa\b/;
/** Il racconto di una lezione, o qualcosa che si fa in classe: le pagine lì dicono cosa si è fatto. */
const classWork = /^ (?:[-•*>] ?)?(?:oggi |in classe |in aula )?(?:correzion|corrett|spiegazion|spiegat|lezion|svolt|fatt[oi]\b|letto|letta|lettura in classe|esercitazion|in classe|supplenz|argoment\w+ (?:svolt|trattat|spiegat|della lezion))/;
const administrative = /autorizzazion|\bmodul[oi]\b|\bquot[ae]\b|€|\beuro\b|pagament|versament|\bdocument[oi]\b|carta d'identita|tagliand|ricevut|\bsoldi\b|contribut|liberatori|certificat[oi] medic|\badesion[ei]\b|\bcircolar[ei]\b|\blibretto\b|\bfirm(?:a|are) (?:dei|di un|del) genitor/;
const checkVerb = /\bverific(?:are|ato|ati|ata|ando|hi|hera|heremo|hino|hiamo)\b/;

const originWords = new Set(['dal', "dall'", 'del', "dell'", 'di', 'dalla', 'dell']);
const notAnnounced = new Set(['dal', 'del', "dall'", "dell'", 'di', 'della', 'dalla', 'nel']);
const wordCount = (text) => words(text).length;

const cache = new Map();

/** Il testo parla di una prova senza dire altro (per le comunicazioni e la ricerca). */
export const mentionsTest = (text) => clauses(text).some((c) => testNoun.test(c) && !notSchoolTest.test(c));

/**
 * Tutto ciò che si ricava dal solo testo di un evento, senza guardare gli altri:
 * - `finding`: `none`, non parla di prove; `sure`, è una verifica o un'interrogazione; `unsure`, potrebbe esserlo
 *   ("orale", "recupero", "con voto"): lo decide l'utente, o il modello; `other`, ne parla ma l'evento è altro
 *   ("correzione della verifica", "studiare per la verifica", "prova di evacuazione");
 * - `isHomework`: comincia come un compito; `hasPages`, `hasExercises`: dice quali pagine o esercizi, senza essere il
 *   racconto di una lezione; `isClassWork`: racconta solo ciò che si fa in classe; `isAdministrative`: moduli e quote;
 * - `startsWithTest`: la prova è la prima cosa di cui si parla ("Studiare… e verifica" resta un compito);
 * - `change`: `{ cancelled, from, to }`, uno spostamento o un annullamento (`to` manca se non si sa ancora);
 * - `announcedDay`: un giorno scritto accanto alla prova, diverso da quello dell'evento; `hours`: vedi `smartHours`.
 */
export function readEvent(notes, code, day) {
  const key = `${code}|${dayKey(day)}|${notes}`;
  let reading = cache.get(key);
  if (!reading) {
    reading = analyze(notes, code, day);
    if (cache.size > 3000) cache.clear();
    cache.set(key, reading);
  }
  return reading;
}

function analyze(notes, code, day) {
  const list = clauses(notes);
  let sure = false;
  let doubtful = false;
  let other = false;
  let startsWithTest = false;
  let change = null;
  let announced = null;
  let previousHadTest = false;

  list.forEach((clause, index) => {
    const excluded = findAll(notSchoolTests, clause);
    const isExcluded = (range) => excluded.some((x) => overlaps(x, range));
    const nouns = findAll(testNouns, clause);
    const valid = nouns.filter((n) => !isExcluded(n));
    if (nouns.length > valid.length || checkVerb.test(clause)) other = true;

    // Spostamenti e annullamenti: nella frase della prova o all'inizio di quella dopo ("Rinviata al 19").
    const noun = valid[0] ?? null;
    if (!change && !valid.some((n) => doneBefore.test(clause.slice(0, n.start))) && (noun || previousHadTest)) change = readChange(clause, noun, day);
    if (change && noun) {
      other = true;
      previousHadTest = true;
      return;
    }
    const isEvent = eventHead.test(clause);
    for (const m of valid) {
      const before = clause.slice(0, m.start);
      const after = clause.slice(m.end).trimStart();
      if (isEvent || purposeBefore.test(before) || doneBefore.test(before) || doneAfter.test(after)) other = true;
      else if (negatedBefore.test(before)) {
        other = true;
        change ??= { cancelled: true, from: SmartDates.find(clause, day).find(isSingleDay)?.from ?? null, to: null };
      } else if (topicsBefore.test(before)) {
        if (homeworkHead.test(clause)) other = true;
        else doubtful = true;
      } else {
        if (!sure) {
          startsWithTest = index === 0 && wordCount(before) <= 2;
          announced = announcedDay(clause, m, day);
        }
        sure = true;
      }
    }
    if (!nouns.length && !isEvent && findAll(doubtfulNouns, clause).some((m) => !isExcluded(m))) doubtful = true;
    if (excluded.length) other = true;
    previousHadTest ||= valid.length > 0;
  });

  const text = ruleText(notes);
  const assigned = list.filter((c) => !classWork.test(c) && !eventHead.test(c));
  return {
    // "Recupero" accanto a una prova già esclusa resta escluso.
    finding: sure ? 'sure' : other ? 'other' : doubtful ? 'unsure' : 'none',
    isHomework: (list.length > 0 && homeworkHead.test(list[0])) || (list.length > 1 && list.some((c) => homeworkHead.test(c)) && !list.some((c) => eventHead.test(c))),
    isClassWork: list.length > 0 && !assigned.length,
    hasPages: assigned.some((c) => pages.test(c)),
    hasExercises: assigned.some((c) => exercises.test(c)),
    isAdministrative: administrative.test(text),
    startsWithTest,
    change: code === HOMEWORK_MODULE_CODE ? null : change,
    announcedDay: announced,
    hours: smartHours(text),
  };
}

/** Lo spostamento o l'annullamento di una prova, con i giorni scritti nella frase (senza `noun` deve cominciare così). */
function readChange(clause, noun, day) {
  const cleaned = clause.replace(earlyLeaving, (m) => ' '.repeat(m.length));
  const held = findFirst(heldOn, cleaned);
  const move = findFirst(changeVerb, cleaned);
  const cancel = findFirst(cancelVerb, cleaned);
  const verb = move && cancel ? (cancel.start < move.start ? cancel : move) : move ?? cancel ?? held;
  if (!verb) return null;
  if (!noun && wordCount(cleaned.slice(0, verb.start)) > 2) return null;
  if (noun) {
    const gap = verb.start > noun.end - 1 ? cleaned.slice(noun.end, verb.start) : cleaned.slice(Math.min(verb.end, noun.start), noun.start);
    if (wordCount(gap) > 14) return null;
  }
  const dates = SmartDates.find(cleaned, day).filter(isSingleDay);
  // Una prova annullata e rifatta un altro giorno è spostata ("non si farà il 12 ma il 19").
  const split = held && !move && !cancel ? held.end - 5 : verb.end - 1;
  const before = dates.filter((d) => d.end - 1 < split);
  const after = dates.filter((d) => d.start > verb.start && !before.includes(d));
  const isOrigin = (d) => originWords.has(d.preposition);
  const origin = before[before.length - 1] ?? after.find(isOrigin) ?? null;
  const rest = after.filter((d) => d !== origin);
  if (verb === cancel) {
    replacementAfter.lastIndex = verb.end - 1;
    const replacement = replacementAfter.exec(cleaned);
    const target = replacement && dates.find((d) => d.start > replacement.index);
    if (target) return { cancelled: false, from: dates.find((d) => d.end <= target.start)?.from ?? null, to: target.from };
    return { cancelled: true, from: origin?.from ?? rest[0]?.from ?? null, to: null };
  }
  const target = rest.filter((d) => !isOrigin(d)).pop() ?? null;
  // "Spostata dal 13", senza altro, è scritto nel giorno nuovo ("La verifica del 13 è rinviata" no).
  const isNewDay = !target && origin && !before.includes(origin) && !sameDay(origin.from, day) && !undecided.test(cleaned);
  return { cancelled: false, from: origin?.from ?? null, to: isNewDay ? addDays(day, 0) : target?.from ?? null };
}

/** Il giorno scritto accanto alla prova ("Verifica di storia il 15 gennaio"), se non è quello dell'evento. */
function announcedDay(clause, noun, day) {
  const dates = SmartDates.find(clause, day).filter(isSingleDay);
  if (dates.some((d) => sameDay(d.from, day))) return null;
  return dates.find((d) => {
    const distance = epochDay(d.from) - epochDay(day);
    if (distance < 1 || distance > 45 || notAnnounced.has(d.preposition)) return false;
    // Subito prima o poco dopo la prova, non in fondo a un elenco di argomenti.
    return d.start > noun.end - 1 ? wordCount(clause.slice(noun.end, d.start)) <= 8 : wordCount(clause.slice(Math.min(d.end, noun.start), noun.start)) <= 4;
  })?.from ?? null;
}

/**
 * Il tipo dell'evento secondo il solo testo, con quello che direbbe il registro (`base`): `{ kind, question }`.
 * `hasSubject`: si sa di che materia è. `question`: BCW non è sicuro che sia una verifica.
 */
export function verdict(reading, code, base, hasSubject) {
  const { finding } = reading;
  const starts = reading.isHomework && !reading.isAdministrative && hasSubject;
  // "Geometria pag. 155 es. 15, 16": pagine ed esercizi senza una prova sono un compito anche se il testo non comincia come tale.
  const homework = starts || (!reading.isAdministrative && (reading.hasExercises || (reading.hasPages && hasSubject)));
  const is = (kind, question = false) => ({ kind, question });
  if (code === 'AGHW' || code === HOMEWORK_MODULE_CODE) {
    if (finding !== 'sure' || reading.change) return is('homework');
    return reading.startsWithTest && !reading.isHomework ? is('test') : is('homework', true);
  }
  if (reading.change) return is('event');
  if (finding === 'sure') return is('test');
  if (finding === 'other') return is(homework ? 'homework' : 'event');
  if (finding === 'unsure') {
    if (base === 'test') return is(base, true);
    // "Orale pag. 20-30" può essere una prova o la pagina da studiare: solo "studiare…" lo dice da sé.
    return starts ? is('homework') : is(base, hasSubject);
  }
  if (homework) return is('homework');
  // Una verifica solo se è scritto: il testo non ne parla.
  return base === 'test' || (base === 'homework' && reading.isClassWork) ? is('event') : is(base);
}
