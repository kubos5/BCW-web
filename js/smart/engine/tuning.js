// Come BCW interroga un modello: le domande, che cosa vedono e i limiti. Il testo delle domande è quello provato con
// Gemma 4 e Gemini Nano (`AGENTS.md` di BCW per Android, sezione 3.7) ed è uguale nelle tre versioni di BCW: se lo cambi,
// riprovalo e cambia anche `cache`, così le risposte alla domanda di prima non valgono più. Tra graffe, il posto dei dati.

import { DebugOverrides } from '../../debug.js';
import { fingerprint } from './fingerprint.js';

export const SmartTask = {
  events: {
    title: 'Avvisi dell\'agenda', detail: 'Verifica, compito o altro, per quelli che le regole lasciano in dubbio', cache: 'events.3', maxTokens: 400,
    prompt: 'Leggi gli avvisi di un registro scolastico italiano. Per ognuno scegli che cosa succede quel giorno e scrivi una lettera:\n'
      + 'V = quel giorno gli studenti vengono valutati: verifica, compito in classe, interrogazione (anche "volontari" o "sentirò chi manca"), prova scritta o orale, recupero, simulazione;\n'
      + 'C = per quel giorno c\'è un lavoro da fare a casa: esercizi, pagine da leggere o studiare, video da guardare, file o schede da completare, relazioni da finire, anche se serve a preparare una verifica;\n'
      + 'E = tutto il resto: uscite, incontri, riunioni, verifiche già fatte che vengono corrette o riconsegnate, prove rinviate, moduli da riportare, cose da portare.\n'
      + 'Rispondi solo con una riga per avviso, numero e lettera, per esempio "1 V". Non spiegare.\n\n'
      + '{avvisi}',
  },
  phrases: {
    title: 'Frasi del riassunto', detail: 'Come si raccontano gli eventi che le regole non conoscono', cache: 'phrases.2', maxTokens: 400,
    prompt: 'Questi sono avvisi del registro di una scuola italiana. Riscrivi ognuno come una cosa che succede, con l\'articolo davanti, con le maiuscole solo per nomi propri e sigle, al massimo 8 parole.\n'
      + 'Usa solo le parole dell\'avviso, senza aggiungere niente. Scrivi 0 se non si capisce che cosa succede.\n'
      + 'Esempi: "INCONTRO ESPERTO DROGHE" diventa "un incontro con un esperto sulle droghe"; "Foto annuario palestra" diventa "le foto per l\'annuario in palestra".\n'
      + 'Rispondi con una riga per avviso, numero e testo. Non spiegare.\n\n'
      + '{avvisi}',
  },
  timetable: {
    title: 'Orario dalle lezioni', detail: 'Quale materia c\'è a ogni ora, un giorno per domanda', cache: 'timetable', maxTokens: 120,
    prompt: 'Queste sono le materie che una classe italiana ha avuto di {giorno}. Ogni lettera è una materia:\n'
      + '{materie}\n\n'
      + 'Quante volte c\'è stata ogni materia, ora per ora:\n'
      + '{ore}\n\n'
      + 'Scrivi l\'orario di {giorno} che vale adesso: per ogni ora la materia più frequente, o quella nuova se nelle ultime 3 settimane c\'è sempre lei. Una materia che c\'è una volta sola è una supplenza e non conta. Se la più frequente è un\'attività che si fa nelle ore di altre materie (educazione civica, orientamento, sostegno, assemblee, progetti), scrivi la seconda più frequente.\n'
      + 'Rispondi con una riga per ora: numero, spazio e lettera ("A+B" se sono due insieme, "-" se di solito non c\'è lezione), per esempio "1 A". Non spiegare.',
  },
  subjects: {
    title: 'Nomi delle materie', detail: 'Il nome breve di quelle che le regole non sanno accorciare', cache: 'subjects.2', maxTokens: 250,
    prompt: 'Queste sono le materie di una scuola superiore italiana, con i nomi lunghi del registro. Scrivi per ognuna il nome breve che userebbe uno studente: una o due parole, o la sigla se tutti la chiamano così.\n'
      + 'Esempi: "Lingua e letteratura italiana" diventa "Italiano", "Disegno e storia dell\'arte" diventa "Arte", "Lingua e cultura straniera (Francese)" diventa "Francese".\n'
      + 'Rispondi con una riga per materia: il numero e solo il nome breve, senza ripetere quello lungo. Per esempio "1 Italiano".\n\n'
      + '{materie}',
  },
  notices: {
    title: 'Date delle comunicazioni', detail: 'Che cosa succede nei giorni nominati da una circolare', cache: 'notices.2', maxTokens: 200,
    prompt: 'Queste frasi vengono dalla circolare di una scuola italiana intitolata "{titolo}". Ognuna contiene una data. Scrivi per ognuna che cosa bisogna fare o che cosa succede quel giorno, con una lettera:\n'
      + 'P = scadenza per pagare;\n'
      + 'C = scadenza per consegnare o firmare qualcosa;\n'
      + 'I = scadenza per iscriversi, aderire o rispondere;\n'
      + 'E = quel giorno c\'è un evento: uno spettacolo, un\'uscita, un ritrovo, una riunione, un cambio d\'orario;\n'
      + 'N = la data è solo un riferimento a un altro documento o a qualcosa di già successo (una delibera, una circolare precedente).\n'
      + 'Rispondi solo con una riga per frase, numero e lettera, per esempio "1 E". Non spiegare.\n\n'
      + '{frasi}',
  },
  similar: {
    title: 'Argomenti vicini', detail: 'Quali prove già fatte servono a ripassare per la prossima', cache: 'similar.2', maxTokens: 60,
    prompt: 'La prossima verifica di {materia} è su: {argomento}.\n'
      + 'Questi sono gli argomenti delle prove già fatte:\n'
      + '{prove}\n'
      + 'Se uno studente è andato male in una di queste prove, quali argomenti deve ripassare per la prossima, perché ne sono la base o ne fanno parte? Scegli al massimo i tre più vicini. Rispondi solo con i numeri separati da virgole, oppure 0 se nessuno.',
  },
  search: {
    title: 'Ricerca per significato', detail: 'Le parole vicine a quelle cercate', cache: 'search', maxTokens: 120,
    prompt: 'Uno studente cerca "{ricerca}" nel suo registro scolastico, dove i professori scrivono gli argomenti delle lezioni, le verifiche e i compiti.\n'
      + 'Scrivi 10 parole o nomi propri che un professore scriverebbe parlando proprio di questo: argomenti vicini, persone, luoghi, termini tecnici, sinonimi. Niente parole generiche come "lezione" o "analisi".\n'
      + 'Rispondi solo con le parole, in italiano, separate da virgole.',
  },
};

