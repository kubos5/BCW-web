// Impostazioni dell'app, salvate nel browser (`localStorage`).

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
  hideCompletedHomework: false,
  showUpcomingDays: true,
  collapsedSections: [],
  completedHomework: [],
  timetableMode: 'list',
  timetableShowsTests: true,
  timetableShowsNowCard: true,
  showsTimetableTab: true,
  // 4.1: l'immagine profilo in Tu con BCW+ (Emblema, Contorno, Semplice), sincronizzata come
  // nell'app. Sul web si vede solo con BCW+ simulata dal menu di debug.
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
  // BCW+ (4.0.1): banner in cima alle Impostazioni e avviso in cima all'Orario. Solo in questo
  // browser, come `showsPlusBanner` nell'app.
  showsPlusBanner: true,
  showsTimetablePlusNotice: true,
};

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
