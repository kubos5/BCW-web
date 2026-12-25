// Impostazioni › Funzioni intelligenti (4.2, disposizione di BCW per Android): in alto chi legge il registro, con il suo
// stato, e sotto che cosa fa per te, un riquadro per funzione con un esempio. Tutto ciò che riguarda i modelli (scelta,
// download, chiave, pausa con il risparmio energetico) sta nella sottopagina Modello; la scelta e lo stato li usa anche
// l'introduzione.

import { listGroup, listItem, pill, statusBanner, toggle, wavyProgress } from '../components.js';
import { data } from '../dom.js';
import { icon } from '../icons.js';
import { PLUS_PRICE } from '../plus.js';
import { shape } from '../shapes.js';
import { CloudModel, EngineError, isComplete, serviceBase } from '../smart/engine/cloud.js';
import { gemmaFile, isComputer } from '../smart/engine/gemma.js';
import { esc, isMetered } from '../util.js';
import { modelExtras, modelReadingPreview } from './smart-previews.js';

const formIcon = (name, color) => `<span class="form-icon"${color ? ` style="color:${color}"` : ''}>${icon(name)}</span>`;

export const sizeText = (bytes) => (bytes < 1e9 ? `${Math.floor(bytes / 1e6)} MB` : `${(bytes / 1e9).toLocaleString('it-IT', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} GB`);

/** Riga con un'azione e una spiegazione sotto. */
const actionRow = (title, subtitle, action, iconName, { destructive = false } = {}) => listItem({
  title, subtitle, action, leading: formIcon(iconName), cls: `form-button multiline ${destructive ? 'danger' : ''}`,
});

// MARK: - Chi legge il registro

const choices = {
  rules: { title: 'Solo regole', name: 'Le regole di BCW', icon: 'tune' },
  device: { title: 'Gemma 4', name: 'Gemma 4', icon: 'memory' },
  cloud: { title: 'Servizio con la tua chiave', name: 'Il tuo servizio', icon: 'cloud' },
};

/** Quello scelto. Un browser che non regge più il modello usa le regole. */
export const choiceOf = (smart) => (smart.chosen === 'device' && !smart.gemma.isSupported ? 'rules' : smart.chosen);

/** L'errore dell'ultima domanda al motore scelto. */
const errorOf = (smart) => ({ device: () => smart.errorOf(smart.gemma.id), cloud: () => smart.errorOf(new CloudModel(smart.service).id) }[choiceOf(smart)]?.() ?? null);

/** Perché il modello è in pausa: quando la batteria si legge, si sa. */
export const pauseReason = (smart) => (smart.power.isLowBattery ? 'la batteria quasi scarica' : 'il risparmio energetico');

/** La scelta, nelle Impostazioni e nell'introduzione. Il servizio online chiede prima i suoi dati e il consenso. */
export function engineChoices(ctx, footer) {
  const { smart } = ctx.model;
  const { gemma } = smart;
  if (gemma.isSupported) ctx.task('gemma-gpu', () => gemma.findGPU());
  // Senza la scheda grafica il modello è troppo lento per consigliarlo.
  const recommended = gemma.isSupported && !gemma.isSlow ? 'device' : 'rules';
  const subtitles = {
    rules: 'Niente da scaricare',
    device: gemma.isReady ? 'Sul computer, da dove i testi non escono' : `${sizeText(gemmaFile.bytes)}, i testi restano sul computer`,
    cloud: smart.serviceIsComplete ? `${smart.serviceHost} · ${smart.service.model}` : 'Un servizio online scelto da te',
  };
  const chosen = choiceOf(smart);
  const rows = Object.entries(choices).filter(([kind]) => kind !== 'device' || gemma.isSupported).map(([kind, c]) => `<button class="list-item multiline" role="radio" aria-checked="${kind === chosen}" data-action="smart-engine"${data({ kind })}>
    ${formIcon(c.icon)}<span class="li-text"><strong>${esc(c.title)}</strong><small>${esc(subtitles[kind])}</small></span>${kind === recommended ? pill('Consigliato', { color: 'var(--tertiary)' }) : ''}
    <span class="radio ${kind === chosen ? 'on' : ''}"></span></button>`);
  return listGroup(rows, { footer, attrs: ' role="radiogroup" aria-label="Chi legge il registro"' });
}