export const SLOT = /\{[a-z]+\}/g;
/** I posti dei dati nella domanda di serie: senza, il modello non li vedrebbe. */
export const slotsOf = (task) => [...new Set(SmartTask[task].prompt.match(SLOT))];

/**
 * Una cosa che il modello può vedere o no insieme ai testi. `local`: solo con un modello sul dispositivo, perché il
 * consenso per il servizio online non ne parla.
 */
export const SmartDetail = {
  eventSubject: { title: "Materia dell'avviso", task: 'events', normal: false, local: true },
  eventTeacher: { title: "Docente dell'avviso", task: 'events', normal: false, local: true },
  eventTime: { title: "Giorno e ora dell'avviso", task: 'events', normal: false, local: true },
  timetableTeacher: { title: 'Docenti, come numeri', task: 'timetable', normal: true },
  timetableShared: { title: "Attività che non sono la materia dell'ora", task: 'timetable', normal: true },
  noticeTitle: { title: 'Titolo della comunicazione', task: 'notices', normal: true },
  similarSubject: { title: 'Materia della prova', task: 'similar', normal: true },
};

/** Un numero che cambia le risposte: quanto si chiede e quanto si manda. `tasks` vuoto = vale per il modello. */
export const SmartValue = {
  // In decimi. A zero, e con una scelta sola, la stessa domanda ha sempre la stessa risposta.
  temperature: { title: 'Temperatura', normal: 0, min: 0, max: 20, step: 1, tasks: [] },
  topK: { title: 'Top-K', normal: 1, min: 1, max: 64, step: 1, tasks: [] },
  // In decimi.
  topP: { title: 'Top-P', normal: 10, min: 1, max: 10, step: 1, tasks: [] },
  // Domanda e risposta insieme. Le domande di BCW stanno in circa 2.000.
  contextSize: { title: 'Contesto di Gemma', normal: 3072, min: 1024, max: 8192, step: 512, tasks: [] },
  // Gemma occupa molta memoria: dopo questi secondi senza domande si libera.
  idle: { title: 'Gemma resta in memoria', normal: 60, min: 10, max: 600, step: 10, tasks: [] },

  batch: { title: 'Testi per domanda', normal: 12, min: 1, max: 30, step: 1, tasks: ['events', 'phrases'] },
  textLength: { title: 'Lettere per testo', normal: 300, min: 50, max: 1000, step: 50, tasks: ['events', 'phrases', 'notices', 'similar'] },
  pastDays: { title: 'Giorni passati', normal: 14, min: 0, max: 60, step: 1, tasks: ['events'] },
  maxEvents: { title: 'Avvisi al massimo', normal: 40, min: 5, max: 200, step: 5, tasks: ['events'] },
  phraseDays: { title: 'Giorni futuri', normal: 14, min: 1, max: 60, step: 1, tasks: ['phrases'] },
  maxPhrases: { title: 'Eventi al massimo', normal: 24, min: 4, max: 100, step: 4, tasks: ['phrases'] },
  testDays: { title: 'Giorni futuri', normal: 21, min: 1, max: 90, step: 1, tasks: ['similar'] },
  maxTests: { title: 'Verifiche al massimo', normal: 6, min: 1, max: 20, step: 1, tasks: ['similar'] },
  maxTopics: { title: 'Prove già fatte al massimo', normal: 20, min: 2, max: 60, step: 2, tasks: ['similar'] },
};
/** Con la stessa domanda il modello può rispondere in un altro modo. */
const changesAnswers = new Set(['temperature', 'topK', 'topP']);

