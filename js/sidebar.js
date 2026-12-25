// La barra laterale degli schermi larghi come l'ha disposta l'utente (4.2): gruppi e sezioni in ordine e
// quelle nascoste. Sta nelle preferenze (`sidebarLayout`, sincronizzata con l'account BCW) come
// `{ groups: [{ id, items: [sezione…] }…], hidden: [sezione…] }`; `null` è la disposizione di serie.
// Qui c'è solo la logica: la barra la disegna `app.js`, la si cambia da `views/sidebar-settings.js`.
// Una sezione nascosta si apre da Tu, dove ci sono tutte.

import { sectionGroups } from './views/sections-meta.js';

/** Il gruppo senza titolo in cima alla barra: resta il primo. */
const TOP = sectionGroups[0].id;

/** La casa di BCW e la scheda da cui si raggiunge tutto il resto: si spostano ma non si nascondono. */
const PINNED = ['dashboard', 'you'];
export const canHide = (key) => !PINNED.includes(key);

const isRecord = (v) => v != null && typeof v === 'object' && !Array.isArray(v);
const areKeys = (v) => Array.isArray(v) && v.length <= 100 && v.every((x) => typeof x === 'string' && x.length <= 40);

/** Un valore che questa versione sa leggere (dall'account BCW). */
export const isValidSidebar = (v) => v === null || (isRecord(v) && areKeys(v.hidden)
  && Array.isArray(v.groups) && v.groups.length <= 100 && v.groups.every((g) => isRecord(g) && typeof g.id === 'string' && areKeys(g.items)));

const defaultLayout = () => ({ groups: sectionGroups.map(({ id, sections: items }) => ({ id, items: [...items] })), hidden: [] });

/** Mette in `list` ciò che manca rispetto a `defaults`, dopo l'elemento che lo precede di serie. */
function addMissing(list, defaults, isMissing, keyOf = (x) => x) {
  defaults.forEach((entry, index) => {
    if (!isMissing(keyOf(entry))) return;
    const before = defaults.slice(0, index).map(keyOf).reverse();
    const at = before.map((key) => list.findIndex((x) => keyOf(x) === key)).find((i) => i >= 0);
    list.splice((at ?? -1) + 1, 0, entry);
  });
}

/**
 * La disposizione completa: quella salvata senza sezioni o gruppi sconosciuti o ripetuti, con quelli che non
 * c'erano ancora quando è stata salvata al loro posto di serie.
 */
export function sidebarLayout(saved) {
  if (!isValidSidebar(saved) || saved === null) return defaultLayout();
  const defaults = defaultLayout();
  const placed = new Set();
  const known = new Set(defaults.groups.flatMap((g) => g.items));
  const take = (key) => {
    if (!known.has(key) || placed.has(key)) return false;
    placed.add(key);
    return true;
  };
  const groups = [];
  for (const { id, items } of saved.groups) {
    if (defaults.groups.some((g) => g.id === id) && !groups.some((g) => g.id === id)) groups.push({ id, items: items.filter(take) });
  }
  addMissing(groups, defaults.groups.map((g) => ({ id: g.id, items: [] })), (id) => !groups.some((g) => g.id === id), (g) => g.id);
  for (const group of defaults.groups) addMissing(groups.find((g) => g.id === group.id).items, group.items, (key) => !placed.has(key));
  groups.sort((a, b) => (b.id === TOP) - (a.id === TOP));
  return { groups, hidden: [...new Set(saved.hidden)].filter((key) => known.has(key) && canHide(key)) };
}

/** Il valore da salvare: `null` se è la disposizione di serie. */
export function savedSidebar(layout) {
  const same = JSON.stringify(layout) === JSON.stringify(defaultLayout());
  return same ? null : layout;
}

export const groupTitle = (id) => sectionGroups.find((group) => group.id === id)?.title;

/**
 * Perché una sezione non c'è anche se non è nascosta: la sua funzione è spenta nelle Impostazioni. Torna il
 * nome della pagina dove riaccenderla, o `null`.
 */
export function turnedOffIn(prefs, key) {
  if (key === 'timetable' && !prefs.showsTimetableTab) return 'Orario';
  // Anche senza BCW+, dove serve: in quella pagina c'è come averla.
  if (key === 'studyPlan' && !prefs.smartStudy) return 'Funzioni intelligenti';
  return null;
}

/** I gruppi della barra come si vedono: solo le sezioni presenti, senza i gruppi rimasti vuoti. */
export function sidebarGroups(prefs) {
  const { groups, hidden } = sidebarLayout(prefs.get('sidebarLayout'));
  return groups.map(({ id, items }) => ({ id, title: groupTitle(id), items: items.filter((key) => !hidden.includes(key) && !turnedOffIn(prefs, key)) }))
    .filter((group) => group.items.length);
}

/** Le sezioni della barra, nell'ordine in cui compaiono. */
export const sidebarSections = (prefs) => sidebarGroups(prefs).flatMap((group) => group.items);

// MARK: - Modifiche (ognuna torna una disposizione nuova)

export function setHidden(layout, key, hides) {
  const hidden = layout.hidden.filter((x) => x !== key);
  return { ...layout, hidden: hides && canHide(key) ? [...hidden, key] : hidden };
}

/** Porta una sezione in un gruppo, prima di quella che ora è in posizione `index` (contata senza di lei). */
export function placeSection(layout, key, groupID, index) {
  const groups = layout.groups.map(({ id, items }) => ({ id, items: items.filter((x) => x !== key) }));
  groups.find((group) => group.id === groupID)?.items.splice(index, 0, key);
  return { ...layout, groups };
}

/**
 * Sposta una sezione di un posto (−1 su, 1 giù); dai bordi passa al gruppo accanto. `isShown` dice quali
 * sezioni contano come un posto: dalla barra, dove quelle nascoste non si vedono, ogni passo ne scavalca una
 * visibile. Senza un posto dove andare torna la stessa disposizione.
 */
export function moveSection(layout, key, delta, isShown = () => true) {
  const at = layout.groups.findIndex((group) => group.items.includes(key));
  if (at < 0) return layout;
  const { id, items } = layout.groups[at];
  const others = items.filter((x) => x !== key);
  const from = items.indexOf(key);
  const neighbour = delta < 0 ? others.slice(0, from).findLastIndex(isShown) : others.findIndex((x, i) => i >= from && isShown(x));
  if (neighbour >= 0) return placeSection(layout, key, id, delta < 0 ? neighbour : neighbour + 1);
  const next = layout.groups[at + delta];
  return next ? placeSection(layout, key, next.id, delta < 0 ? next.items.length : 0) : layout;
}

/** Sposta un gruppo intero; quello in cima, senza titolo, resta il primo. */
export function moveGroup(layout, id, delta) {
  const from = layout.groups.findIndex((group) => group.id === id);
  const to = from + delta;
  if (from < 1 || to < 1 || to >= layout.groups.length) return layout;
  const groups = [...layout.groups];
  groups.splice(to, 0, ...groups.splice(from, 1));
  return { ...layout, groups };
}
