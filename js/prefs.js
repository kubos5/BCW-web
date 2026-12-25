// Impostazioni dell'app, salvate nel browser (`localStorage`).

import { SubjectNaming } from './smart/names.js';
import { dayKey, parseDate } from './util.js';

const KEY = 'bcw.preferences';
const IMPORTED_DONE_KEY = 'bcw.classevivaDoneHomework';
/** Aggiornamenti dei valori di serie già fatti in questo browser (vedi `markDefaultsUpdate`). */
const DEFAULTS_KEY = 'bcw.preferences.defaultsUpdates';

const defaults = {
  // Dalla 4.1.2 la media delle medie è il calcolo di serie (come BCW per Android 4.1.2): chi aveva
  // ancora quello vecchio di serie passa al nuovo una volta sola (`averageModeDefaults412`).
  averageMode: 'subjectAverages',
  weightedAverage: false,
  targetAverage: 7,
  useLock: false,
  homeworkReminders: false,
  reminderHour: 18,
  dashboardMode: 'list',
  // Dalla 4.1.2 (come BCW per Android): la vista della Dashboard nel layout desktop (da 840 px, con
  // la barra in alto) si sceglie a parte; `dashboardMode` resta quella del layout mobile, così le
  // versioni precedenti continuano a leggerla.
  dashboardModeDesktop: 'list',
  appearance: 'system',
  accentColor: '#a23e2f',
  colorStyle: 'tonalSpot',
  contrast: 'standard',
  corners: 'standard',
  motion: 'expressive',
  roundedText: 'titles',
  // Solo in questo browser (non si sincronizza): la barra laterale c'è solo sul web.
  railDensity: 'normal',
  // 4.2: le sezioni della barra laterale, spostate o nascoste (`js/sidebar.js`); `null` è quella di serie. Si sincronizza.
  sidebarLayout: null,
  hideCompletedHomework: false,
  showUpcomingDays: true,
  collapsedSections: [],
  completedHomework: [],
  timetableMode: 'list',
  timetableShowsTests: true,
  timetableShowsNowCard: true,
  showsTimetableTab: true,
  // 4.1: l'immagine profilo in Tu con BCW+ (Emblema, Contorno, Semplice), sincronizzata come
  // nell'app. Conta solo con BCW+ (`model.plus.active`).
  plusAvatarStyle: 'emblem',
  // 4.1.2 (come BCW per Android): assenze consentite scelte a mano in Tu › Calendario, per account
  // (id dell'account o `demo` → giorni). Senza una scelta vale un quarto dei giorni di lezione. Si
  // sincronizza (gli account abbinati hanno lo stesso id ovunque).
  absenceLimits: {},
  newsNotifications: [],
  // 4.1: notifiche senza dettagli (voti, testi, docenti), anche nei promemoria. Solo in questo
  // browser, come le notifiche.
  notificationsHideDetails: false,
  unsyncedCategories: [],
  // Funzioni intelligenti (4.2, le stesse chiavi di BCW per Android): interruttori, correzioni agli eventi,
  // nomi delle materie, piano di studio e risposte del modello del telefono si sincronizzano.
  smartEvents: true,
  smartSummary: true,
  smartStudy: true,
  smartForecast: true,
  smartSearch: true,
  smartNotices: true,
  eventCorrections: {},
  subjectNames: {},
  studyDaysOff: [],
  studyLog: {},
  // Ciò che ha capito un modello, senza i testi (`js/smart/engine/readings.js`); voce a parte in "Da sincronizzare".
  smartReadings: {},
  // Solo in questo browser: la proposta dei nomi brevi già chiusa e le scelte dell'ultima generazione dell'orario.
  subjectProposalsHidden: false,
  timetableUsesModel: true,
  timetableShortNames: true,
  // BCW+ (4.0.1): banner in cima alle Impostazioni e avviso in cima all'Orario. Solo in questo
  // browser, come `showsPlusBanner` nell'app.
  showsPlusBanner: true,
  showsTimetablePlusNotice: true,
};

