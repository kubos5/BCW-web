// Tastiera (4.2): le scorciatoie, con un elenco solo per riconoscerle, per i suggerimenti dei
// pulsanti e per il foglio "Scorciatoie da tastiera" (`views/shortcuts.js`), e il fuoco nei livelli
// sopra la pagina (menu, dialoghi, fogli) e negli elenchi, così BCW si usa anche senza mouse.
//
// I tasti e i layout: le lettere si leggono da `event.key`, cioè da ciò che c'è scritto sul tasto
// (così vanno anche su AZERTY e Dvorak); dove Option del Mac o un alfabeto non latino la cambiano,
// dalla posizione del tasto (`event.code`). I numeri sempre dalla posizione, perché con Maiusc o
// Option diventano altro. "?" e "/" sono caratteri: conta quello scritto, mai il tasto. "?" è
// Maiusc + ' sulla tastiera italiana e Maiusc + / su quella americana.

/** Mac, iPad e iPhone: ⌘ al posto di Ctrl e i simboli dei tasti. */
export const isApple = /Mac|iPhone|iPad|iPod/.test(globalThis.navigator?.userAgentData?.platform || globalThis.navigator?.platform || '');

/** C'è (quasi certamente) una tastiera vera: un puntatore preciso, come mouse o trackpad. */
export const hasKeyboard = () => globalThis.matchMedia?.('(hover: hover) and (pointer: fine)').matches === true;

/**
 * Le scorciatoie. `keys`: le combinazioni ("mod" è Ctrl, ⌘ sui dispositivi Apple; "digit" un numero
 * da 1 a 9); la prima è quella mostrata. `where`: solo in queste pagine. `typing`: anche mentre si
 * scrive. `overlay`: anche sopra un foglio.
 */
export const Shortcuts = {
  search: { keys: ['mod+k', 'mod+f', '/'], title: 'Cerca nel registro', typing: true },
  help: { keys: ['?'], title: 'Scorciatoie da tastiera', overlay: true },
  refresh: { keys: ['alt+r'], title: 'Aggiorna i dati da Classeviva', typing: true },
  account: { keys: ['alt+a'], title: 'Account' },
  settings: { keys: ['alt+i'], title: 'Impostazioni' },
  rail: { keys: ['alt+b'], title: 'Espandi o riduci la barra delle sezioni' },
  section: { keys: ['alt+digit'], title: 'Vai a una sezione', typing: true },
  content: { keys: ['alt+0'], title: 'Vai al contenuto della pagina' },
  itemMenu: { keys: ['alt+m'], title: 'Menu della voce scelta' },
  previousDay: { keys: ['left'], title: 'Giorno precedente', where: ['dashboard', 'timetable'] },
  nextDay: { keys: ['right'], title: 'Giorno successivo', where: ['dashboard', 'timetable'] },
  previousWeek: { keys: ['shift+left'], title: 'Settimana precedente', where: ['dashboard', 'timetable'] },
  nextWeek: { keys: ['shift+right'], title: 'Settimana successiva', where: ['dashboard', 'timetable'] },
  // Alt+Maiusc+T è la scorciatoia della Dashboard fino alla 4.1.
  defaultDay: { keys: ['alt+t', 'alt+shift+t'], title: 'Torna a domani o al giorno predefinito', where: ['dashboard', 'timetable'] },
  pickDate: { keys: ['alt+g'], title: 'Scegli una data', where: ['dashboard', 'timetable'] },
  view: { keys: ['alt+v'], title: 'Cambia vista', where: ['dashboard', 'timetable'] },
  newEvent: { keys: ['alt+n'], title: 'Nuovo evento', where: ['timetable'] },
  editTimetable: { keys: ['alt+e'], title: "Modifica l'orario", where: ['timetable'] },
  endEditing: { keys: ['enter'], title: "Termina la modifica dell'orario", where: ['timetable'] },
};

const arrowKeys = { left: 'ArrowLeft', right: 'ArrowRight', enter: 'Enter' };

