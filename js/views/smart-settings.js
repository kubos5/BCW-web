// Impostazioni › Funzioni intelligenti (4.2, come in BCW per Android): che cosa ricava BCW dai testi del
// registro e chi aiuta le regole, un modello su questo computer o un servizio con la chiave dell'utente.
// A che punto è il modello e il foglio del servizio servono anche all'introduzione.

import { listGroup, listItem, statusBanner, toggle, wavyProgress } from '../components.js';
import { data } from '../dom.js';
import { icon } from '../icons.js';
import { EngineKind } from '../smart/engine/assistant.js';
import { CloudModel, EngineError, isComplete, serviceBase } from '../smart/engine/cloud.js';
import { gemmaFile, isComputer } from '../smart/engine/gemma.js';
import { esc, isMetered } from '../util.js';

const formIcon = (name, color) => `<span class="form-icon"${color ? ` style="color:${color}"` : ''}>${icon(name)}</span>`;

export const sizeText = (bytes) => (bytes < 1e9 ? `${Math.floor(bytes / 1e6)} MB` : `${(bytes / 1e9).toLocaleString('it-IT', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} GB`);

/** Riga con un'azione e una spiegazione sotto. */
const actionRow = (title, subtitle, action, iconName, { destructive = false, disabled = false } = {}) => listItem({
  title, subtitle, action, disabled, leading: formIcon(iconName), cls: `form-button multiline ${destructive ? 'danger' : ''}`,
});

// MARK: - Motore

/** Si può scegliere un modello su questo dispositivo? Sui telefoni no: chiuderebbero la pagina. */
export const offersGemma = () => isComputer();

const kindIcons = { rules: 'tune', device: 'memory', cloud: 'cloud' };

/** Una riga per scegliere chi aiuta le regole; `badge`: una pillola prima del cerchio. */
export const engineChoice = (smart, kind, title, subtitle, badge = '') => `<button class="list-item multiline" role="radio" aria-checked="${smart.chosen === kind}" data-action="smart-engine"${data({ kind })}>
  ${formIcon(kindIcons[kind])}<span class="li-text"><strong>${esc(title)}</strong><small>${esc(subtitle)}</small></span>${badge}
  <span class="radio ${smart.chosen === kind ? 'on' : ''}"></span></button>`;

function engineSection(ctx) {
  const { smart } = ctx.model;
  const subtitles = {
    rules: 'Nessun modello, niente da scaricare',
    device: 'I testi non escono dal computer',
    cloud: smart.serviceIsComplete ? `${smart.serviceHost} · ${smart.service.model}` : 'Un servizio online scelto da te',
  };
  const kinds = Object.keys(EngineKind).filter((kind) => kind !== 'device' || offersGemma() || smart.chosen === 'device');
  const rows = kinds.map((kind) => engineChoice(smart, kind, EngineKind[kind].title, subtitles[kind]));
  const sharing = smart.shared
    ? 'Ciò che capisce arriva agli altri dispositivi del tuo account BCW, senza i testi: con le regole vedi le risposte del loro modello.'
    : 'La scelta vale solo per questo browser.';
  return listGroup(rows, {
    header: 'Motore',
    footer: `Le regole fanno già tutto da sole. Un modello in più legge gli avvisi scritti in modo strano, cerca per significato, accorcia i nomi delle materie e ricava l'orario. ${sharing}`,
  }) + (smart.chosen === 'device' ? gemmaSection(ctx) : smart.chosen === 'cloud' ? serviceSection(ctx) : '');
}

/**
 * A che punto è il modello, con gli stessi testi nelle Impostazioni e nell'introduzione: `missing` (da scaricare, con
 * `failed` se l'ultima volta non è riuscito), `arriving` o `ready`.
 */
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

export const downloadCell = ({ title, progress, detail }) => `<div class="list-item download-cell" data-key="gemma-download"><strong>${esc(title)}</strong>${wavyProgress(progress, 1, { label: title })}<small>${esc(detail)}</small></div>`;

