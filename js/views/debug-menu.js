// Impostazioni › Debug (4.1, come il menu di debug dell'app e di BCW per Android), di serie nascosto:
// si mostra da Impostazioni › Generale › BCW+ › "Mostra il menu di debug" o con 7 tocchi su "Versione".
// Prove dell'interfaccia (BCW+ simulata, ora simulata, rete lenta o assente), schermate da aprire
// (introduzione da un passaggio, note di rilascio, errore in cima alla pagina), modello delle funzioni
// intelligenti (`debug-model.js`), notifiche di prova e
// diagnostica da copiare. Le prove sono in `js/debug.js` e cambiano solo come BCW si mostra: niente
// arriva a Classeviva o al server BCW. Rispetto all'app mancano ciò che il web non ha (widget,
// attività in diretta, aggiornamento in background, avviso delle versioni nuove) e le animazioni lente
// (nel browser ci sono gli strumenti per sviluppatori).

import { select } from '../components.js';
import { DebugOverrides, DebugNetwork, DebugPlus } from '../debug.js';
import { NewsKind } from '../prefs.js';
import { News } from '../news.js';
import { Reminders } from '../reminders.js';
import { TimeOfDay } from '../timetable.js';
import { Proxy } from '../api.js';
import { BCWServer } from '../cloud.js';
import { VERSION } from '../updates.js';
import { SmartDebug } from '../smart/engine/tuning.js';
import { EngineKind } from '../smart/engine/assistant.js';
import { debugModelActions, modelSection } from './debug-model.js';

/** I passaggi dell'introduzione, nello stesso ordine dell'app (`ORDER` in `js/onboarding.js`). */
const ONBOARDING_STEPS = [
  ['welcome', 'Benvenuto'], ['colors', 'Colori'], ['interface', 'Interfaccia'], ['dashboard', 'Dashboard'],
  ['features', 'Funzioni'], ['notifications', 'Notifiche'], ['smart', 'Funzioni intelligenti'], ['model', 'Modello'],
  ['classeviva', 'Classeviva'], ['bcw', 'Account BCW'], ['timetable', 'Orario'], ['done', 'Fine'],
];

const TEST_NOTIFICATIONS = [...Object.values(NewsKind).map((k) => [k.id, k.title]), ['reminder', 'Promemoria']];

const debugState = (ctx) => ctx.state('debug', { step: 'colors', kind: 'grades' });

/** Da dove arrivano i compiti del modulo Compiti (`ClassevivaClient.homeworkRoute`). */
function homeworkRoute(model) {
  if (model.isDemo) return 'Demo';
  const route = model.client?.homeworkRoute;
  if (route === 'app') return "API dell'app";
  if (route === 'siteToken') return 'Sito con il token';
  if (route === 'siteSession') return 'Sito con la sessione';
  return 'Nessuna risposta';
}

function accountKind(model) {
  if (model.isDemo) return 'Demo';
  const count = model.accounts.length;
  if (model.isCloud) return `Account BCW · ${count} Classeviva`;
  return count ? `Classeviva · ${count}` : 'Nessuno';
}

function permissionLabel() {
  if (!Reminders.supported) return 'Non disponibile';
  return { granted: 'Concesso', denied: 'Negato', default: 'Da chiedere' }[Reminders.permission] ?? Reminders.permission;
}

/** Browser e sistema dal programma utente (niente di personale). */
function systemDescription() {
  const ua = navigator.userAgent;
  const browsers = [
    ['Edge', /Edg(?:e|A|iOS)?\/(\d+)/], ['Opera', /OPR\/(\d+)/], ['Samsung Internet', /SamsungBrowser\/(\d+)/],
    ['Firefox', /(?:Firefox|FxiOS)\/(\d+)/], ['Chrome', /(?:Chrome|CriOS)\/(\d+)/], ['Safari', /Version\/(\d+(?:\.\d+)?).*Safari/],
  ];
  const systems = [
    ['iPadOS', /iPad/], ['iOS', /iPhone|iPod/], ['Android', /Android/], ['Windows', /Windows NT/],
    ['macOS', /Mac OS X|Macintosh/], ['ChromeOS', /CrOS/], ['Linux', /Linux/],
  ];
  const found = browsers.map(([name, re]) => [name, re.exec(ua)?.[1]]).find(([, version]) => version);
  const browser = found ? `${found[0]} ${found[1]}` : 'Browser';
  const system = systems.find(([, re]) => re.test(ua))?.[0] ?? 'Sistema';
  return `${browser} · ${system}`;
}

