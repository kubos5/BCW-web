// L'argomento di una prova o di una lezione, tolto tutto ciò che non serve per studiarlo.
// Da `TestTopic.kt` di BCW per Android.

import { capFirst } from '../util.js';
import { findFirst, ruleText, sentences, SmartDates, stem, topicWords } from './text.js';

const QUALIFIER = "(?:in classe|in (?:laboratorio|palestra|aula)|scritt[aeio]|oral[ei]|pratic[aeho]+|sommativ\\w+|formativ\\w+|programmat\\w+|comun[ei]|parallel\\w+|strutturat\\w+|semistrutturat\\w+|di recupero|d'ingresso|finale|valutat\\w+|con voto|a crocette|a risposta \\w+|grafic\\w+|(?:e|ed|/|\\+) (?:oral[ei]|scritt[aeio]|pratic\\w+))";
const test = new RegExp(
  `\\b(?:verific(?:a|he)|verif\\.?|compit[oi] in classe|compito|test|prov[ae]|interrogazion[ei]|interrogh?\\w*|oral[ei]|scritt[oi]|simulazion[ei]|recuper[oi]|tema|versione|quiz|parziale|esame|colloquio)\\b\\.?(?:\\s+${QUALIFIER})*`, 'i');
const SUBJECT = "(?:lingua e \\w+ \\w+(?: \\([^)]*\\))?|storia dell'arte|educazione fisica|educazione civica|scienze (?:naturali|umane|motorie|della terra)|economia aziendale|sistemi e reti|matematica|mate|italiano|latino|greco|inglese|francese|tedesco|spagnolo|cinese|russo|storia|geografia|geostoria|filosofia|fisica|chimica|biologia|scienze|informatica|diritto|economia|arte|disegno|musica|religione|tecnologia|elettronica|elettrotecnica|telecomunicazioni|tpsit?|sistemi)";
/** Il nome della materia si toglie solo se dopo comincia altro: "storia dell'arte" e "geometria analitica" restano argomenti. */
const subject = new RegExp(
  `^[\\s:,.–-]*(?:(?:di|d'|in|per|del|della)\\s*)?${SUBJECT}(?=\\s*(?:$|[:,;.(–-]|su\\b|sul\\b|sui\\b|sugli\\b|sull|con\\b|cap\\b|capitol|unit|pag\\b|dal?\\b|relativ|riguard|inerent|argoment|scritt|oral|previst|programmat|fissat|per\\b|in\\b|alla\\b|alle\\b|nella\\b|durante\\b))`, 'i');
const qualifier = new RegExp(`^[\\s,(–-]*${QUALIFIER}\\b\\)?`, 'i');
const connector = /^[\s:,;.(–-]*(?:sull'\s*|(?:su(?:l|i|gli|lla|lle|llo)?|riguardant[ei]|relativ\w+ (?:a\w*|al\w*)|inerent[ei] (?:a\w*)?|(?:sugli |gli )?argoment\w+(?: (?:della verifica|trattati|da studiare))?|programma|contenuti|con)(?=[\s:'])\s*)+/i;
const hours = new RegExp(
  '\\s*\\(?\\b(?:(?:alla|nella|durante la|alle|nelle|in)\\s+)?(?:prima|seconda|terza|quarta|quinta|sesta|ultima|ultime|prime|[1-8] ?[ª°a^]|i{1,3}|iv|vi?)(?:\\s*(?:e|,|-)\\s*(?:prima|seconda|terza|quarta|quinta|sesta|[1-8] ?[ª°a^]))*(?:\\s+(?:due|tre))?\\s+or[ae]\\b\\)?'
  + '|\\s*\\(?\\b(?:dalle(?: ore)?|alle(?: ore)?|ore|h)\\s*\\d{1,2}(?:[:.,]\\d{2})?(?:\\s*(?:alle|-|–)\\s*(?:ore )?\\d{1,2}(?:[:.,]\\d{2})?)?\\)?', 'gi');