/** Come sta il motore scelto e, sotto, ciò che si può fare. */
const statusCell = (iconName, title, detail, { problem = false, progress = null, buttons = [] } = {}) => `<div class="list-item smart-status" data-key="smart-status"><div class="row gap-16">
    ${formIcon(iconName, problem ? 'var(--error)' : 'var(--primary)')}<span class="li-text"><strong>${esc(title)}</strong>${detail ? `<small>${esc(detail)}</small>` : ''}</span></div>
  ${progress == null ? '' : wavyProgress(progress, 1, { label: title })}${buttons.length ? `<div class="smart-status-buttons">${buttons.join('')}</div>` : ''}</div>`;
const statusButton = (title, action, style = 'tonal', { disabled = false } = {}) => `<button class="btn ${style}" data-action="${action}"${disabled ? ' disabled' : ''}>${esc(title)}</button>`;

/** A che punto è il modello: `missing` (da scaricare, con `failed` se l'ultima volta non è riuscito), `arriving` o `ready`. */
export function gemmaInstall(gemma) {
  const { state } = gemma;
  const amount = `${sizeText(state.bytes)} di ${sizeText(gemmaFile.bytes)}`;
  switch (state.type) {
    case 'downloading':
      return { type: 'arriving', title: 'Scarico Gemma 4…', progress: gemma.progress, detail: `${amount}. Tieni aperta BCW: se la chiudi, il download riprende da qui.` };
    case 'checking': return { type: 'arriving', title: 'Controllo il file…', progress: 1, detail: 'Ci vuole meno di un minuto.' };
    case 'ready': return { type: 'ready', title: 'Gemma 4 è pronto', detail: `${sizeText(gemmaFile.bytes)} in questo browser` };
    default: {
      const failed = state.type === 'failed';
      return {
        type: 'missing', failed, title: failed ? 'Riprova' : state.bytes > 0 ? 'Riprendi il download' : 'Scarica Gemma 4',
        detail: failed ? state.message : `${sizeText(gemmaFile.bytes - state.bytes)}, una volta sola`,
      };
    }
  }
}

/** Lo stato di Gemma; nelle Impostazioni con i suoi comandi, nell'introduzione li ha la pagina. */
export function gemmaStatus(ctx, { actions }) {
  const { smart } = ctx.model;
  const { gemma } = smart;
  const install = gemmaInstall(gemma);
  const buttons = [];
  const remove = statusButton('Elimina Gemma 4', 'gemma-delete', 'text danger-text');
  if (install.type === 'missing') {
    if (actions) buttons.push(statusButton(install.title, 'gemma-download', 'filled'), gemma.state.bytes > 0 ? remove : '');
    return statusCell(install.failed ? 'alertCircle' : 'download', install.failed ? 'Non si è scaricato' : 'Da scaricare', install.detail, { problem: install.failed, buttons });
  }
  if (install.type === 'arriving') {
    if (actions && gemma.state.type === 'downloading') buttons.push(statusButton('Ferma', 'gemma-cancel'));
    return statusCell('download', install.title, install.detail, { progress: install.progress, buttons });
  }
  if (actions) buttons.push(remove);
  if (smart.isPaused) {
    if (actions) buttons.unshift(statusButton('Riprendi lo stesso', 'smart-ignore-power'));
    return statusCell('leaf', 'In pausa', smart.power.isLowBattery
      ? 'La batteria è quasi scarica: Gemma 4 riprende da solo quando la ricarichi, intanto lavorano le regole.'
      : 'Il computer sembra in risparmio energetico: Gemma 4 riprende da solo quando finisce, intanto lavorano le regole.', { buttons });
  }
  const error = smart.errorOf(gemma.id);
  return statusCell(error ? 'alertCircle' : 'checkCircle', error ? 'Non ha risposto' : install.title, error ?? install.detail, { problem: error != null, buttons });
}

export const slowNote = (gemma) => (gemma.isSlow ? 'Questo browser non usa la scheda grafica: una risposta può volere un minuto o più.' : '');

const SERVICE = 'smart-service';
const TESTING = 'smart-testing';

