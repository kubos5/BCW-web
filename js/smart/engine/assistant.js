// Il motore scelto dall'utente, al lavoro sui dati di BCW. Aggiunge soltanto: le regole funzionano sempre, e se il modello
// non c'è, sbaglia formato o non risponde resta ciò che dicono loro. Ciò che il modello ha già letto si salva nella cache
// dell'account e non si chiede due volte. Con l'account BCW le risposte si condividono senza i testi (`readings.js`): un
// browser senza modello usa quelle del telefono. Da `SmartAssistant.kt` di BCW per Android.

import { News } from '../../news.js';
import { addDays, startOfDay } from '../../util.js';
import { smartContext, uncertainEvents } from '../agenda.js';
import { TimetableEvidence } from '../evidence.js';
import { shortSubject } from '../names.js';
import { registerNameOf } from '../subjects.js';
import { checkedPhrase, eventPhrase, isActiveTest } from '../summary.js';
import { words } from '../text.js';
import { isSearchable, testTopic } from '../topic.js';
import { CloudModel, EngineError, isComplete, serviceHost } from './cloud.js';
import { fingerprint } from './text-hash.js';
import { Gemma } from './gemma.js';
import { PowerSaving } from './power.js';
import * as prompts from './prompts.js';
import { eventReading, noticeReading, readEventKind, readNoticeActions, readSimilar, similarReading, withReadings } from './readings.js';
import { SmartDebug, SmartTask } from './tuning.js';

/** Chi aiuta le regole di BCW (Impostazioni › Funzioni intelligenti › Modello). Vale solo per questo browser. */
export const EngineKind = {
  rules: { title: 'Solo regole' },
  device: { title: 'Su questo computer' },
  cloud: { title: 'Servizio con la tua chiave' },
};

const KIND = 'bcw.smart.engine';
const SERVICE = 'bcw.smart.service';
const CONSENT = 'bcw.smart.consent';
/** Cresce quando cambia l'elenco di ciò che esce dal browser. 2: materie e orario. */
const SENT = 2;
const UNKNOWN = 'unknown';
/** Da quante lettere il nome di una materia è troppo lungo. */
const LONG_NAME = 16;
const MAX_RESULTS = 6;
const MAX_ANSWERS = 400;
const emptyService = { address: '', model: '', key: '', keepsKey: true };

const load = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
const save = (key, value) => {
  try {
    if (value == null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch { /* archiviazione bloccata: vale finché la pagina resta aperta */ }
};
const loadJSON = (key) => { try { return JSON.parse(load(key)); } catch { return null; } };
const chunked = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));
const byDay = (a, b) => a.day - b.day;
const eventKey = (e) => `${e.id}:${fingerprint(e.notes)}`;

/** Quanto spesso si guarda se il risparmio energetico è cominciato o finito, mentre BCW è in vista. */
const POWER_CHECK = 60_000;

/** Con il risparmio energetico un modello sul computer non lavora: non è un errore, la pagina lo dice da sé. */
export class EnginePaused extends EngineError {
  constructor() { super('Il modello è in pausa con il risparmio energetico.'); }
}

