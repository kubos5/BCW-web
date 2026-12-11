// Impostazioni dell'app, salvate nel browser (`localStorage`).

const KEY = 'bcw.preferences';
const IMPORTED_DONE_KEY = 'bcw.classevivaDoneHomework';

const defaults = {
  averageMode: 'allGrades',
  weightedAverage: false,
  targetAverage: 7,
  useLock: false,
  homeworkReminders: false,
  reminderHour: 18,
  dashboardMode: 'list',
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

export class Preferences {
  constructor(onChange) {
    this.onChange = onChange;
    let stored = {};
    try { stored = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { /* valori predefiniti */ }
    // 3.3, come nell'app: le verifiche nella Lista dell'orario sono accese di serie (prima spente,
    // e salvate così con tutti gli altri valori) e la barra di avanzamento della giornata non c'è
    // più. Un browser che arriva dalla 3.2.1 (senza `timetableShowsNowCard`) passa al nuovo valore.
    if (stored && typeof stored === 'object' && !('timetableShowsNowCard' in stored)) {
      if (stored.timetableShowsTests === false) delete stored.timetableShowsTests;
    }
    if (stored && typeof stored === 'object') delete stored.showsDayProgress;
    this.values = { ...defaults, ...stored };
    this.completed = new Set(this.values.completedHomework);
    this.collapsed = new Set(this.values.collapsedSections);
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
  get dashboardMode() { return this.values.dashboardMode; }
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