const tail = /\s*[(,;.–-]?\s*\b(?:portare|ricordar\w*|per (?:tutti|gli assenti|i ragazzi|chi|il gruppo|gli alunni|la classe)|assenti|gruppo [a-z0-9]\b|solo (?:gli|i|per)|durata|con (?:l'uso |uso )?(?:della |la )?calcolatrice|valida per|con voto|buono studio|buon lavoro|prevista?|programmata|fissata)\b.*$/i;
const declared = /^\s*(?:gli )?(?:argoment\w+|programma|contenuti)(?: (?:della verifica|della prova|da studiare))?\s*[:–-]\s*(.+)$/i;
const onlyPreposition = /^(?:di|d'|a|al|alla|in|il|la|per|e|con|da|dal)?\s*$/i;
const leadingPreposition = /^(?:(?:di|del|della|dello|dei|degli|delle)\s+|dell'|d')(?=\S)/i;
const dateLead = /(?:\b(?:del|di|il|per il|per|al|dal|in data|giorno|fissata|prevista)\s*)+$/i;
const generic = new Set([
  'capitolo', 'capitoli', 'unita', 'unit', 'modulo', 'pagina', 'pagine', 'programma', 'argomenti', 'argomento', 'svolti', 'svolto', 'spiegati', 'trattati', 'fatti', 'fatto', 'tutto',
  'tutti', 'tutta', 'classe', 'libro', 'appunti', 'ultimi', 'ultima', 'ultimo', 'lezione', 'lezioni', 'parte', 'prima', 'seconda', 'terza', 'primo', 'secondo', 'esercizi', 'esercizio',
  'scritta', 'scritto', 'orale', 'verifica', 'prova', 'recupero', 'test', 'compito', 'oggi', 'domani', 'materia', 'teoria', 'generale', 'voto', 'studenti', 'alunni', 'gruppo', 'quadrimestre', 'trimestre', 'periodo',
]);
const onlyTestWords = new Set(['scritta', 'scritto', 'orale', 'orali', 'verifica', 'prova', 'classe']);

const trimChars = (s, chars) => {
  let a = 0;
  let b = s.length;
  while (a < b && chars.includes(s[a])) a += 1;
  while (b > a && chars.includes(s[b - 1])) b -= 1;
  return s.slice(a, b);
};

const count = (s, c) => s.split(c).length - 1;

/** Le parole di un argomento che si possono cercare: non "capitolo 3", "tutto il programma". */
export const isSearchable = (topic) => topicWords(topic).some((w) => w.length >= 3 && !generic.has(w));

/** L'argomento scritto nel testo di una prova ("Verifica di matematica sui logaritmi" → "Logaritmi"), se c'è. */
export function testTopic(notes) {
  const t = writtenTopic(notes);
  return t == null ? null : capFirst(t);
}

/** Lo stesso, con le maiuscole e le minuscole del docente: serve dentro a una frase. */
export function writtenTopic(notes) {
  const list = sentences(notes);
  for (const s of list) {
    const m = declared.exec(s);
    const t = m && clean(m[1]);
    if (t) return t;
  }
  for (const s of list) {
    const m = findFirst(test, s);
    const t = m && clean(s.slice(m.end));
    if (t) return t;
  }
  // "Verifica di storia. Rivoluzione francese e Napoleone."
  const first = list.findIndex((s) => test.test(s));
  const next = first >= 0 ? list[first + 1] : null;
  if (next && findFirst(tail, next)?.start !== 0) {
    const t = clean(next);
    if (t && isSearchable(t)) return t;
  }
  return null;
}

function clean(text) {
  let t = withoutDates(text).replace(hours, '').replace(/\s+/g, ' ').trim();
  for (let i = 0; i < 2; i += 1) t = t.replace(qualifier, '').replace(subject, '');
  t = t.replace(connector, '').replace(tail, '');
  t = trimChars(t.trim(), ':,;.-–•*').trim();
  if (t.startsWith('(') && t.endsWith(')')) t = t.slice(1, -1).trim();
  if (count(t, '(') !== count(t, ')')) t = t.replace(/[()]/g, '').trim();
  const hasDigits = /\d/.test(t);
  // Resta il nome di una persona o una parola sola senza significato: non è un argomento.
  if (!topicWords(t).length && !hasDigits) return null;
  if (onlyPreposition.test(t)) return null;
  if (t.length < 3 || (topicWords(t).every((w) => onlyTestWords.has(w)) && !hasDigits)) return null;
  return shortened(t.replace(leadingPreposition, ''));
}

function withoutDates(text) {
  const collapsed = text.replace(/\s+/g, ' ').trim();
  const rules = ruleText(collapsed);
  // Le posizioni valgono solo se togliere gli accenti non ha cambiato la lunghezza.
  if (rules.length !== collapsed.length + 2) return collapsed;
  let out = collapsed;
  for (const d of SmartDates.find(rules, new Date()).reverse()) {
    const start = Math.max(0, d.start - 1);
    const lead = findFirst(dateLead, out.slice(0, start));
    out = out.slice(0, lead ? lead.start : start) + out.slice(Math.max(0, d.end - 1));
  }
  return out;
}

/** Un argomento lungo si ferma alla prima pausa utile. */
export function shortened(text, max = 90) {
  if (text.length <= max) return text;
  const cut = Math.max(...[',', ';', '.', ':'].map((c) => text.lastIndexOf(c, max)));
  if (cut > Math.floor(max / 3)) return text.slice(0, cut).trim();
  const head = text.slice(0, max);
  const space = head.lastIndexOf(' ');
  return `${(space >= 0 ? head.slice(0, space) : head).trim()}…`;
}

// MARK: - Lezioni

const notStudy = /^\s*(?:verific(?:a|he)\b|compito in classe|test\b|interrogazion|interrogh|assemblea|sorveglianza|supplenza|sostituzione|uscita|viaggio|consegna|correzione (?:della |delle |del |dei )?(?:verific|compit|test)|vacanz|sciopero|simulazion|prova|lezione non svolta|(?:ripasso|esercitazion[ei]|esercizi|preparazione)(?: generale)? (?:in vista|in preparazione|per|alla|della|pre)\b.{0,12}(?:verific|compit|test|prova|interrog)|-+\s*$|\.+\s*$)/i;
const lessonLead = /^\s*(?:spiegazione|introduzione|ripasso|lezione frontale|lezione|continuazione|approfondimento|inizio|fine|conclusione|completamento|esercizi|esercitazione)\s*(?:(?:su|sul|sui|sugli|sulla|sulle|di|del|della|dei|degli|delle|ai|al|alla|alle|agli|a)\b\s*|(?:sull'|dell'|all')|[:–-]\s*)+/i;
const lessonExercises = /\s*[,;.(–-]?\s*\b(?:eserciz\w*|ess?\.|pagg?\.?|pagin[ae]|n\.|compiti|correzione)\b.*$/i;

/** La lezione ha un argomento da studiare (non una verifica, un'assemblea o una supplenza). */
export const isStudyTopic = (topic) => !!topic?.trim() && !notStudy.test(topic) && topicWords(topic).length > 0;

/** L'argomento di una lezione, pronto per una ricerca: senza "Spiegazione:", pagine ed esercizi. */
export function lessonTopic(topic) {
  if (!isStudyTopic(topic)) return null;
  const s = sentences(topic).find(isStudyTopic);
  if (!s) return null;
  const t = trimChars(s.replace(lessonLead, '').replace(lessonExercises, '').trim(), ':,;.-–').trim();
  const short = shortened(capFirst(t), 70);
  return isSearchable(short) ? short : null;
}

/** Due testi parlano della stessa cosa: quante radici hanno in comune. */
export function commonStems(a, b) {
  const stems = (text) => new Set(topicWords(text).filter((w) => !generic.has(w)).map(stem));
  const first = stems(a);
  return [...stems(b)].filter((s) => first.has(s)).length;
}
