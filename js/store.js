// Stato globale dell'app: sessione, account salvati, dati del registro e operazioni.

import {
  APIError, ClassevivaClient, DiskCache, HttpTransport, Proxy, isOfflineError, isJSON, resultText, makeFile,
} from './api.js';
import { DemoTransport } from './demo.js';
import { GradeBook } from './gradebook.js';
import { Preferences } from './prefs.js';
import { Reminders } from './reminders.js';
import { TimetableStore, decodeTimetable } from './timetable.js';
import { News } from './news.js';
import { PlusAccount } from './plus-state.js';
import { CloudError, CloudStorage, CloudSync, accountFromServer, cloudRequest, isCloudOffline } from './cloud.js';
import {
  parseAbsencesResponse, parseAgendaResponse, parseCalendarResponse, parseCardResponse, parseDidacticsResponse,
  parseDocumentCheck, parseDocumentsResponse, parseGradesResponse, parseLessonsResponse, parseNoteReadResponse,
  parseNoticeDetail, parseNoticeboardResponse, parseNotesResponse, parsePeriodsResponse, parseSchoolbooksResponse,
  parseSubjectsResponse, parseHomeworksResponse, homeworkEvent, homeworkEventID, mergeAgenda, HOMEWORK_PATH,
} from './models.js';
import { smartContext, readAgenda } from './smart/agenda.js';
import { SmartAssistant } from './smart/engine/assistant.js';
import { MAX_SUBJECT_NAME, subjectNameProposals } from './smart/names.js';
import { NoticeDates } from './smart/notices.js';
import { studyPlan } from './smart/study.js';
import { addDays, apiString, dayKey, nameCased, groupBy, normalized, schoolYear, startOfDay, uuid, StableID } from './util.js';

const ACCOUNTS_KEY = 'bcw.accounts';
const ACTIVE_KEY = 'bcw.activeAccount';
const DEMO_KEY = 'bcw.demoMode';
const gradePaths = ['grades', 'grades2324', 'grades2'];

const OFFLINE_MESSAGE = 'Sei offline: stai vedendo gli ultimi dati salvati.';

function readJSON(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}

