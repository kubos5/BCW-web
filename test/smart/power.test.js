import assert from 'node:assert/strict';
import test from 'node:test';
import { agendaEvent, plus } from './helpers.js';
import { EnginePaused, SmartAssistant } from '../../js/smart/engine/assistant.js';
import { isHalfSpeed, PowerSaving } from '../../js/smart/engine/power.js';
import { startOfDay } from '../../js/util.js';

// Con il risparmio energetico i modelli sul computer non lavorano; le regole e il servizio online sì.

const every = (ms, n = 40) => Array.from({ length: n }, () => ms);
const settle = () => new Promise((resolve) => { setTimeout(resolve, 5); });

/** Una batteria finta: `set` cambia la carica come farebbe il computer. */
function fakeBattery(charging, level) {
  const events = new Map();
  return {
    charging, level, addEventListener: (event, listener) => events.set(event, listener),
    set(next) { Object.assign(this, next); events.get('levelchange')?.(); },
  };
}

test('la velocità dello schermo', () => {
  assert.ok(isHalfSpeed(every(33.3)), 'Con il risparmio');
  assert.ok(!isHalfSpeed(every(16.7)) && !isHalfSpeed(every(8.3)), 'Schermi da 60 e 120 Hz');
  assert.ok(!isHalfSpeed([...every(33.3, 30), ...every(16.7, 10)]), 'Una pagina che ha da fare');
  assert.ok(!isHalfSpeed(every(80)), 'Un computer che non ce la fa');
  assert.ok(!isHalfSpeed([]));
});

test('la batteria', async () => {
  const saving = async (battery, ms) => {
    const power = new PowerSaving(() => {}, { battery: () => battery, measure: async () => every(ms) });
    await power.check();
    return power.isOn;
  };
  assert.equal(await saving(null, 33.3), true, 'Safari non dice nulla della batteria');
  assert.equal(await saving(null, 16.7), false);
  assert.equal(await saving(fakeBattery(false, 0.8), 33.3), true);
  assert.equal(await saving(fakeBattery(true, 0.8), 33.3), false, 'Attaccato alla corrente è lo schermo che è lento');
  assert.equal(await saving(fakeBattery(false, 0.15), 16.7), true, 'Batteria quasi scarica');
  assert.equal(await saving(fakeBattery(true, 0.15), 16.7), false);
});

test("l'utente può non tenerne conto, finché il risparmio non finisce", async () => {
  let ms = 33.3;
  const power = new PowerSaving(() => {}, { battery: () => null, measure: async () => every(ms) });
  await power.check();
  power.ignore();
  assert.equal(power.isOn, false);
  await power.check(true);
  assert.equal(power.isOn, false, 'La scelta resta');
  ms = 16.7;
  await power.check(true);
  ms = 33.3;
  await power.check(true);
  assert.equal(power.isOn, true, 'Un altro risparmio vale di nuovo');
});

/** Un modello finto che riconosce una verifica in ogni avviso. */
const engine = (isRemote) => ({
  id: isRemote ? 'remote' : 'local', isRemote, asked: 0,
  async generate() { this.asked += 1; return '1 V'; },
});

function assistant(battery) {
  const today = startOfDay(new Date());
  const files = new Map();
  const model = {
    preferences: { isPlusUnlocked: () => true, smartEvents: true, smartSummary: false, smartSearch: true, eventCorrections: new Map(), syncs: () => false, get: () => null },
    registerAgenda: [agendaEvent({ id: 5, on: plus(today, 2), text: 'Orale sui Promessi sposi, ultimi quattro', author: 'Verdi Marco', hour: 9 })],
    agenda: [], grades: [], subjects: [{ id: 1, name: 'Italiano', registerName: 'Italiano', teachers: ['Verdi Marco'] }], lessonsByDay: new Map(),
    client: { cache: { load: async (path) => files.get(path) ?? null, store: async (text, path) => { files.set(path, text); } } },
    remindersChanged() {},
  };
  const smart = new SmartAssistant(model);
  smart.power = new PowerSaving(() => smart.powerChanged(), { battery: () => battery, measure: async () => null });
  return smart;
}

test('le regole e il servizio online vanno avanti, il modello sul computer no', async () => {
  const battery = fakeBattery(false, 0.1);
  const smart = assistant(battery);
  await smart.power.ready;
  assert.ok(smart.power.isOn && !smart.isPaused, 'Le sole regole non vanno in pausa');

  const local = engine(false);
  smart.testGenerator = local;
  await smart.refresh();
  assert.ok(smart.isPaused && smart.hasAnswers && !smart.canWrite && smart.generator() == null);
  assert.equal(smart.meaningSearch, 'off');
  assert.equal((await smart.timetable([])).size, 0);
  await assert.rejects(smart.ask(local, 'events', 'Prova'), EnginePaused);
  assert.equal(local.asked, 0);
  assert.equal(smart.errorOf(local.id), null, 'Una pausa non è un errore');

  const remote = engine(true);
  smart.testGenerator = remote;
  await smart.refresh();
  assert.ok(!smart.isPaused);
  assert.equal(remote.asked, 1);

  // Finito il risparmio il modello legge ciò che era rimasto indietro, senza che nessuno glielo chieda.
  smart.testGenerator = local;
  await smart.refresh();
  assert.equal(smart.guesses.size, 0);
  battery.set({ charging: true });
  await settle();
  assert.equal(local.asked, 1);
  assert.equal(smart.guesses.get(5), 'test');

  // Ricomincia: ciò che ha già letto resta.
  battery.set({ charging: false });
  await settle();
  assert.ok(smart.isPaused);
  assert.equal(smart.guesses.get(5), 'test');
  assert.equal(local.asked, 1);
});

test('a metà di una risposta si ferma subito', async () => {
  const battery = fakeBattery(false, 0.9);
  const smart = assistant(battery);
  const slow = { id: 'slow', isRemote: false, generate: (prompt, maxTokens, signal) => new Promise((resolve, reject) => { signal.addEventListener('abort', () => reject(signal.reason)); }) };
  smart.testGenerator = slow;
  const question = smart.ask(slow, 'events', 'Prova');
  const stopped = assert.rejects(question, EnginePaused);
  await settle();
  battery.set({ level: 0.2 });
  await stopped;
});