/** Quante correzioni e quante prove del piano di studio si tengono: le più vecchie riguardano mesi passati. */
const MAX_SMART_ENTRIES = 300;
const isRecord = (v) => v != null && typeof v === 'object' && !Array.isArray(v);
/** Un oggetto delle preferenze con una chiave cambiata (`undefined` la toglie) e messa in fondo, senza le più vecchie. */
function withEntry(record, key, value) {
  const { [key]: _, ...rest } = isRecord(record) ? record : {};
  const entries = Object.entries(rest);
  if (value !== undefined) entries.push([key, value]);
  return Object.fromEntries(entries.slice(-MAX_SMART_ENTRIES));
}

const APPEARANCE_KEYS = ['accentColor', 'colorStyle', 'contrast', 'corners', 'motion', 'roundedText', 'railDensity'];

export const DashboardMode = { list: { title: 'Lista', icon: 'viewAgenda' }, calendar: { title: 'Calendario', icon: 'calendarMonth' } };
export const AppearanceMode = { system: 'Automatico', light: 'Chiaro', dark: 'Scuro' };

/** Tipi di novità che si possono notificare (Impostazioni › Notifiche › Novità). */
export const NewsKind = {
  grades: { id: 'grades', title: 'Nuovi voti', icon: 'graduationCap' },
  notices: { id: 'notices', title: 'Nuove comunicazioni', icon: 'megaphone' },
  notes: { id: 'notes', title: 'Note e annotazioni', icon: 'messageAlert' },
  absences: { id: 'absences', title: 'Assenze e ritardi', icon: 'userClock' },
  agenda: { id: 'agenda', title: 'Nuovi compiti e verifiche', icon: 'checklist' },
};

/** `true` la prima volta in questo browser; poi l'aggiornamento resta segnato in `DEFAULTS_KEY`. */
function markDefaultsUpdate(name) {
  let done;
  try { done = JSON.parse(localStorage.getItem(DEFAULTS_KEY) || '[]'); } catch { done = []; }
  if (!Array.isArray(done)) done = [];
  if (done.includes(name)) return false;
  try { localStorage.setItem(DEFAULTS_KEY, JSON.stringify([...done, name])); } catch { /* archiviazione piena */ }
  return true;
}

export class Preferences {
  constructor(onChange) {
    this.onChange = onChange;
    /** Le funzioni di BCW+ si possono usare (`PlusAccount.isUnlocked`): lo collega `AppModel`. */
    this.isPlusUnlocked = () => true;
    let stored = {};
    let saved = false;
    try {
      const text = localStorage.getItem(KEY);
      saved = text != null;
      stored = JSON.parse(text || '{}');
    } catch { /* valori predefiniti */ }
    // 3.3, come nell'app: le verifiche nella Lista dell'orario sono accese di serie (prima spente,
    // e salvate così con tutti gli altri valori) e la barra di avanzamento della giornata non c'è
    // più. Un browser che arriva dalla 3.2.1 (senza `timetableShowsNowCard`) passa al nuovo valore.
    if (stored && typeof stored === 'object' && !('timetableShowsNowCard' in stored)) {
      if (stored.timetableShowsTests === false) delete stored.timetableShowsTests;
    }
    if (stored && typeof stored === 'object') delete stored.showsDayProgress;
    else stored = {};
    this.values = { ...defaults, ...stored };
    let changed = false;
    // Aggiornando alla 4.1.2 la vista del layout desktop parte da quella scelta finora, così uno
    // schermo largo resta com'era. Senza impostazioni salvate vale il valore di serie.
    if (saved && !('dashboardModeDesktop' in stored) && DashboardMode[stored.dashboardMode]) {
      this.values.dashboardModeDesktop = stored.dashboardMode;
      changed = true;
    }
    // Valori di serie cambiati (come `testRuleDefaults41` dell'orario): una volta sola per browser,
    // chi aveva ancora il valore di serie vecchio riceve quello nuovo; le scelte fatte dopo restano.
    // La sincronizzazione lo vede come una modifica fatta qui.
    if (markDefaultsUpdate('averageModeDefaults412') && saved && stored.averageMode === 'allGrades') {
      this.values.averageMode = 'subjectAverages';
      changed = true;
    }
    this.completed = new Set(this.values.completedHomework);
    this.collapsed = new Set(this.values.collapsedSections);
    if (changed) {
      try { localStorage.setItem(KEY, JSON.stringify(this.values)); } catch { /* archiviazione piena */ }
    }
  }

