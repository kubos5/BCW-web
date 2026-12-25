// Account BCW (backend BCW-api, https://github.com/kubos5/BCW-api): indirizzo del server,
// richieste, sessione salvata e sincronizzazione di impostazioni, orario e file dell'orario.
//
// Con un account BCW gli account Classeviva abbinati arrivano dal server (con le credenziali)
// e l'app vi accede come a quelli salvati nel browser. Impostazioni e orario sono documenti
// con una versione: chi salva invia la versione da cui è partito e, se nel frattempo un altro
// dispositivo ha salvato, riceve il documento attuale e unisce le modifiche.
//
// Le voci spente in Impostazioni › Account › Da sincronizzare (`SyncCategory`) restano fuori:
// le loro impostazioni non partono e non arrivano (sul server restano i valori degli altri
// dispositivi), l'orario non si carica né si scarica.

import { BlobStore, fetchWithTimeout, loadConfig, normalizeProxyURL } from './api.js';
import { isValidSidebar } from './sidebar.js';
import { isValidReadings, mergeReadings } from './smart/engine/readings.js';
import { MAX_SUBJECT_NAME } from './smart/names.js';
import { TimetableStore } from './timetable.js';

const API_KEY = 'bcw.api';
const SESSION_KEY = 'bcw.cloud.session';
const ACCOUNTS_KEY = 'bcw.cloud.accounts';
const ACTIVE_KEY = 'bcw.cloud.activeAccount';
const SYNC_KEY = 'bcw.cloud.sync';
const PLUS_KEY = 'bcw.cloud.plus';
const PLUS_CHECKOUT_KEY = 'bcw.cloud.plusCheckout';

function readJSON(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}