export class SmartAssistant {
  constructor(model) {
    this.model = model;
    const kind = load(KIND);
    this.chosen = Object.hasOwn(EngineKind, kind ?? '') ? kind : 'rules';
    this.service = { ...emptyService, ...loadJSON(SERVICE) };
    this.consent = load(CONSENT);
    /** Quale motore non ha risposto l'ultima volta e perché: `{ engine, message }`. */
    this.failure = null;
    this.gemma = new Gemma(() => this.changed(), () => this.refresh());
    this.power = new PowerSaving(() => this.powerChanged());
    /** Ferma le domande in corso quando comincia il risparmio energetico. */
    this.pause = new AbortController();
    /** Domande in corso a un modello sul computer. */
    this.asking = 0;
    /** Un motore finto per le prove. */
    this.testGenerator = null;
    this.job = null;
    /** C'era altro da chiedere, ma BCW non era in vista. */
    this.isWaiting = false;
    /** Le parole suggerite per le ultime ricerche. */
    this.related = new Map();
    this.clearResults();
    const { document } = globalThis;
    if (!document) return;
    // Il risparmio si accende di solito dalle impostazioni del computer: tornando su BCW si guarda subito.
    globalThis.addEventListener('focus', () => this.checkPower(true));
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'hidden') this.checkPower(true);
      if (this.canWork() && this.isWaiting) this.refresh();
    });
    setInterval(() => this.checkPower(), POWER_CHECK);
  }

  clearResults() {
    /** Che cosa sono gli eventi incerti (id → tipo): `AppModel.agenda` li legge da qui. */
    this.guesses = new Map();
    /** Voti su argomenti simili a quelli di una prova (id della prova → id dei voti). */
    this.similarGrades = new Map();
    /** Come il modello racconta gli eventi che le regole non conoscono (id → frase), per il riassunto della giornata. */
    this.phrases = new Map();
  }

  changed() { this.model.onChange?.(); }

  choose(kind) {
    if (kind === 'device') {
      this.gemma.forgetFailure();
      this.gemma.findGPU();
    }
    this.chosen = kind;
    save(KIND, kind === 'rules' ? null : kind);
    this.failure = null;
    this.changed();
    this.refresh();
  }

  /** L'errore dell'ultima domanda, se il motore è ancora quello. */
  errorOf(engineID) { return this.failure?.engine === engineID ? this.failure.message : null; }

  failed(generator, error) {
    if (!(error instanceof EngineError)) throw error;
    if (error instanceof EnginePaused) return;
    this.failure = { engine: generator.id, message: error.message };
    this.changed();
  }

  // MARK: Servizio dell'utente

  get serviceIsComplete() { return isComplete(this.service); }
  get serviceHost() { return serviceHost(this.service.address); }
  get consentKey() { return `${this.serviceHost} ${SENT}`; }
  /** L'utente ha accettato di mandare i testi a questo servizio; si chiede di nuovo cambiando indirizzo o se BCW comincia a mandare altro (`SENT`). */
  get hasConsent() { return this.serviceIsComplete && this.consent === this.consentKey; }

  /** `keepsKey` falso: la chiave resta solo finché BCW è aperta. Non si sincronizza mai. */
  saveService({ address, model, key, keepsKey }) {
    this.service = { address: address.trim(), model: model.trim(), key: key.trim(), keepsKey };
    save(SERVICE, JSON.stringify({ ...this.service, key: keepsKey ? this.service.key : '' }));
    this.failure = null;
    this.changed();
  }

  acceptService() {
    this.consent = this.consentKey;
    save(CONSENT, this.consent);
    this.choose('cloud');
  }

  deleteService() {
    this.service = { ...emptyService };
    this.consent = null;
    save(SERVICE, null);
    save(CONSENT, null);
    if (this.chosen === 'cloud') this.choose('rules');
    else this.changed();
  }

  /** Una domanda di prova, per sapere se indirizzo, modello e chiave vanno bene. */
  async testService(settings = this.service) {
    const answer = await new CloudModel(settings).generate(prompts.classifyPrompt(['Verifica di storia sul Risorgimento']), 200);
    if (!prompts.readClasses(answer, 1).size) throw new EngineError('Il servizio risponde, ma questo modello non segue le istruzioni: provane un altro.');
    this.failure = null;
  }

  // MARK: Motore al lavoro

  /**
   * Il motore scelto e pronto, se la domanda (`task`) non è spenta nel menu di debug. Anche in pausa: ciò che ha già letto
   * vale sempre. Per fargli domande c'è `generator()`. Senza BCW+, dove serve, lavorano solo le regole.
   */
  engine(task = null) {
    if (!this.model.preferences.isPlusUnlocked() || (task && SmartDebug.isOff(task))) return null;
    if (this.testGenerator) return this.testGenerator;
    if (this.chosen === 'device') return this.gemma.isReady ? this.gemma : null;
    return this.chosen === 'cloud' && this.hasConsent ? new CloudModel(this.service) : null;
  }

  /** Il motore a cui si possono fare domande adesso. */
  generator(task = null) {
    const engine = this.engine(task);
    return engine && !this.pauses(engine) ? engine : null;
  }

  /** C'è un modello che scrive: può proporre i nomi delle materie e ricavare l'orario. */
  get canWrite() { return this.generator() != null; }
  /** C'è un modello, anche in pausa: ciò che ha già risposto si può usare. */
  get hasAnswers() { return this.engine() != null; }

  // MARK: Risparmio energetico

  /** Le regole e il servizio online non c'entrano: si fermano solo i modelli sul computer (richiesta dell'utente). */
  pauses(engine) { return this.power.isOn && !engine.isRemote; }
  get isPaused() {
    const engine = this.engine();
    return engine != null && this.pauses(engine);
  }

  /** Mentre un modello lavora lo schermo rallenta da sé: si misura solo tra una domanda e l'altra. */
  async checkPower(again = false) {
    if (!this.asking && this.engine()?.isRemote === false) await this.power.check(again);
  }

  powerChanged() {
    if (this.power.isOn) {
      this.pause.abort(new EnginePaused());
      this.pause = new AbortController();
      this.gemma.unload();
    }
    this.changed();
    // Finito il risparmio, il modello legge ciò che nel frattempo era rimasto indietro.
    if (this.engine()?.isRemote === false) this.refresh();
  }

  /** Una risposta del motore; un modello sul computer si ferma se intanto comincia il risparmio energetico. */
  async answer(generator, prompt, maxTokens, signal) {
    if (generator.isRemote) return generator.generate(prompt, maxTokens, signal);
    await this.checkPower();
    if (this.pauses(generator)) throw new EnginePaused();
    this.asking += 1;
    try {
      return await generator.generate(prompt, maxTokens, signal ? AbortSignal.any([signal, this.pause.signal]) : this.pause.signal);
    } finally {
      this.asking -= 1;
    }
  }

  /** Una domanda al motore; il menu di debug tiene le ultime con la risposta. */
  async ask(generator, task, prompt, { maxTokens = SmartDebug.maxTokens(task), signal = null } = {}) {
    const start = performance.now();
    const record = (answer, error) => SmartDebug.record(task, generator.id, prompt, answer, error, Math.round(performance.now() - start));
    try {
      const answer = await this.answer(generator, prompt, maxTokens, signal);
      record(answer, null);
      return answer;
    } catch (error) {
      if (error instanceof EngineError) record(null, error.message);
      throw error;
    }
  }

  /** Dimentica ciò che il motore di adesso ha già letto e gli chiede tutto di nuovo (menu di debug). */
  async askAgain() {
    const cache = this.model.client?.cache;
    const generator = this.generator();
    if (cache && generator) for (const task of Object.keys(SmartTask)) await cache.store('{}', this.answersPath(task, generator.id));
    this.related.clear();
    this.refresh();
  }

  /** Rilegge con il modello ciò su cui le regole non bastano. Si chiama quando cambiano i dati o il motore. */
  async refresh() {
    this.job?.abort();
    const job = new AbortController();
    this.job = job;
    this.isWaiting = false;
    this.checkPower();
    try {
      await this.readAgenda(job.signal);
      await this.describeEvents(job.signal);
      await this.findSimilarGrades(job.signal);
      if (!job.signal.aborted && this.generator()) this.failure = null;
    } catch (error) {
      if (job.signal.aborted) return;
      const engine = this.engine();
      if (engine) this.failed(engine, error);
      else if (!(error instanceof EngineError)) throw error;
    } finally {
      if (this.job === job) this.job = null;
    }
  }

  /** Altro account: i risultati di prima non valgono più. */
  reset() {
    this.job?.abort();
    this.job = null;
    this.clearResults();
    this.related.clear();
  }

  /** Con la pagina nascosta un modello consumerebbe batteria o credito senza che nessuno guardi: riprende tornando su BCW. */
  canWork() {
    if (this.isPaused) return false;
    const visible = globalThis.document?.visibilityState !== 'hidden';
    if (!visible) this.isWaiting = true;
    return visible;
  }

  answersPath(task, engineID) { return `smart/${SmartTask[task].cache}/${engineID}${SmartDebug.mark(task)}`; }

  /** Le risposte già avute: `{ get, put }`, salvate nella cache dell'account (solo le più recenti). */
  async answers(session, task, generator) {
    const path = this.answersPath(task, generator.id);
    let saved = null;
    try { saved = JSON.parse(await session.cache.load(path)); } catch { /* cache vuota o rovinata */ }
    const answers = new Map(Object.entries(saved && typeof saved === 'object' ? saved : {}));
    return {
      get: (key) => answers.get(key),
      put: (entries) => {
        for (const [key, value] of entries) answers.set(key, value);
        return session.cache.store(JSON.stringify(Object.fromEntries([...answers].slice(-MAX_ANSWERS))), path);
      },
    };
  }

  // MARK: Risposte condivise

  /** Le risposte condivise con l'account BCW, se la voce "Risposte del modello" è accesa. */
  get shared() {
    const { model } = this;
    return model.isCloud && !model.isDemo && model.preferences.syncs('smart') ? model.preferences.get('smartReadings') ?? {} : null;
  }

  /**
   * Manda agli altri dispositivi le risposte appena avute (`fresh`, gli id) e quelle che mancano. Con le domande cambiate
   * dal menu di debug no: agli altri servono quelle vere.
   */
  share(task, readings, fresh = new Set()) {
    const { shared } = this;
    if (!shared || SmartDebug.mark(task)) return;
    const next = withReadings(shared, readings, fresh);
    if (next !== shared) this.model.preferences.set('smartReadings', next);
  }

  // MARK: Agenda

  setGuesses(guesses) {
    const before = this.guesses;
    if (before.size === guesses.size && [...guesses].every(([id, kind]) => before.get(id) === kind)) return;
    this.guesses = guesses;
    this.changed();
    // Una verifica riconosciuta adesso vuole il suo promemoria.
    this.model.remindersChanged();
  }

  async readAgenda(signal) {
    const { model } = this;
    const session = model.client;
    if (!session) return;
    const generator = this.engine('events');
    if (!model.preferences.smartEvents || (!generator && !this.shared)) return this.setGuesses(new Map());
    const today = startOfDay(new Date());
    const from = addDays(today, -SmartDebug.value('pastDays'));
    const uncertain = uncertainEvents(model.registerAgenda.filter((e) => e.day >= from), smartContext({
      today, subjects: model.subjects, corrections: model.preferences.eventCorrections, lessons: () => [...model.lessonsByDay.values()].flat(),
    })).sort((a, b) => byDay(a.event, b.event));
    const answers = generator && await this.answers(session, 'events', generator);
    if (signal.aborted || model.client !== session) return;
    const own = (event) => { const kind = answers?.get(eventKey(event)); return kind === UNKNOWN ? undefined : kind; };
    const apply = () => this.setGuesses(new Map(uncertain.flatMap(({ event, asksTest }) => {
      const kind = own(event) ?? readEventKind(this.shared, event);
      // Un avviso che non nomina una prova può essere solo un compito: una verifica deve essere scritta.
      return kind && (asksTest || kind === 'homework') ? [[event.id, kind]] : [];
    })));
    apply();
    if (generator) {
      const asked = uncertain.slice(0, SmartDebug.value('maxEvents')).map(({ event }) => event);
      const missing = asked.filter((e) => answers.get(eventKey(e)) == null);
      for (const batch of chunked(missing, SmartDebug.value('batch'))) {
        if (signal.aborted || !this.canWork()) break;
        const answer = await this.ask(generator, 'events', prompts.classifyPrompt(batch.map((e) => prompts.promptEvent(e, generator.isRemote))), { signal });
        const kinds = prompts.readClasses(answer, batch.length);
        // Anche "non lo so" si ricorda, altrimenti si chiederebbe a ogni aggiornamento.
        await answers.put(batch.map((e, i) => [eventKey(e), kinds.get(i) ?? UNKNOWN]));
        if (signal.aborted || model.client !== session) return;
        apply();
      }
      this.share('events', asked.filter(own).map((e) => eventReading(e, own(e))), new Set(missing.map((e) => e.id)));
    }
    News.markFirstGuesses(model);
  }

  /** Gli eventi dei prossimi giorni che le regole non sanno raccontare ("Autore in biblioteca, Aula Magna"). */
  async describeEvents(signal) {
    const { model } = this;
    const session = model.client;
    if (!session || signal.aborted) return;
    const generator = this.engine('phrases');
    if (!generator || !model.preferences.smartSummary) {
      if (this.phrases.size) { this.phrases = new Map(); this.changed(); }
      return;
    }
    const today = startOfDay(new Date());
    const until = addDays(today, SmartDebug.value('phraseDays'));
    const events = model.agenda.filter((e) => e.kind === 'event' && !e.notice && !e.smart?.change && e.day >= today && e.day <= until && e.notes.trim() && !eventPhrase(e.notes))
      .sort(byDay).slice(0, SmartDebug.value('maxPhrases'));
    const answers = await this.answers(session, 'phrases', generator);
    const apply = () => {
      if (signal.aborted || model.client !== session) return;
      this.phrases = new Map(events.flatMap((e) => {
        const phrase = answers.get(eventKey(e)) && checkedPhrase(answers.get(eventKey(e)), e.notes);
        return phrase ? [[e.id, phrase]] : [];
      }));
      this.changed();
    };
    apply();
    for (const batch of chunked(events.filter((e) => answers.get(eventKey(e)) == null), SmartDebug.value('batch'))) {
      if (signal.aborted || !this.canWork()) return;
      const notes = batch.map((e) => e.notes);
      const said = prompts.readPhrases(await this.ask(generator, 'phrases', prompts.phrasesPrompt(notes), { signal }), notes);
      await answers.put(batch.map((e, i) => [eventKey(e), said.get(i) ?? '']));
      apply();
    }
  }

  // MARK: Materie e orario

  /** Una risposta sola per una domanda, chiesta la prima volta e poi riletta. `answer` manca se il modello non risponde. */
  async answerOnce(session, generator, task, key, prompt, limit) {
    try {
      const answers = await this.answers(session, task, generator);
      const saved = answers.get(key);
      if (saved != null) return { answer: saved, isFresh: false };
      const answer = (await this.ask(generator, task, prompt)).slice(0, limit);
      await answers.put([[key, answer]]);
      return { answer, isFresh: true };
    } catch (error) {
      this.failed(generator, error);
      return {};
    }
  }

  /** Nomi più corti per le materie che le regole non sanno accorciare (id → nome). Li decide l'utente: qui si propongono soltanto. */
  async subjectNames(subjects) {
    const session = this.model.client;
    const generator = this.engine('subjects');
    const long = subjects.filter((s) => shortSubject(registerNameOf(s)) === registerNameOf(s) && registerNameOf(s).length >= LONG_NAME).slice(0, 20);
    if (!session || !generator || !long.length) return new Map();
    const names = long.map(registerNameOf);
    const { answer } = await this.answerOnce(session, generator, 'subjects', fingerprint(names.join('\n')), prompts.subjectNamesPrompt(names), 1500);
    return new Map([...prompts.readSubjectNames(answer ?? '', names)].map(([i, name]) => [long[i].id, name]));
  }

  /** L'orario ricavato dal modello, un giorno per volta: "giorno|ora" → materie. Dove non risponde decide l'algoritmo. */
  async timetable(lessons) {
    const generator = this.generator('timetable');
    if (!generator) return new Map();
    const evidence = new TimetableEvidence(lessons);
    const choices = new Map();
    try {
      for (const weekday of evidence.weekdays) for (const [slot, keys] of evidence.choices(weekday, await this.ask(generator, 'timetable', evidence.prompt(weekday)))) choices.set(slot, keys);
      return choices;
    } catch (error) {
      this.failed(generator, error);
      return new Map();
    }
  }

  // MARK: Circolari

  /**
   * Che cosa chiedono le frasi di una circolare con una data su cui le regole non sanno che dire (posizione → azione). Al
   * modello vanno solo quelle frasi e il titolo; giorno, importo e testo restano quelli della circolare.
   */
  async readNoticeDates(notice, doubts) {
    const session = this.model.client;
    const generator = this.engine('notices');
    if (session && generator) {
      const key = `${notice.id}:${fingerprint(doubts.map((d) => d.quote).join('\n'))}`;
      const { answer, isFresh } = await this.answerOnce(session, generator, 'notices', key, prompts.noticeDatesPrompt(notice.title, doubts.map((d) => d.quote)), 200);
      if (answer != null) {
        const actions = prompts.readNoticeDates(answer, doubts.length);
        if (this.model.client === session) this.share('notices', [noticeReading(notice.id, doubts, actions)], new Set(isFresh ? [notice.id] : []));
        return actions;
      }
    }
    return readNoticeActions(this.shared, notice.id, doubts) ?? new Map();
  }

  // MARK: Voti su argomenti simili

  /** Quali voti già presi riguardano argomenti vicini alle prossime prove. Al modello vanno gli argomenti, mai i voti. */
  async findSimilarGrades(signal) {
    const { model } = this;
    const session = model.client;
    if (!session || signal.aborted) return;
    const generator = this.engine('similar');
    const today = startOfDay(new Date());
    const until = addDays(today, SmartDebug.value('testDays'));
    const tests = !generator && !this.shared ? [] : model.agenda.filter((e) => isActiveTest(e) && e.day >= today && e.day <= until && e.subjectId != null)
      .sort(byDay).slice(0, SmartDebug.value('maxTests'));
    const found = new Map();
    for (const test of tests) {
      const ids = readSimilar(this.shared, test);
      if (ids) found.set(test.id, ids);
    }
    this.setSimilarGrades(found);
    if (!generator) return;
    const answers = await this.answers(session, 'similar', generator);
    const own = [];
    const fresh = new Set();
    for (const test of tests) {
      const topic = testTopic(test.notes);
      const past = topic ? this.pastTopics(test) : [];
      if (past.length < 2) continue;
      const key = `${test.id}:${fingerprint(topic + past.map(({ id, text }) => `${id} ${text}`).join(', '))}`;
      let answer = answers.get(key);
      if (answer == null) {
        if (signal.aborted || !this.canWork()) break;
        const said = await this.ask(generator, 'similar', prompts.similarPrompt(topic, test.subjectName ?? '', past.map((p) => p.text)), { signal });
        answer = [...prompts.readNumbers(said, past.length)].map((i) => past[i].id).join(' ');
        await answers.put([[key, answer]]);
        fresh.add(test.id);
      }
      if (signal.aborted || model.client !== session) return;
      const ids = new Set(answer.split(' ').filter(Boolean).map(Number));
      own.push(similarReading(test, ids));
      found.set(test.id, ids);
      this.setSimilarGrades(found);
    }
    this.share('similar', own, fresh);
  }

  setSimilarGrades(found) {
    if (!found.size && !this.similarGrades.size) return;
    this.similarGrades = new Map(found);
    this.changed();
  }

  /** Gli argomenti delle prove già fatte nella materia di una verifica, con l'id del voto. */
  pastTopics(test) {
    return this.model.grades.filter((g) => g.subjectId === test.subjectId && !g.canceled && g.value != null && startOfDay(g.date) < test.day)
      .map((g) => ({ id: g.id, text: g.notes || g.skillDescription })).filter(({ text }) => text && isSearchable(text)).slice(0, SmartDebug.value('maxTopics'));
  }

  // MARK: Ricerca

  /**
   * Come si cerca per significato con il motore scelto: `off`, `automatic` (mentre si scrive: tutto resta sul computer) o
   * `onRequest` (solo toccando un pulsante: le parole cercate vanno a un servizio, o il computer ci mette troppo).
   */
  get meaningSearch() {
    const generator = this.model.preferences.smartSearch ? this.generator('search') : null;
    return !generator ? 'off' : generator.isRemote || generator.isSlow ? 'onRequest' : 'automatic';
  }

  /**
   * Le cose che parlano di ciò che si cerca, anche con altre parole: le suggerisce il modello. Va insieme alla ricerca per
   * parole, non al suo posto. Lancia un `EngineError` se il modello non risponde.
   */
  async findRelated(query, index, signal = null) {
    const text = query.meaning;
    const generator = this.generator('search');
    if (!text || query.phrase != null || !generator) return [];
    const key = `${text}${SmartDebug.mark('search')}`;
    if (!this.related.has(key)) this.related.set(key, prompts.readRelated(await this.ask(generator, 'search', prompts.relatedPrompt(text), { signal }), text));
    // Lo stesso argomento scritto in dieci lezioni vale un risultato: il primo.
    const seen = new Set();
    return index.byAnyWord(query, this.related.get(key), MAX_RESULTS * 4).filter((d) => {
      const same = `${d.kind}|${words(d.content).join(' ')}`;
      return !seen.has(same) && seen.add(same);
    }).slice(0, MAX_RESULTS);
  }
}