function serviceStatus(ctx) {
  const { smart } = ctx.model;
  const remove = statusButton('Elimina la chiave', 'service-delete', 'text danger-text');
  if (!smart.serviceIsComplete) return statusCell('key', 'Manca la chiave', 'Non resta salvata in questo browser: finché non la riscrivi lavorano le regole.', { problem: true, buttons: [statusButton('Scrivi la chiave', 'service-edit', 'filled'), remove] });
  const testing = ctx.app.viewState.has(TESTING);
  const buttons = [statusButton('Modifica', 'service-edit'), statusButton(testing ? 'Provo…' : 'Prova', 'service-test', 'tonal', { disabled: testing }), remove];
  // Il consenso di una versione che mandava meno cose non basta più.
  if (!smart.hasConsent) return statusCell('info', 'È cambiato cosa esce dal browser', 'Finché non lo rivedi lavorano le regole.', { problem: true, buttons: [statusButton('Rivedi cosa esce', 'service-consent', 'filled'), buttons[0], remove] });
  const error = errorOf(smart);
  return statusCell(error ? 'alertCircle' : 'cloud', error ? 'Il servizio non ha risposto' : smart.serviceHost, error ?? 'I testi che servono vanno lì, senza passare da BCW.', { problem: error != null, buttons });
}

const sentences = (...texts) => texts.filter(Boolean).join(' ');

/** Impostazioni › Funzioni intelligenti › Modello: la scelta, come sta quello scelto con i suoi comandi e che cosa cambia con un modello. */
function modelPane(ctx) {
  const { smart, plus } = ctx.model;
  if (!plus.isUnlocked) return plusInvite();
  const { gemma } = smart;
  const chosen = choiceOf(smart);
  const unsupported = gemma.isSupported ? '' : isComputer()
    ? 'Questo browser non può usare un modello suo: ne serve uno aggiornato, con almeno 4 GB di memoria.'
    : "Un modello sul dispositivo qui funziona solo sui computer; sui telefoni c'è nell'app di BCW per Android.";
  const parts = [engineChoices(ctx, sentences(unsupported, smart.shared && chosen === 'rules' ? 'Ciò che capisce un modello sugli altri dispositivi del tuo account BCW arriva anche qui.' : ''))];
  const shares = smart.shared ? 'Ciò che capisce arriva agli altri dispositivi del tuo account BCW, senza i testi.' : '';
  if (chosen === 'device') {
    parts.push(listGroup([gemmaStatus(ctx, { actions: true })], {
      footer: sentences('È un modello libero di Google, ridotto da BCW alle parole che servono in italiano. Lavora solo mentre BCW è aperta, con circa 2 GB di memoria.', slowNote(gemma), shares),
    }));
  } else if (chosen === 'cloud') {
    parts.push(listGroup([serviceStatus(ctx)], {
      footer: sentences(`Valgono le condizioni, l'età minima e i prezzi del servizio. La chiave resta ${smart.service.keepsKey ? 'in questo browser, non cifrata' : 'solo finché BCW è aperta'}; la prova manda una frase d'esempio, non i tuoi dati.`, shares),
    }));
  }
  // Con le regole o il servizio Gemma resta nel browser: chi non lo vuole più riprende lo spazio da qui.
  if (chosen !== 'device' && gemma.state.bytes > 0) parts.push(listGroup([actionRow('Elimina Gemma 4', `Non lo usi e occupa ${sizeText(gemma.state.bytes)}`, 'gemma-delete', 'trash', { destructive: true })]));
  return `${parts.join('')}<div class="stack gap-12">${modelReadingPreview(chosen !== 'rules')}${modelExtras()}</div>`;
}

export const smartSubpanes = { 'smart-model': { title: 'Modello', parent: 'smart', render: modelPane } };

// MARK: - Servizio con la chiave dell'utente

/** Prima i dati del servizio (`edits`), poi il consenso: cosa gli arriva e cosa no. */
export function openService(ctx, { edits }) {
  const { smart } = ctx.model;
  const s = { step: edits ? 'edit' : 'consent', ...smart.service, error: null };
  ctx.app.viewState.set(SERVICE, s);
  ctx.openSheet({
    id: SERVICE,
    onClose: () => ctx.app.viewState.delete(SERVICE),
    render: (c) => (s.step === 'edit' ? serviceForm(s) : serviceConsent(c)),
  });
}