function writeJSON(key, value) {
  try {
    if (value == null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch { /* archiviazione piena o non disponibile */ }
}

// MARK: - Server

/** Il server ufficiale di BCW (il Worker `bcw-api` su Cloudflare, lo stesso dell'app). */
export const OFFICIAL_BCW_SERVER = 'https://bcw-api.romeo-ca1211.workers.dev';

/** L'indirizzo è quello ufficiale: stesso host (maiuscole e "/" finale non contano), HTTPS, nessun percorso. */
export function isOfficialBCWServer(address) {
  try {
    const url = new URL(normalizeProxyURL(address));
    return url.protocol === 'https:' && url.hostname.toLowerCase() === new URL(OFFICIAL_BCW_SERVER).hostname
      && (url.port === '' || url.port === '443') && url.pathname.replace(/\/+/g, '') === '' && !url.search;
  } catch {
    return false;
  }
}

export const BCWServer = {
  /** Server predefinito, da `config.json` (`api`). */
  defaultBase: '',

  async init() {
    const config = await loadConfig();
    this.defaultBase = normalizeProxyURL(config?.api);
  },

  get base() {
    try {
      const stored = localStorage.getItem(API_KEY);
      if (stored) return normalizeProxyURL(stored);
    } catch { /* archiviazione non disponibile */ }
    return this.defaultBase;
  },
  get isCustom() {
    try { return !!localStorage.getItem(API_KEY); } catch { return false; }
  },
  get isConfigured() { return !!this.base; },
  set(url) {
    try {
      const value = normalizeProxyURL(url);
      // L'indirizzo ufficiale scritto a mano vale come quello predefinito (4.1, come nell'app), se
      // il predefinito è quello ufficiale (una copia di BCW può averne un altro in `config.json`).
      if (value && !(isOfficialBCWServer(value) && isOfficialBCWServer(this.defaultBase))) localStorage.setItem(API_KEY, value);
      else localStorage.removeItem(API_KEY);
    } catch { /* ignorato */ }
  },
  get host() {
    try { return new URL(this.base).host; } catch { return this.base; }
  },
  /** Si usa il server ufficiale (anche se l'indirizzo è stato scritto a mano). */
  get isOfficial() { return this.isConfigured && isOfficialBCWServer(this.base); },
  /** Il server da mostrare (4.1, come nell'app): "Server ufficiale di BCW" o l'host. */
  get displayName() { return this.isOfficial ? 'Server ufficiale di BCW' : this.host; },
  /** Il server dentro una frase: "il server ufficiale di BCW" o "il server BCW (host)". */
  get inSentence() { return this.isOfficial ? 'il server ufficiale di BCW' : `il server BCW (${this.host})`; },
};

// MARK: - Richieste

/** Errore dell'API: `code` è quello del server (es. `conflict`) oppure `offline`. */
export class CloudError extends Error {
  constructor(code, message, extra = {}) {
    super(message);
    this.code = code;
    Object.assign(this, extra);
  }
}

export const isCloudOffline = (error) => error instanceof CloudError && error.code === 'offline';

/**
 * Richiesta all'API di BCW. Restituisce il JSON della risposta (o un `Blob` con `binary`);
 * gli errori diventano `CloudError` con il messaggio del server.
 */
export async function cloudRequest(method, path, { token, body, raw, type, headers = {}, binary = false, timeout = 25_000 } = {}) {
  const base = BCWServer.base;
  if (!base) throw new CloudError('not_configured', 'Manca l\'indirizzo del server BCW: impostalo in Impostazioni › Account › Server BCW.');
  const h = { Accept: 'application/json', 'X-BCW-Client': 'web', ...headers };
  if (token) h.Authorization = `Bearer ${token}`;
  let payload;
  if (body !== undefined) {
    payload = JSON.stringify(body);
    h['Content-Type'] = 'application/json';
  } else if (raw !== undefined) {
    payload = raw;
    h['Content-Type'] = type || 'application/octet-stream';
  }
  let response;
  try {
    response = await fetchWithTimeout(base + path, timeout, { method, headers: h, body: payload, cache: 'no-store' });
  } catch {
    throw new CloudError('offline', navigator.onLine === false
      ? 'Nessuna connessione a Internet.'
      : `Impossibile contattare ${BCWServer.inSentence}.`);
  }
  // Il server di BCW segna ogni risposta: senza il segno all'indirizzo risponde altro.
  if (!response.headers.get('X-BCW-API')) {
    throw new CloudError('not_configured', BCWServer.isOfficial
      ? 'Il server ufficiale di BCW non risponde come previsto. Riprova più tardi.'
      : `All'indirizzo ${BCWServer.host} non risponde il server BCW. Controlla l'indirizzo in Impostazioni › Account › Server BCW.`);
  }
  if (response.ok) {
    if (binary) return response.blob();
    try { return await response.json(); } catch { return {}; }
  }
  let json = null;
  try { json = await response.json(); } catch { /* non è JSON */ }
  const { error, message, ...extra } = json ?? {};
  throw new CloudError(error || 'server_error', message || `Errore del server BCW (${response.status}).`, { status: response.status, ...extra });
}

// MARK: - Sessione e account abbinati salvati

export const CloudStorage = {
  session: () => readJSON(SESSION_KEY, null),
  saveSession: (session) => writeJSON(SESSION_KEY, session),
  accounts: () => readJSON(ACCOUNTS_KEY, []),
  saveAccounts: (accounts) => writeJSON(ACCOUNTS_KEY, accounts.length ? accounts : null),
  activeAccount: () => readJSON(ACTIVE_KEY, null),
  saveActiveAccount: (id) => writeJSON(ACTIVE_KEY, id),
  /** BCW+ dell'account (`js/plus-state.js`): l'ultima conferma del server e il pagamento aperto. */
  plus: () => readJSON(PLUS_KEY, null),
  savePlus: (value) => writeJSON(PLUS_KEY, value),
  plusCheckout: () => readJSON(PLUS_CHECKOUT_KEY, null),
  savePlusCheckout: (value) => writeJSON(PLUS_CHECKOUT_KEY, value),
  clear() {
    for (const key of [SESSION_KEY, ACCOUNTS_KEY, ACTIVE_KEY, SYNC_KEY, PLUS_KEY, PLUS_CHECKOUT_KEY]) writeJSON(key, null);
  },
};

/** Account abbinato nel formato degli account salvati nel browser. */
export function accountFromServer(remote) {
  if (!remote?.credentials?.username) return null;
  return {
    id: remote.id,
    credentials: { username: remote.credentials.username, password: remote.credentials.password, ident: remote.credentials.ident ?? remote.ident ?? null },
    name: remote.name || remote.credentials.username,
    school: remote.school ?? null,
  };
}

// MARK: - Sincronizzazione

/**
 * Impostazioni che valgono su tutti i dispositivi. Restano locali quelle legate al
 * dispositivo: blocco, promemoria e notifiche (vogliono un permesso per ogni browser).
 */
export const SYNCED_PREFERENCES = [
  'averageMode', 'weightedAverage', 'targetAverage', 'dashboardMode', 'dashboardModeDesktop', 'hideCompletedHomework', 'showUpcomingDays',
  'completedHomework', 'collapsedSections', 'timetableMode', 'timetableShowsTests', 'timetableShowsNowCard',
  'titleAbbreviation', 'showsTimetableTab', 'plusAvatarStyle', 'absenceLimits',
  'smartEvents', 'eventCorrections', 'subjectNames', 'smartSummary', 'smartStudy', 'smartForecast', 'smartSearch', 'smartNotices',
  'studyDaysOff', 'studyLog', 'smartReadings',
  'appearance', 'accentColor', 'colorStyle', 'contrast', 'corners', 'motion', 'roundedText', 'sidebarLayout',
];

/**
 * Cosa si sincronizza con l'account BCW (Impostazioni › Account › Da sincronizzare), scelto per
 * questo browser (`Preferences.unsyncedCategories`). Come nell'app, senza "Icona dell'app": il
 * web non ce l'ha, e le sue scelte restano sul server per gli altri dispositivi.
 */
export const SyncCategory = {
  settings: { id: 'settings', title: 'Impostazioni', subtitle: 'Voti, Dashboard e Orario', icon: 'tune' },
  appearance: { id: 'appearance', title: 'Aspetto', subtitle: 'Colori, tema chiaro o scuro, angoli, animazioni, testo e barra laterale', icon: 'palette' },
  homework: { id: 'homework', title: 'Compiti fatti', subtitle: 'Compiti segnati come fatti', icon: 'checkCircle' },
  smart: { id: 'smart', title: 'Risposte del modello', subtitle: 'Quello che ha capito degli avvisi, senza i loro testi', icon: 'sparkles' },
  timetable: { id: 'timetable', title: 'Orario', subtitle: 'Eventi, colori, note e file di ogni account abbinato', icon: 'timetable' },
};

const APPEARANCE_KEYS = new Set(['appearance', 'accentColor', 'colorStyle', 'contrast', 'corners', 'motion', 'roundedText', 'sidebarLayout']);

/** La voce di un'impostazione sincronizzata; quelle nuove o sconosciute stanno in Impostazioni. */
export function syncCategoryOf(key) {
  if (APPEARANCE_KEYS.has(key)) return 'appearance';
  if (key === 'completedHomework') return 'homework';
  if (key === 'smartReadings') return 'smart';
  return 'settings';
}

const oneOf = (...allowed) => (v) => allowed.includes(v);
const isBool = (v) => typeof v === 'boolean';
const isRecord = (v) => v != null && typeof v === 'object' && !Array.isArray(v);
/** Un oggetto con al massimo `max` voci, tutte valide. */
const recordOf = (max, isValue) => (v) => isRecord(v) && Object.keys(v).length <= max && Object.values(v).every(isValue);

/** Valori accettati da questa versione (l'app iOS ne ha alcuni in più, es. la vista Calendario). */
const validators = {
  averageMode: oneOf('allGrades', 'subjectAverages'),
  weightedAverage: isBool,
  targetAverage: (v) => typeof v === 'number' && v >= 1 && v <= 10,
  dashboardMode: oneOf('list', 'calendar'),
  dashboardModeDesktop: oneOf('list', 'calendar'),
  hideCompletedHomework: isBool,
  showUpcomingDays: isBool,
  completedHomework: (v) => Array.isArray(v) && v.every((x) => Number.isInteger(x)),
  collapsedSections: (v) => Array.isArray(v) && v.every((x) => typeof x === 'string'),
  timetableMode: oneOf('list', 'day'),
  timetableShowsTests: isBool,
  timetableShowsNowCard: isBool,
  showsTimetableTab: isBool,
  titleAbbreviation: oneOf('automatic', 'always', 'never'),
  // L'immagine profilo in Tu con BCW+ (4.1).
  plusAvatarStyle: oneOf('emblem', 'outline', 'plain'),
  // Assenze consentite per account (4.1.2): id dell'account → giorni.
  absenceLimits: recordOf(Infinity, (n) => Number.isInteger(n) && n >= 0 && n <= 366),
  // Funzioni intelligenti (4.2), con gli stessi nomi e formati dell'app e di BCW per Android.
  smartEvents: isBool,
  smartSummary: isBool,
  smartStudy: isBool,
  smartForecast: isBool,
  smartSearch: isBool,
  smartNotices: isBool,
  studyDaysOff: (v) => Array.isArray(v) && v.length <= 7 && v.every((d) => Number.isInteger(d) && d >= 1 && d <= 7),
  studyLog: recordOf(1000, Array.isArray),
  eventCorrections: recordOf(1000, isRecord),
  subjectNames: recordOf(200, (name) => typeof name === 'string' && name.length >= 1 && name.length <= MAX_SUBJECT_NAME),
  smartReadings: isValidReadings,
  appearance: oneOf('system', 'light', 'dark'),
  accentColor: (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v),
  colorStyle: oneOf('tonalSpot', 'vibrant', 'expressive', 'fidelity', 'neutral', 'rainbow', 'fruitSalad'),
  contrast: oneOf('standard', 'medium', 'high'),
  corners: oneOf('square', 'standard', 'round'),
  // La disposizione della barra laterale (4.2, solo web): le app conservano sul server ciò che non conoscono.
  sidebarLayout: isValidSidebar,
  motion: oneOf('expressive', 'standard', 'reduced'),
  roundedText: oneOf('titles', 'all', 'none'),
};

function validSettings(values) {
  const out = {};
  for (const [key, value] of Object.entries(values)) if (validators[key]?.(value)) out[key] = key === 'accentColor' ? value.toLowerCase() : value;
  return out;
}

/**
 * Il documento del server come lo vede questa versione (4.1.2, come `upgradedSettings` di BCW per
 * Android). Le impostazioni salvate solo da versioni precedenti hanno una vista sola della Dashboard
 * (`dashboardMode`): vale anche per il layout desktop finché un dispositivo aggiornato non ne salva
 * una a parte. Così il server non cambia e le versioni vecchie, che conservano le chiavi che non
 * conoscono, continuano a cambiare solo la vista del layout mobile.
 */
export function upgradedSettings(data) {
  if (!data || typeof data !== 'object' || 'dashboardModeDesktop' in data || !('dashboardMode' in data)) return data;
  return { ...data, dashboardModeDesktop: data.dashboardMode };
}

function pick(values, keys) {
  const out = {};
  for (const key of keys) if (values?.[key] !== undefined) out[key] = values[key];
  return out;
}

/** Lo stesso valore, anche per gli oggetti con le chiavi in un altro ordine (`absenceLimits`). */
const same = (a, b) => stableJSON(a) === stableJSON(b);

function stableJSON(value) {
  if (Array.isArray(value)) return `[${value.map(stableJSON).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${stableJSON(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

/** Hash FNV-1a del testo, per capire se un documento è cambiato dall'ultima sincronizzazione. */
function hashText(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `${text.length}:${(h >>> 0).toString(16)}`;
}

/** File citati da un orario (anche nel formato dell'app iOS). */
function referencedNames(data) {
  const names = new Set();
  const add = (list) => {
    if (Array.isArray(list)) for (const a of list) if (typeof a?.storedName === 'string') names.add(a.storedName);
  };
  for (const e of Array.isArray(data?.entries) ? data.entries : []) add(e?.attachments);
  if (data?.occurrences && typeof data.occurrences === 'object') for (const o of Object.values(data.occurrences)) add(o?.attachments);
  return names;
}

const emptyState = () => ({ settings: { version: 0, snapshot: null, remote: null }, timetables: {} });

export class CloudSync {
  constructor(model) {
    this.model = model;
    this.state = { ...emptyState(), ...readJSON(SYNC_KEY, {}) };
    /** `syncing`, `ok`, `offline`, `error` oppure `null` (mai sincronizzato in questa sessione). */
    this.status = null;
    this.message = null;
    this.lastSync = null;
    /** Avviso sui file non caricati (spazio esaurito, file troppo grande). */
    this.fileWarning = null;
    this.timers = new Map();
    this.queues = new Map();
    this.pending = 0;
    this.applying = false;
  }

  get token() { return this.model.cloud?.token ?? null; }
  get enabled() { return !!this.token; }

  saveState() { writeJSON(SYNC_KEY, this.state); }

  reset() {
    for (const { timer } of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
    this.state = emptyState();
    this.status = null;
    this.message = null;
    this.lastSync = null;
    this.fileWarning = null;
    writeJSON(SYNC_KEY, null);
  }

  request(method, path, options = {}) {
    return cloudRequest(method, path, { ...options, token: this.token });
  }

  notify() { this.model.onChange?.(); }

  /** Le operazioni sullo stesso documento vanno una dopo l'altra. */
  serial(key, fn) {
    const previous = this.queues.get(key) ?? Promise.resolve();
    const next = previous.catch(() => {}).then(fn);
    this.queues.set(key, next);
    return next.finally(() => { if (this.queues.get(key) === next) this.queues.delete(key); });
  }

  /** Esegue un'operazione aggiornando lo stato mostrato nelle impostazioni. */
  async run(key, fn) {
    if (!this.enabled) return;
    this.pending += 1;
    this.status = 'syncing';
    this.notify();
    try {
      await this.serial(key, fn);
      this.pending -= 1;
      if (!this.pending) {
        this.status = 'ok';
        this.message = null;
        this.lastSync = new Date();
      }
    } catch (error) {
      this.pending -= 1;
      if (error instanceof CloudError && error.code === 'unauthorized') {
        this.model.cloudSessionExpired();
        return;
      }
      if (error instanceof CloudError && error.code === 'not_found') {
        // Account scollegato da un altro dispositivo: l'elenco aggiornato lo toglie.
        this.model.refreshCloud({ force: true });
        if (!this.pending) this.status = null;
        this.notify();
        return;
      }
      this.status = isCloudOffline(error) ? 'offline' : 'error';
      this.message = error.message;
    }
    this.notify();
  }

  schedule(key, fn, delay = 1500) {
    clearTimeout(this.timers.get(key)?.timer);
    const timer = setTimeout(() => {
      this.timers.delete(key);
      this.run(key, fn);
    }, delay);
    this.timers.set(key, { timer, fn });
  }

  /** Invia subito le modifiche in attesa (es. quando la pagina passa in secondo piano). */
  flush() {
    const pending = [...this.timers.entries()];
    for (const [key, { timer }] of pending) {
      clearTimeout(timer);
      this.timers.delete(key);
    }
    return Promise.allSettled(pending.map(([key, { fn }]) => this.run(key, fn)));
  }

  // MARK: Impostazioni

  /** La chiave si sincronizza (la sua voce di "Da sincronizzare" è accesa). */
  syncsKey(key) { return this.model.preferences.syncs(syncCategoryOf(key)); }

  /** Le impostazioni sincronizzate, senza quelle delle voci spente. */
  get syncedKeys() { return SYNCED_PREFERENCES.filter((key) => this.syncsKey(key)); }

  get syncsTimetable() { return this.model.preferences.syncs('timetable'); }

  localSettings() { return pick(this.model.preferences.values, this.syncedKeys); }

  settingsChanged() {
    if (!this.enabled || this.applying) return;
    this.schedule('settings', () => this.syncSettings(false));
  }

  pullSettings() { return this.run('settings', () => this.syncSettings(true)); }

  applySettings(values) {
    const { preferences } = this.model;
    const readings = preferences.get('smartReadings');
    this.applying = true;
    try {
      preferences.applyRemote(validSettings(pick(values, this.syncedKeys)));
    } finally {
      this.applying = false;
    }
    if (!same(readings, preferences.get('smartReadings'))) this.model.smart.refresh();
    this.model.settingsApplied?.();
  }

  /**
   * Una voce di "Da sincronizzare" è stata accesa o spenta. Spegnendo un gruppo di impostazioni
   * le sue chiavi escono dall'ultima sincronizzazione, così riaccendendolo questo browser prende
   * i valori dell'account BCW (come al primo accesso). Riaccendendo l'orario si allinea come
   * sempre: vince il lato cambiato, e se sono cambiati entrambi questo browser.
   */
  categoryChanged(category, enabled) {
    if (category === 'smart') this.model.smart.refresh();
    if (!this.enabled) return;
    if (category === 'timetable') {
      if (!enabled) return;
      for (const account of this.model.accounts) this.pullTimetable(account.id);
      return;
    }
    if (enabled) {
      this.pullSettings();
      return;
    }
    const st = this.state.settings;
    if (!st.snapshot) return;
    const snapshot = JSON.parse(st.snapshot);
    for (const key of Object.keys(snapshot)) if (syncCategoryOf(key) === category) delete snapshot[key];
    st.snapshot = JSON.stringify(snapshot);
    this.saveState();
  }

  /**
   * Unione a tre vie: le chiavi cambiate qui dall'ultima sincronizzazione vincono, le altre
   * arrivano dal server. La prima volta su un dispositivo vince il server.
   */
  async syncSettings(fetchFirst) {
    const st = this.state.settings;
    const before = st.snapshot ? JSON.parse(st.snapshot) : null;
    let remote = fetchFirst ? await this.request('GET', '/sync/settings') : { data: st.remote, version: st.version };
    remote = { ...remote, data: upgradedSettings(remote.data) };
    for (let attempt = 0; attempt < 3; attempt++) {
      const keys = this.syncedKeys;
      const local = this.localSettings();
      // Una chiave che l'ultima sincronizzazione non conosceva (un'impostazione arrivata con un
      // aggiornamento, o una voce di "Da sincronizzare" riaccesa) conta come cambiata solo se il
      // server non ce l'ha: altrimenti il valore di questo browser cancellerebbe quello scelto su
      // un altro dispositivo (come `CloudSync.syncSettings` nell'app).
      const isChanged = (k) => (k in before
        ? !same(local[k], before[k])
        : local[k] !== undefined && remote.data?.[k] === undefined);
      const changed = before ? keys.filter(isChanged) : null;
      let merged;
      if (!remote.version || !remote.data) {
        merged = { ...(remote.data ?? {}), ...local };
      } else if (changed === null) {
        this.applySettings(remote.data);
        this.finishSettings(remote.version, remote.data);
        return;
      } else {
        merged = { ...remote.data, ...pick(local, changed) };
        // Le risposte del modello si uniscono una per una: due dispositivi possono averne aggiunte di diverse.
        if (changed.includes('smartReadings')) merged.smartReadings = mergeReadings(before.smartReadings, local.smartReadings, remote.data.smartReadings);
        if (!same(pick(merged, keys), local)) this.applySettings(merged);
        if (!changed.length) {
          this.finishSettings(remote.version, remote.data);
          return;
        }
      }
      try {
        const saved = await this.request('PUT', '/sync/settings', { body: { data: merged, baseVersion: remote.version || 0 } });
        this.finishSettings(saved.version, merged);
        return;
      } catch (error) {
        if (!(error instanceof CloudError) || error.code !== 'conflict') throw error;
        remote = { data: upgradedSettings(error.data), version: error.version ?? 0 };
      }
    }
  }

  finishSettings(version, data) {
    this.state.settings = { version, snapshot: JSON.stringify(this.localSettings()), remote: data };
    this.saveState();
  }

  // MARK: Orario

  isCloudAccount(id) { return this.model.isCloud && this.model.accounts.some((a) => a.id === id); }

  timetableChanged(owner) {
    if (!this.enabled || this.applying || !this.syncsTimetable || !this.isCloudAccount(owner)) return;
    this.schedule(`timetable:${owner}`, () => this.syncTimetable(owner, false), 2000);
  }

  pullTimetable(id) {
    if (!this.syncsTimetable || !this.isCloudAccount(id)) return Promise.resolve();
    return this.run(`timetable:${id}`, () => this.syncTimetable(id, true));
  }

  /**
   * L'orario è un documento unico: se è cambiato solo da una parte vince quella; se è
   * cambiato da entrambe vince questo dispositivo. La prima volta vince il server, se ha già
   * un orario.
   */
  async syncTimetable(id, fetchFirst) {
    if (!this.syncsTimetable || !this.isCloudAccount(id)) return;
    const st = this.state.timetables[id] ?? { version: 0, hash: null };
    const neverSynced = !st.version && st.hash == null;
    let remote = fetchFirst ? await this.request('GET', `/sync/timetable/${id}`) : { data: undefined, version: st.version };
    for (let attempt = 0; attempt < 3; attempt++) {
      const text = TimetableStore.storedText(id);
      if (!text) {
        // Nessun orario salvato in questo browser: si prende quello del server, se c'è.
        if (remote.version && remote.data) this.applyTimetable(id, remote.data, remote.version);
        return;
      }
      const hash = hashText(text);
      const dirty = !neverSynced && hash !== st.hash;
      let base;
      if (!remote.version) {
        base = 0;
      } else if (neverSynced && remote.data) {
        this.applyTimetable(id, remote.data, remote.version);
        return;
      } else if (remote.version === st.version) {
        if (!dirty) return;
        base = st.version;
      } else if (!dirty && remote.data) {
        this.applyTimetable(id, remote.data, remote.version);
        return;
      } else {
        base = remote.version;
      }
      const data = JSON.parse(text);
      await this.uploadFiles(id, data);
      try {
        const saved = await this.request('PUT', `/sync/timetable/${id}`, { body: { data, baseVersion: base } });
        this.state.timetables[id] = { version: saved.version, hash };
        this.saveState();
        return;
      } catch (error) {
        if (!(error instanceof CloudError) || error.code !== 'conflict') throw error;
        remote = { data: error.data, version: error.version ?? 0 };
      }
    }
  }

  applyTimetable(id, data, version) {
    this.applying = true;
    let text;
    try {
      text = this.model.timetable.applyRemote(id, data);
    } finally {
      this.applying = false;
    }
    this.state.timetables[id] = { version, hash: text ? hashText(text) : null };
    this.saveState();
    this.downloadMissing(id, data);
  }

  forgetTimetable(id) {
    delete this.state.timetables[id];
    this.saveState();
  }

  // MARK: File dell'orario

  async uploadFiles(id, data) {
    const names = [...referencedNames(data)];
    if (!names.length) return;
    const list = await this.request('GET', `/files/${id}`);
    const present = new Set((list.files ?? []).map((f) => f.name));
    for (const name of names) {
      if (present.has(name)) continue;
      const blob = await BlobStore.get(TimetableStore.fileKey(id, name));
      if (!blob) continue;
      try {
        await this.request('PUT', `/files/${id}/${encodeURIComponent(name)}`, { raw: blob, type: blob.type, timeout: 120_000 });
      } catch (error) {
        // Un file troppo grande o lo spazio esaurito non fermano l'orario.
        if (error instanceof CloudError && (error.code === 'quota_exceeded' || error.code === 'too_large')) {
          this.fileWarning = error.message;
          continue;
        }
        throw error;
      }
    }
  }

  async downloadMissing(id, data) {
    for (const name of referencedNames(data)) {
      try {
        if (await BlobStore.get(TimetableStore.fileKey(id, name))) continue;
        await this.fetchFile(id, name);
      } catch { /* si riprova aprendo il file */ }
    }
  }

  /** Scarica un file dell'orario mancante in questo browser. */
  async fetchFile(id, name) {
    if (!this.enabled || !this.isCloudAccount(id)) return null;
    const blob = await this.request('GET', `/files/${id}/${encodeURIComponent(name)}`, { binary: true, timeout: 120_000 });
    await BlobStore.put(TimetableStore.fileKey(id, name), blob);
    return blob;
  }
}
