// Il computer (o il browser) è in risparmio energetico? Nessun browser lo dice alle pagine, quindi è una stima da ciò che si
// vede: con il risparmio Chrome, Edge e Safari disegnano a metà velocità, circa 30 volte al secondo, e dove si può leggere la
// batteria (Chrome, Edge) quando è quasi scarica il risparmio di solito è acceso. Firefox non lascia capire nulla. Se la stima
// sbaglia (uno schermo lento, per esempio) l'utente può non tenerne conto.

import { DebugOverrides } from '../../debug.js';

const IGNORED = 'bcw.smart.ignoresPowerSaving';
/** Sotto questa carica, staccati dalla corrente, il risparmio di Chrome e di Windows parte da solo. */
const LOW_BATTERY = 0.2;
/** Per quanto una misura resta buona. */
const FRESH = 50_000;
const FRAMES = 40;
/** Millisecondi tra due disegni con il risparmio: 33 di norma. */
const SAVING_FROM = 28;
const SAVING_TO = 45;

const read = () => { try { return localStorage.getItem(IGNORED) === '1'; } catch { return false; } };
const write = (on) => {
  try {
    if (on) localStorage.setItem(IGNORED, '1');
    else localStorage.removeItem(IGNORED);
  } catch { /* archiviazione bloccata: vale finché la pagina resta aperta */ }
};

/** Quanto passa tra un disegno e l'altro; `null` se la pagina non sta disegnando (nascosta). */
function measureFrames() {
  const { requestAnimationFrame: next, document } = globalThis;
  if (!next || document?.visibilityState !== 'visible') return Promise.resolve(null);
  return new Promise((resolve) => {
    const times = [];
    const timer = setTimeout(() => resolve(null), FRAMES * SAVING_TO * 2);
    const step = (time) => {
      times.push(time);
      if (times.length <= FRAMES) return void next(step);
      clearTimeout(timer);
      resolve(times.slice(1).map((t, i) => t - times[i]));
    };
    next(step);
  });
}

/**
 * Metà velocità, e regolare: nemmeno i disegni più svelti scendono sotto i 28 ms. Una pagina rallentata perché ha da fare ne
 * ha sempre qualcuno alla velocità dello schermo.
 */
export function isHalfSpeed(intervals) {
  const sorted = [...intervals].sort((a, b) => a - b);
  const at = (share) => sorted[Math.floor(sorted.length * share)];
  return sorted.length > 0 && at(0.1) >= SAVING_FROM && at(0.5) <= SAVING_TO;
}

export class PowerSaving {
  /** `measure` e `battery` si cambiano nelle prove. */
  constructor(onChange = () => {}, { measure = measureFrames, battery = () => globalThis.navigator?.getBattery?.() } = {}) {
    this.onChange = onChange;
    this.measure = measure;
    this.battery = null;
    this.isHalfSpeed = false;
    this.isIgnored = read();
    this.isOn = false;
    this.measuredAt = -Infinity;
    this.checking = null;
    this.ready = Promise.resolve().then(battery).then((found) => {
      if (!found) return;
      this.battery = found;
      for (const event of ['chargingchange', 'levelchange']) found.addEventListener?.(event, () => this.update());
      this.update();
    }).catch(() => { /* il browser non la lascia leggere */ });
  }

  get isLowBattery() { return this.battery != null && !this.battery.charging && this.battery.level <= LOW_BATTERY; }

  get estimate() {
    if (DebugOverrides.powerSaving) return true;
    // Attaccato alla corrente il browser non risparmia: se disegna piano è lo schermo.
    if (this.battery?.charging) return false;
    return this.isHalfSpeed || this.isLowBattery;
  }

  update() {
    // Finito il risparmio, la prossima volta la stima vale di nuovo.
    if (this.isIgnored && this.measuredAt >= 0 && !this.estimate) this.ignore(false);
    const isOn = this.estimate && !this.isIgnored;
    if (isOn === this.isOn) return;
    this.isOn = isOn;
    this.onChange();
  }

  /** Misura se dall'ultima volta è passato un po', o subito (`again`). */
  async check(again = false) {
    await this.ready;
    if (!again && performance.now() - this.measuredAt < FRESH) return;
    this.checking ??= this.look().finally(() => { this.checking = null; });
    await this.checking;
  }

  async look() {
    const intervals = await this.measure();
    if (!intervals) return;
    this.measuredAt = performance.now();
    this.isHalfSpeed = isHalfSpeed(intervals);
    this.update();
  }

  /** L'utente dice che il risparmio non c'è, o che il modello deve lavorare lo stesso: vale finché la stima non dice che è finito. */
  ignore(on = true) {
    this.isIgnored = on;
    write(on);
    this.update();
  }
}
