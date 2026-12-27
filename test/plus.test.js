// BCW+ dell'account BCW: la conferma firmata, l'acquisto e il recupero, con un server finto, e dove serve
// (sito ufficiale) o è tutto sbloccato (copie proprie).

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { afterEach, beforeEach, mock, test } from 'node:test';

const storage = new Map();
globalThis.localStorage = {
  getItem: (key) => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: (key) => storage.delete(key),
};
const { BCWServer, OFFICIAL_BCW_SERVER } = await import('../js/cloud.js');
const { DebugOverrides } = await import('../js/debug.js');
const { PlusAccount, readConfirmation } = await import('../js/plus-state.js');
const { PLUS_PUBLIC_KEYS } = await import('../js/plus-keys.js');
const { isOfficialHost, isOfficialSite } = await import('../js/edition.js');
const { Preferences } = await import('../js/prefs.js');
const { SmartAssistant } = await import('../js/smart/engine/assistant.js');

const DAY = 24 * 60 * 60 * 1000;
const base64 = (bytes) => Buffer.from(bytes).toString('base64');
const base64url = (data) => Buffer.from(data).toString('base64url');

async function newKey(kid) {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  return { kid, privateKey: pair.privateKey, spki: base64(await crypto.subtle.exportKey('spki', pair.publicKey)) };
}
const inUse = await newKey('in-uso');
const spare = await newKey('riserva');
const stranger = await newKey('in-uso');
const keys = [inUse, spare].map(({ kid, spki }) => ({ kid, spki }));

/** Una conferma come quella di BCW-api. */
async function confirmation({ key = inUse, header = {}, ...payload } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const signed = [
    { alg: 'ES256', typ: 'JWT', kid: key.kid, ...header },
    { iss: 'bcw-api', sub: 'u1', product: 'bcw_plus', iat: now, exp: now + 90 * 24 * 3600, ...payload },
  ].map((part) => base64url(JSON.stringify(part))).join('.');
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key.privateKey, Buffer.from(signed));
  return `${signed}.${base64url(signature)}`;
}
const purchase = (fields = {}) => ({ source: 'web', purchasedAt: Date.now(), linkedAt: Date.now(), revokedAt: null, test: false, ...fields });
const bought = async (fields) => ({ active: true, confirmation: await confirmation(fields), expiresAt: Date.now() + 90 * DAY, purchases: [purchase()] });
const notBought = { active: false, confirmation: null, expiresAt: null, purchases: [] };

/** Il server risponde con `server[metodo percorso]`: un valore, una funzione o un errore `{ status, error }`. */
let server;
let requests;
/** Un modello del sito ufficiale con le chiavi; `options` come quelle di `PlusAccount`. */
function newModel(userID = 'u1', options = {}) {
  const model = {
    cloud: { token: 'sessione' }, cloudUser: { id: userID, username: userID }, expired: 0, changes: 0, unlocks: [],
    preferences: new Preferences(() => {}),
    get isCloud() { return this.cloud != null; },
    cloudSessionExpired() { this.expired += 1; },
    classevivaHeaders: async () => ({ 'X-Classeviva-Ident': 'S1', 'X-Classeviva-Token': 't' }),
    onChange() { this.changes += 1; },
    plusUnlockChanged() { this.unlocks.push(this.plus.isUnlocked); },
  };
  model.plus = new PlusAccount(model, { keys, official: true, ...options });
  model.preferences.isPlusUnlocked = () => model.plus.isUnlocked;
  return model;
}

beforeEach(() => {
  storage.clear();
  BCWServer.defaultBase = OFFICIAL_BCW_SERVER;
  DebugOverrides.setPlus('automatic');
  requests = [];
  server = { 'GET /': { plus: { available: true, stores: ['web'] } }, 'GET /plus': notBought };
  mock.method(globalThis, 'fetch', async (url, init) => {
    const { origin, pathname } = new URL(url);
    const name = `${init.method} ${pathname}`;
    requests.push({ name, origin, body: init.body && JSON.parse(init.body), headers: init.headers });
    const answer = typeof server[name] === 'function' ? await server[name]() : server[name];
    if (!answer) throw new TypeError('rete assente');
    return Response.json(answer.error ? { message: answer.error, ...answer } : answer, { status: answer.status ?? 200, headers: { 'X-BCW-API': '1' } });
  });
});
afterEach(() => { mock.timers.reset(); mock.restoreAll(); });

