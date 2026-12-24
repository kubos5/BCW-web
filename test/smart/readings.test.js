import assert from 'node:assert/strict';
import test from 'node:test';
import { mergeReadings, noticeReading, eventReading, readEventKind, readNoticeActions, readSimilar, similarReading, withReadings } from '../../js/smart/engine/readings.js';
import { fingerprint } from '../../js/smart/engine/fingerprint.js';

const day = new Date(2026, 11, 28);
const today = new Date(2026, 11, 24);
const event = (id, notes, on = day) => ({ id, notes, day: on });

test('una risposta si scrive e si rilegge nel formato di Android', () => {
  const e = event(7, ' Sentirò chi manca sul capitolo 4 ');
  const all = withReadings({}, [eventReading(e, 'test'), similarReading(e, new Set([12, 15])), noticeReading(5, [{ quote: 'a', day }, { quote: 'b', day: today }], new Map([[0, 'pay']]))], new Set(), today);
  assert.deepEqual(all.events, { 7: '5f58241089547bd2|2026-12-28|V' });
  assert.equal(all.similar[7], '5f58241089547bd2|2026-12-28|12 15');
  assert.equal(all.notices[5], `${fingerprint('a\nb')}|2026-12-28|P-`);
  assert.equal(readEventKind(all, e), 'test');
  assert.deepEqual([...readSimilar(all, e)], [12, 15]);
  assert.deepEqual([...readNoticeActions(all, 5, [{ quote: 'a' }, { quote: 'b' }])], [[0, 'pay']]);
});

test('un testo cambiato, un formato sbagliato o troppe lettere non valgono', () => {
  const all = withReadings({}, [eventReading(event(7, 'Dante'), 'homework')], new Set(), today);
  assert.equal(readEventKind(all, event(7, 'Dante, canto I')), null);
  const mark = fingerprint('x');
  for (const bad of [`${mark}|2026-12-28`, `${mark}|2026-12-28|Z`, 5, null, `${mark}|ieri|V`]) assert.equal(readEventKind({ events: { 1: bad } }, event(1, 'x')), null);
  assert.equal(readNoticeActions({ notices: { 1: `${mark}|2026-12-28|PC` } }, 1, [{ quote: 'x' }]), null);
  assert.deepEqual([...readSimilar({ similar: { 1: `${mark}|2026-12-28|` } }, event(1, 'x'))], []);
  assert.equal(readSimilar({ similar: { 1: `${mark}|2026-12-28|tutti` } }, event(1, 'x')), null);
});

test('una risposta diversa già condivisa resta, una su un testo vecchio si sostituisce', () => {
  const first = withReadings({}, [eventReading(event(7, 'Dante'), 'homework')], new Set(), today);
  assert.equal(withReadings(first, [eventReading(event(7, 'Dante'), 'test')], new Set(), today), first);
  assert.equal(readEventKind(withReadings(first, [eventReading(event(7, 'Dante!'), 'test')], new Set(), today), event(7, 'Dante!')), 'test');
  assert.equal(readEventKind(withReadings(first, [eventReading(event(7, 'Dante'), 'test')], new Set([7]), today), event(7, 'Dante')), 'test');
});

test('si buttano le risposte vecchie, non ciò che non si riconosce', () => {
  const old = { events: { 1: 'aa|2026-10-01|V', 2: 'aa|2026-12-20|V', 3: 'boh' }, altro: { 9: 'x' } };
  const next = withReadings(old, [eventReading(event(7, 'Dante'), 'homework')], new Set(), today);
  assert.deepEqual(Object.keys(next.events).sort(), ['2', '3', '7']);
  assert.deepEqual(next.altro, { 9: 'x' });
  const many = withReadings({}, Array.from({ length: 350 }, (_, i) => eventReading(event(i + 1, `n${i}`, new Date(2026, 11, 1 + (i % 60))), 'event')), new Set(), today);
  assert.equal(Object.keys(many.events).length, 300);
});

test("l'unione vale risposta per risposta", () => {
  const before = { events: { 1: 'a', 2: 'b', 3: 'c', 4: 'd' } };
  const local = { events: { 1: 'a', 2: 'B', 4: 'd', 5: 'nuova' } };
  const remote = { events: { 1: 'A', 2: 'b', 3: 'c', 6: 'altra' }, futuro: 3 };
  assert.deepEqual(mergeReadings(before, local, remote), { events: { 1: 'A', 2: 'B', 5: 'nuova', 6: 'altra' }, futuro: 3 });
  assert.deepEqual(mergeReadings(undefined, { events: { 1: 'x' } }, undefined), { events: { 1: 'x' } });
  assert.deepEqual(mergeReadings({ events: { 1: 'a' } }, {}, { events: { 1: 'b' } }), { events: { 1: 'b' } });
});
