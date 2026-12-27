// BCW+ legata all'account BCW: acquisto sul web, conferma firmata, recupero da un altro account.
//
// Il server ufficiale di BCW dà una conferma firmata (JWS ES256) che dice quale account BCW ha BCW+ e
// fino a quando. BCW la controlla da sé con le chiavi pubbliche di `plus-keys.js` e la tiene nel
// browser, così BCW+ resta attiva anche offline; si rinnova al massimo una volta al giorno. Vale solo
// quella del server ufficiale: un server proprio potrebbe ripetere una conferma vera di un altro
// account dandogli lo stesso id.
//
// Orario e funzioni intelligenti la richiedono solo sul sito ufficiale (`edition.js`), e solo con le chiavi in
// `plus-keys.js`: `isUnlocked` è ciò che guarda tutto il resto di BCW. Le altre copie hanno tutto sbloccato.

import { BCWServer, CloudError, CloudStorage, cloudRequest, isCloudOffline } from './cloud.js';
import { DebugOverrides } from './debug.js';
import { isOfficialSite } from './edition.js';
import { PLUS_PUBLIC_KEYS } from './plus-keys.js';

const ISSUER = 'bcw-api';
const PRODUCT = 'bcw_plus';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** Ogni quanto si rinnova la conferma, e ogni quanto si riprova se il server non risponde. */
const REFRESH_EVERY = DAY;
const RETRY_AFTER = 15 * MINUTE;
/** Con un pagamento da confermare si chiede più spesso, ma non a ogni ritorno sulla pagina. */
const PENDING_RETRY_AFTER = 5_000;
/** Un pagamento aperto e mai concluso smette di contare dopo un giorno, uno concluso dopo una settimana. */
const OPENED_FOR = DAY;
const PAID_FOR = 7 * DAY;
/** Attese tra un controllo e l'altro dopo il pagamento: l'avviso di Stripe al server può tardare. */
const CONFIRM_DELAYS = [0, 1500, 2500, 4000, 6000, 8000, 10_000, 15_000];

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

function fromBase64(text) {
  const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
}

const decodeJSON = (part) => JSON.parse(new TextDecoder().decode(fromBase64(part)));

/**
 * Il contenuto di una conferma se la firma è di una delle chiavi, l'account è `userID`, il prodotto è
 * BCW+ e non è scaduta; altrimenti `null`.
 */
export async function readConfirmation(token, { userID, keys = PLUS_PUBLIC_KEYS, now = Date.now() }) {
  try {
    const [header, payload, signature, ...rest] = token.split('.');
    if (rest.length || !userID) return null;
    const { alg, kid } = decodeJSON(header);
    const known = keys.find((key) => key.kid === kid);
    if (alg !== 'ES256' || !known) return null;
    const algorithm = { name: 'ECDSA', namedCurve: 'P-256' };
    const key = await crypto.subtle.importKey('spki', fromBase64(known.spki), algorithm, false, ['verify']);
    const signed = new TextEncoder().encode(`${header}.${payload}`);
    if (!await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, fromBase64(signature), signed)) return null;
    const content = decodeJSON(payload);
    const valid = content.iss === ISSUER && content.product === PRODUCT && content.sub === userID && content.exp * 1000 > now;
    return valid ? content : null;
  } catch {
    return null;
  }
}

export class PlusAccount {
  /** `official`: questa copia di BCW è il sito ufficiale (nelle prove si sceglie). */
  constructor(model, { keys = PLUS_PUBLIC_KEYS, official = isOfficialSite } = {}) {
    this.model = model;
    this.keys = keys;
    this.official = official;
    /** Cosa vende e controlla il server (`{ base, available, stores }`), `null` se non si sa ancora. */
    this.offer = null;
    /** L'ultima volta il server non ha risposto. */
    this.offerFailed = false;
    /** Numero dell'ultima richiesta partita e di quella applicata: una risposta vecchia non vince. */
    this.requests = 0;
    this.applied = 0;
    this.forget();
  }