const names = () => requests.map((r) => r.name);
/** Fa passare il tempo un poco alla volta, lasciando finire le richieste. */
async function pass(ms) {
  for (let left = ms; left > 0; left -= 500) {
    mock.timers.tick(Math.min(500, left));
    for (let i = 0; i < 5; i += 1) await new Promise((resolve) => { setImmediate(resolve); });
  }
}

test('le chiavi pubblicate con il sito sono chiavi pubbliche P-256', async () => {
  for (const { kid, spki } of PLUS_PUBLIC_KEYS) {
    const key = await crypto.subtle.importKey('spki', Buffer.from(spki, 'base64'), { name: 'ECDSA', namedCurve: 'P-256' }, true, ['verify']);
    const { crv, kty, x, y } = await crypto.subtle.exportKey('jwk', key);
    const digest = await crypto.subtle.digest('SHA-256', Buffer.from(JSON.stringify({ crv, kty, x, y })));
    assert.equal(kid, base64url(digest), 'kid = impronta della chiave (RFC 7638)');
  }
});

test('una conferma vale solo se firmata, non scaduta e per questo account', async () => {
  const read = (token, options) => readConfirmation(token, { userID: 'u1', keys, ...options });
  const valid = await confirmation();
  assert.equal((await read(valid)).sub, 'u1');
  assert.ok(await read(await confirmation({ key: spare })), 'chiave di riserva');
  assert.ok(await read(valid, { now: Date.now() + 89 * DAY }));

  const [header, , signature] = valid.split('.');
  const altered = base64url(JSON.stringify({ iss: 'bcw-api', sub: 'u1', product: 'bcw_plus', exp: 9e9 }));
  const wrong = {
    'di un altro account': [valid, { userID: 'u2' }],
    'senza account': [valid, { userID: null }],
    scaduta: [valid, { now: Date.now() + 91 * DAY }],
    'senza scadenza': [await confirmation({ exp: undefined })],
    'di un altro prodotto': [await confirmation({ product: 'altro' })],
    'di un altro emittente': [await confirmation({ iss: 'altro' })],
    'firmata da altri': [await confirmation({ key: stranger })],
    'con una chiave sconosciuta': [await confirmation({ header: { kid: 'x' } })],
    'con un altro algoritmo': [await confirmation({ header: { alg: 'none' } })],
    modificata: [`${header}.${altered}.${signature}`],
    'senza firma': [`${header}.${altered}.`],
    'con parti in più': [`${valid}.x`],
    'che non è una conferma': ['ciao'],
    'senza chiavi nel sito': [valid, { keys: [] }],
  };
  for (const [name, [token, options]] of Object.entries(wrong)) assert.equal(await read(token, options), null, name);
});

test('BCW+ resta attiva riaprendo BCW, anche offline, finché la conferma non scade', async () => {
  mock.timers.enable({ apis: ['Date'], now: Date.now() });
  server['GET /plus'] = await bought();
  const model = newModel();
  await model.plus.refresh();
  assert.ok(model.plus.active);
  assert.equal(model.plus.purchase.source, 'web');
  assert.equal(model.plus.wantsSheet, false, 'ringrazia solo chi ha appena comprato');

  server = {};
  const reopened = newModel();
  assert.equal(reopened.plus.active, false);
  await reopened.plus.restore();
  assert.ok(reopened.plus.active);
  const other = newModel('u2');
  await other.plus.restore();
  assert.equal(other.plus.active, false, 'la conferma salvata è di un altro account');

  mock.timers.tick(91 * DAY);
  assert.equal(reopened.plus.active, false);
  const late = newModel();
  await late.plus.restore();
  assert.equal(late.plus.active, false);
});

test('la conferma si rinnova una volta al giorno; un rimborso la toglie', async () => {
  mock.timers.enable({ apis: ['Date'], now: Date.now() });
  server['GET /plus'] = await bought();
  const { plus } = newModel();
  await plus.refresh();
  mock.timers.tick(DAY - 60_000);
  await plus.refresh();
  assert.equal(requests.length, 1);
  mock.timers.tick(2 * 60_000);
  delete server['GET /plus'];
  await plus.refresh();
  await plus.refresh();
  assert.equal(requests.length, 2, 'senza risposta si riprova dopo un po\'');
  assert.ok(plus.active, 'offline resta quella di prima');

  mock.timers.tick(DAY);
  server['GET /plus'] = { ...notBought, purchases: [purchase({ revokedAt: Date.now() })] };
  await plus.refresh();
  assert.equal(plus.active, false);
  assert.ok(plus.purchase.revokedAt);
});