const TUNING = 'bcw.debug.smartTuning';
const MAX_QUESTIONS = 40;

const empty = () => ({ prompts: {}, tokens: {}, values: {}, details: {}, off: [] });

/** Ciò che una versione nuova di BCW non conosce più si salta. */
function decode(text) {
  let o;
  try { o = JSON.parse(text); } catch { return empty(); }
  const keep = (name, known, isValid) => Object.fromEntries(Object.entries(o?.[name] ?? {}).filter(([k, v]) => Object.hasOwn(known, k) && isValid(v)));
  return {
    prompts: keep('prompts', SmartTask, (v) => typeof v === 'string'), tokens: keep('tokens', SmartTask, Number.isInteger),
    values: keep('values', SmartValue, Number.isInteger), details: keep('details', SmartDetail, (v) => typeof v === 'boolean'),
    off: Array.isArray(o?.off) ? o.off.filter((t) => Object.hasOwn(SmartTask, t)) : [],
  };
}

const isEmpty = (t) => !t.off.length && [t.prompts, t.tokens, t.values, t.details].every((m) => !Object.keys(m).length);

/**
 * Ciò che il menu di debug (Impostazioni › Debug › Modello) ha cambiato: solo le differenze dai valori di serie, salvate
 * in questo browser. Le ultime domande con la loro risposta restano invece solo in memoria, e solo se il menu di debug si
 * vede: dentro ci sono i testi del registro.
 */