  get(key) { return this.values[key]; }

  set(key, value) {
    if (this.values[key] === value) return;
    this.values[key] = value;
    this.save();
  }

  save() {
    this.values.completedHomework = [...this.completed];
    this.values.collapsedSections = [...this.collapsed];
    try { localStorage.setItem(KEY, JSON.stringify(this.values)); } catch { /* archiviazione piena */ }
    this.onPersist?.();
    this.onChange?.();
  }

  /** Valori arrivati dall'account BCW (senza avvisare `onPersist`). */
  applyRemote(values) {
    Object.assign(this.values, values);
    if (Array.isArray(values.completedHomework)) this.completed = new Set(values.completedHomework);
    if (Array.isArray(values.collapsedSections)) this.collapsed = new Set(values.collapsedSections);
    this.values.completedHomework = [...this.completed];
    this.values.collapsedSections = [...this.collapsed];
    try { localStorage.setItem(KEY, JSON.stringify(this.values)); } catch { /* archiviazione piena */ }
    this.onChange?.();
  }

  get averageMode() { return this.values.averageMode; }
  get weightedAverage() { return this.values.weightedAverage; }
  get targetAverage() { return this.values.targetAverage; }
  /** Vista della Dashboard nel layout mobile (`dashboardMode`, quella di sempre). */
  get dashboardMode() { return this.dashboardModeFor(false); }

  /** La chiave della vista della Dashboard nel layout desktop (da 840 px) o in quello mobile. */
  dashboardModeKey(desktop) { return desktop ? 'dashboardModeDesktop' : 'dashboardMode'; }

  /** Vista della Dashboard nel layout desktop o mobile (4.1.2): si scelgono a parte. */
  dashboardModeFor(desktop) {
    const value = this.values[this.dashboardModeKey(desktop)];
    return DashboardMode[value] ? value : 'list';
  }

  /** Le assenze consentite scelte per un account (`null`: quelle di serie, un quarto dei giorni di lezione). */
  absenceLimit(owner) {
    const value = this.values.absenceLimits?.[owner];
    return Number.isInteger(value) && value >= 0 ? value : null;
  }

  setAbsenceLimit(owner, limit) {
    const current = this.values.absenceLimits && typeof this.values.absenceLimits === 'object' ? this.values.absenceLimits : {};
    const next = { ...current };
    if (limit == null) delete next[owner]; else next[owner] = limit;
    this.set('absenceLimits', next);
  }
  get hideCompletedHomework() { return this.values.hideCompletedHomework; }
  get showUpcomingDays() { return this.values.showUpcomingDays; }

  /** Verifiche nella vista Lista dell'orario (accese di serie: si nascondono solo su richiesta). */
  get timetableShowsTests() { return this.values.timetableShowsTests !== false; }
  /** Card "Adesso" (evento in corso o prossimo) in cima all'orario di oggi (accesa di serie). */
  get timetableShowsNowCard() { return this.values.timetableShowsNowCard !== false; }
  /** La scheda Orario nella barra di navigazione (Impostazioni › Orario). */
  get showsTimetableTab() { return this.values.showsTimetableTab !== false; }
  /** Aspetto dell'immagine profilo in Tu con BCW+ (`PlusAvatarStyle` in `js/plus.js`). */
  get plusAvatarStyle() {
    const value = this.values.plusAvatarStyle;
    return value === 'outline' || value === 'plain' ? value : 'emblem';
  }
  /** Banner di BCW+ in cima alle Impostazioni (`js/plus.js`). */
  get showsPlusBanner() { return this.values.showsPlusBanner !== false; }
  /** Avviso di BCW+ in cima alla scheda Orario. */
  get showsTimetablePlusNotice() { return this.values.showsTimetablePlusNotice !== false; }