test('conta solo il server ufficiale, e solo con le chiavi nel sito', async () => {
  server['GET /plus'] = await bought();
  const model = newModel();
  BCWServer.set('https://bcw.esempio.test');
  await model.plus.refresh();
  await model.plus.loadOffer();
  assert.equal(requests.length, 0);
  assert.equal(model.plus.isAvailable, false);

  BCWServer.set('');
  await model.plus.refresh();
  assert.ok(model.plus.active);
  BCWServer.set('https://bcw.esempio.test');
  assert.equal(model.plus.active, false, 'cambiando server la conferma non vale più');
  BCWServer.set('');

  model.plus = new PlusAccount(model, { keys: [], official: true });
  requests = [];
  await model.plus.refresh();
  await model.plus.loadOffer();
  await model.plus.returnFromCheckout('ok');
  assert.equal(requests.length, 0);
  assert.equal(model.plus.wantsSheet, false);
});

test('si compra solo se il server vende sul web', async () => {
  const { plus } = newModel();
  assert.equal(plus.canBuy, false);
  await plus.loadOffer();
  assert.ok(plus.isAvailable && plus.canBuy);
  await plus.loadOffer();
  assert.deepEqual(names(), ['GET /'], 'si chiede una volta');

  server['GET /'] = { plus: { available: true, stores: ['app_store'] } };
  const { plus: appOnly } = newModel();
  await appOnly.loadOffer();
  assert.ok(appOnly.isAvailable && appOnly.sells('app_store'));
  assert.equal(appOnly.canBuy, false);

  server['GET /'] = { name: 'BCW API' };
  const { plus: old } = newModel();
  await old.loadOffer();
  assert.equal(old.isAvailable, false, 'server che non conosce BCW+');
});

test('acquisto: pagamento, attesa della conferma e ringraziamento', async () => {
  mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() });
  server['POST /plus/checkout'] = { status: 201, url: 'https://checkout.stripe.com/pagina' };
  const before = newModel();
  assert.equal(await before.plus.openCheckout(), 'https://checkout.stripe.com/pagina');
  assert.equal(before.plus.phase, 'opening');
  assert.equal(await before.plus.openCheckout(), null, 'un tocco in più non apre un secondo pagamento');

  // Stripe riporta su BCW, che riparte da capo. L'avviso al server arriva dopo qualche secondo.
  const { plus } = newModel();
  const returned = plus.returnFromCheckout('ok');
  await pass(3000);
  assert.equal(plus.phase, 'confirming');
  assert.ok(plus.wantsSheet);
  assert.equal(plus.active, false);
  server['GET /plus'] = await bought();
  await pass(8000);
  await returned;
  assert.ok(plus.active && plus.celebrating);
  assert.equal(plus.phase, null);
  assert.equal(plus.checkout, null);
  plus.sheetClosed();
  assert.equal(plus.celebrating, false);
});

test('se la conferma tarda non si può pagare di nuovo', async () => {
  mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() });
  server['POST /plus/checkout'] = { status: 201, url: 'https://checkout.stripe.com/pagina' };
  await newModel().plus.openCheckout();
  const { plus } = newModel();
  plus.returnFromCheckout('ok');
  await pass(60_000);
  assert.equal(plus.phase, null);
  assert.ok(plus.isLate);
  requests = [];
  assert.equal(await plus.openCheckout(), null);
  assert.deepEqual(names(), []);

  // Arriva più tardi, tornando su BCW: ringrazia lo stesso.
  server['GET /plus'] = await bought();
  await plus.refresh();
  assert.ok(plus.active && plus.celebrating && plus.wantsSheet);
  assert.equal(plus.isLate, false);
});

test('tornando indietro dal pagamento si può riprovare; se nel frattempo si è pagato, arriva', async () => {
  server['POST /plus/checkout'] = { status: 201, url: 'https://checkout.stripe.com/pagina' };
  const { plus } = newModel();
  await plus.openCheckout();
  plus.resume();
  assert.equal(plus.phase, null);
  assert.equal(plus.isLate, false);
  assert.ok(await plus.openCheckout());
  await plus.returnFromCheckout('annullato');
  assert.equal(plus.checkout, null);
  assert.equal(plus.wantsSheet, false);
});