const isStandalone = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;

/** `h`: i mattoni delle Impostazioni (`section`, `row`, `toggleRow`, `valueRow`, `buttonRow`). */
export function debugPane(ctx, h) {
  const { section, row, toggleRow, valueRow, buttonRow } = h;
  const d = DebugOverrides;
  const model = ctx.model;
  const s = debugState(ctx);
  const minute = d.nowMinute;
  const parts = [];
  if (d.isActive || !SmartDebug.isDefault) {
    parts.push(section([buttonRow('Togli tutte le prove', 'debug-reset', 'x')], {
      footer: 'Alcune prove sono attive: BCW non si comporta come al solito.',
    }));
  }
  // Sul sito ufficiale con BCW+ in vendita non c'è: il menu è di tutti e le prove lì non valgono.
  if (!model.plus.isEnforced) {
    parts.push(section([
      row('BCW+', select(Object.entries(DebugPlus), d.plus, 'debug-plus', { label: 'BCW+' }), { iconName: 'workspacePremium' }),
      buttonRow('Schermata di BCW+', 'plus-sheet', 'euro'),
    ], {
      header: 'BCW+',
      footer: `${model.plus.official ? 'Questo è il sito ufficiale, ma BCW+ non è ancora accesa: è tutto sbloccato.' : 'Questa copia di BCW ha tutto sbloccato.'} Le altre due scelte la fanno sembrare il sito ufficiale: senza BCW+ orario e funzioni intelligenti sono bloccati e il pagamento è finto (serve un account BCW, come per quello vero). Al server non arriva nulla.`,
    }));
  }
  parts.push(section([
    row('Introduzione da', select(ONBOARDING_STEPS, s.step, 'debug-step', { label: 'Introduzione da' }), { iconName: 'school' }),
    buttonRow("Apri l'introduzione", 'ob-replay', 'presentation', { params: { from: s.step } }),
    buttonRow('Note di rilascio', 'release-notes', 'newReleases'),
    buttonRow('Errore in cima alla pagina', 'debug-error', 'alertTriangle'),
  ], {
    header: 'Schermate',
    footer: "L'introduzione si chiude con \"Salta\" senza cambiare nulla. L'errore compare in cima a Dashboard e Voti fino al prossimo aggiornamento.",
  }));
  parts.push(section([
    toggleRow('Ora simulata', minute != null, 'debug-now', {
      iconName: 'schedule', subtitle: minute != null ? `L'orario fa come se fossero le ${TimeOfDay.string(minute)}` : "Ora vera nell'orario",
    }),
    minute != null
      ? row('Ora', `<input class="text-input time" type="time" value="${TimeOfDay.string(minute)}" data-change="debug-now-minute" aria-label="Ora simulata">`, { iconName: 'clock' })
      : '',
  ], {
    header: 'Interfaccia',
    footer: "L'ora simulata vale per l'orario (evento in corso, card \"Adesso\", linea dell'ora e giorno predefinito). Vale finché la pagina resta aperta.",
  }));
  parts.push(modelSection());
  parts.push(section([
    row('Rete', select(Object.entries(DebugNetwork), d.network, 'debug-network', { label: 'Rete' }), { iconName: 'wifiOff' }),
    buttonRow('Aggiorna tutto', 'debug-refresh', 'refresh', { disabled: model.isRefreshing }),
    buttonRow('Svuota la cache e aggiorna', 'debug-clear-cache', 'trash'),
    valueRow('Compiti da', homeworkRoute(model), { iconName: 'listUnchecked' }),
    toggleRow('Demo come genitore', d.demoParent, 'debug-demo-parent', {
      iconName: 'users', subtitle: 'Per provare le giustificazioni online in Assenze e ritardi',
    }),
  ], {
    header: 'Rete e dati',
    footer: 'La rete simulata vale per le richieste a Classeviva, anche nella demo: lenta per vedere i caricamenti, assente per i dati salvati e gli errori. Vale finché la pagina resta aperta. La demo come genitore resta in questo browser.',
  }));
  parts.push(section([
    valueRow('Permesso', permissionLabel(), { iconName: 'bellActive' }),
    valueRow('Promemoria in programma', String(Reminders.scheduledCount()), { iconName: 'calendarClock' }),
    row('Notifica di prova', select(TEST_NOTIFICATIONS, s.kind, 'debug-kind', { label: 'Notifica di prova' }), { iconName: 'bell' }),
    buttonRow('Invia tra 5 secondi', 'debug-send', 'send'),
    buttonRow('Rendi nuove le ultime novità', 'debug-forget-news', 'history'),
    buttonRow('Ripianifica i promemoria', 'debug-reschedule', 'repeat'),
  ], {
    header: 'Notifiche',
    footer: "La notifica di prova arriva anche con BCW aperta, se la pagina resta aperta. \"Rendi nuove le ultime novità\" dimentica l'ultimo elemento visto di ogni tipo: al prossimo aggiornamento torna come novità (non nella demo).",
  }));
  parts.push(section([
    valueRow('Versione', VERSION, { mono: true, iconName: 'info' }),
    valueRow('Browser', systemDescription(), { iconName: 'globe' }),
    valueRow('Accesso', accountKind(model), { iconName: 'userCircle' }),
    buttonRow('Copia la diagnostica', 'debug-copy', 'copy'),
  ], {
    header: 'Diagnostica',
    footer: 'La diagnostica copiata non contiene nomi, indirizzi, credenziali né dati di Classeviva: si può incollare in una segnalazione su GitHub.',
  }));
  return parts.join('');
}