/** La lettera premuta: quella scritta sul tasto o, se Option o l'alfabeto la cambiano, quella della sua posizione. */
function letterOf(event) {
  const key = event.key?.toLowerCase() ?? '';
  if (/^[a-z]$/.test(key)) return key;
  return /^Key[A-Z]$/.test(event.code ?? '') ? event.code.slice(3).toLowerCase() : null;
}

/** Il numero premuto, dalla posizione del tasto (anche quello del tastierino, tranne con Alt, che su Windows scrive i caratteri). */
export const digitOf = (event) => /^Digit(\d)$/.exec(event.code ?? '')?.[1] ?? null;

/** Se l'evento è la combinazione `spec` ("mod+k", "alt+shift+t", "left", "?"). */
export function matchesKey(event, spec, apple = isApple) {
  // Un carattere: conta solo quello che scrive, con qualsiasi tasto (anche AltGr, che per Windows è Ctrl + Alt).
  if (spec === '?' || spec === '/') {
    const altGraph = event.getModifierState?.('AltGraph') === true;
    return event.key === spec && !event.metaKey && (altGraph || (!event.ctrlKey && !event.altKey));
  }
  const parts = spec.split('+');
  const key = parts.pop();
  const wants = (name) => parts.includes(name);
  const mod = apple ? event.metaKey : event.ctrlKey;
  const otherMod = apple ? event.ctrlKey : event.metaKey;
  if (mod !== wants('mod') || otherMod || event.altKey !== wants('alt') || event.shiftKey !== wants('shift')) return false;
  if (arrowKeys[key]) return event.key === arrowKeys[key];
  if (key === 'digit') return digitOf(event) != null && digitOf(event) !== '0';
  if (/^\d$/.test(key)) return digitOf(event) === key;
  return letterOf(event) === key;
}

/** La scorciatoia premuta nella pagina `route`, o `null`. */
export function shortcutFor(event, { route, typing = false, overlay = false, apple = isApple } = {}) {
  for (const [id, shortcut] of Object.entries(Shortcuts)) {
    if (shortcut.where && !shortcut.where.includes(route)) continue;
    if (overlay && !shortcut.overlay) continue;
    for (const spec of shortcut.keys) {
      if (typing) {
        // Mentre si scrive un carattere è un carattere; sul Mac anche Option + un tasto ("@", "[", "~").
        if (!shortcut.typing || spec.length === 1 || (apple && spec.startsWith('alt'))) continue;
      }
      if (matchesKey(event, spec, apple)) return id;
    }
  }
  return null;
}

const keyNames = {
  mod: ['Ctrl', '⌘'], alt: ['Alt', '⌥'], shift: ['Maiusc', '⇧'], left: ['←', '←'], right: ['→', '→'],
  enter: ['Invio', 'Invio'], esc: ['Esc', 'Esc'], tab: ['Tab', 'Tab'], space: ['Spazio', 'Spazio'],
};

/** I tasti di una combinazione, come sono scritti sulla tastiera. */
export function keyCaps(spec, apple = isApple) {
  if (spec.length === 1) return [spec];
  return spec.split('+').map((part) => keyNames[part]?.[apple ? 1 : 0] ?? part.toUpperCase());
}

/** "Ctrl+K" o "⌘K", per i suggerimenti dei pulsanti. */
export const keyText = (spec, apple = isApple) => keyCaps(spec, apple).join(apple ? '' : '+');

/** Un suggerimento con la sua scorciatoia: "Aggiorna (Alt+R)". */
export const withShortcut = (title, id) => `${title} (${keyText(Shortcuts[id].keys[0])})`;

// MARK: - Fuoco

const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled), iframe, [tabindex]:not([tabindex="-1"])';

/** Gli elementi di `container` raggiungibili con Tab, nell'ordine della pagina. */
export function focusables(container) {
  return [...container.querySelectorAll(FOCUSABLE)].filter((el) => !el.closest('[inert]') && el.getClientRects().length
    && getComputedStyle(el).visibility !== 'hidden');
}

/** Un campo in cui si scrive: lì le lettere, le frecce e Invio servono a lui. */
export const isTextField = (el) => Boolean(el?.matches?.('textarea, select, [contenteditable="true"], input:not([type="checkbox"], [type="radio"], [type="button"], [type="submit"], [type="range"])'));