function writeJSON(key, value) {
  try {
    if (value == null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch { /* ignorato */ }
}

export function accountInitials(account) {
  const letters = account.name.split(' ').filter(Boolean).slice(0, 2).map((p) => p[0]).join('');
  return letters ? letters.toUpperCase() : '?';
}

export const accountColorID = (account) => StableID.make(account.id);

/** Stesso utente e stesso profilo (i genitori possono avere un account per figlio). */
function matches(account, credentials) {
  return account.credentials.username.toLowerCase() === credentials.username.toLowerCase() &&
    (account.credentials.ident ?? '') === (credentials.ident ?? '');
}

/** Stesso profilo Classeviva (l'ident è unico), anche con nomi utente diversi. */
function sameProfile(a, b) {
  const ident = (x) => (x.credentials?.ident ?? '').toUpperCase();
  return !!ident(a) && ident(a) === ident(b);
}

export class AppModel {
  constructor(onChange) {
    this.onChange = onChange;
    this.phase = 'launching';
    this.isDemo = false;
    this.client = null;
    this.preferences = new Preferences(() => this.changed());
    this.accounts = [];
    this.activeAccountID = null;
    this.sessionID = uuid();
    this.archives = new Map();
    /** L'interfaccia è sfumata durante un cambio di sessione (altro account, demo…). */
    this.isChangingSession = false;
    this.pendingSessionChange = null;
    this.timetable = new TimetableStore(() => this.onChange?.());
    /** Sessione dell'account BCW (`{ token, user }`), `null` con gli account del browser. */
    this.cloud = null;
    /** Messaggio per la schermata di accesso (es. sessione BCW scaduta). */
    this.cloudNotice = null;
    /** Nome utente dell'ultimo account BCW, per riempire il campo dopo l'uscita. */
    this.lastCloudUsername = null;
    this.cloudRefreshedAt = 0;
    this.cloudRefreshing = false;
    this.sync = new CloudSync(this);
    /** BCW+ dell'account BCW: conferma del server, acquisto e recupero. */
    this.plus = new PlusAccount(this);
    this.preferences.isPlusUnlocked = () => this.plus.isUnlocked;
    this.preferences.onPersist = () => this.sync.settingsChanged();
    this.timetable.onSaved = (owner) => this.sync.timetableChanged(owner);
    this.timetable.remoteFile = (owner, name) => this.sync.fetchFile(owner, name);
    this.memos = new Map();
    /** Il motore delle funzioni intelligenti: solo regole, un modello sul computer o il servizio dell'utente. */
    this.smart = new SmartAssistant(this);
    /** Le date trovate nelle circolari e quelle da ricordare. */
    this.noticeDates = new NoticeDates(this);
    this.resetFields();
  }

  changed() { this.onChange?.(); }

  resetFields() {
    this.loginName = null;
    this.card = null;
    // Voti, materie, agenda e lezioni come sono sul registro: `grades`, `subjects`, `agenda` e `lessonsByDay` sono
    // quelli che BCW mostra, con i nomi delle materie scelti dall'utente e l'agenda letta con le regole.
    this.registerGrades = [];
    this.periods = [];
    this.registerSubjects = [];
    this.registerAgenda = [];
    // Le due fonti di `registerAgenda`: `agenda/all` e i compiti del modulo Compiti (`homeworks/index`),
    // che arrivano a parte (`updateAgenda`).
    this.agendaSources = { events: [], homework: [] };
    this.absences = [];
    this.notices = [];
    this.notes = [];
    this.didactics = [];
    this.documents = null;
    this.calendarDays = [];
    this.schoolbooks = [];
    this.registerLessons = new Map();
    this.loadedLessonDays = new Set();
    this.eventsByDay = new Map();
    this.absencesByDay = new Map();
    this.calendarByDay = new Map();
    this.isRefreshing = false;
    this.isOffline = false;
    this.lastUpdated = null;
    this.lastError = null;
    this.refreshingClient = null;
  }

  // MARK: Dati come li mostra BCW

  /** Un valore ricavato da altri (`deps`): si rifà solo quando ne cambia uno. */
  memo(name, deps, make) {
    const saved = this.memos.get(name);
    if (saved?.deps.every((d, i) => d === deps[i])) return saved.value;
    const value = make(...deps);
    this.memos.set(name, { deps, value });
    return value;
  }

  get grades() { return this.memo('grades', [this.registerGrades, this.preferences.subjectNames], (list, naming) => naming.renamed(list)); }
  get subjects() { return this.memo('subjects', [this.registerSubjects, this.preferences.subjectNames], (list, naming) => naming.subjects(list)); }

  get lessonsByDay() {
    return this.memo('lessons', [this.registerLessons, this.preferences.subjectNames], (days, naming) => (
      naming.isEmpty ? days : new Map([...days].map(([key, list]) => [key, naming.renamed(list)]))));
  }

  /**
   * L'agenda letta con le regole (`readAgenda`, 4.2): verifiche segnate come eventi e viceversa, materie ricavate, prove
   * spostate, correzioni dell'utente. Con "Riconosci verifiche e compiti" spento è quella del registro. In più, le
   * scadenze delle circolari che l'utente vuole ricordare.
   */
  get agenda() {
    const { preferences, timetable, noticeDates } = this;
    // Anche a dati uguali un giorno nuovo o un aggiornamento la rifanno.
    return this.memo('agenda', [
      this.registerAgenda, preferences.subjectNames, preferences.smartEvents, preferences.eventCorrections, this.smart.guesses, this.subjects,
      this.lessonsByDay, preferences.smartNotices ? noticeDates.reminders : null, this.calendarDays, timetable.revision, dayKey(new Date()), this.lastUpdated,
    ], (register, naming, isSmart, corrections, guesses, subjects, lessons, reminders) => {
      const events = naming.agenda(!isSmart ? register : readAgenda(register, smartContext({
        today: startOfDay(new Date()), subjects, corrections, guesses, entries: (day) => timetable.entriesOn(day, false),
        isHoliday: (day) => this.calendarStatus(day)?.isHoliday === true, lessons: () => [...lessons.values()].flat(),
      })));
      return reminders?.length ? [...events, ...noticeDates.events()].sort((a, b) => a.begin - b.begin) : events;
    });
  }

  /** Il piano di studio per le prove delle prossime settimane, da oggi in avanti. */
  get studyPlan() {
    const { preferences } = this;
    const now = new Date();
    // La sera tardi non si comincia a studiare: il piano parte da domani.
    return this.memo('studyPlan', [this.agenda, preferences.studyLog, preferences.studyDaysOff, preferences.get('completedHomework'), now.getHours() >= 21, dayKey(now)],
      (agenda, done, daysOff, completed, startsTomorrow) => studyPlan(agenda, {
        today: startOfDay(now), done, daysOff, startsTomorrow,
        homework: (day) => this.events(day).filter((e) => e.kind === 'homework' && !preferences.isCompleted(e)).length,
      }));
  }

  /** Cambiati i promemoria delle circolari o ciò che BCW riconosce nell'agenda. */
  remindersChanged() {
    this.rescheduleReminders();
    this.changed();
  }

  /** Le funzioni di BCW+ si sono sbloccate o bloccate: agenda, riassunto e promemoria si rileggono. */
  plusUnlockChanged() {
    if (this.phase !== 'signedIn') return;
    // Le verifiche che BCW riconosce adesso c'erano già.
    if (!this.isDemo) News.markRecognizedSeen(this.activeAccountID, this);
    this.smart.refresh();
    this.remindersChanged();
  }

  /**
   * L'utente dice com'è davvero un evento (`{ kind, day, subjectId, asIs }`); `null` toglie la correzione e torna a
   * decidere BCW. La correzione non è una novità: non parte nessuna notifica.
   */
  correct(event, correction) {
    this.preferences.setEventCorrection(event.id, correction);
    News.markAgendaSeen(this);
    this.remindersChanged();
  }

  /**
   * Nomi più corti per le materie che hanno ancora quello del registro (id → nome): con le regole e, dove non bastano,
   * con il modello. `lessons`: anche le materie di queste lezioni (nell'introduzione l'elenco può non essere arrivato).
   */
  async shortSubjectNames(lessons = []) {
    const list = new Map(this.subjects.map((s) => [s.id, s]));
    for (const l of lessons) if (l.subjectId != null && !list.has(l.subjectId)) list.set(l.subjectId, { id: l.subjectId, name: l.subjectName, registerName: l.subjectName, teachers: [] });
    const all = [...list.values()];
    return subjectNameProposals(all, await this.smart.subjectNames(all.filter((s) => s.name === s.registerName)));
  }

  /** Cambia il nome di alcune materie (id → nome; vuoto = quello del registro), anche negli eventi dell'orario che lo usavano. */
  renameSubjects(names) {
    this.preferences.set('subjectProposalsHidden', true);
    const chosen = { ...this.preferences.subjectNames.names };
    const titles = new Map();
    for (const s of this.subjects) {
      if (!names.has(s.id)) continue;
      const name = names.get(s.id).trim().replace(/\s+/g, ' ').slice(0, MAX_SUBJECT_NAME) || s.registerName;
      if (name === s.name) continue;
      if (name === s.registerName) delete chosen[normalized(s.registerName)];
      else chosen[normalized(s.registerName)] = name;
      titles.set(s.id, { old: new Set([normalized(s.name), normalized(s.registerName)]), name });
    }
    if (!titles.size) return;
    this.preferences.set('subjectNames', chosen);
    this.timetable.renameSubjects(titles);
  }

  // MARK: Sessione

  get activeAccount() {
    return this.accounts.find((a) => a.id === this.activeAccountID) ?? null;
  }

  bootstrap() {
    this.cloud = CloudStorage.session();
    this.accounts = this.cloud ? CloudStorage.accounts() : readJSON(ACCOUNTS_KEY, []);
    const storedID = this.storedActiveID();
    // Con un account BCW gli account abbinati arrivano dal server: intanto si usano quelli salvati.
    if (this.cloud) {
      this.plus.restore();
      queueMicrotask(() => this.refreshCloud({ force: true }));
    }
    if (readJSON(DEMO_KEY, false)) {
      // Uscendo dalla demo si torna all'account che era attivo, anche dopo un riavvio.
      if (this.accounts.some((a) => a.id === storedID)) this.activeAccountID = storedID;
      this.beginDemo();
      return;
    }
    const account = this.accounts.find((a) => a.id === storedID) ?? this.accounts[0];
    if (!account) {
      this.phase = 'signedOut';
      this.changed();
      return;
    }
    this.activate(account);
  }

  saveAccounts() {
    if (this.cloud) CloudStorage.saveAccounts(this.accounts);
    else writeJSON(ACCOUNTS_KEY, this.accounts.length ? this.accounts : null);
  }

  /** Account attivo salvato (separato per gli account del browser e per l'account BCW). */
  storedActiveID() { return this.cloud ? CloudStorage.activeAccount() : readJSON(ACTIVE_KEY, null); }

  saveActiveID(id) {
    if (this.cloud) CloudStorage.saveActiveAccount(id);
    else writeJSON(ACTIVE_KEY, id);
  }

  /**
   * Accede con le credenziali e aggiunge (o aggiorna) l'account tra quelli salvati,
   * rendendolo quello attivo. Lancia `needsProfileChoice` per gli account genitore con più
   * figli: in quel caso richiamare passando `ident`.
   */
  async signIn(username, password, ident = null) {
    const credentials = { username: username.trim(), password, ident };
    const probe = new ClassevivaClient(new HttpTransport(Proxy.officialBase()), 'login', credentials);
    const response = await probe.login();
    const stored = { ...credentials, ident: ident ?? response.ident };
    const name = nameCased([response.firstName, response.lastName].filter(Boolean).join(' '));

    let account;
    if (this.cloud) {
      // Con un account BCW l'account viene abbinato sul server, che verifica le credenziali.
      account = this.upsertCloudAccount(await this.linkOnServer(stored));
    } else {
      account = this.accounts.find((a) => matches(a, stored));
      if (account) {
        account.credentials = stored;
        if (name) account.name = name;
      } else {
        account = { id: uuid(), credentials: stored, name: name || stored.username, school: null };
        this.accounts.push(account);
      }
    }
    this.saveAccounts();
    if (this.phase === 'signedIn') {
      // Account aggiunto ad app aperta: i dati cambiano mentre l'interfaccia è sfumata.
      this.changeSession(() => {
        this.activate(account, false);
        this.client.adoptSession(probe);
        this.refreshAll();
      });
      return;
    }
    this.activate(account, false);
    this.client.adoptSession(probe);
    await this.refreshAll();
  }

  // MARK: Cambio di sessione con dissolvenza

  /**
   * Cambia sessione (account, demo…) sfumando l'interfaccia: i dati cambiano mentre non si
   * vedono e l'interfaccia riappare quando ci sono (subito con la cache, al massimo dopo 3 s).
   * Se arriva un altro cambio durante la dissolvenza vale l'ultimo.
   */
  changeSession(change) {
    if (this.phase !== 'signedIn') {
      change();
      return;
    }
    this.pendingSessionChange = change;
    if (this.isChangingSession) return;
    this.isChangingSession = true;
    this.onChange?.();
    setTimeout(async () => {
      const next = this.pendingSessionChange;
      this.pendingSessionChange = null;
      next?.();
      await this.waitForSessionContent();
      await new Promise((resolve) => setTimeout(resolve, 60));
      if (this.pendingSessionChange) {
        // Un altro cambio è arrivato nel frattempo: lo si esegue restando sfumati.
        this.isChangingSession = false;
        const again = this.pendingSessionChange;
        this.pendingSessionChange = null;
        this.changeSession(again);
        return;
      }
      this.isChangingSession = false;
      this.onChange?.();
    }, 200);
  }

  async waitForSessionContent() {
    const started = Date.now();
    while (Date.now() - started < 3000) {
      if (this.card || this.registerAgenda.length || this.registerGrades.length || this.lastUpdated || this.lastError || this.phase !== 'signedIn') return;
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
  }

  /** Passa a un altro account salvato. */
  switchAccount(id) {
    const account = this.accounts.find((a) => a.id === id);
    if (!account) return;
    if (!this.isDemo && account.id === this.activeAccountID) return;
    this.changeSession(() => {
      if (this.isDemo) this.leaveDemo();
      this.activate(account);
    });
  }

  /** Rende attivo un account: azzera i dati, mostra subito la cache e aggiorna. */
  activate(account, refresh = true) {
    this.resetData();
    this.isDemo = false;
    writeJSON(DEMO_KEY, null);
    this.activeAccountID = account.id;
    this.saveActiveID(account.id);
    this.loginName = account.name;
    this.client = new ClassevivaClient(new HttpTransport(Proxy.officialBase()), `live-${account.id}`, account.credentials);
    this.timetable.load(account.id);
    this.noticeDates.load(account.id);
    if (this.cloud) this.sync.pullTimetable(account.id);
    this.phase = 'signedIn';
    this.changed();
    const client = this.client;
    this.loadFromCache(client).then(() => {
      if (refresh) this.refreshAll();
    });
  }

  /** Apre la demo, anche con un account collegato (uscendo si torna a quello). */
  startDemo() {
    if (this.isDemo) return;
    this.changeSession(() => this.beginDemo());
  }

  beginDemo() {
    this.resetData();
    this.isDemo = true;
    writeJSON(DEMO_KEY, true);
    this.client = new ClassevivaClient(new DemoTransport(), 'demo', { username: 'demo', password: 'demo' });
    this.timetable.load('demo');
    this.noticeDates.load('demo');
    this.phase = 'signedIn';
    this.changed();
    this.refreshAll();
  }

  /** Chiude la demo e cancella i suoi dati (cache e orario). */
  leaveDemo() {
    this.resetData();
    DiskCache.remove('demo');
    TimetableStore.removeData('demo');
    this.timetable.load(null);
    this.noticeDates.removeData('demo');
    this.noticeDates.load(null);
    writeJSON(DEMO_KEY, null);
    this.isDemo = false;
  }

  /** L'account a cui si torna uscendo dalla demo. */
  get accountAfterDemo() {
    return this.activeAccount ?? this.accounts[0] ?? null;
  }

  get demoExitMessage() {
    const account = this.accountAfterDemo;
    return account ? `Stai usando la modalità demo. Uscendo tornerai a ${account.name}.` : 'Stai usando la modalità demo.';
  }

  /**
   * Esce dall'account attivo (o dalla demo). Se ci sono altri account salvati
   * passa al successivo, altrimenti torna alla schermata di accesso.
   */
  signOut() {
    if (this.cloud && !this.isDemo) {
      this.cloudSignOut();
      return;
    }
    if (this.isDemo) {
      const next = this.accountAfterDemo;
      if (next) {
        this.changeSession(() => {
          this.leaveDemo();
          this.activate(next);
        });
      } else {
        this.leaveDemo();
        this.endSession();
      }
      return;
    }
    if (this.activeAccountID) this.removeAccount(this.activeAccountID);
    else this.endSession();
  }

  /** Rimuove un account salvato e la sua cache. */
  removeAccount(id) {
    const account = this.accounts.find((a) => a.id === id);
    if (!account) return;
    const wasActive = id === this.activeAccountID && !this.isDemo;
    this.removeCaches(account.id);
    if (this.cloud) {
      // L'orario di un account abbinato è sul server: in questo browser se ne va con l'account.
      TimetableStore.removeData(account.id);
      this.sync.forgetTimetable(account.id);
    }
    this.accounts = this.accounts.filter((a) => a.id !== id);
    this.saveAccounts();
    if (!wasActive) {
      this.changed();
      return;
    }
    if (this.accounts[0]) {
      const next = this.accounts[0];
      this.changeSession(() => this.activate(next));
    } else {
      this.endSession();
    }
  }

  endSession() {
    this.resetData();
    this.timetable.load(null);
    this.noticeDates.load(null);
    this.activeAccountID = null;
    this.saveActiveID(null);
    Reminders.reschedule([], 18, new Set());
    this.phase = 'signedOut';
    this.changed();
  }

  resetData() {
    this.client?.signOut();
    this.client = null;
    this.archives = new Map();
    this.sessionID = uuid();
    this.resetFields();
    this.smart.reset();
    this.noticeDates.reset();
  }

  /** Aggiorna nome e scuola dell'account salvato con i dati della scheda. */
  updateActiveAccount(card) {
    if (this.isDemo) return;
    const account = this.activeAccount;
    if (!account) return;
    const name = card.fullName.trim();
    const school = card.schoolDescription;
    if (!((name && account.name !== name) || account.school !== school)) return;
    if (name) account.name = name;
    account.school = school;
    this.saveAccounts();
    if (this.cloud) {
      cloudRequest('PATCH', `/accounts/${account.id}`, { token: this.cloud.token, body: { name: account.name, school } }).catch(() => {});
    }
  }

  get credentialsForArchive() { return this.client?.credentials ?? null; }

  /** Proprietario della cache della sessione attuale. */
  get cacheOwner() { return this.isDemo ? 'demo' : (this.activeAccountID ?? 'live'); }

  /** Archivio di un anno passato per la sessione attuale (viene azzerato cambiando sessione). */
  archive(startYear) {
    let archive = this.archives.get(startYear);
    if (!archive) {
      archive = new ArchiveModel(startYear, this.cacheOwner, () => this.changed());
      this.archives.set(startYear, archive);
    }
    return archive;
  }

  /** Scarta l'archivio di un anno (e la sua cache) per ricaricarlo da capo. */
  reloadArchive(startYear) {
    this.archives.delete(startYear);
    DiskCache.remove(ArchiveModel.cacheNamespace(this.cacheOwner, startYear));
    return this.archive(startYear);
  }

  removeCaches(owner) {
    this.noticeDates.removeData(owner);
    DiskCache.remove(owner === 'demo' ? 'demo' : `live-${owner}`);
    for (const year of ArchiveModel.availableStartYears) {
      DiskCache.remove(ArchiveModel.cacheNamespace(owner, year));
    }
  }

  // MARK: Account BCW

  get isCloud() { return !!this.cloud; }
  get cloudUser() { return this.cloud?.user ?? null; }

  /** Accede (o crea l'account, con `register`) e passa agli account Classeviva abbinati. */
  async cloudSignIn(username, password, { register = false } = {}) {
    const response = await cloudRequest('POST', register ? '/auth/register' : '/auth/login', {
      body: { username: username.trim(), password, client: 'BCW per il web' },
    });
    return this.enterCloud({ token: response.token, user: response.user });
  }

  /**
   * Entra nell'account BCW. Restituisce gli account salvati nel browser non ancora abbinati,
   * che l'interfaccia propone di abbinare.
   */
  async enterCloud(session) {
    const remote = await cloudRequest('GET', '/accounts', { token: session.token });
    const accounts = (remote.accounts ?? []).map(accountFromServer).filter(Boolean);
    const local = this.cloud ? [] : readJSON(ACCOUNTS_KEY, []);
    const candidates = local.filter((l) => !accounts.some((a) => sameProfile(a, l)));
    this.cloudNotice = null;
    this.cloudRefreshedAt = Date.now();
    this.changeSession(() => {
      if (this.isDemo) this.leaveDemo();
      this.sync.reset();
      this.cloud = session;
      CloudStorage.saveSession(session);
      this.plus.signedIn();
      this.accounts = accounts;
      this.saveAccounts();
      if (accounts[0]) this.activate(accounts[0]);
      else this.endSession();
      this.sync.pullSettings();
    });
    return candidates;
  }

  async linkOnServer(credentials) {
    try {
      const response = await cloudRequest('POST', '/accounts', {
        token: this.cloud.token,
        body: { username: credentials.username, password: credentials.password, ident: credentials.ident ?? null },
      });
      return accountFromServer(response.account);
    } catch (error) {
      if (error instanceof CloudError && error.code === 'unauthorized') this.cloudSessionExpired();
      throw error;
    }
  }

  /** Aggiunge o aggiorna un account abbinato (stesso id del server). */
  upsertCloudAccount(remote) {
    const existing = this.accounts.find((a) => a.id === remote.id);
    if (!existing) {
      this.accounts.push(remote);
      return remote;
    }
    existing.credentials = remote.credentials;
    existing.name = remote.name || existing.name;
    existing.school = remote.school ?? existing.school;
    return existing;
  }

  /** Abbina all'account BCW gli account del browser, copiandone l'orario. */
  async linkLocalAccounts(locals) {
    const failures = [];
    for (const local of locals) {
      if (!this.cloud) break;
      try {
        const account = this.upsertCloudAccount(await this.linkOnServer(local.credentials));
        this.saveAccounts();
        await TimetableStore.copyData(local.id, account.id);
        this.sync.pullTimetable(account.id);
      } catch (error) {
        if (!this.cloud) break;
        failures.push({ account: local, message: error.message });
      }
    }
    if (this.cloud && this.phase === 'signedOut' && this.accounts[0]) this.activate(this.accounts[0]);
    else this.changed();
    return failures;
  }

  /** Aggiorna gli account abbinati e sincronizza impostazioni e orario dell'account attivo. */
  async refreshCloud({ force = false } = {}) {
    const session = this.cloud;
    if (!session || this.cloudRefreshing) return;
    if (!force && Date.now() - this.cloudRefreshedAt < 30_000) return;
    this.cloudRefreshing = true;
    try {
      const remote = await cloudRequest('GET', '/accounts', { token: session.token });
      if (this.cloud !== session) return;
      this.cloudRefreshedAt = Date.now();
      this.applyRemoteAccounts((remote.accounts ?? []).map(accountFromServer).filter(Boolean));
    } catch (error) {
      if (this.cloud !== session) return;
      if (error instanceof CloudError && error.code === 'unauthorized') {
        this.cloudSessionExpired();
      } else {
        this.sync.status = isCloudOffline(error) ? 'offline' : 'error';
        this.sync.message = error.message;
        this.changed();
      }
      return;
    } finally {
      this.cloudRefreshing = false;
    }
    this.sync.pullSettings();
    this.plus.refresh();
    if (this.activeAccount && !this.isDemo) this.sync.pullTimetable(this.activeAccount.id);
  }

  /** Allinea gli account abbinati a quelli del server (aggiunti o tolti da un altro dispositivo). */
  applyRemoteAccounts(list) {
    const active = this.isDemo ? null : this.activeAccount;
    const removed = this.accounts.filter((a) => !list.some((r) => r.id === a.id));
    const next = list.map((r) => {
      const existing = this.accounts.find((a) => a.id === r.id);
      if (!existing) return r;
      existing.credentials = r.credentials;
      existing.name = r.name || existing.name;
      existing.school = r.school ?? existing.school;
      return existing;
    });
    this.accounts = next;
    this.saveAccounts();
    for (const account of removed) {
      this.removeCaches(account.id);
      TimetableStore.removeData(account.id);
      this.sync.forgetTimetable(account.id);
    }
    // Password cambiata da un altro dispositivo: il prossimo accesso usa quella nuova.
    const fresh = active && next.find((a) => a.id === active.id);
    if (fresh && this.client?.credentials) this.client.credentials = { ...fresh.credentials };
    if (this.isDemo) {
      this.changed();
    } else if (active && !fresh) {
      if (next[0]) this.changeSession(() => this.activate(next[0]));
      else this.endSession();
    } else if (this.phase === 'signedOut' && next[0]) {
      this.activate(next[0]);
    } else {
      this.changed();
    }
  }

  /** Scollega un account Classeviva dall'account BCW (con il suo orario sul server). */
  async unlinkAccount(id) {
    if (!this.cloud) {
      this.removeAccount(id);
      return;
    }
    try {
      await cloudRequest('DELETE', `/accounts/${id}`, { token: this.cloud.token });
    } catch (error) {
      if (error instanceof CloudError && error.code === 'unauthorized') {
        this.cloudSessionExpired();
        return;
      }
      if (!(error instanceof CloudError && error.code === 'not_found')) throw error;
    }
    this.removeAccount(id);
  }

  /** Esce dall'account BCW: account abbinati, cache e orari spariscono da questo browser. */
  async cloudSignOut() {
    const session = this.cloud;
    if (!session) return;
    // Le ultime modifiche in attesa partono prima di uscire (al massimo 3 secondi).
    await Promise.race([this.sync.flush(), new Promise((resolve) => setTimeout(resolve, 3000))]);
    cloudRequest('POST', '/auth/logout', { token: session.token }).catch(() => {});
    this.leaveCloud();
  }

  cloudSessionExpired() {
    if (!this.cloud) return;
    this.leaveCloud("La sessione dell'account BCW è scaduta o è stata chiusa: accedi di nuovo.");
  }

  leaveCloud(notice = null) {
    if (!this.cloud) return;
    const cloudAccounts = this.accounts;
    this.cloudNotice = notice;
    this.lastCloudUsername = this.cloud.user?.username ?? null;
    this.changeSession(() => {
      if (!this.cloud) return;
      if (this.isDemo) this.leaveDemo();
      else this.resetData();
      for (const account of cloudAccounts) {
        this.removeCaches(account.id);
        TimetableStore.removeData(account.id);
      }
      CloudStorage.clear();
      this.sync.reset();
      this.cloud = null;
      this.plus.forget();
      this.preferences.applyRemote({ smartReadings: {} });
      this.accounts = readJSON(ACCOUNTS_KEY, []);
      const storedID = readJSON(ACTIVE_KEY, null);
      const next = this.accounts.find((a) => a.id === storedID) ?? this.accounts[0];
      if (next) this.activate(next);
      else this.endSession();
    });
  }

  async changeCloudPassword(currentPassword, newPassword) {
    const response = await cloudRequest('PUT', '/me/password', { token: this.cloud.token, body: { currentPassword, newPassword } });
    this.cloud = { ...this.cloud, token: response.token };
    CloudStorage.saveSession(this.cloud);
    this.changed();
  }

  async deleteCloudAccount(password) {
    await cloudRequest('DELETE', '/me', { token: this.cloud.token, body: { password } });
    this.leaveCloud();
  }

  /** Le impostazioni sono cambiate da un altro dispositivo. */
  settingsApplied() {
    if (this.phase === 'signedIn') this.rescheduleReminders();
    this.changed();
  }

  // MARK: Lato Classeviva

  /** Intestazioni che provano a BCW-api l'accesso a Classeviva dell'account attivo. */
  async classevivaHeaders() {
    const client = this.client;
    if (!client || this.isDemo) throw new CloudError('demo', 'Non disponibile nella demo.');
    await client.ensureToken();
    return { 'X-Classeviva-Ident': client.ident ?? '', 'X-Classeviva-Token': client.token ?? '' };
  }

  /** Gli account BCW a cui è abbinato il profilo Classeviva attivo. */
  async classevivaLinks() {
    const response = await cloudRequest('GET', '/classeviva/links', { headers: await this.classevivaHeaders() });
    return response.links ?? [];
  }

  /** Scollega il profilo attivo da un account BCW (`id` dell'abbinamento, `null` = da tutti). */
  async removeClassevivaLink(id) {
    const headers = await this.classevivaHeaders();
    await cloudRequest('DELETE', id ? `/classeviva/links/${id}` : '/classeviva/links', { headers });
    // Se era un abbinamento di questo account BCW, l'elenco degli account cambia.
    if (this.cloud) this.refreshCloud({ force: true });
  }

  /**
   * C'è già un orario per l'account attivo: in questo browser o, con l'account BCW, sul server
   * (appena entrati la sincronizzazione può non averlo ancora scaricato). L'introduzione salta
   * allora il passaggio dell'orario (4.0, come nell'app). Al massimo 4 secondi di attesa.
   */
  async hasTimetableData() {
    const store = this.timetable;
    if (!store.isEmpty || store.draft) return true;
    const id = this.activeAccountID;
    if (!this.cloud || this.isDemo || !this.preferences.syncs('timetable') || !id || !this.accounts.some((a) => a.id === id)) return false;
    const remote = cloudRequest('GET', `/sync/timetable/${id}`, { token: this.cloud.token, timeout: 4000 })
      .then((document) => {
        if (!document?.version || !document.data) return false;
        try {
          return decodeTimetable(typeof document.data === 'string' ? JSON.parse(document.data) : document.data).entries.length > 0;
        } catch {
          return false;
        }
      })
      .catch(() => null);
    const timeout = new Promise((resolve) => { setTimeout(() => resolve(null), 4000); });
    const first = await Promise.race([remote, timeout]);
    // Senza risposta in tempo si guarda di nuovo il browser (la sincronizzazione può essere
    // arrivata nel frattempo).
    return first ?? !this.timetable.isEmpty;
  }

  // MARK: Caricamento

  get agendaPath() {
    const year = schoolYear();
    return `agenda/all/${apiString(year.start)}/${apiString(year.end)}`;
  }

  /** Mostra subito gli ultimi dati salvati, prima che arrivi la risposta di rete. */
  async loadFromCache(client) {
    const [card, periods, subjects, agenda, absences, notices, notes, calendar] = await Promise.all([
      client.cached(parseCardResponse, 'card'),
      client.cached(parsePeriodsResponse, 'periods'),
      client.cached(parseSubjectsResponse, 'subjects'),
      client.cached(parseAgendaResponse, this.agendaPath),
      client.cached(parseAbsencesResponse, 'absences/details'),
      client.cached(parseNoticeboardResponse, 'noticeboard'),
      client.cached(parseNotesResponse, 'notes/all'),
      client.cached(parseCalendarResponse, 'calendar/all'),
    ]);
    const homework = await client.cached(parseHomeworksResponse, HOMEWORK_PATH);
    let grades = null;
    for (const path of gradePaths) {
      grades = await client.cached(parseGradesResponse, path);
      if (grades) break;
    }
    if (client !== this.client) return;
    // I dati di rete arrivati nel frattempo hanno la precedenza.
    if (!this.lastUpdated) {
      this.card ??= card?.card ?? null;
      if (!this.registerGrades.length && grades) this.registerGrades = grades.grades.sort((a, b) => b.date - a.date);
      if (!this.periods.length && periods) this.periods = periods.periods;
      if (!this.registerSubjects.length && subjects) this.registerSubjects = subjects.subjects;
      if (!this.registerAgenda.length && (agenda || homework)) {
        this.updateAgenda({ events: agenda?.events ?? [], homework: (homework?.items ?? []).map(homeworkEvent) });
      }
      if (!this.absences.length && absences) this.absences = absences.events.sort((a, b) => b.date - a.date);
      if (!this.notices.length && notices) this.notices = this.sortedNotices(notices.items);
      if (!this.notes.length && notes) this.notes = notes.notes;
      if (!this.calendarDays.length && calendar) this.calendarDays = calendar.days;
    }
    this.changed();
    this.smart.refresh();
  }

  async refreshAll() {
    const client = this.client;
    if (!client) return;
    // Già in corso per questo account (es. quello partito all'avvio e un Aggiorna): si aspetta che
    // finisca, così chi chiama ritrova i dati nuovi e le notifiche già partite (4.1, come nell'app).
    if (this.refreshingClient === client) {
      while (this.refreshingClient === client) await new Promise((resolve) => setTimeout(resolve, 100));
      return;
    }
    if (this.cloud) this.refreshCloud();
    this.refreshingClient = client;
    this.isRefreshing = true;
    this.lastError = null;
    this.changed();
    try {
      // Il primo login serve a tutte le richieste successive.
      try {
        if (!client.token) await client.login();
      } catch (error) {
        if (client !== this.client) return;
        if (isOfflineError(error)) {
          this.isOffline = true;
          this.lastError = OFFLINE_MESSAGE;
        } else if (error instanceof APIError && error.kind === 'wrongCredentials') {
          this.lastError = `Le credenziali di ${this.displayName} non sono più valide. Accedi di nuovo da Tu › Account › Aggiungi account.`;
        } else {
          this.lastError = error.message;
        }
        return;
      }

      // Le notifiche delle novità di ogni tipo partono appena arrivano i suoi dati (`loadThenNotify`),
      // senza aspettare le altre richieste (4.1, come nell'app).
      await Promise.all([
        this.loadCard(), this.loadThenNotify('grades', client), this.loadThenNotify('agenda', client),
        this.loadThenNotify('absences', client), this.loadThenNotify('notices', client),
        this.loadThenNotify('notes', client), this.loadCalendar(),
      ]);
      if (client !== this.client) return;
      this.registerLessons = new Map();
      this.loadedLessonDays = new Set();
      this.lastUpdated = new Date();
      this.smart.refresh();
    } finally {
      if (this.refreshingClient === client) {
        this.refreshingClient = null;
        this.isRefreshing = false;
      }
      this.changed();
    }
  }

  /** Scarica i dati di un tipo di novità e, se l'account è ancora quello, manda le sue notifiche. */
  async loadThenNotify(kind, client) {
    switch (kind) {
      case 'grades': await this.loadGrades(); break;
      case 'agenda': await this.loadAgenda({ notifying: client }); break;
      case 'absences': await this.loadAbsences(); break;
      case 'notices': await this.loadNotices(); break;
      case 'notes': await this.loadNotes(); break;
      default: return;
    }
    if (client !== this.client) return;
    await News.process(this, [kind]);
  }

  /**
   * Scarica un endpoint e applica il risultato. Gli errori delle sezioni principali
   * finiscono nel banner globale; quelli delle sezioni secondarie (`global: false`)
   * vengono solo restituiti, così non compaiono in Dashboard o in Voti.
   */
  async run(parse, path, apply, { method = 'GET', global = true } = {}) {
    const client = this.client;
    if (!client) return null;
    try {
      const result = await client.fetch(parse, path, { method });
      if (client !== this.client) return null;
      apply(result.value);
      if (global) {
        if (result.fromCache) {
          this.isOffline = true;
          this.lastError = OFFLINE_MESSAGE;
        } else {
          this.isOffline = false;
        }
      }
      this.changed();
      return null;
    } catch (error) {
      if (client !== this.client) return null;
      if (global && !this.lastError) this.lastError = error.message;
      this.changed();
      return error.message;
    }
  }

  loadCard() {
    return this.run(parseCardResponse, 'card', (r) => {
      this.card = r.card;
      if (r.card) this.updateActiveAccount(r.card);
    });
  }

  loadGrades() {
    return Promise.all([
      this.run(parsePeriodsResponse, 'periods', (r) => { this.periods = r.periods; }),
      this.run(parseSubjectsResponse, 'subjects', (r) => { this.registerSubjects = r.subjects; }),
      this.loadGradeList(),
    ]);
  }

  async loadGradeList() {
    const client = this.client;
    if (!client) return;
    try {
      const result = await client.fetchFirst(parseGradesResponse, gradePaths, (v) => v.grades.length > 0);
      if (client !== this.client) return;
      this.registerGrades = result.value.grades.sort((a, b) => b.date - a.date);
      if (result.fromCache) this.isOffline = true;
    } catch (error) {
      if (client !== this.client) return;
      if (!this.lastError) this.lastError = error.message;
    }
    this.changed();
  }

  /**
   * Agenda e compiti del modulo Compiti. Con `notifying` (il client dell'aggiornamento) le notifiche
   * dei compiti e delle verifiche dell'agenda partono appena arriva l'agenda: i compiti del modulo
   * Compiti possono metterci di più (fino a tre strade, con l'accesso al sito) e le loro notifiche
   * partono dopo (`loadThenNotify`).
   */
  async loadAgenda({ notifying = null } = {}) {
    const homework = this.loadHomework();
    await this.run(parseAgendaResponse, this.agendaPath, (r) => this.updateAgenda({ events: r.events }));
    if (notifying && notifying === this.client) {
      // Solo se le novità dell'agenda sono già state viste almeno una volta: la prima volta si
      // ricordano tutte insieme, compiti compresi (altrimenti questi sembrerebbero nuovi).
      await News.process(this, ['agenda'], { establishingBaseline: false });
    }
    await homework;
    this.rescheduleReminders();
  }

  /**
   * I compiti del modulo Compiti di Classeviva (4.0, issue 16), che `agenda/all` non contiene. Se
   * non arrivano restano quelli di prima, senza errori nel banner: è una fonte in più. Quelli
   * segnati come fatti su Classeviva diventano fatti anche in BCW, una volta sola.
   */
  async loadHomework() {
    const client = this.client;
    if (!client) return;
    let result;
    try {
      result = await client.homework();
    } catch {
      return;
    }
    if (client !== this.client) return;
    const items = result.value.items;
    this.preferences.importDoneHomework(items.filter((h) => h.isDone).map((h) => homeworkEventID(h.id)));
    this.updateAgenda({ homework: items.map(homeworkEvent) });
    this.changed();
  }

  /** Unisce le due fonti dell'agenda (una fonte che manca resta com'era). */
  updateAgenda({ events, homework } = {}) {
    if (events) this.agendaSources.events = events;
    if (homework) this.agendaSources.homework = homework;
    this.registerAgenda = mergeAgenda(this.agendaSources.events, this.agendaSources.homework);
  }

  loadAbsences() {
    return this.run(parseAbsencesResponse, 'absences/details', (r) => { this.absences = r.events.sort((a, b) => b.date - a.date); });
  }

  /**
   * Account genitore (il codice comincia con "G"): può giustificare online; l'introduzione non saluta
   * per nome, perché il nome sulla tessera è quello dello studente.
   */
  get isParentAccount() {
    if (this.card) return this.card.usrType === 'G';
    return (this.activeAccount?.credentials?.ident ?? '').toUpperCase().startsWith('G');
  }

  /** Giustificazioni online della scuola (4.1): `null` se non attive, non raggiungibili o senza account. */
  async justificationConfig() {
    if (!this.client) return null;
    try {
      return await this.client.justificationConfig();
    } catch {
      return null;
    }
  }

  /** Invia una giustificazione e ricarica le assenze (lo stato diventa "in approvazione"). */
  async justify(request) {
    if (!this.client) throw APIError.notAuthenticated();
    await this.client.justify(request);
    await this.loadAbsences();
  }

  sortedNotices(items) {
    return items.filter((n) => !n.isDeleted).sort((a, b) => (b.publishedAt ?? 0) - (a.publishedAt ?? 0));
  }

  loadNotices() {
    return this.run(parseNoticeboardResponse, 'noticeboard', (r) => { this.notices = this.sortedNotices(r.items); });
  }

  loadNotes() {
    return this.run(parseNotesResponse, 'notes/all', (r) => { this.notes = r.notes; });
  }

  loadDidactics() {
    return this.run(parseDidacticsResponse, 'didactics', (r) => { this.didactics = r.teachers; }, { global: false });
  }

  loadDocuments() {
    return this.run(parseDocumentsResponse, 'documents', (r) => { this.documents = r; }, { method: 'POST', global: false });
  }

  loadCalendar() {
    return this.run(parseCalendarResponse, 'calendar/all', (r) => { this.calendarDays = r.days; });
  }

  loadSchoolbooks() {
    return this.run(parseSchoolbooksResponse, 'schoolbooks', (r) => { this.schoolbooks = r.courses; }, { global: false });
  }

  rescheduleReminders() {
    const p = this.preferences;
    // Una circolare da ricordare l'ha scelta l'utente: il suo promemoria arriva anche con quelli dei compiti spenti.
    const events = p.get('homeworkReminders') ? this.agenda : this.agenda.filter((e) => e.notice);
    Reminders.reschedule(events, p.get('reminderHour'), p.completed, p.notificationsHideDetails);
  }

  // MARK: Lezioni

  lessons(day) { return this.lessonsByDay.get(dayKey(day)) ?? []; }

  hasLoadedLessons(day) { return this.loadedLessonDays.has(dayKey(day)); }

  /** Scarica le lezioni dei giorni non ancora caricati nell'intervallo (solo giorni passati e oggi). */
  async ensureLessons(from, to) {
    const client = this.client;
    if (!client) return;
    const today = startOfDay(new Date());
    const end = startOfDay(to) < today ? startOfDay(to) : today;
    let start = startOfDay(from);
    while (start <= end && this.loadedLessonDays.has(dayKey(start))) start = addDays(start, 1);
    if (start > end) return;
    const path = `lessons/${apiString(start)}/${apiString(end)}`;
    try {
      const result = await client.fetch(parseLessonsResponse, path);
      if (client !== this.client) return;
      const days = new Map(this.registerLessons);
      for (let day = start; day <= end; day = addDays(day, 1)) {
        const key = dayKey(day);
        this.loadedLessonDays.add(key);
        days.set(key, []);
      }
      for (const [key, list] of groupBy(result.value.lessons, (l) => dayKey(l.date))) days.set(key, [...(days.get(key) ?? []), ...list].sort((a, b) => a.hour - b.hour));
      this.registerLessons = days;
      this.changed();
    } catch {
      // Le lezioni non sono essenziali: in caso di errore restano vuote.
    }
  }

  /** Lezioni di un intervallo, senza salvarle (usato dal registro per materia). */
  async fetchLessons(from, to) {
    if (!this.client) return [];
    const path = `lessons/${apiString(from)}/${apiString(to)}`;
    return this.preferences.subjectNames.renamed((await this.client.fetch(parseLessonsResponse, path)).value.lessons);
  }

  // MARK: Bacheca

  /** Apre una comunicazione (segnandola come letta) ed eventualmente aderisce, firma o risponde. */
  async openNotice(notice, { join, sign, text } = {}) {
    if (!this.client) throw APIError.notAuthenticated();
    // Per la sola lettura si invia un corpo vuoto: `{}` viene rifiutato dal server.
    const body = {};
    if (join != null) body.join = join;
    if (sign != null) body.sign = sign;
    if (text != null) body.text = text;
    const data = Object.keys(body).length ? JSON.stringify(body) : null;
    const path = `noticeboard/read/${notice.eventCode}/${notice.pubId}/101`;
    const detail = (await this.client.fetch(parseNoticeDetail, path, { method: 'POST', body: data, useCache: false })).value;
    const stored = this.notices.find((n) => n.id === notice.id);
    if (stored && !stored.isRead) {
      stored.isRead = true;
      this.changed();
    }
    return detail;
  }

  async downloadAttachment(attachment, notice) {
    if (!this.client) throw APIError.notAuthenticated();
    // Classeviva risponde "item must first be read" se la comunicazione non è stata aperta.
    if (this.notices.find((n) => n.id === notice.id)?.isRead !== true) await this.openNotice(notice);
    const path = `noticeboard/attach/${notice.eventCode}/${notice.pubId}/${attachment.number}`;
    return this.client.download(path, { suggestedName: attachment.fileName });
  }

  get unreadNoticesCount() { return this.notices.filter((n) => !n.isRead).length; }

  /**
   * "Leggi tutto" della Bacheca (4.0, come nell'app): segna come lette tutte le comunicazioni da
   * leggere, aprendole su Classeviva come la lettura normale (che è l'unico modo per segnarle),
   * quattro alla volta. Adesioni e firme non vengono toccate. Restituisce quante non è riuscita a
   * segnare.
   */
  async markAllNoticesRead() {
    const pending = this.notices.filter((n) => !n.isRead);
    let failed = 0;
    const worker = async () => {
      for (let notice = pending.shift(); notice; notice = pending.shift()) {
        try {
          await this.openNotice(notice);
        } catch {
          failed += 1;
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, pending.length) }, worker));
    this.changed();
    return failed;
  }

  // MARK: Note

  async readNote(note) {
    if (!this.client || note.isRead || note._reading) return;
    note._reading = true;
    try {
      const path = `notes/${note.category}/read/${note.id}`;
      const response = (await this.client.fetch(parseNoteReadResponse, path, { method: 'POST', useCache: false })).value;
      const stored = this.notes.find((n) => n.id === note.id && n.category === note.category);
      if (stored) {
        stored.isRead = true;
        if (response.text) stored.text = response.text;
        this.changed();
      }
    } catch {
      // Riprova alla prossima apertura.
    } finally {
      note._reading = false;
    }
  }

  get unreadNotesCount() { return this.notes.filter((n) => !n.isRead).length; }

  // MARK: Didattica

  async openDidacticContent(content) {
    if (!this.client) throw APIError.notAuthenticated();
    const result = await this.client.raw('GET', `didactics/item/${content.id}`);
    if (isJSON(result)) {
      let json = null;
      try { json = JSON.parse(resultText(result)); } catch { /* non è JSON */ }
      if (json && typeof json === 'object') {
        const item = json.item && typeof json.item === 'object' ? json.item : json;
        if (typeof item.link === 'string') {
          return { kind: 'link', url: item.link.startsWith('http') ? item.link : `https://${item.link}` };
        }
        if (typeof item.text === 'string') return { kind: 'text', text: item.text };
      }
    }
    return { kind: 'file', file: makeFile(result, content.name) };
  }

  // MARK: Documenti

  async downloadDocument(document) {
    if (!this.client) throw APIError.notAuthenticated();
    const check = (await this.client.fetch(parseDocumentCheck, `documents/check/${document.documentHash}`,
      { method: 'POST', useCache: false })).value;
    if (!check.available) throw APIError.unavailable('Il documento non è ancora disponibile.');
    return this.client.download(`documents/read/${document.documentHash}`, { method: 'POST', suggestedName: `${document.title}.pdf` });
  }

  // MARK: Dati derivati

  get gradeBook() {
    return this.memo('gradeBook', [this.grades, this.periods, this.preferences.averageMode, this.preferences.weightedAverage], (...values) => new GradeBook(...values));
  }

  get displayName() {
    return this.card?.fullName ?? this.loginName ?? (this.isDemo ? 'Giulia Esposito' : 'Studente');
  }

  get initials() {
    return this.card?.initials || this.displayName.charAt(0).toUpperCase();
  }

  /** Classe dello studente, ricavata da agenda/lezioni (la scheda non la include). */
  get classDescription() {
    const fromAgenda = this.agenda.find((e) => e.classDescription)?.classDescription;
    if (fromAgenda) return fromAgenda;
    for (const list of this.lessonsByDay.values()) {
      const lesson = list.find((l) => l.classDescription);
      if (lesson) return lesson.classDescription;
    }
    return null;
  }

  // Indici per giorno, ricostruiti quando cambiano i dati (confrontare le date su tutto
  // l'elenco a ogni cella del calendario era lento).
  index(list, dateOf, cacheKey) {
    if (this[`_${cacheKey}Source`] !== list) {
      const map = new Map();
      for (const item of list) {
        const key = dayKey(dateOf(item));
        if (!map.has(key)) map.set(key, []);
        map.get(key).push(item);
      }
      this[`_${cacheKey}Source`] = list;
      this[`_${cacheKey}`] = map;
    }
    return this[`_${cacheKey}`];
  }

  events(day) { return this.index(this.agenda, (e) => e.begin, 'eventsIndex').get(dayKey(day)) ?? []; }
  absencesOn(day) { return this.index(this.absences, (a) => a.date, 'absencesIndex').get(dayKey(day)) ?? []; }
  calendarStatus(day) { return this.index(this.calendarDays, (d) => d.date, 'calendarIndex').get(dayKey(day))?.[0] ?? null; }
  /** Da giustificare: non giustificati e non già giustificati online in attesa della scuola. */
  get unjustifiedAbsences() { return this.absences.filter((a) => !a.isJustified && !a.isAwaitingApproval); }
}

/**
 * Pagelle e documenti di un anno scolastico passato.
 *
 * Classeviva archivia gli anni passati su `webYY.spaggiari.eu`. Lì l'API REST esiste solo
 * per l'anno appena concluso e accetta solo date dell'anno in corso: voti, assenze e note
 * risultano vuoti, mentre i documenti arrivano correttamente. Il resto dell'archivio si
 * consulta sul sito web di Classeviva.
 */
export class ArchiveModel {
  constructor(startYear, owner, onChange) {
    this.startYear = startYear;
    this.owner = owner;
    this.onChange = onChange;
    this.state = 'idle';
    this.failure = null;
    this.documents = [];
    this.documentsError = null;
    this.client = null;
  }

  static get previousStartYear() { return schoolYear().startYear - 1; }
  /** Anni selezionabili: gli ultimi cinque anni scolastici conclusi. */
  static get availableStartYears() { return [0, 1, 2, 3, 4].map((i) => ArchiveModel.previousStartYear - i); }
  static title(startYear) { return `${startYear}/${String(startYear + 1).slice(-2)}`; }
  static cacheNamespace(owner, startYear) { return `archive-${owner}-${startYear}`; }
  /** Indirizzo del sito web di Classeviva: l'archivio si raggiunge da lì con "Vai all'a.s. …". */
  static webURL = 'https://web.spaggiari.eu/home/app/default/login.php';

  get title() { return ArchiveModel.title(this.startYear); }

  async load(credentials, demo) {
    if (this.state === 'loaded' || this.state === 'loading') return;
    this.state = 'loading';
    this.documentsError = null;
    this.onChange();
    const transport = demo
      ? new DemoTransport(this.startYear - schoolYear().startYear)
      : new HttpTransport(Proxy.archiveBase(this.startYear));
    // Per l'archivio non riutilizziamo subito l'ident: lo studente potrebbe avere un codice diverso.
    const archiveCredentials = credentials ? { ...credentials, ident: null } : null;
    const client = new ClassevivaClient(transport, ArchiveModel.cacheNamespace(this.owner, this.startYear), archiveCredentials);
    this.client = client;
    try {
      await this.login(client, credentials?.ident ?? null);
    } catch (error) {
      if (error instanceof APIError && error.kind === 'wrongCredentials') {
        this.fail(`Classeviva non ha accettato le credenziali per l'archivio ${this.title}. Se hai cambiato password dopo la fine dell'anno, nell'archivio potrebbe valere ancora quella vecchia.`);
      } else if (error instanceof APIError && error.kind === 'decoding') {
        // Gli archivi più vecchi non hanno l'API REST: il login risponde senza contenuto.
        this.fail(`Per l'anno ${this.title} Classeviva non permette di scaricare le pagelle dall'app.`);
      } else if (isOfflineError(error)) {
        this.fail(`L'archivio ${this.title} non è raggiungibile.`);
      } else {
        this.fail(error.message);
      }
      return;
    }
    try {
      this.documents = (await client.fetch(parseDocumentsResponse, 'documents', { method: 'POST' })).value.documents;
    } catch (error) {
      this.documentsError = error.message;
    }
    this.state = 'loaded';
    this.onChange();
  }

  fail(message) {
    this.state = 'failed';
    this.failure = message;
    this.onChange();
  }

  /**
   * Accede all'archivio. Per gli account con più profili sceglie quello che corrisponde
   * all'account attivo; se l'accesso senza profilo fallisce, riprova con quello.
   */
  async login(client, mainIdent) {
    try {
      await client.login();
    } catch (error) {
      if (error instanceof APIError && error.kind === 'needsProfileChoice') {
        const digits = mainIdent?.replace(/\D/g, '');
        const choice = error.choices.find((c) => c.ident === mainIdent) ??
          error.choices.find((c) => digits && c.ident.replace(/\D/g, '') === digits) ??
          error.choices[0];
        if (!choice) throw APIError.notAuthenticated();
        client.credentials.ident = choice.ident;
        await client.login();
      } else if (error instanceof APIError && error.kind === 'wrongCredentials' && mainIdent) {
        client.credentials.ident = mainIdent;
        await client.login();
      } else {
        throw error;
      }
    }
  }

  async downloadDocument(document) {
    if (!this.client) throw APIError.notAuthenticated();
    return this.client.download(`documents/read/${document.documentHash}`, { method: 'POST', suggestedName: `${document.title}.pdf` });
  }
}