function serviceForm(s) {
  const field = (name, label, attrs) => `<label class="field"><span class="field-label">${label}</span><input class="text-input" value="${esc(s[name])}" data-input="service-input" data-field="${name}" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" ${attrs}></label>`;
  return {
    title: 'Il tuo servizio', size: 'medium',
    body: `<form class="stack gap-14 sheet-pad" data-submit="service-save">
      <p class="body-text">Va bene qualsiasi servizio con API compatibili con quelle di OpenAI, se accetta richieste dai siti web. Indirizzo, nome del modello e chiave li trovi nel suo sito.</p>
      ${field('address', 'Indirizzo delle API', 'type="url" inputmode="url" placeholder="https://…/v1"')}
      ${field('model', 'Modello', 'type="text"')}
      ${field('key', 'Chiave', 'type="password"')}
      ${listGroup([`<label class="list-item form-row toggle-row multiline">${formIcon('key')}<span class="li-text"><strong>Ricorda la chiave</strong><small>In questo browser, non cifrata. Spento, la riscrivi a ogni apertura</small></span>${toggle(s.keepsKey, 'service-keep', { label: 'Ricorda la chiave' })}</label>`])}
      ${s.error ? statusBanner(s.error, 'alertCircle') : ''}
      <button class="btn filled m wide" type="submit">Continua</button></form>`,
  };
}

function serviceConsent(ctx) {
  const host = esc(ctx.model.smart.serviceHost);
  return {
    title: 'Cosa esce dal browser', size: 'medium',
    body: `<div class="stack gap-14 sheet-pad smart-consent">
      <h3>Mandare i testi a ${host}?</h3>
      <p>Escono dal browser i testi degli avvisi dell'agenda che le regole non capiscono, il titolo e le frasi con una data delle comunicazioni che apri (anche degli allegati), gli argomenti delle prove, i nomi delle materie e, quando lo chiedi tu, le parole che cerchi e in quali ore si è svolta ogni materia. A volte contengono nomi di persone.</p>
      <p>Non escono mai i voti, i file interi e le credenziali di Classeviva.</p>
      <p>Quello che il servizio fa dei testi dipende dalle sue condizioni: leggile, soprattutto se è gratuito, e controlla l'età minima.</p></div>`,
    footer: '<button class="btn text" data-action="sheet-close">Annulla</button><button class="btn filled" data-action="service-accept">Accetto</button>',
  };
}

/** Una frase d'esempio al servizio: dice subito se la chiave va bene e se accetta richieste da un sito. */
async function testService(ctx) {
  const { smart } = ctx.model;
  if (ctx.app.viewState.has(TESTING)) return;
  ctx.app.viewState.set(TESTING, true);
  ctx.update();
  try {
    await smart.testService();
    ctx.toast('Il servizio funziona.', 'checkCircle');
  } catch (error) {
    if (!(error instanceof EngineError)) throw error;
    ctx.confirm({ title: 'Il servizio non va', message: error.message, confirmLabel: 'OK', cancelLabel: null });
  } finally {
    ctx.app.viewState.delete(TESTING);
    ctx.update();
  }
}

// MARK: - La pagina

const note = (iconName, text) => `<span class="smart-reader-note">${icon(iconName)}<span>${esc(text)}</span></span>`;

/** Il riquadro grande in cima: si tocca tutto. */
const bigCard = ({ label, title, iconName, body, button }, attrs) => `<button class="smart-reader" ${attrs}>
    <span class="smart-reader-top"><span class="grow"><small>${esc(label)}</small><strong>${esc(title)}</strong></span><span class="shaped">${shape('cookie12Sided')}${icon(iconName)}</span></span>
    ${body}<span class="smart-reader-action">${esc(button)}${icon('chevronRight')}</span></button>`;

/** Senza BCW+, dove serve, al posto del motore c'è l'invito: sotto si vede che cosa si sblocca (come in BCW per Android). */
const plusInvite = () => bigCard({
  label: 'Si sbloccano con', title: 'BCW+', iconName: 'lock', button: 'Scopri BCW+', body: note('checkCircle', `Un pagamento unico di ${PLUS_PRICE}, niente abbonamenti`),
}, 'data-action="plus-sheet" data-key="smart-invite"');