export const SmartDebug = {
  tuning: empty(),
  /** Dalla più recente: `{ id, time, task, engine, prompt, answer, error, millis }`. */
  log: [],
  asked: 0,

  load() {
    let saved = null;
    try { saved = localStorage.getItem(TUNING); } catch { /* archiviazione bloccata: valgono i valori di serie */ }
    this.tuning = saved ? decode(saved) : empty();
  },

  save() {
    try {
      if (this.isDefault) localStorage.removeItem(TUNING);
      else localStorage.setItem(TUNING, JSON.stringify(this.tuning));
    } catch { /* spazio pieno o archiviazione bloccata: vale finché la pagina resta aperta */ }
  },

  get isDefault() { return isEmpty(this.tuning); },
  prompt(task) { return this.tuning.prompts[task] ?? SmartTask[task].prompt; },
  maxTokens(task) { return this.tuning.tokens[task] ?? SmartTask[task].maxTokens; },
  value(name) { return this.tuning.values[name] ?? SmartValue[name].normal; },
  shows(detail) { return this.tuning.details[detail] ?? SmartDetail[detail].normal; },
  isOff(task) { return this.tuning.off.includes(task); },

  // Tornando al valore di serie la voce sparisce: `isDefault` dice se c'è ancora qualcosa di cambiato.
  change(group, key, value, normal) {
    if (value === normal) delete this.tuning[group][key];
    else this.tuning[group][key] = value;
    this.save();
  },

  setPrompt(task, text) { this.change('prompts', task, text, SmartTask[task].prompt); },
  setTokens(task, tokens) { this.change('tokens', task, tokens, SmartTask[task].maxTokens); },
  setValue(name, value) {
    const v = SmartValue[name];
    this.change('values', name, Math.min(v.max, Math.max(v.min, value)), v.normal);
  },
  setDetail(detail, on) { this.change('details', detail, on, SmartDetail[detail].normal); },
  setTask(task, on) {
    this.tuning.off = this.tuning.off.filter((t) => t !== task).concat(on ? [] : [task]);
    this.save();
  },

  /** Una domanda torna com'era: testo, risposta, dati e limiti. */
  restore(task) {
    delete this.tuning.prompts[task];
    delete this.tuning.tokens[task];
    for (const k of Object.keys(this.tuning.values)) if (SmartValue[k].tasks.includes(task)) delete this.tuning.values[k];
    for (const k of Object.keys(this.tuning.details)) if (SmartDetail[k].task === task) delete this.tuning.details[k];
    this.setTask(task, true);
  },

  isChanged(task) {
    const t = this.tuning;
    return task in t.prompts || task in t.tokens || t.off.includes(task)
      || Object.keys(t.values).some((k) => SmartValue[k].tasks.includes(task)) || Object.keys(t.details).some((k) => SmartDetail[k].task === task);
  },

  reset() {
    this.tuning = empty();
    this.save();
  },

  /** Tiene a parte le risposte avute con un'altra domanda: tornando ai valori di serie quelle di prima valgono ancora. */
  mark(task) {
    const t = this.tuning;
    const sorted = (map, counts) => Object.entries(map).filter(([k]) => counts(k)).sort(([a], [b]) => (a < b ? -1 : 1));
    const changed = [
      ...[t.prompts[task], t.tokens[task]].filter((v) => v != null),
      ...sorted(t.values, (k) => SmartValue[k].tasks.includes(task) || changesAnswers.has(k)), ...sorted(t.details, (k) => SmartDetail[k].task === task),
    ];
    return changed.length ? `~${fingerprint(JSON.stringify(changed))}` : '';
  },

  record(task, engine, prompt, answer, error, millis) {
    if (!DebugOverrides.menuVisible) return;
    this.log = [{ id: this.asked, time: new Date(), task, engine, prompt, answer, error, millis }, ...this.log].slice(0, MAX_QUESTIONS);
    this.asked += 1;
  },

  clearLog() { this.log = []; },
};

SmartDebug.load();
