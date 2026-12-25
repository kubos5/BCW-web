// Le prove del menu di debug (Impostazioni › Debug, 4.1, come `DebugOverrides` dell'app e di BCW per
// Android). Cambiano come BCW si mostra, non i dati: niente arriva a Classeviva o al server BCW.
// Restano in questo browser solo la voce del menu e BCW+ simulata; ora simulata, rete e risparmio
// energetico valgono finché la pagina resta aperta, così una rete "spenta" o un'ora finta non restano per sbaglio.

const MENU_KEY = 'bcw.debug.menuVisible';
const PLUS_KEY = 'bcw.debug.plus';
const DEMO_PARENT_KEY = 'bcw.debug.demoParent';

/**
 * BCW+ (come nell'app: Build GitHub, App Store senza e con BCW+). "Questa copia" è lo stato vero; le altre due
 * fanno come il sito ufficiale (`edition.js`): senza BCW+, con orario e funzioni intelligenti bloccati e un
 * pagamento finto, o con BCW+ acquistata. Sul sito ufficiale con BCW+ in vendita non valgono
 * (`PlusAccount.simulates`): il menu di debug è di tutti.
 */
export const DebugPlus = {
  automatic: 'Questa copia',
  sale: 'Sito ufficiale, senza BCW+',
  supporter: 'Sito ufficiale, con BCW+',
};

/** Rete simulata per le richieste a Classeviva (anche nella demo). */
export const DebugNetwork = {
  normal: 'Normale',
  slow: 'Lenta (3 s)',
  offline: 'Senza rete',
};

function load(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}

function save(key, value) {
  try {
    if (value == null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch { /* spazio pieno o archiviazione bloccata: vale finché la pagina resta aperta */ }
}

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

export const DebugOverrides = {
  /**
   * La voce Debug nelle Impostazioni, di serie nascosta: si mostra da Impostazioni › Generale › BCW+
   * o con 7 tocchi su "Versione" in Impostazioni › Generale › Informazioni.
   */
  menuVisible: load(MENU_KEY) === '1',
  plus: Object.hasOwn(DebugPlus, load(PLUS_KEY) ?? '') ? load(PLUS_KEY) : 'automatic',
  /** L'orario fa come se fosse questo minuto del giorno (evento in corso, card "Adesso", linea dell'ora). */
  nowMinute: null,
  network: 'normal',
  /** Il computer fa come se fosse in risparmio energetico: i modelli locali vanno in pausa (4.2). */
  powerSaving: false,
  /** La demo è un account genitore, per provare le giustificazioni online (4.1, come `-BCWDemoParent` dell'app). */
  demoParent: load(DEMO_PARENT_KEY) === '1',

  setMenuVisible(on) {
    this.menuVisible = Boolean(on);
    save(MENU_KEY, this.menuVisible ? '1' : null);
  },

  setPlus(value) {
    if (!Object.hasOwn(DebugPlus, value)) return;
    this.plus = value;
    save(PLUS_KEY, value === 'automatic' ? null : value);
  },

  setNetwork(value) {
    if (Object.hasOwn(DebugNetwork, value)) this.network = value;
  },

  setDemoParent(on) {
    this.demoParent = Boolean(on);
    save(DEMO_PARENT_KEY, this.demoParent ? '1' : null);
  },

  /** BCW+ è simulata, dove si può (`PlusAccount.simulates`). */
  get simulatesPlus() { return this.plus !== 'automatic'; },

  /** Simula chi ha BCW+. */
  get isSupporter() { return this.plus === 'supporter'; },

  /** Qualche prova è attiva (per l'avviso in cima al menu). */
  get isActive() {
    return this.plus !== 'automatic' || this.nowMinute != null || this.network !== 'normal' || this.powerSaving || this.demoParent;
  },

  /** Toglie tutte le prove (il menu resta). */
  reset() {
    this.setPlus('automatic');
    this.nowMinute = null;
    this.network = 'normal';
    this.powerSaving = false;
    this.setDemoParent(false);
  },

  /**
   * Prima di ogni richiesta a Classeviva (proxy e demo): attesa o errore di rete. `offline` riceve
   * l'errore da lanciare, così questo modulo non dipende dal client.
   */
  async simulateNetwork(offline) {
    if (this.network === 'slow') await sleep(3000);
    else if (this.network === 'offline') throw offline();
  },
};