/** Il motore scelto e come sta: tutto il riquadro apre Modello. */
function readerCard(ctx) {
  const { smart } = ctx.model;
  const chosen = choiceOf(smart);
  const status = () => {
    if (chosen === 'rules') return note('checkCircle', 'Fanno tutto da sole, senza scaricare niente');
    if (chosen === 'cloud' && !smart.hasConsent) return note('info', smart.serviceIsComplete ? 'Rivedi cosa esce dal browser: intanto lavorano le regole' : 'Manca la chiave: intanto lavorano le regole');
    if (chosen === 'device') {
      const install = gemmaInstall(smart.gemma);
      if (install.type === 'missing') return note(install.failed ? 'alertCircle' : 'download', `${install.failed ? 'Non si è scaricato' : 'Da scaricare'}: intanto lavorano le regole`);
      if (install.type === 'arriving') return note('download', 'Si sta scaricando: intanto lavorano le regole') + wavyProgress(install.progress, 1, { decorative: true });
      if (smart.isPaused) return note('leaf', `In pausa con ${pauseReason(smart)}: intanto lavorano le regole`);
    }
    const error = errorOf(smart);
    if (error) return note('alertCircle', error);
    return chosen === 'cloud' ? note('cloud', `I testi che servono vanno a ${smart.serviceHost}`) : note('checkCircle', 'Pronto. I testi non escono dal computer');
  };
  return bigCard({
    label: 'Legge il registro', title: choices[chosen].name, iconName: choices[chosen].icon, button: chosen === 'rules' ? 'Aggiungi un modello' : 'Cambia', body: status(),
  }, 'data-action="settings-sub" data-pane="smart-model" data-key="smart-reader"');
}

/**
 * Ciò che BCW fa leggendo il registro, nelle Impostazioni (`name` e un esempio, `label` e `example`) e nell'introduzione
 * (`title` e `detail`).
 */
export const SMART_FEATURES = [
  { key: 'smartEvents', icon: 'test', name: 'Verifiche e compiti', label: 'Verifica', example: 'Orale su Dante', title: 'Riconosci verifiche e compiti', detail: 'Anche se il docente li segna come eventi' },
  { key: 'smartSummary', icon: 'sparkles', name: 'Riassunto del giorno', label: 'Domani', example: 'Solo due compiti', title: 'Riassunto della giornata', detail: 'Verifiche, compiti, eventi e voti in poche frasi' },
  { key: 'smartSearch', icon: 'search', name: 'Ricerca con le frasi', label: 'Cerca', example: 'voti sotto il 6', title: 'Ricerca con le frasi', detail: 'Per esempio "voti sotto il 6"' },
  { key: 'smartNotices', icon: 'hourglass', name: 'Scadenze in Bacheca', label: 'Entro venerdì', example: 'Modulo firmato', title: 'Scadenze delle comunicazioni', detail: 'Moduli, pagamenti e appuntamenti da ricordare' },
  { key: 'smartStudy', icon: 'target', name: 'Cosa studiare', label: 'Oggi', example: 'Ripassa Dante', title: 'Cosa studiare', detail: 'Lezioni, materiale e un piano fino alla verifica' },
  { key: 'smartForecast', icon: 'trendingUp', name: 'Media prevista', label: 'A giugno', example: 'da 7,2 a 7,6', title: 'Previsione della media', detail: 'Dove può arrivare a fine periodo' },
];

/** Una funzione: accesa ha il suo colore, e l'esempio si legge bene. Si tocca tutto il riquadro; `locked`: ha un lucchetto e porta a BCW+. */
function featureTile(prefs, { key, icon: iconName, name, label, example }, locked) {
  const content = (trailing) => `<span class="smart-tile-top">${icon(iconName)}${trailing}</span><strong>${esc(name)}</strong>
  <span class="smart-tile-example"><small>${esc(label)}</small><span>${esc(example)}</span></span>`;
  if (locked) return `<button class="smart-tile locked" data-action="plus-sheet" data-key="tile-${key}">${content(icon('lock', { cls: 'smart-tile-lock' }))}</button>`;
  return `<label class="smart-tile ${prefs.get(key) ? 'on' : ''}" data-key="tile-${key}">${content(toggle(prefs.get(key), 'pref-smart', { label: name, params: { key } }))}</label>`;
}