  /** Dimentica l'account (non ciò che è salvato). */
  forget() {
    /** Conferma valida: `{ userID, expiresAt, test }`. */
    this.confirmed = null;
    this.purchases = [];
    this.checkedAt = 0;
    this.triedAt = 0;
    this.applied = this.requests;
    /** `opening` (si apre il pagamento), `confirming` (si aspetta la conferma) oppure `null`. */
    this.phase = null;
    this.error = null;
    /** BCW+ è appena arrivata: la schermata ringrazia. */
    this.celebrating = false;
    /** Si è tornati dal pagamento in un browser senza account BCW. */
    this.returnedSignedOut = false;
    /** La schermata di BCW+ va aperta appena si può (`presentPlusIfNeeded` in `app.js`). */
    this.wantsSheet = false;
    /** Si sta ricontrollando la conferma salvata: intanto non si blocca nulla. */
    this.isRestoring = false;
    // Qui cambia anche la sessione, che ricarica già tutto.
    this.wasUnlocked = this.isUnlocked;
  }

  /** L'account BCW è cambiato o si è usciti. */
  reset() {
    CloudStorage.savePlus(null);
    CloudStorage.savePlusCheckout(null);
    this.forget();
  }

  /**
   * Si è entrati in un account BCW. Se si tornava dal pagamento senza un account aperto si aspetta la
   * conferma, come tornando con l'account già aperto.
   */
  signedIn() {
    const paid = this.returnedSignedOut;
    this.reset();
    if (paid) this.confirm();
    else this.refresh();
  }

  // MARK: Stato

  get userID() { return this.model.cloudUser?.id ?? null; }

  /** BCW+ si può controllare qui: chiavi nel sito, server ufficiale, contesto sicuro (HTTPS). */
  get isSupported() { return this.keys.length > 0 && Boolean(globalThis.crypto?.subtle) && BCWServer.isOfficial; }

  /** L'account BCW ha BCW+, con una conferma valida del server ufficiale. */
  get isConfirmed() {
    const c = this.confirmed;
    return c != null && BCWServer.isOfficial && c.userID === this.userID && c.expiresAt > Date.now();
  }

  /** Il sito ufficiale con le chiavi: qui BCW+ serve davvero e il menu di debug non può sbloccarla. */
  get isEnforced() { return this.official && this.keys.length > 0; }

  /** BCW fa come il sito ufficiale, con BCW+ del menu di debug al posto di quella vera. */
  get simulates() { return DebugOverrides.simulatesPlus && !this.isEnforced; }

  /** Ha BCW+, vera o simulata dal menu di debug. */
  get active() { return this.simulates ? DebugOverrides.isSupporter : this.isConfirmed; }

  /** Orario e funzioni intelligenti richiedono BCW+. */
  get isRequired() { return this.isEnforced || this.simulates; }

  /** Orario e funzioni intelligenti si possono usare. */
  get isUnlocked() { return !this.isRequired || this.active || this.isRestoring; }

  /** Una copia propria di BCW: tutto sbloccato e niente da comprare. */
  get isSelfHosted() { return !this.official && !this.simulates; }

  get currentOffer() { return this.official && this.isSupported && this.offer?.base === BCWServer.base ? this.offer : null; }

  /** Il server gestisce BCW+: si può vedere, recuperare e, se c'è `canBuy`, comprare. */
  get isAvailable() { return this.simulates || this.currentOffer?.available === true; }

  get canBuy() { return this.simulates || this.sells('web'); }

  /** Il server controlla gli acquisti di questo negozio (`web`, `app_store`, `google_play`). */
  sells(store) { return this.currentOffer?.stores.includes(store) ?? false; }

  /** L'acquisto con cui BCW+ è attiva, o quello rimborsato per cui non lo è più. */
  get purchase() {
    return this.purchases.find((p) => p.revokedAt == null) ?? this.purchases.at(-1) ?? null;
  }

  /** Il pagamento aperto da questo browser per questo account: `{ user, at, paid }`. */
  get checkout() {
    const saved = CloudStorage.plusCheckout();
    if (!saved || saved.user !== this.userID) return null;
    return Date.now() - saved.at < (saved.paid ? PAID_FOR : OPENED_FOR) ? saved : null;
  }

  /** Il pagamento risulta fatto ma BCW+ non è ancora arrivata: niente secondo acquisto. */
  get isLate() { return !this.phase && !this.simulates && !this.isConfirmed && this.checkout?.paid === true; }

  notify() {
    this.followUnlock();
    this.model.onChange?.();
  }

  /** Orario e funzioni intelligenti si sono appena sbloccati o bloccati (anche dal menu di debug): i dati si rileggono. */
  followUnlock() {
    const { isUnlocked } = this;
    if (isUnlocked === this.wasUnlocked) return;
    this.wasUnlocked = isUnlocked;
    this.model.plusUnlockChanged();
  }