const focusQuietly = (el) => { el?.focus({ preventScroll: true }); el?.scrollIntoView?.({ block: 'nearest' }); };

/** Sposta il fuoco tra gli elementi `items`; `wraps`: dall'ultimo si torna al primo. Falso se non c'è dove andare. */
export function moveFocus(items, delta, { wraps = false } = {}) {
  if (!items.length) return false;
  const index = items.indexOf(document.activeElement);
  let next = index < 0 ? (delta > 0 ? 0 : items.length - 1) : index + delta;
  if (wraps) next = (next + items.length) % items.length;
  if (!items[next]) return false;
  focusQuietly(items[next]);
  return true;
}

/** Sposta il fuoco in una griglia (i mesi del selettore della data) nel verso della freccia. */
export function moveInGrid(items, key) {
  const from = items.indexOf(document.activeElement);
  if (from < 0) return moveFocus(items, 1);
  const columns = items.filter((el) => el.offsetTop === items[0].offsetTop).length;
  const target = items[from + { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns }[key]];
  if (target) focusQuietly(target);
  return true;
}

/** Un selettore per ritrovare un elemento ridisegnato (il foglio sotto quello che si chiude): il suo tag e i suoi `data-…`. */
function signatureOf(el) {
  const attributes = [...el.attributes].filter(({ name }) => name.startsWith('data-') && name !== 'data-key');
  if (!attributes.length) return el.id ? `#${CSS.escape(el.id)}` : null;
  return el.tagName.toLowerCase() + attributes.map(({ name, value }) => `[${name}="${CSS.escape(value)}"]`).join('');
}

/** Dove va il fuoco quando si apre un livello, per tipo. I fogli lo prendono loro: Tab porta al primo comando. */
const entryPoints = {
  menu: (el) => el.querySelector('.menu-item.checked:not(:disabled)') ?? el.querySelector('.menu-item:not(:disabled)'),
  datePicker: (el) => el.querySelector('.dp-day.selected'),
  // Se la scelta cancella qualcosa si parte da Annulla, altrimenti dalla conferma.
  dialog: (el) => (el.querySelector('.danger-text') && el.querySelector('.cancel, [data-action="dialog-cancel"]')) || el.querySelector('.strong') || el.querySelector('.dialog-actions .btn'),
  fab: (el) => el.querySelector('.fab-item:not(:disabled)'),
};

/**
 * Il fuoco nei livelli sopra la pagina: quando se ne apre uno ci entra, quando si chiude torna a ciò
 * che lo aveva aperto. Chiamato a ogni disegno: `before` prima del morph, `after` dopo, con i livelli
 * aperti dal più basso al più alto (`{ key, type, selector }`).
 */
export class FocusKeeper {
  constructor(root) {
    this.root = root;
    this.layers = [];
    this.focused = null;
    /** L'ultimo elemento usato: Safari non dà il fuoco ai pulsanti che si cliccano. */
    this.trigger = null;
  }

  before() { this.focused = document.activeElement === document.body ? null : document.activeElement; }

  after(open) {
    const kept = this.layers.filter((layer) => open.some(({ key }) => key === layer.key));
    const closed = this.layers.filter((layer) => !kept.includes(layer));
    const added = open.filter(({ key }) => !kept.some((layer) => layer.key === key));
    // Un livello che prende il posto di un altro (un dialogo aperto da un menu) torna dove tornava quello.
    const origin = closed[0]?.origin ?? this.originOf(this.focused ?? this.trigger);
    this.layers = open.map((layer) => kept.find(({ key }) => key === layer.key) ?? { ...layer, origin });
    if (added.length) this.enter(open[open.length - 1]);
    else if (closed.length) this.leave(closed[0].origin, open[open.length - 1]);
  }

  originOf(el) { return el ? { el, selector: signatureOf(el) } : null; }

  enter({ type, selector }) {
    const el = this.root.querySelector(selector);
    if (!el || el.contains(document.activeElement)) return;
    // Il menu aperto accanto a un campo (le materie proposte mentre si scrive) non gli toglie il cursore.
    if (type === 'menu' && isTextField(document.activeElement)) return;
    (entryPoints[type]?.(el) ?? el).focus({ preventScroll: true });
  }