  /**
   * La voce si sincronizza con l'account BCW (Impostazioni › Account › Da sincronizzare,
   * `SyncCategory` in `cloud.js`). La scelta vale solo per questo browser.
   */
  syncs(category) { return !this.unsyncedCategories.includes(category); }

  get unsyncedCategories() {
    const list = this.values.unsyncedCategories;
    return Array.isArray(list) ? list : [];
  }

  setSyncs(category, enabled) {
    const list = this.unsyncedCategories.filter((c) => c !== category);
    if (!enabled) list.push(category);
    this.set('unsyncedCategories', list.sort());
  }

  /** Colori, angoli, animazioni e caratteri sono quelli di BCW (il tema chiaro/scuro non conta). */
  get isDefaultAppearance() {
    const value = (key) => (key === 'accentColor' ? String(this.values[key]).toLowerCase() : this.values[key]);
    return APPEARANCE_KEYS.every((key) => value(key) === defaults[key]);
  }

  /** Impostazioni › Aspetto › Ripristina l'aspetto di BCW (come `ThemeStore.reset()` nell'app). */
  resetAppearance() {
    for (const key of APPEARANCE_KEYS) this.values[key] = defaults[key];
    this.save();
  }

  /**
   * Notifiche senza i dettagli (4.1, come nell'app): dicono solo cosa c'è di nuovo ("Nuovo voto di
   * matematica"), per la privacy o per non rovinarsi la sorpresa. Vale anche per i promemoria.
   */
  get notificationsHideDetails() { return this.values.notificationsHideDetails === true; }

  // MARK: Funzioni intelligenti

  /** Fanno parte di BCW+: dove serve e non c'è sono spente, e tornano com'erano quando arriva (come nelle app). */
  isSmartOn(key) { return this.values[key] !== false && this.isPlusUnlocked(); }

  get smartEvents() { return this.isSmartOn('smartEvents'); }
  get smartSummary() { return this.isSmartOn('smartSummary'); }
  get smartStudy() { return this.isSmartOn('smartStudy'); }
  get smartForecast() { return this.isSmartOn('smartForecast'); }
  /** La ricerca capisce le frasi e corregge gli errori di battitura. */
  get smartSearch() { return this.isSmartOn('smartSearch'); }
  /** Le scadenze e gli appuntamenti nelle circolari aperte. */
  get smartNotices() { return this.isSmartOn('smartNotices'); }
  /** La proposta dei nomi brevi delle materie è già stata accettata o chiusa, o manca BCW+. */
  get subjectProposalsHidden() { return this.values.subjectProposalsHidden === true || !this.isPlusUnlocked(); }
  get timetableUsesModel() { return this.values.timetableUsesModel !== false; }
  get timetableShortNames() { return this.values.timetableShortNames !== false; }

  /** Il valore letto da un oggetto delle preferenze, rifatto solo quando quell'oggetto cambia. */
  parsed(key, read) {
    this._parsed ??= new Map();
    const raw = this.values[key];
    const cached = this._parsed.get(key);
    if (cached && cached.raw === raw) return cached.value;
    const value = read(raw);
    this._parsed.set(key, { raw, value });
    return value;
  }

  /** I nomi scelti dall'utente per le materie (nome del registro, normalizzato → nome). */
  get subjectNames() {
    return this.parsed('subjectNames', (raw) => new SubjectNaming(Object.fromEntries(
      Object.entries(isRecord(raw) ? raw : {}).filter(([, name]) => typeof name === 'string' && name.trim()))));
  }

  /** I giorni della settimana (1 = lunedì) in cui il piano di studio non mette niente, se può. */
  get studyDaysOff() {
    return this.parsed('studyDaysOff', (raw) => new Set((Array.isArray(raw) ? raw : []).filter((d) => Number.isInteger(d) && d >= 1 && d <= 7)));
  }