/** Chi risponde, senza dire quale servizio online. */
function smartAtWork(smart) {
  if (smart.isPaused) return 'in pausa con il risparmio energetico';
  const generator = smart.generator();
  return generator ? `al lavoro ${generator.isRemote ? 'il servizio online' : generator.id}` : 'al lavoro solo le regole';
}

function diagnostics(ctx) {
  const model = ctx.model;
  const p = ctx.prefs;
  const proxy = Proxy.isCustom ? 'personalizzato' : (Proxy.defaultFromConfig ? 'predefinito' : 'questo sito');
  const news = Object.keys(NewsKind).filter((kind) => p.newsEnabled(kind)).length;
  return [
    `BCW web ${VERSION}${model.plus.simulates ? ', BCW+ simulata' : ''}`,
    `Browser: ${systemDescription()}${isStandalone() ? ' (app installata)' : ''}`,
    `Finestra: ${window.innerWidth} × ${window.innerHeight}, ${ctx.wide ? 'layout largo' : 'layout del telefono'}`,
    `Accesso: ${accountKind(model)}`,
    `Proxy: ${proxy}, server BCW ${BCWServer.isOfficial ? 'ufficiale' : 'personalizzato'}`,
    `Compiti da: ${homeworkRoute(model)}`,
    `Funzioni intelligenti: ${EngineKind[model.smart.chosen].title}, ${smartAtWork(model.smart)}${SmartDebug.isDefault ? '' : ', domande o parametri cambiati'}`,
    `Scheda Orario: ${p.showsTimetableTab ? 'sì' : 'no'}, tema ${p.get('appearance')}`,
    `Notifiche: permesso ${permissionLabel().toLowerCase()}, novità ${news} tipi, promemoria ${Reminders.scheduledCount()}`,
  ].join('\n');
}

async function copy(ctx, text, message) {
  try {
    await navigator.clipboard.writeText(text);
    ctx.toast(message, 'copy');
  } catch {
    ctx.toast('Impossibile copiare il testo.', 'alertTriangle');
  }
}

/** Tocchi di fila su "Versione" (entro 2 secondi l'uno dall'altro). */
let versionTaps = { count: 0, last: 0 };