export function smartPane(ctx) {
  const p = ctx.prefs;
  const locked = !ctx.model.plus.isUnlocked;
  const corrected = locked ? 0 : p.eventCorrections.size;
  return `${locked ? plusInvite() : readerCard(ctx)}<section class="list-section smart-features"><h3 class="list-header">Che cosa ${locked ? 'fanno' : 'fa'} per te</h3>
      <div class="smart-tiles">${SMART_FEATURES.map((feature) => featureTile(p, feature, locked)).join('')}</div>
      <p class="list-footer">Gli esempi sono inventati.${locked ? '' : ' Il registro non cambia, e se BCW sbaglia un evento lo correggi tenendolo premuto o con il tasto destro.'}</p></section>${
    corrected ? listGroup([actionRow('Togli le tue correzioni', corrected === 1 ? '1 evento corretto da te' : `${corrected} eventi corretti da te`, 'smart-clear-corrections', 'arrowUturn')]) : ''}`;
}

/** Cosa va rifatto cambiando un'opzione. */
const afterChange = {
  smartEvents: (model) => model.rescheduleReminders(),
  smartNotices: (model) => model.remindersChanged(),
  smartSummary: (model) => model.smart.refresh(),
};

export const smartSettingsActions = {
  'pref-smart': (ctx, el) => {
    ctx.prefs.set(el.dataset.key, el.checked);
    afterChange[el.dataset.key]?.(ctx.model);
  },
  'smart-clear-corrections': (ctx) => {
    ctx.prefs.clearEventCorrections();
    ctx.model.rescheduleReminders();
    ctx.toast('Correzioni tolte.', 'arrowUturn');
  },
  'smart-engine': (ctx, el) => {
    const { smart } = ctx.model;
    if (el.dataset.kind !== 'cloud' || smart.hasConsent) smart.choose(el.dataset.kind);
    else openService(ctx, { edits: !smart.serviceIsComplete });
  },
  'smart-ignore-power': (ctx) => ctx.model.smart.power.ignore(),

  // Gemma
  'gemma-download': (ctx) => {
    const { gemma } = ctx.model.smart;
    if (!isMetered()) return void gemma.startDownload();
    ctx.confirm({
      title: 'Scaricare con questa rete?', message: `Gemma 4 pesa ${sizeText(gemmaFile.bytes)} e questa connessione ha un limite di dati.`, confirmLabel: 'Scarica',
      onConfirm: () => gemma.startDownload(),
    });
  },
  'gemma-cancel': (ctx) => ctx.model.smart.gemma.cancelDownload(),
  'gemma-delete': async (ctx) => {
    await ctx.model.smart.gemma.delete();
    ctx.toast('Gemma 4 eliminato.', 'trash');
  },

  // Servizio
  'service-edit': (ctx) => openService(ctx, { edits: true }),
  'service-consent': (ctx) => openService(ctx, { edits: false }),
  'service-test': (ctx) => testService(ctx),
  'service-delete': (ctx) => {
    ctx.model.smart.deleteService();
    ctx.toast('Chiave eliminata.', 'trash');
  },
  'service-input': (ctx, el) => {
    const s = ctx.app.viewState.get(SERVICE);
    s[el.dataset.field] = el.value;
    s.error = null;
  },
  'service-keep': (ctx, el) => { ctx.app.viewState.get(SERVICE).keepsKey = el.checked; },
  'service-save': (ctx) => {
    const s = ctx.app.viewState.get(SERVICE);
    const { smart } = ctx.model;
    if (!serviceBase(s.address)) s.error = "L'indirizzo non è valido: deve cominciare con https.";
    else if (!isComplete(s)) s.error = 'Servono anche il modello e la chiave.';
    if (s.error) return;
    smart.saveService(s);
    if (!smart.hasConsent) {
      s.step = 'consent';
      return;
    }
    smart.choose('cloud');
    ctx.closeSheet();
    testService(ctx);
  },
  'service-accept': (ctx) => {
    ctx.model.smart.acceptService();
    ctx.closeSheet();
    testService(ctx);
  },
};