  toggleStudyDayOff(weekday) {
    const days = new Set(this.studyDaysOff);
    if (!days.delete(weekday)) days.add(weekday);
    // Senza nemmeno un giorno per studiare non ci sarebbe un piano.
    if (days.size < 7) this.set('studyDaysOff', [...days].sort((a, b) => a - b));
  }

  /** Le sessioni di studio fatte: id della verifica → giorni ("aaaa-mm-gg"). */
  get studyLog() {
    return this.parsed('studyLog', (raw) => new Map(Object.entries(isRecord(raw) ? raw : {})
      .filter(([id, days]) => Number.isInteger(Number(id)) && Array.isArray(days))
      .map(([id, days]) => [Number(id), new Set(days.filter((d) => typeof d === 'string' && parseDate(d)))])));
  }

  toggleStudySession(testID, day) {
    const days = new Set(this.studyLog.get(testID) ?? []);
    if (!days.delete(dayKey(day))) days.add(dayKey(day));
    this.set('studyLog', withEntry(this.values.studyLog, String(testID), days.size ? [...days].sort() : undefined));
  }

  /** Le correzioni dell'utente agli eventi dell'agenda: id → `{ kind, day, asIs, subjectId }`. */
  get eventCorrections() {
    return this.parsed('eventCorrections', (raw) => new Map(Object.entries(isRecord(raw) ? raw : {}).flatMap(([key, value]) => {
      const id = Number(key);
      if (!Number.isInteger(id) || !isRecord(value)) return [];
      const correction = {
        kind: ['homework', 'test', 'event'].includes(value.kind) ? value.kind : null,
        day: typeof value.day === 'string' ? parseDate(value.day) : null,
        asIs: value.asIs === true,
        subjectId: Number.isInteger(value.subject) ? value.subject : null,
      };
      return correction.kind || correction.day || correction.asIs || correction.subjectId != null ? [[id, correction]] : [];
    })));
  }

  setEventCorrection(id, correction) {
    const value = {};
    if (correction?.kind) value.kind = correction.kind;
    if (correction?.day) value.day = dayKey(correction.day);
    if (correction?.asIs) value.asIs = true;
    if (correction?.subjectId != null) value.subject = correction.subjectId;
    this.set('eventCorrections', withEntry(this.values.eventCorrections, String(id), Object.keys(value).length ? value : undefined));
  }

  clearEventCorrections() { this.set('eventCorrections', {}); }

  newsEnabled(kind) { return this.values.newsNotifications.includes(kind); }

  setNews(kind, enabled) {
    const list = this.values.newsNotifications.filter((k) => k !== kind);
    if (enabled) list.push(kind);
    this.set('newsNotifications', list);
  }

  isCollapsed(section) { return this.collapsed.has(section); }

  toggleCollapsed(section) {
    if (this.collapsed.has(section)) this.collapsed.delete(section);
    else this.collapsed.add(section);
    this.save();
  }

  isCompleted(event) { return this.completed.has(event.id); }

  /**
   * Compiti del modulo Compiti segnati come fatti su Classeviva: diventano fatti anche in BCW, una
   * volta sola. Se poi si segnano da fare in BCW restano da fare (`bcw.classevivaDoneHomework`, solo
   * in questo browser, ricorda quelli già presi), come nell'app.
   */
  importDoneHomework(ids) {
    if (!ids.length) return;
    let imported;
    try { imported = new Set(JSON.parse(localStorage.getItem(IMPORTED_DONE_KEY) || '[]')); } catch { imported = new Set(); }
    const fresh = ids.filter((id) => !imported.has(id));
    if (!fresh.length) return;
    for (const id of fresh) imported.add(id);
    try { localStorage.setItem(IMPORTED_DONE_KEY, JSON.stringify([...imported])); } catch { /* archiviazione piena */ }
    const missing = fresh.filter((id) => !this.completed.has(id));
    if (!missing.length) return;
    for (const id of missing) this.completed.add(id);
    this.save();
  }

  toggleCompleted(event) {
    if (this.completed.has(event.id)) this.completed.delete(event.id);
    else this.completed.add(event.id);
    this.save();
  }

  clearCompleted() {
    this.completed.clear();
    this.save();
  }
}