test('chi risulta già acquirente non paga di nuovo; gli errori si vedono', async () => {
  const model = newModel();
  server['POST /plus/checkout'] = { status: 502, error: 'store_unavailable', message: 'Stripe non risponde' };
  assert.equal(await model.plus.openCheckout(), null);
  assert.equal(model.plus.error, 'Stripe non risponde');
  assert.equal(model.plus.phase, null);

  server['POST /plus/checkout'] = { status: 201, url: 'javascript:alert(1)' };
  assert.equal(await model.plus.openCheckout(), null, 'solo indirizzi https');

  server['POST /plus/checkout'] = { status: 409, error: 'already_purchased', message: 'Ce l\'hai già' };
  server['GET /plus'] = await bought();
  assert.equal(await model.plus.openCheckout(), null);
  assert.ok(model.plus.active);
  assert.equal(model.plus.error, null);

  server['POST /plus/checkout'] = { status: 401, error: 'unauthorized', message: 'Sessione scaduta' };
  const expired = newModel();
  await expired.plus.openCheckout();
  assert.equal(expired.expired, 1);
});

test('pagamento fatto e BCW riaperta senza account BCW: dopo l\'accesso si aspetta la conferma', async () => {
  mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() });
  const model = newModel();
  const { cloud } = model;
  model.cloud = null;
  await model.plus.returnFromCheckout('ok');
  assert.ok(model.plus.returnedSignedOut && model.plus.wantsSheet);
  assert.equal(requests.length, 0);

  model.cloud = cloud;
  model.plus.signedIn();
  assert.equal(model.plus.phase, 'confirming');
  await pass(60_000);
  assert.match(model.plus.error, /non risulta nessun acquisto/);
  assert.equal(model.plus.isLate, false, 'può essere entrato con un altro account');

  server['GET /plus'] = await bought();
  const confirming = model.plus.confirm();
  await pass(1000);
  await confirming;
  assert.ok(model.plus.celebrating);
});

test('una risposta arrivata dopo il cambio di account non conta', async () => {
  const model = newModel();
  let answer;
  server['GET /plus'] = () => new Promise((resolve) => { answer = resolve; });
  const refreshing = model.plus.refresh();
  await new Promise((resolve) => { setImmediate(resolve); });
  model.cloudUser = { id: 'u2', username: 'u2' };
  model.plus.reset();
  answer(await bought());
  await refreshing;
  assert.equal(model.plus.active, false);
  assert.equal(storage.has('bcw.cloud.plus'), false);
});

test('una conferma che non si riesce a controllare non attiva BCW+', async () => {
  server['GET /plus'] = await bought({ key: stranger });
  const { plus } = newModel();
  await plus.refresh();
  assert.equal(plus.active, false);
  assert.match(plus.error, /ricarica la pagina/);
});

test('recupero: si sceglie da quale account, poi BCW+ passa a questo', async () => {
  const { plus } = newModel();
  server['POST /plus/recover'] = { status: 409, error: 'needs_account_choice', message: 'Scegli', accounts: [{ username: 'vecchio' }] };
  assert.deepEqual(await plus.recover(), ['vecchio']);
  assert.equal(requests[0].headers['X-Classeviva-Ident'], 'S1');
  assert.deepEqual(requests[0].body, {});
  server['POST /plus/recover'] = await bought();
  assert.equal(await plus.recover('vecchio'), null);
  assert.deepEqual(requests[1].body, { from: 'vecchio' });
  assert.ok(plus.active && plus.celebrating);

  server['POST /plus/recover'] = { status: 404, error: 'plus_not_found', message: 'Nessun account' };
  await assert.rejects(newModel().plus.recover(), /Nessun account/);
});

test('è il sito ufficiale solo ai suoi indirizzi', async () => {
  const domain = (await readFile(new URL('../CNAME', import.meta.url), 'utf8')).trim();
  assert.ok(isOfficialHost(domain), `il dominio di CNAME (${domain}) è il sito ufficiale`);
  for (const host of ['app.bcw.kubos5.com', 'APP.BCW.KUBOS5.COM', 'kubos5.github.io']) assert.ok(isOfficialHost(host), host);
  for (const host of ['localhost', '127.0.0.1', '192.168.1.10', 'bcw.esempio.test', 'altro.github.io', 'app.bcw.kubos5.com.esempio.test', '', undefined]) {
    assert.equal(isOfficialHost(host), false, String(host));
  }
  assert.equal(isOfficialSite, false, 'fuori dal browser');
});

const smartKeys = ['smartEvents', 'smartSummary', 'smartStudy', 'smartForecast', 'smartSearch', 'smartNotices'];

