// La barra laterale personalizzata: ordine, sezioni nascoste e ciò che resta di una disposizione vecchia o rovinata.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  isValidSidebar, moveGroup, moveSection, placeSection, savedSidebar, setHidden, sidebarGroups, sidebarLayout, sidebarSections,
} from '../js/sidebar.js';

const DEFAULT = ['dashboard', 'timetable', 'grades', 'you', 'noticeboard', 'notes', 'reports', 'previous', 'absences',
  'didactics', 'lessons', 'agenda', 'studyPlan', 'subjects', 'schoolbooks', 'calendar'];

const prefs = (sidebar, more = {}) => ({ showsTimetableTab: true, smartStudy: true, get: () => sidebar, ...more });
const group = (layout, id) => layout.groups.find((g) => g.id === id).items;

test('senza una scelta la barra è quella di serie', () => {
  assert.deepEqual(sidebarSections(prefs(null)), DEFAULT);
  assert.deepEqual(sidebarGroups(prefs(null)).map((g) => g.title), [null, 'Comunicazioni', 'Valutazioni', 'Frequenza', 'Didattica']);
  assert.equal(savedSidebar(sidebarLayout(null)), null);
});

test('una funzione spenta nelle Impostazioni non compare', () => {
  assert.ok(!sidebarSections(prefs(null, { showsTimetableTab: false })).includes('timetable'));
  assert.ok(!sidebarSections(prefs(null, { smartStudy: false })).includes('studyPlan'));
});

test('nascondere e rimostrare una sezione', () => {
  const hidden = setHidden(sidebarLayout(null), 'absences', true);
  const groups = sidebarGroups(prefs(savedSidebar(hidden)));
  // Il gruppo Frequenza aveva solo quella: sparisce anche il titolo.
  assert.deepEqual(groups.map((g) => g.id), ['main', 'communications', 'evaluations', 'teaching']);
  assert.equal(savedSidebar(setHidden(hidden, 'absences', false)), null);
});

test('Dashboard e Tu non si nascondono', () => {
  const layout = sidebarLayout(null);
  assert.deepEqual(setHidden(setHidden(layout, 'you', true), 'dashboard', true).hidden, []);
  assert.deepEqual(sidebarLayout({ ...layout, hidden: ['you', 'dashboard', 'grades'] }).hidden, ['grades']);
});

test("una sezione passa da un gruppo all'altro ai bordi", () => {
  let layout = sidebarLayout(null);
  layout = moveSection(layout, 'noticeboard', -1);
  assert.deepEqual(group(layout, 'main'), ['dashboard', 'timetable', 'grades', 'you', 'noticeboard']);
  assert.deepEqual(group(layout, 'communications'), ['notes']);
  layout = moveSection(layout, 'noticeboard', -1);
  assert.deepEqual(group(layout, 'main'), ['dashboard', 'timetable', 'grades', 'noticeboard', 'you']);
  layout = moveSection(moveSection(layout, 'noticeboard', 1), 'noticeboard', 1);
  assert.equal(savedSidebar(layout), null);
});

test('agli estremi della barra non ci si sposta', () => {
  const layout = sidebarLayout(null);
  assert.equal(moveSection(layout, 'dashboard', -1), layout);
  assert.equal(moveSection(layout, 'calendar', 1), layout);
});

test('dalla barra ogni passo scavalca le sezioni nascoste', () => {
  const layout = setHidden(sidebarLayout(null), 'agenda', true);
  const shown = sidebarSections(prefs(layout));
  const moved = moveSection(layout, 'studyPlan', -1, (key) => shown.includes(key));
  assert.deepEqual(group(moved, 'teaching').slice(0, 4), ['didactics', 'studyPlan', 'lessons', 'agenda']);
  const down = moveSection(layout, 'lessons', 1, (key) => shown.includes(key));
  assert.deepEqual(group(down, 'teaching').slice(0, 4), ['didactics', 'agenda', 'studyPlan', 'lessons']);
});

test('trascinare: il posto si conta senza la sezione spostata', () => {
  const layout = placeSection(sidebarLayout(null), 'didactics', 'teaching', 2);
  assert.deepEqual(group(layout, 'teaching').slice(0, 3), ['lessons', 'agenda', 'didactics']);
});

test('i gruppi si spostano sotto quello in cima', () => {
  const layout = sidebarLayout(null);
  assert.equal(moveGroup(layout, 'communications', -1), layout);
  assert.equal(moveGroup(layout, 'teaching', 1), layout);
  assert.equal(moveGroup(layout, 'main', 1), layout);
  assert.deepEqual(moveGroup(layout, 'teaching', -1).groups.map((g) => g.id), ['main', 'communications', 'evaluations', 'teaching', 'attendance']);
});

test('una sezione nuova va al suo posto di serie, quelle sconosciute o ripetute si tolgono', () => {
  const saved = {
    groups: [
      { id: 'teaching', items: ['calendar', 'agenda', 'didactics', 'robotics'] },
      { id: 'main', items: ['you', 'dashboard', 'grades', 'calendar'] },
      { id: 'clubs', items: ['notes'] },
    ],
    hidden: ['robotics', 'didactics'],
  };
  const layout = sidebarLayout(saved);
  assert.deepEqual(layout.groups.map((g) => g.id), ['main', 'teaching', 'communications', 'evaluations', 'attendance']);
  assert.deepEqual(group(layout, 'main'), ['you', 'dashboard', 'timetable', 'grades']);
  assert.deepEqual(group(layout, 'communications'), ['noticeboard', 'notes']);
  assert.deepEqual(group(layout, 'teaching'), ['calendar', 'agenda', 'studyPlan', 'subjects', 'schoolbooks', 'didactics', 'lessons']);
  assert.deepEqual(layout.hidden, ['didactics']);
  assert.equal(new Set(layout.groups.flatMap((g) => g.items)).size, DEFAULT.length);
});

test("dall'account BCW si accettano solo valori leggibili", () => {
  assert.deepEqual(sidebarLayout({ groups: [], hidden: ['grades'] }).hidden, ['grades']);
  assert.ok(isValidSidebar(null));
  assert.ok(isValidSidebar(sidebarLayout(null)));
  for (const wrong of [undefined, 'dashboard', [], {}, { groups: [] }, { groups: [{ id: 1, items: [] }], hidden: [] },
    { groups: [{ id: 'main', items: [3] }], hidden: [] }, { groups: [], hidden: 'you' }]) assert.ok(!isValidSidebar(wrong));
  assert.deepEqual(sidebarLayout('rovinata'), sidebarLayout(null));
});