export const debugActions = {
  ...debugModelActions,
  // Via di riserva per il menu nascosto: 7 tocchi su "Versione", come le opzioni sviluppatore di Android.
  'version-tap': (ctx) => {
    const now = Date.now();
    const count = now - versionTaps.last < 2000 ? versionTaps.count + 1 : 1;
    versionTaps = { count, last: now };
    if (DebugOverrides.menuVisible) {
      if (count >= 3) ctx.toast('Il menu di debug è già attivo', 'tune');
      return;
    }
    if (count >= 7) {
      versionTaps = { count: 0, last: 0 };
      navigator.vibrate?.(12);
      DebugOverrides.setMenuVisible(true);
      ctx.toast('Menu di debug attivo: lo trovi in fondo alle Impostazioni', 'tune');
    } else if (count >= 3) {
      navigator.vibrate?.(4);
      const left = 7 - count;
      ctx.toast(left === 1 ? 'Ancora 1 tocco per il menu di debug' : `Ancora ${left} tocchi per il menu di debug`, 'tune');
    }
  },
  'debug-menu-visible': (ctx, el) => DebugOverrides.setMenuVisible(el.checked),
  'debug-reset': (ctx) => {
    const parent = DebugOverrides.demoParent;
    DebugOverrides.reset();
    ctx.model.plus.notify();
    ctx.model.smart.power.update();
    if (!SmartDebug.isDefault) {
      SmartDebug.reset();
      ctx.model.smart.refresh();
    }
    if (parent && ctx.model.isDemo) ctx.model.refreshAll();
  },
  // La demo cambia tessera (e codice dell'account): si ricarica tutto.
  'debug-demo-parent': (ctx, el) => {
    DebugOverrides.setDemoParent(el.checked);
    if (ctx.model.isDemo) {
      ctx.model.refreshAll();
      ctx.toast(el.checked ? 'La demo ora è un account genitore' : 'La demo ora è un account studente', 'users');
    }
  },
  'debug-plus': (ctx, el) => {
    DebugOverrides.setPlus(el.value);
    ctx.model.plus.notify();
  },
  'debug-step': (ctx, el) => { debugState(ctx).step = el.value; },
  'debug-error': (ctx) => {
    ctx.model.lastError = 'Errore di prova dal menu di debug.';
    ctx.toast('Errore mostrato in Dashboard e Voti', 'alertTriangle');
  },
  'debug-now': (ctx, el) => {
    DebugOverrides.nowMinute = el.checked ? TimeOfDay.of(new Date()) : null;
  },
  'debug-now-minute': (ctx, el) => {
    const minute = TimeOfDay.parse(el.value);
    if (minute != null) DebugOverrides.nowMinute = minute;
  },
  'debug-network': (ctx, el) => DebugOverrides.setNetwork(el.value),
  'debug-refresh': (ctx) => { ctx.model.refreshAll(); },
  'debug-clear-cache': async (ctx) => {
    await ctx.model.client?.cache?.clear();
    ctx.toast('Cache svuotata', 'trash');
    ctx.model.refreshAll();
  },
  'debug-kind': (ctx, el) => { debugState(ctx).kind = el.value; },
  'debug-send': async (ctx) => {
    const kind = debugState(ctx).kind;
    const sent = await News.sendTest(kind === 'reminder' ? null : kind, ctx.prefs.notificationsHideDetails);
    if (sent) ctx.toast('La notifica arriva tra 5 secondi', 'send');
    else ctx.toast('Le notifiche di BCW sono spente in questo browser', 'bell');
  },
  'debug-forget-news': (ctx) => {
    const count = News.forgetLatest(ctx.model);
    if (!count) {
      ctx.toast('Niente da rendere nuovo (serve un account vero)', 'info');
      return;
    }
    ctx.toast('Aggiornamento in corso: arrivano le notifiche dei tipi attivi', 'history');
    ctx.model.refreshAll();
  },
  'debug-reschedule': (ctx) => {
    ctx.model.rescheduleReminders();
    ctx.toast('Promemoria ripianificati', 'repeat');
  },
  'debug-copy': (ctx) => copy(ctx, diagnostics(ctx), 'Diagnostica copiata'),
  'debug-copy-text': (ctx, el) => copy(ctx, el.dataset.text, 'Testo copiato'),
};
