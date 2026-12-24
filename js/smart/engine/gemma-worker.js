// Gemma fuori dall'interfaccia: un worker scarica il modello nello spazio privato del sito (OPFS), un altro lo fa
// rispondere con LiteRT-LM. Un worker non vede `localStorage`, quindi la libreria, che arriva da jsDelivr, non può
// leggere gli accessi salvati.

import { Sha256 } from './sha256.js';

const LIBRARY = 'https://cdn.jsdelivr.net/npm/@litert-lm/core@0.21.0/+esm';
const CHUNK = 1 << 22;

const folder = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('bcw-models', { create: true });

/** Un errore da mostrare così com'è; gli altri vogliono una frase più generale (`gemma.js`). */
class Told extends Error {}

// MARK: Scaricare

/** Riparte da dove era arrivato: ciò che è già scritto resta anche chiudendo la pagina. */
async function download({ id, url, bytes, sha256 }) {
  const dir = await folder();
  for await (const name of dir.keys()) if (!name.startsWith(`${id}.`)) await dir.removeEntry(name).catch(() => {});
  const out = await (await dir.getFileHandle(`${id}.litertlm`, { create: true })).createSyncAccessHandle();
  try {
    if (out.getSize() > bytes) out.truncate(0);
    for (let tries = 0; out.getSize() < bytes; tries += 1) {
      const before = out.getSize();
      try {
        await append(out, url, bytes);
      } catch (error) {
        if (error instanceof Told || error.name === 'QuotaExceededError') throw error;
        if (out.getSize() > before) tries = 0;
        if (tries >= 4) throw new Told('Il download si interrompe sempre. Riprovando riparte da dove era arrivato.');
        await new Promise((done) => { setTimeout(done, 2000 * (tries + 1)); });
      }
    }
    postMessage({ type: 'checking' });
    // Un file rovinato o cambiato non si usa: l'impronta è quella del modello provato con BCW.
    const hash = new Sha256();
    const buffer = new Uint8Array(CHUNK);
    for (let at = 0; at < bytes;) {
      const read = out.read(buffer, { at });
      if (!read) break;
      hash.update(buffer.subarray(0, read));
      at += read;
    }
    if (hash.hex() !== sha256) {
      out.truncate(0);
      throw new Told('Il file scaricato è rovinato. Riprova.');
    }
    out.flush();
  } finally {
    out.close();
  }
  await dir.getFileHandle(`${id}.ok`, { create: true });
  postMessage({ type: 'downloaded' });
}

async function append(out, url, bytes) {
  let at = out.getSize();
  postMessage({ type: 'progress', bytes: at });
  const response = await fetch(url, { headers: at ? { Range: `bytes=${at}-` } : {}, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' });
  if (response.status >= 500) throw new Error(`HTTP ${response.status}`);
  if (!response.ok) throw new Told(`Il modello non si scarica (errore ${response.status}). Riprova più tardi.`);
  if (response.status !== 206) at = 0;
  if (!at) out.truncate(0);
  const reader = response.body.getReader();
  for (let shown = at; ;) {
    const { done, value } = await reader.read();
    if (done) break;
    at += out.write(value, { at });
    if (at - shown > bytes / 200 || at === bytes) {
      shown = at;
      postMessage({ type: 'progress', bytes: at });
    }
  }
  if (at < bytes) throw new Error('Interrotto');
}

// MARK: Rispondere

let engine = null;
let answering = null;
let library = null;

/** La scheda grafica risponde molto prima, ma non tutte ci riescono: altrimenti il processore, più lento. */
async function load({ id, contextSize, usesGPU }) {
  library ??= await import(LIBRARY).catch(() => { throw new Told('Gemma vuole la rete per partire: riproverà più tardi.'); });
  const { Engine, Backend } = library;
  const model = await (await (await folder()).getFileHandle(`${id}.litertlm`)).getFile();
  return Engine.create({ model, backend: usesGPU ? Backend.GPU : Backend.CPU, maxNumTokens: contextSize });
}

async function generate({ prompt, maxTokens, sampler }) {
  const { SamplerType } = library;
  // Con più di una scelta il caso deve cambiare ogni volta: con un seme fisso la risposta sarebbe sempre quella.
  const seed = sampler.k === 1 ? 0 : Math.floor(Math.random() * 2 ** 31);
  answering = await engine.createConversation({
    samplerConfig: { type: SamplerType.TOP_P, ...sampler, seed }, sessionConfig: { maxOutputTokens: maxTokens }, thinkingConfig: { enableThinking: false },
  });
  try {
    const { content } = await answering.sendMessage(prompt);
    return typeof content === 'string' ? content : (content ?? []).map((part) => part.text ?? '').join('');
  } finally {
    const done = answering;
    answering = null;
    await done.close();
  }
}

const actions = {
  download,
  load: async (settings) => { engine = await load(settings); postMessage({ type: 'loaded' }); },
  generate: async (question) => postMessage({ type: 'answer', text: await generate(question) }),
  cancel: () => answering?.cancel(),
};

addEventListener('message', async ({ data }) => {
  try {
    await actions[data.type](data);
  } catch (error) {
    postMessage({ type: 'failed', told: error instanceof Told, name: error?.name, message: String(error?.message ?? error) });
  }
});