  leave(origin, below) {
    // Chi ha chiuso il livello può aver già dato il fuoco a qualcos'altro.
    if (document.activeElement && document.activeElement !== document.body) return;
    const el = origin?.el.isConnected ? origin.el : (origin?.selector && this.root.querySelector(origin.selector));
    // Sui telefoni ridare il cursore a un campo riaprirebbe la tastiera.
    if (el && !(isTextField(el) && matchMedia('(pointer: coarse)').matches)) el.focus({ preventScroll: true });
    else if (below) this.root.querySelector(below.selector)?.focus({ preventScroll: true });
  }
}

/** Tab resta dentro il livello aperto. */
export function trapTab(event, container) {
  const items = focusables(container);
  if (!items.length) {
    event.preventDefault();
    return;
  }
  const active = document.activeElement;
  const edge = event.shiftKey ? items[0] : items[items.length - 1];
  if (container.contains(active) && active !== edge && !(event.shiftKey && active === container)) return;
  event.preventDefault();
  focusQuietly(event.shiftKey ? items[items.length - 1] : items[0]);
}

/** Tasti di un menu: frecce, Inizio e Fine, la lettera con cui comincia una voce, → e ← per i sottomenu. Vero se il tasto era per lui. */
export function menuKey(event, menu) {
  if (event.ctrlKey || event.metaKey || event.altKey) return false;
  const items = [...menu.querySelectorAll('.menu-item:not(:disabled)')];
  const active = document.activeElement;
  const inside = menu.contains(active);
  // Dal campo accanto a cui è aperto entra solo ↓: il resto serve a scrivere.
  if (!inside && isTextField(active) && event.key !== 'ArrowDown') return false;
  if (event.key === 'ArrowDown') moveFocus(items, 1, { wraps: true });
  else if (event.key === 'ArrowUp') moveFocus(items, -1, { wraps: true });
  else if (event.key === 'Home') focusQuietly(items[0]);
  else if (event.key === 'End') focusQuietly(items[items.length - 1]);
  else if (event.key === 'ArrowRight' && inside && active.dataset.submenu === 'open') active.click();
  else if (event.key === 'ArrowLeft' && menu.querySelector('[data-submenu="back"]')) menu.querySelector('[data-submenu="back"]').click();
  else if (event.key.length === 1 && event.key !== ' ') {
    const letter = event.key.toLocaleLowerCase('it');
    const from = items.indexOf(active) + 1;
    const next = [...items.slice(from), ...items.slice(0, from)].find((el) => el.querySelector('.grow')?.textContent.trim().toLocaleLowerCase('it').startsWith(letter));
    if (!next) return false;
    focusQuietly(next);
  } else return false;
  event.preventDefault();
  return true;
}

/** Gli elenchi in cui ↑ e ↓ passano da una voce all'altra: la barra delle sezioni, i risultati della ricerca e le liste della pagina. */
export function listItemsAround(el) {
  const list = el?.closest?.('.rail, .nav-bar, .fab-stack, .search-results, .search-suggestions');
  if (list) return focusables(list);
  const area = el?.closest?.('.list-group, .cards') && el.closest('[data-scroll]');
  return area ? focusables(area).filter((item) => item.closest('.list-group, .cards')) : [];
}

/** ↑ ↓, Pagina su e giù, Inizio, Fine e Spazio scorrono la pagina anche quando niente ha il fuoco. Vero se il tasto era per lei. */
export function scrollWithKey(event, scroller) {
  if (!scroller || event.ctrlKey || event.metaKey || event.altKey) return false;
  const page = scroller.clientHeight * 0.9;
  const distance = {
    ArrowDown: 56, ArrowUp: -56, PageDown: page, PageUp: -page, ' ': event.shiftKey ? -page : page,
    Home: -scroller.scrollHeight, End: scroller.scrollHeight,
  }[event.key];
  if (!distance || (event.shiftKey && event.key !== ' ')) return false;
  event.preventDefault();
  scroller.scrollBy({ top: distance, behavior: event.repeat ? 'auto' : 'smooth' });
  return true;
}
