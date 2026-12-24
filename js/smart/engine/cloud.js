// Un servizio con le API compatibili con quelle di OpenAI (`/chat/completions`), con la chiave dell'utente. BCW parla
// direttamente con quel servizio: nessun testo e nessuna chiave passa dal proxy o dal server di BCW. Da `CloudModel.kt`
// di BCW per Android; in più, qui un servizio può rifiutare le richieste di una pagina web (CORS), e il browser non dice
// perché.

import { SmartDebug, SmartValue } from './tuning.js';

const TIMEOUT = 60_000;

/** Un motore che non ha risposto, con un messaggio per le Impostazioni. */
export class EngineError extends Error {}

/** L'indirizzo delle API fino a `/v1`, qualunque parte ne abbia incollato l'utente; solo https, perché c'è la chiave. */
export function serviceBase(address) {
  let text = String(address ?? '').trim().replace(/\/+$/, '');
  if (!text) return null;
  if (!text.includes('://')) text = `https://${text}`;
  text = text.replace(/\/chat\/completions$/, '').replace(/\/models$/, '').replace(/\/+$/, '');
  let url;
  try { url = new URL(text); } catch { return null; }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || !url.hostname.includes('.')) return null;
  return url.href.replace(/\/+$/, '');
}

export const serviceHost = (address) => {
  const base = serviceBase(address);
  return base ? new URL(base).host : String(address ?? '');
};
export const isComplete = (s) => serviceBase(s.address) != null && !!s.model.trim() && !!s.key.trim();

export function requestBody(model, prompt, maxTokens, plain) {
  const body = { model, messages: [{ role: 'user', content: prompt }] };
  if (plain) return body;
  body.temperature = SmartDebug.value('temperature') / 10;
  if (SmartDebug.value('topP') !== SmartValue.topP.normal) body.top_p = SmartDebug.value('topP') / 10;
  return { ...body, max_tokens: maxTokens };
}

export function readAnswer(text) {
  try {
    const content = JSON.parse(text).choices[0].message.content;
    return typeof content === 'string' ? content : null;
  } catch {
    return null;
  }
}

export function serviceMessage(code, host) {
  if (code === 401 || code === 403) return `${host} non accetta la chiave.`;
  if (code === 404) return `${host} non conosce questo modello, o l'indirizzo non è quello delle API.`;
  if (code === 402) return `${host} chiede di ricaricare il credito.`;
  if (code === 429) return `Hai raggiunto il limite di richieste di ${host}: riprova più tardi.`;
  if (code >= 300 && code < 400) return "L'indirizzo rimanda altrove: scrivi quello delle API.";
  if (code >= 500 && code < 600) return `${host} ha un problema: riprova più tardi.`;
  return `${host} ha risposto con un errore (${code}).`;
}

/** Il servizio c'è anche se non risponde a BCW? Senza chiave né testi; la risposta non si può leggere. */
async function isReachable(base) {
  try {
    await fetch(base, { mode: 'no-cors', credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', signal: AbortSignal.timeout(10_000) });
    return true;
  } catch {
    return false;
  }
}

export class CloudModel {
  constructor(settings) {
    this.base = serviceBase(settings.address);
    this.host = serviceHost(settings.address);
    this.model = settings.model.trim();
    this.key = settings.key.trim();
    this.isRemote = true;
  }

  get id() { return `cloud-${this.host}-${this.model}`; }

  async generate(prompt, maxTokens, signal = null) {
    let answer = await this.send(prompt, maxTokens, false, signal);
    // I modelli che ragionano rifiutano temperatura e limite: si riprova senza.
    if (answer.code === 400) answer = await this.send(prompt, maxTokens, true, signal);
    if (answer.code !== 200) throw new EngineError(serviceMessage(answer.code, this.host));
    const text = readAnswer(answer.body);
    if (text == null) throw new EngineError(`${this.host} ha risposto in un modo che BCW non capisce: controlla l'indirizzo.`);
    return text;
  }

  async send(prompt, maxTokens, plain, signal) {
    if (!this.base) throw new EngineError("L'indirizzo del servizio non è valido.");
    // Un'intestazione può avere solo questi caratteri.
    if (!/^[\x21-\x7e]+$/.test(this.key)) throw new EngineError('La chiave non è valida.');
    const timeout = AbortSignal.timeout(TIMEOUT);
    try {
      const response = await fetch(`${this.base}/chat/completions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(requestBody(this.model, prompt, maxTokens, plain)),
        // Niente reindirizzamenti: la chiave va solo all'indirizzo scritto dall'utente.
        redirect: 'manual', credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store',
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
      return { code: response.type === 'opaqueredirect' ? 302 : response.status, body: await response.text() };
    } catch (error) {
      if (signal?.aborted) throw error;
      throw new EngineError(!timeout.aborted && await isReachable(this.base)
        ? `${this.host} non risponde ai siti web come BCW, o non accetta la chiave. Controlla indirizzo e chiave, o scegli un altro servizio.`
        : `${this.host} non risponde: controlla la connessione e l'indirizzo.`);
    }
  }
}