test('sul sito ufficiale orario e funzioni intelligenti richiedono BCW+', async () => {
  const model = newModel();
  const { plus, preferences } = model;
  assert.ok(plus.isRequired);
  assert.equal(plus.isUnlocked, false);
  for (const key of smartKeys) assert.equal(preferences[key], false, key);
  assert.ok(preferences.subjectProposalsHidden);
  assert.equal(preferences.get('smartEvents'), true, 'la scelta salvata non cambia');

  const smart = new SmartAssistant(model);
  smart.testGenerator = { id: 'finto', isRemote: true };
  assert.equal(smart.engine(), null, 'nessun modello legge il registro');

  preferences.set('showsTimetableTab', false);
  preferences.set('smartStudy', false);
  server['GET /plus'] = await bought();
  await plus.confirm();
  assert.ok(plus.isUnlocked);
  assert.deepEqual(model.unlocks, [true], 'i dati si rileggono una volta');
  assert.equal(preferences.showsTimetableTab, true, "l'orario appena comprato si vede");
  assert.equal(preferences.smartEvents, true);
  assert.equal(preferences.smartStudy, false, 'tornano le scelte di prima');
  assert.equal(preferences.subjectProposalsHidden, false);
  assert.equal(smart.engine().id, 'finto');

  plus.reset();
  assert.equal(plus.isUnlocked, false, "uscendo dall'account BCW");
});

test('riaprendo BCW con BCW+ non si vede nulla di bloccato mentre si controlla la conferma', async () => {
  server['GET /plus'] = await bought();
  await newModel().plus.refresh();
  const model = newModel();
  const restoring = model.plus.restore();
  assert.ok(model.plus.isUnlocked);
  assert.equal(model.plus.active, false);
  await restoring;
  assert.ok(model.plus.active && model.plus.isUnlocked);
  assert.deepEqual(model.unlocks, []);

  storage.set('bcw.cloud.plus', JSON.stringify({ user: 'u1', confirmation: await confirmation({ key: stranger }), purchases: [], checkedAt: 0 }));
  const forged = newModel();
  await forged.plus.restore();
  assert.equal(forged.plus.isUnlocked, false);
  assert.deepEqual(forged.unlocks, [false]);
});

test('sul sito ufficiale senza chiavi è ancora tutto sbloccato', () => {
  const { plus, preferences } = newModel('u1', { keys: [] });
  assert.ok(plus.isUnlocked && !plus.isRequired && !plus.isSelfHosted);
  for (const key of smartKeys) assert.ok(preferences[key], key);
});

test('una copia propria ha tutto sbloccato e non vende; chi ha BCW+ la ritrova', async () => {
  BCWServer.set('https://bcw.esempio.test');
  const { plus, preferences } = newModel('u1', { official: false });
  assert.ok(plus.isSelfHosted && plus.isUnlocked && !plus.isRequired);
  for (const key of smartKeys) assert.ok(preferences[key], key);

  BCWServer.set('');
  await plus.loadOffer();
  assert.deepEqual(names(), [], 'non chiede che cosa vende il server');
  assert.equal(plus.canBuy, false);
  server['GET /plus'] = await bought();
  await plus.refresh();
  assert.ok(plus.active, "l'emblema c'è anche qui");
});

test('sul sito ufficiale il menu di debug non sblocca BCW+', () => {
  DebugOverrides.setPlus('supporter');
  const { plus } = newModel();
  assert.equal(plus.simulates, false);
  assert.equal(plus.active, false);
  assert.equal(plus.isUnlocked, false);
  DebugOverrides.setPlus('sale');
  assert.equal(plus.canBuy, false);
});

test('il menu di debug fa sembrare una copia il sito ufficiale, con un pagamento finto e senza server', async () => {
  mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() });
  const model = newModel('u1', { official: false });
  const { plus } = model;
  DebugOverrides.setPlus('sale');
  plus.notify();
  assert.ok(plus.canBuy && !plus.active && !plus.isUnlocked && !plus.isSelfHosted);
  const buying = plus.openCheckout();
  await pass(3000);
  assert.equal(await buying, null);
  assert.ok(plus.active && plus.isUnlocked && plus.celebrating);
  assert.deepEqual(model.unlocks, [false, true]);

  DebugOverrides.setPlus('sale');
  const searching = plus.recover();
  await pass(1000);
  const [from] = await searching;
  const recovering = plus.recover(from);
  await pass(1000);
  assert.equal(await recovering, null);
  assert.ok(plus.active);
  assert.equal(requests.length, 0);
});
