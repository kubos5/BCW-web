// Le scorciatoie da tastiera con i layout che contano di più: italiano e americano, su Windows e Mac.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keyCaps, keyText, matchesKey, shortcutFor, Shortcuts } from '../js/keyboard.js';

/** Un tasto premuto, come lo descrive il browser. */
const press = (key, code, { ctrl = false, alt = false, shift = false, meta = false, altGraph = false } = {}) => ({
  key, code, ctrlKey: ctrl, altKey: alt, shiftKey: shift, metaKey: meta, getModifierState: (name) => name === 'AltGraph' && altGraph,
});
const pc = { route: 'dashboard', apple: false };
const mac = { route: 'dashboard', apple: true };

test('? apre le scorciatoie con ogni tastiera', () => {
  const layouts = {
    italiana: press('?', 'Minus', { shift: true }),
    americana: press('?', 'Slash', { shift: true }),
    tedesca: press('?', 'Minus', { shift: true }),
    francese: press('?', 'KeyM', { shift: true }),
    'con AltGr': press('?', 'KeyW', { ctrl: true, alt: true, altGraph: true }),
  };
  for (const [name, event] of Object.entries(layouts)) {
    assert.equal(shortcutFor(event, pc), 'help', name);
    assert.equal(shortcutFor(event, mac), 'help', `${name}, Mac`);
  }
  // Lo stesso tasto della tastiera americana su quella italiana scrive "_", quello italiano su quella americana "_".
  assert.equal(shortcutFor(press('_', 'Slash', { shift: true }), pc), null);
  assert.equal(shortcutFor(press('_', 'Minus', { shift: true }), pc), null);
  assert.equal(shortcutFor(press("'", 'Minus'), pc), null);
});

test('mentre si scrive ? è un carattere', () => {
  assert.equal(shortcutFor(press('?', 'Minus', { shift: true }), { ...pc, typing: true }), null);
  assert.equal(shortcutFor(press('/', 'Digit7', { shift: true }), { ...pc, typing: true }), null);
  assert.equal(shortcutFor(press('ArrowLeft', 'ArrowLeft'), { ...pc, typing: true }), null);
});

test('la ricerca: Ctrl + K, ⌘ + K sul Mac, anche mentre si scrive', () => {
  for (const typing of [false, true]) {
    assert.equal(shortcutFor(press('k', 'KeyK', { ctrl: true }), { ...pc, typing }), 'search');
    assert.equal(shortcutFor(press('K', 'KeyK', { ctrl: true }), { ...pc, typing }), 'search', 'con Blocco maiuscole');
    assert.equal(shortcutFor(press('k', 'KeyK', { meta: true }), { ...mac, typing }), 'search');
    // Sul Mac Ctrl + K in un campo cancella fino alla fine della riga.
    assert.equal(shortcutFor(press('k', 'KeyK', { ctrl: true }), { ...mac, typing }), null);
  }
  assert.equal(shortcutFor(press('/', 'Digit7', { shift: true }), pc), 'search', '/ della tastiera italiana');
  assert.equal(shortcutFor(press('/', 'Slash'), pc), 'search', '/ della tastiera americana');
});

test('con Option il Mac cambia la lettera: conta il tasto', () => {
  assert.equal(shortcutFor(press('†', 'KeyT', { alt: true }), mac), 'defaultDay');
  assert.equal(shortcutFor(press('Dead', 'KeyN', { alt: true }), { ...mac, route: 'timetable' }), 'newEvent');
  // Mentre si scrive Option + un tasto è un carattere ("~" è Option + 5 sulla tastiera italiana).
  assert.equal(shortcutFor(press('~', 'Digit5', { alt: true }), { ...mac, typing: true }), null);
  assert.equal(shortcutFor(press('5', 'Digit5', { alt: true }), { ...pc, typing: true }), 'section');
});

test('le lettere seguono ciò che c’è scritto sui tasti', () => {
  // AZERTY: la A sta dove quella americana ha la Q.
  assert.equal(shortcutFor(press('a', 'KeyQ', { alt: true }), pc), 'account');
  assert.equal(shortcutFor(press('q', 'KeyA', { alt: true }), pc), null);
});

test('le frecce cambiano giorno e settimana solo in Dashboard e Orario', () => {
  for (const route of ['dashboard', 'timetable']) {
    assert.equal(shortcutFor(press('ArrowLeft', 'ArrowLeft'), { ...pc, route }), 'previousDay');
    assert.equal(shortcutFor(press('ArrowRight', 'ArrowRight'), { ...pc, route }), 'nextDay');
    assert.equal(shortcutFor(press('ArrowRight', 'ArrowRight', { shift: true }), { ...pc, route }), 'nextWeek');
  }
  assert.equal(shortcutFor(press('ArrowLeft', 'ArrowLeft'), { ...pc, route: 'grades' }), null);
  // Alt + ← è la pagina precedente del browser, ⌘ + ← sul Mac.
  assert.equal(shortcutFor(press('ArrowLeft', 'ArrowLeft', { alt: true }), pc), null);
  assert.equal(shortcutFor(press('ArrowLeft', 'ArrowLeft', { meta: true }), mac), null);
});

test('sopra un foglio c’è solo ?', () => {
  assert.equal(shortcutFor(press('?', 'Minus', { shift: true }), { ...pc, overlay: true }), 'help');
  assert.equal(shortcutFor(press('ArrowLeft', 'ArrowLeft'), { ...pc, overlay: true }), null);
  assert.equal(shortcutFor(press('1', 'Digit1', { alt: true }), { ...pc, overlay: true }), null);
});

test('AltGr non fa partire le scorciatoie con Alt', () => {
  assert.equal(shortcutFor(press('€', 'KeyE', { ctrl: true, alt: true, altGraph: true }), { ...pc, route: 'timetable' }), null);
});

test('due scorciatoie della stessa pagina non hanno gli stessi tasti', () => {
  for (const route of ['dashboard', 'timetable', 'grades']) {
    const specs = Object.values(Shortcuts).filter((s) => !s.where || s.where.includes(route)).flatMap((s) => s.keys);
    assert.equal(new Set(specs).size, specs.length, route);
  }
});

test('i tasti come sono scritti', () => {
  assert.deepEqual(keyCaps('mod+k', false), ['Ctrl', 'K']);
  assert.deepEqual(keyCaps('shift+left', true), ['⇧', '←']);
  assert.equal(keyText('alt+t', false), 'Alt+T');
  assert.equal(keyText('mod+k', true), '⌘K');
  assert.ok(matchesKey(press('Enter', 'Enter'), 'enter', false));
});
