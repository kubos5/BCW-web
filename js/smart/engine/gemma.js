// Gemma 4 E2B nel browser: lo stesso file alleggerito che BCW usa sui telefoni (960 MB, solo le parole che servono in
// italiano), con LiteRT-LM per il web. Lavora tutto sul computer: con la scheda grafica se il browser la fa usare
// (WebGPU), altrimenti con il processore. Il lavoro è in `gemma-worker.js`; qui lo stato per le schermate, una domanda
// per volta e la memoria liberata quando non serve.

import { EngineError } from './cloud.js';
import { SmartDebug } from './tuning.js';

export const gemmaFile = {
  /** Distingue anche le risposte salvate: cambiando modello si chiede di nuovo. */
  id: 'gemma-4-bcw-1',
  bytes: 960_315_392,
  sha256: '11d3b6aa8e52044b48dec4c38951f6ade78c6fa25d46cefa9d0c61a36ba34bc9',
  /** Una versione precisa del file, non "l'ultima". */
  url: 'https://huggingface.co/kubos5/bcw-gemma-4/resolve/2bc4a61a71f15220d855e5b24dadebcaea3cb2b6/gemma-4-bcw-1.litertlm',
};

const SLOW = 'bcw.smart.gemmaOnCPU';
const STARTS = 'bcw.smart.gemmaStarts';
const LOCK = 'bcw-gemma';
/** Quanto si aspetta che il modello parta, e poi che risponda: con il processore una domanda lunga vuole minuti. */
const LOADING = 180_000;
const ANSWERING = 600_000;

const read = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key, value) => {
  try {
    if (value) localStorage.setItem(key, String(value));
    else localStorage.removeItem(key);
  } catch { /* archiviazione bloccata: vale finché la pagina resta aperta */ }
};
const folder = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('bcw-models', { create: true });
const newWorker = () => new Worker(new URL('./gemma-worker.js', import.meta.url), { type: 'module' });

/** Telefoni e tablet chiuderebbero la pagina: il modello vuole circa 2 GB di memoria. Lì c'è l'app. */
export function isComputer(nav = globalThis.navigator) {
  if (!nav) return false;
  if (nav.userAgentData) return !nav.userAgentData.mobile && nav.userAgentData.platform !== 'Android';
  // Safari su iPad si presenta come un Mac.
  return !/Android|iPhone|iPad|Mobile/.test(nav.userAgent) && !(/Macintosh/.test(nav.userAgent) && nav.maxTouchPoints > 1);
}

export class Gemma {
  constructor(onChange = () => {}, onReady = () => {}, file = gemmaFile) {
    this.file = file;
    this.onChange = onChange;
    this.onReady = onReady;
    this.isRemote = false;
    /** `missing`, `downloading`, `checking`, `ready` o `failed`; `bytes` già scaricati, `message` dell'errore. */
    this.state = { type: 'missing', bytes: 0 };
    this.worker = null;
    this.loaded = null;
    this.queue = Promise.resolve();
    this.idle = null;
    this.look();
  }

  get id() { return this.file.id; }
  get isReady() { return this.state.type === 'ready'; }
  get progress() { return this.state.bytes / this.file.bytes; }
  /** Risponde con il processore: troppo lento per cercare mentre si scrive. */
  get isSlow() { return !globalThis.navigator?.gpu || read(SLOW) != null; }

  get isSupported() {
    return isComputer() && typeof Worker === 'function' && typeof WebAssembly === 'object' && !!navigator.storage?.getDirectory && !!navigator.locks
      && (navigator.deviceMemory ?? 8) >= 4;
  }

  set(state) {
    const wasReady = this.isReady;
    this.state = { bytes: this.state.bytes, ...state };
    this.onChange();
    if (this.isReady && !wasReady) this.onReady();
  }

  /** Che cosa c'è già nel browser. */
  async look() {
    if (!this.isSupported) return;
    try {
      const dir = await folder();
      const { size } = await (await dir.getFileHandle(`${this.id}.litertlm`)).getFile();
      const isWhole = await dir.getFileHandle(`${this.id}.ok`).then(() => size === this.file.bytes, () => false);
      if (this.state.type === 'missing') this.set({ type: isWhole ? 'ready' : 'missing', bytes: size });
    } catch { /* non c'è ancora */ }
  }

  // MARK: Scaricare

  /** Va avanti finché BCW è aperta; poi riparte da dove era arrivato. */
  async startDownload() {
    if (this.state.type === 'downloading' || this.state.type === 'checking' || this.isReady) return;
    this.set({ type: 'downloading' });
    // Senza, il browser potrebbe cancellare il modello quando lo spazio scarseggia.
    navigator.storage.persist?.().catch(() => {});
    const { quota, usage } = await navigator.storage.estimate?.().catch(() => ({})) ?? {};
    if (quota - usage < this.file.bytes - this.state.bytes) return this.set({ type: 'failed', message: 'Il browser non ha abbastanza spazio: serve circa 1 GB libero.' });
    await navigator.locks.request(LOCK, { ifAvailable: true }, (lock) => (lock
      ? this.download()
      : this.set({ type: 'failed', message: 'Gemma è già aperto in un\'altra scheda di BCW: continua lì.' })));
  }