  // MARK: Conferma

  /** All'avvio: la conferma salvata, ricontrollata. */
  async restore() {
    const saved = CloudStorage.plus();
    if (!saved || !this.isSupported || saved.user !== this.userID) return;
    const ticket = this.applied;
    this.isRestoring = saved.confirmation != null;
    this.wasUnlocked = this.isUnlocked;
    const confirmed = await this.read(saved.confirmation, saved.user);
    this.isRestoring = false;
    // Nel frattempo è arrivata una risposta del server, o è cambiato l'account.
    if (this.applied !== ticket || saved.user !== this.userID) return this.notify();
    this.confirmed = confirmed;
    this.purchases = Array.isArray(saved.purchases) ? saved.purchases : [];
    this.checkedAt = saved.checkedAt ?? 0;
    this.notify();
  }

  async read(confirmation, userID) {
    if (typeof confirmation !== 'string') return null;
    const content = await readConfirmation(confirmation, { userID, keys: this.keys });
    return content && { userID, expiresAt: content.exp * 1000, test: content.test === true };
  }

  /** Cosa vende il server ufficiale. Si chiede solo sul sito ufficiale, quando serve mostrarlo. */
  async loadOffer() {
    if (!this.official || !this.isSupported || this.currentOffer) return;
    const { base } = BCWServer;
    this.offerFailed = false;
    try {
      const { plus } = await cloudRequest('GET', '/');
      this.offer = { base, available: plus?.available === true, stores: Array.isArray(plus?.stores) ? plus.stores : [] };
    } catch {
      this.offerFailed = true;
    }
    this.notify();
  }

  /** Chiede al server lo stato di BCW+, se è passato abbastanza tempo o con `force`. */
  async refresh({ force = false } = {}) {
    if (!this.model.isCloud || !this.isSupported) return;
    const now = Date.now();
    if (!force) {
      const waiting = this.checkout != null && !this.isConfirmed;
      if (now - this.triedAt < (waiting ? PENDING_RETRY_AFTER : RETRY_AFTER)) return;
      if (!waiting && now - this.checkedAt < REFRESH_EVERY) return;
    }
    this.triedAt = now;
    try {
      await this.request('GET', '/plus');
    } catch { /* resta la conferma di prima, finché non scade */ }
  }

  /** Una richiesta che risponde con lo stato di BCW+, che diventa quello attuale. */
  async request(method, path, { celebrates = false, ...options } = {}) {
    const userID = this.userID;
    const ticket = ++this.requests;
    let status;
    try {
      status = await cloudRequest(method, path, { ...options, token: this.model.cloud.token });
    } catch (error) {
      if (userID === this.userID && error instanceof CloudError && error.code === 'unauthorized') this.model.cloudSessionExpired();
      throw error;
    }
    const confirmed = status.active ? await this.read(status.confirmation, userID) : null;
    if (userID !== this.userID || ticket <= this.applied) return;
    this.applied = ticket;
    const arrived = confirmed && !this.isConfirmed;
    this.confirmed = confirmed;
    this.purchases = Array.isArray(status.purchases) ? status.purchases : [];
    this.checkedAt = Date.now();
    CloudStorage.savePlus({ user: userID, confirmation: confirmed ? status.confirmation : null, purchases: this.purchases, checkedAt: this.checkedAt });
    if (confirmed) {
      if (arrived && (celebrates || this.checkout || this.phase === 'confirming')) this.celebrate();
      CloudStorage.savePlusCheckout(null);
      this.phase = null;
      this.error = null;
    } else if (status.active) {
      this.error = 'BCW+ risulta attiva, ma questa versione di BCW non riesce a controllarla: ricarica la pagina.';
    }
    this.notify();
  }

  celebrate() {
    this.celebrating = true;
    this.wantsSheet = true;
    // L'orario è appena arrivato: la sua scheda si mostra anche se era nascosta (come nell'app).
    this.model.preferences.set('showsTimetableTab', true);
  }

  /** La schermata di BCW+ si è chiusa: ringraziamento ed errori valgono una volta. */
  sheetClosed() {
    this.celebrating = false;
    this.returnedSignedOut = false;
    this.error = null;
  }

  // MARK: Acquisto