function gemmaSection(ctx) {
  const { smart } = ctx.model;
  const { gemma } = smart;
  if (!gemma.isSupported) {
    return listGroup([listItem({
      title: isComputer() ? 'Questo browser non può usare un modello' : 'Il modello funziona solo sui computer', cls: 'multiline', leading: formIcon('info'),
      subtitle: isComputer() ? 'Serve un browser aggiornato e almeno 4 GB di memoria. BCW continua con le regole.' : "Sui telefoni c'è nell'app di BCW per Android. Qui BCW continua con le regole.",
    })], { header: 'Gemma 4' });
  }
  const install = gemmaInstall(gemma);
  const rows = [];
  if (install.type === 'missing') rows.push(actionRow(install.title, install.detail, 'gemma-download', 'download'));
  else if (install.type === 'arriving') rows.push(downloadCell(install));
  else rows.push(listItem({ title: install.title, subtitle: install.detail, leading: formIcon('checkCircle', 'var(--primary)'), cls: 'multiline' }));
  if (gemma.state.type === 'downloading') rows.push(listItem({ title: 'Ferma', action: 'gemma-cancel', leading: formIcon('x'), cls: 'form-button' }));
  if (gemma.isReady || (install.type === 'missing' && gemma.state.bytes > 0)) {
    rows.push(actionRow('Elimina Gemma 4', `Libera ${sizeText(gemma.state.bytes)}`, 'gemma-delete', 'trash', { destructive: true }));
  }
  const note = gemma.isReady
    ? 'Lavora sul tuo computer, solo mentre BCW è aperta, e al lavoro usa circa 2 GB di memoria.'
    : "Un modello libero di Google, ridotto da BCW alle parole che servono in italiano: lo stesso dell'app per Android. Scaricato una volta, lavora sul tuo computer.";
  const speed = gemma.isSlow ? ' Questo browser non usa la scheda grafica: una risposta può volere un minuto o più.' : '';
  return listGroup(rows, { header: 'Gemma 4', footer: smart.errorOf(gemma.id) ?? note + speed });
}

// MARK: - Servizio con la chiave dell'utente

const SERVICE = 'smart-service';
const TESTING = 'smart-testing';

function serviceSection(ctx) {
  const { smart } = ctx.model;
  const host = smart.serviceHost;
  const testing = ctx.app.viewState.has(TESTING);
  const rows = [];
  // Il consenso di una versione che mandava meno cose non basta più: finché non si rivede lavorano le regole.
  if (smart.serviceIsComplete && !smart.hasConsent) rows.push(actionRow('Rivedi cosa esce dal browser', 'È cambiato: fino ad allora lavorano le regole', 'service-consent', 'info'));
  const missingKey = !smart.serviceIsComplete;
  rows.push(listItem({
    title: 'Indirizzo, modello e chiave', subtitle: missingKey ? 'Manca la chiave: scrivila di nuovo' : `${host} · ${smart.service.model}`, action: 'service-edit', leading: formIcon('key'), cls: 'multiline',
    trailing: icon('chevronRight', { cls: 'trailing-icon' }),
  }));
  if (smart.hasConsent) rows.push(actionRow(testing ? 'Provo il servizio…' : 'Prova il servizio', "Manda una frase d'esempio, non i tuoi dati", 'service-test', 'send', { disabled: testing }));
  rows.push(listItem({ title: 'Elimina la chiave', action: 'service-delete', leading: formIcon('trash'), cls: 'form-button danger' }));
  const where = smart.service.keepsKey ? 'La chiave resta in questo browser, non cifrata, e non si sincronizza.' : 'La chiave resta solo finché BCW è aperta.';
  return listGroup(rows, {
    header: 'Il tuo servizio',
    footer: (missingKey ? null : smart.errorOf(new CloudModel(smart.service).id))
      ?? `BCW parla direttamente con ${host}: valgono le sue condizioni, la sua età minima e i suoi prezzi. ${where}`,
  });
}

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

export function smartPane(ctx, { section, toggleRow }) {
  const p = ctx.prefs;
  const option = (key, title, iconName) => toggleRow(title, p.get(key), 'pref-smart', { iconName, params: { key } });
  const corrected = p.eventCorrections.size;
  const events = [option('smartEvents', 'Riconosci verifiche e compiti', 'test')];
  if (corrected) events.push(actionRow('Togli le tue correzioni', corrected === 1 ? '1 evento corretto da te' : `${corrected} eventi corretti da te`, 'smart-clear-corrections', 'arrowUturn'));
  return engineSection(ctx)
    + section(events, { header: 'Agenda', footer: 'BCW legge il testo degli eventi e li mostra per quello che sono, con una piccola icona accanto al titolo. Sul registro non cambia nulla. Per correggerne uno tienilo premuto, o aprine il menu con il tasto destro.' })
    + section([option('smartSearch', 'Capisci le frasi', 'search')], { header: 'Ricerca', footer: 'Con le frasi puoi scrivere "verifiche di matematica a gennaio" o "voti sotto il 6", anche con qualche errore di battitura. Spenta, cerca il testo così com\'è.' })
    + section([option('smartNotices', 'Trova le scadenze', 'hourglass')], { header: 'Bacheca', footer: 'Quando apri una comunicazione BCW cerca nel testo e negli allegati moduli, pagamenti, adesioni e appuntamenti, e ti propone di ricordarli. Quelle da leggere non vengono aperte da sole.' })
    + section([
      option('smartSummary', 'Riassunto della giornata', 'sparkles'), option('smartStudy', 'Cosa studiare e piano di studio', 'target'), option('smartForecast', 'Previsione della media', 'trendingUp'),
    ], { header: 'Studio', footer: 'Il riassunto racconta verifiche, compiti, eventi e voti del giorno. "Cosa studiare" raccoglie lezioni e materiale dall\'ultima verifica della materia; il piano, in Tu, distribuisce lo studio nei giorni prima.' });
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