  download() {
    if (this.state.type !== 'downloading') return null;
    return new Promise((finished) => {
      const worker = newWorker();
      const end = (state) => {
        worker.terminate();
        this.stopDownload = null;
        this.set(state);
        finished();
      };
      this.stopDownload = () => end({ type: 'missing' });
      worker.onmessage = ({ data }) => {
        if (data.type === 'progress') this.set({ type: 'downloading', bytes: data.bytes });
        else if (data.type === 'checking') this.set({ type: 'checking' });
        else if (data.type === 'downloaded') end({ type: 'ready', bytes: this.file.bytes });
        else end({ type: 'failed', message: data.told ? data.message : data.name === 'QuotaExceededError' ? 'Il browser non ha abbastanza spazio: serve circa 1 GB libero.' : 'Il modello non si scarica in questo browser.' });
      };
      worker.onerror = () => end({ type: 'failed', message: 'Il modello non si scarica in questo browser.' });
      worker.postMessage({ type: 'download', ...this.file });
    });
  }

  /** Si ferma, ma ciò che è già scaricato resta per la prossima volta. */
  cancelDownload() {
    if (this.stopDownload) this.stopDownload();
    else if (this.state.type === 'downloading') this.set({ type: 'missing' });
  }

  async delete() {
    this.cancelDownload();
    this.unload();
    this.forgetFailure();
    this.set({ type: 'missing', bytes: 0 });
    try {
      const dir = await folder();
      for (const end of ['ok', 'litertlm']) await dir.removeEntry(`${this.id}.${end}`).catch(() => {});
      // La libreria che lo fa funzionare, tenuta dal service worker (`sw.js`).
      for (const name of await caches.keys()) if (name.startsWith('bcw-gemma')) await caches.delete(name);
    } catch { /* non c'era */ }
  }

  // MARK: Usare

  /** L'utente lo sceglie di nuovo: si riprova anche se l'ultima volta è andata male. */
  forgetFailure() {
    write(SLOW, null);
    write(STARTS, null);
  }

  /** Se c'è una scheda grafica vera: si chiede solo quando serve saperlo, perché il browser deve accenderla. */
  async findGPU() {
    if (this.isSlow) return false;
    const adapter = await navigator.gpu.requestAdapter().catch(() => null);
    const works = adapter != null && !(adapter.info?.isFallbackAdapter ?? adapter.isFallbackAdapter);
    if (!works) {
      write(SLOW, 1);
      this.onChange();
    }
    return works;
  }

  get isLoaded() { return this.loaded != null; }

  unload() {
    clearTimeout(this.idle);
    this.stopAnswer?.(new EngineError('Gemma si è fermato.'));
    this.worker?.terminate();
    this.worker = null;
    this.loaded = null;
  }

  /** Una domanda per volta: le altre aspettano il loro turno. */
  generate(prompt, maxTokens, signal = null) {
    const answer = this.queue.then(() => {
      signal?.throwIfAborted();
      return this.answer(prompt, maxTokens, signal);
    });
    this.queue = answer.catch(() => {});
    return answer;
  }

  async answer(prompt, maxTokens, signal) {
    if (!this.isReady) throw new EngineError('Gemma non è ancora scaricato.');
    clearTimeout(this.idle);
    try {
      const contextSize = SmartDebug.value('contextSize');
      if (this.loaded !== contextSize) await this.start(contextSize);
      const sampler = { k: SmartDebug.value('topK'), p: SmartDebug.value('topP') / 10, temperature: SmartDebug.value('temperature') / 10 };
      const { text } = await this.ask({ type: 'generate', prompt, maxTokens, sampler }, 'answer', ANSWERING, signal);
      write(STARTS, null);
      return text;
    } catch (error) {
      if (signal?.aborted) {
        // Fermato da BCW, non dal browser: non conta tra gli avvii andati male.
        write(STARTS, null);
        signal.throwIfAborted();
      }
      this.unload();
      throw error instanceof EngineError ? error : new EngineError('Gemma non parte su questo computer.');
    } finally {
      // Occupa un paio di gigabyte: dopo un po' senza domande si libera.
      this.idle = setTimeout(() => this.unload(), SmartDebug.value('idle') * 1000);
    }
  }

  async start(contextSize) {
    this.unload();
    // Se il browser chiude la pagina mentre parte, succederebbe di nuovo a ogni apertura.
    const starts = Number(read(STARTS) ?? 0);
    if (starts >= 2) throw new EngineError('Gemma ha fatto chiudere BCW due volte mentre partiva, e ora è fermo. Per riprovare scegli di nuovo Gemma 4.');
    write(STARTS, starts + 1);
    const load = async (usesGPU) => {
      this.worker = newWorker();
      await this.ask({ type: 'load', id: this.id, contextSize, usesGPU }, 'loaded', LOADING);
    };
    const usesGPU = await this.findGPU();
    try {
      await load(usesGPU);
    } catch (error) {
      if (!usesGPU || error instanceof EngineError) throw error;
      // Una scheda grafica che non ce la fa: d'ora in poi il processore.
      this.worker.terminate();
      write(SLOW, 1);
      await load(false);
    }
    this.loaded = contextSize;
  }

  /** Manda qualcosa al worker e aspetta la sua risposta. */
  ask(message, type, timeout, signal = null) {
    const { worker } = this;
    return new Promise((resolve, reject) => {
      const cancel = () => worker.postMessage({ type: 'cancel' });
      const end = (settle, value) => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', cancel);
        this.stopAnswer = null;
        settle(value);
      };
      const timer = setTimeout(() => end(reject, new EngineError('Gemma ci mette troppo su questo computer.')), timeout);
      this.stopAnswer = (error) => end(reject, error);
      signal?.addEventListener('abort', cancel);
      worker.onmessage = ({ data }) => {
        if (data.type === type) end(resolve, data);
        else if (data.type === 'failed') end(reject, data.told ? new EngineError(data.message) : new Error(data.message));
      };
      worker.onerror = (event) => { event.preventDefault(); end(reject, new Error(event.message)); };
      worker.postMessage(message);
    });
  }
}