  /**
   * Prepara il pagamento e ne restituisce l'indirizzo, `null` se non si può (`error` dice perché).
   * Resta scritto che il pagamento è stato aperto: tornando su BCW, da qualsiasi strada, si controlla.
   */
  async openCheckout() {
    if (this.phase || this.isLate || !this.model.isCloud) return null;
    if (this.simulates) return this.simulateCheckout();
    const { userID } = this;
    this.phase = 'opening';
    this.error = null;
    this.notify();
    try {
      const { url } = await cloudRequest('POST', '/plus/checkout', { token: this.model.cloud.token });
      if (userID !== this.userID) return null;
      if (!String(url).startsWith('https://')) throw new CloudError('store_unavailable', 'La pagina di pagamento non è disponibile. Riprova più tardi.');
      CloudStorage.savePlusCheckout({ user: userID, at: Date.now(), paid: false });
      return url;
    } catch (error) {
      if (userID !== this.userID) return null;
      this.phase = null;
      if (error.code === 'unauthorized') {
        this.model.cloudSessionExpired();
        return null;
      }
      if (error.code === 'already_purchased') await this.refresh({ force: true });
      if (!this.isConfirmed) this.error ??= error.message;
      this.notify();
      return null;
    }
  }

  /** Il pagamento finto del menu di debug: niente rete, solo le schermate. */
  async simulateCheckout() {
    const phase = async (value, ms) => {
      this.phase = value;
      this.notify();
      await sleep(ms);
    };
    await phase('opening', 700);
    await phase('confirming', 1600);
    this.phase = null;
    if (this.simulates) {
      DebugOverrides.setPlus('supporter');
      this.celebrate();
    }
    this.notify();
    return null;
  }

  /** Ritorno dalla pagina di Stripe: `ok` se il pagamento è andato a buon fine, `annullato` altrimenti. */
  async returnFromCheckout(result) {
    if (!this.isSupported) return;
    if (result !== 'ok') {
      CloudStorage.savePlusCheckout(null);
      return;
    }
    this.wantsSheet = true;
    if (!this.model.isCloud) {
      this.returnedSignedOut = true;
      return;
    }
    const { checkout } = this;
    if (checkout) CloudStorage.savePlusCheckout({ ...checkout, at: Date.now(), paid: true });
    await this.confirm();
  }

  /** Aspetta la conferma del pagamento, al massimo 45 secondi circa. */
  async confirm() {
    if (this.phase === 'confirming') return;
    const { userID } = this;
    this.phase = 'confirming';
    this.error = null;
    this.notify();
    // Falso se è arrivata o se l'account è cambiato.
    const isWaiting = () => this.phase === 'confirming' && userID === this.userID;
    for (const delay of CONFIRM_DELAYS) {
      await sleep(delay);
      if (!isWaiting()) return;
      try {
        await this.request('GET', '/plus', { celebrates: true });
      } catch (error) {
        if (!isCloudOffline(error) && isWaiting()) this.error = error.message;
      }
      if (!isWaiting()) return;
    }
    this.phase = null;
    // Il pagamento non risulta aperto da questo browser con questo account: può essere di un altro.
    if (!this.checkout) this.error ??= "A questo account BCW non risulta nessun acquisto. Se hai appena pagato, riprova tra qualche minuto o controlla di aver usato l'account giusto.";
    this.notify();
  }

  /** Si torna su BCW senza passare dall'indirizzo di ritorno (indietro, scheda chiusa, app installata). */
  resume() {
    if (this.phase !== 'opening' || this.simulates) return;
    this.phase = null;
    this.refresh({ force: true });
    this.notify();
  }

  // MARK: Recupero

  /** Il recupero finto del menu di debug. */
  async simulateRecovery(from) {
    await sleep(600);
    if (!from) return ['vecchio.account'];
    DebugOverrides.setPlus('supporter');
    this.celebrate();
    this.notify();
    return null;
  }

  /**
   * Sposta qui BCW+ da un account BCW a cui non si riesce più a entrare. La prova è l'account
   * Classeviva attivo, abbinato anche all'altro. Senza `from` il server risponde sempre con gli account
   * tra cui scegliere, e la funzione li restituisce.
   */
  async recover(from = null) {
    if (this.simulates) return this.simulateRecovery(from);
    try {
      await this.request('POST', '/plus/recover', {
        headers: await this.model.classevivaHeaders(), body: from ? { from } : {}, celebrates: true,
      });
      return null;
    } catch (error) {
      if (error instanceof CloudError && error.code === 'needs_account_choice') return (error.accounts ?? []).map((a) => a.username);
      throw error;
    }
  }
}
