// Impostazioni (Generale, Aspetto, Funzioni intelligenti, Voti, Dashboard, Orario, Notifiche, Account) e pagina Account.
// Sugli schermi stretti sono un elenco di sottopagine, su quelli larghi elenco e dettaglio
// affiancati.

import { avatar, toggle, select, stepper, listGroup, listItem, iconBadge, spinner } from '../components.js';
import { icon } from '../icons.js';
import { AverageMode } from '../gradebook.js';
import { AppearanceMode, DashboardMode, NewsKind } from '../prefs.js';
import { Reminders } from '../reminders.js';
import { Lock } from '../lock.js';
import { AccentPresets, ColorStyle, Contrast, Corners, Motion, RoundedText, RailDensity, DEFAULT_ACCENT, normalizeHex, loadColorLibrary, swatchColors, Theme } from '../theme.js';
import { shape } from '../shapes.js';
import { Proxy } from '../api.js';
import { makeICS, downloadFile } from '../calendar-export.js';
import { accountColorID, accountInitials } from '../store.js';
import { subjectColor } from '../components.js';
import { readBackup, Alignment } from '../timetable.js';
import { readClassTimetable } from '../class-timetable.js';
import { requestAlignment } from './timetable.js';
import { classTimetableSheet } from './timetable-sheets.js';
import { esc, fmt, GradeFormat, sentenceCased, nameCased, startOfDay } from '../util.js';
import { proxySheet } from './login.js';
import { BCWServer, SyncCategory } from '../cloud.js';
import { SupportTopic, supportURL, loginErrorBox } from '../support.js';
import { reminderPreview } from '../notification-previews.js';
import { PLUS_PRICE, PLUS_SUMMARY, announcesPlus, loadPlusOffer, plusBanner, plusRow } from '../plus.js';
import { plusAvatarRow } from './plus.js';
import { DebugOverrides } from '../debug.js';
import { hasKeyboard } from '../keyboard.js';
import { debugPane, debugActions } from './debug-menu.js';
import { modelSubpanes } from './debug-model.js';
import { sidebarPane, sidebarSettingsActions } from './sidebar-settings.js';
import { smartPane, smartSettingsActions, smartSubpanes } from './smart-settings.js';

import { VERSION, Updates } from '../updates.js';

export { VERSION };

// MARK: - Mattoni del modulo

const section = (rows, options = {}) => listGroup(rows, options);

function row(label, control = '', { iconName, subtitle, cls = '' } = {}) {
  return `<div class="list-item form-row ${cls}">${iconName ? `<span class="form-icon">${icon(iconName)}</span>` : ''}<span class="li-text"><strong>${esc(label)}</strong>${subtitle ? `<small>${esc(subtitle)}</small>` : ''}</span>${control}</div>`;
}

/** Riga con un interruttore: toccando la riga intera l'interruttore cambia. */
function toggleRow(label, checked, action, { iconName, subtitle, disabled = false, extra = '', params = {} } = {}) {
  return `<label class="list-item form-row toggle-row ${disabled ? 'disabled' : ''}">${iconName ? `<span class="form-icon">${icon(iconName)}</span>` : ''}<span class="li-text"><strong>${esc(label)}${extra}</strong>${subtitle ? `<small>${esc(subtitle)}</small>` : ''}</span>${toggle(checked, action, { label, disabled, params })}</label>`;
}

/** `mono`: valori tecnici (versione, codici) in carattere monospazio (4.0, come nell'app). */
const valueRow = (label, value, { mono = false, iconName } = {}) => row(label, `<span class="form-value${mono ? ' mono' : ''}">${esc(value)}</span>`, { cls: 'value-row', iconName });

function buttonRow(label, action, iconName, { destructive = false, disabled = false, params = {} } = {}) {
  return listItem({ title: label, action, params, cls: `form-button ${destructive ? 'danger' : ''}`, disabled, leading: `<span class="form-icon">${icon(iconName)}</span>` });
}

// MARK: - Sezioni

function securitySection(ctx) {
  const p = ctx.prefs;
  const lockLabel = Lock.biometryAvailable ? 'Blocca con passkey' : 'Blocca con un codice';
  return section([
    toggleRow(lockLabel, p.get('useLock') && !!Lock.method, 'pref-lock', { iconName: 'lock' }),
  ], { header: 'Sicurezza', footer: "BCW si blocca all'apertura e quando torni dopo almeno 30 secondi in un'altra app o scheda." });
}

/** Il tema scuro è attivo in questo momento? */
function isDark(ctx) {
  const mode = ctx.prefs.get('appearance');
  return mode === 'dark' || (mode === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
}

/** Campioni dei colori d'accento (come quelli di Android) e selettore per un colore qualsiasi. */
function accentPicker(ctx) {
  const p = ctx.prefs;
  const accent = normalizeHex(p.get('accentColor')) ?? DEFAULT_ACCENT;
  const lib = Theme.library;
  // La libreria dei colori serve per le anteprime: si carica una volta sola.
  if (!lib) ctx.task('color-library', () => loadColorLibrary().catch(() => {}));
  const dark = isDark(ctx);
  const preview = (hex) => {
    const [a, b, c] = lib ? swatchColors(lib, hex, p.get('colorStyle'), dark) : [hex, hex, hex];
    return `--c1:${a};--c2:${b};--c3:${c}`;
  };
  const isPreset = AccentPresets.some(([hex]) => hex === accent);
  const swatches = AccentPresets.map(([hex, name]) => {
    const selected = hex === accent;
    return `<button class="accent-swatch ${selected ? 'selected' : ''}" style="${preview(hex)}" data-action="pref-accent" data-value="${hex}" aria-label="${esc(name)}" aria-pressed="${selected}" title="${esc(name)}">
      <span class="accent-fill"></span>${selected ? `<span class="accent-check">${icon('check')}</span>` : ''}</button>`;
  }).join('');
  const custom = `<label class="accent-swatch custom ${isPreset ? '' : 'selected'}" style="${isPreset ? '' : preview(accent)}" title="Scegli un colore qualsiasi">
    <span class="accent-fill"></span><span class="accent-check">${icon(isPreset ? 'colorize' : 'check')}</span>
    <input type="color" value="${accent}" data-input="pref-accent-pick" data-change="pref-accent-pick" aria-label="Scegli un colore qualsiasi"></label>`;
  return `<div class="list-item accent-picker"><div class="accent-grid">${swatches}${custom}</div>
    <div class="accent-value"><span class="accent-dot" style="background:${accent}"></span><span class="numeral">${accent.toUpperCase()}</span>
    ${accent !== DEFAULT_ACCENT ? `<button class="btn xs text" data-action="pref-accent" data-value="${DEFAULT_ACCENT}">${icon('refresh')}<span>Colore di BCW</span></button>` : ''}</div></div>`;
}

/** Piccola anteprima dei componenti con i colori e le forme scelti (anche nell'introduzione). */
export function themePreview() {
  return `<div class="list-item theme-preview" aria-hidden="true">
    <span class="tp-shape shaped">${shape('cookie9Sided')}<span>${icon('palette')}</span></span>
    <span class="tp-body"><strong>Anteprima</strong><small>Pulsanti, schede e forme</small>
      <span class="tp-row"><span class="btn xs filled">Primario</span><span class="btn xs tonal">Tonale</span><span class="tp-chip">Terziario</span></span></span>
    <span class="tp-tones"><i style="background:var(--primary)"></i><i style="background:var(--secondary-container)"></i><i style="background:var(--tertiary-container)"></i><i style="background:var(--surface-container-highest)"></i></span></div>`;
}

function appearancePane(ctx) {
  const p = ctx.prefs;
  return section([
    themePreview(),
    row('Tema', select(Object.entries(AppearanceMode), p.get('appearance'), 'pref-appearance', { label: 'Tema' }), { iconName: 'sun' }),
  ], { header: 'Tema' }) + section([
    accentPicker(ctx),
    row('Stile dei colori', select(Object.entries(ColorStyle).map(([k, v]) => [k, v.title]), p.get('colorStyle'), 'pref-color-style', { label: 'Stile dei colori' }),
      { iconName: 'colorStyle', subtitle: ColorStyle[p.get('colorStyle')]?.subtitle }),
    row('Contrasto', select(Object.entries(Contrast), p.get('contrast'), 'pref-contrast', { label: 'Contrasto' }), { iconName: 'contrast' }),
  ], {
    header: "Colore d'accento",
    footer: 'Tutti i colori di BCW nascono da quello scelto, con i colori dinamici di Material 3. Materie, voti e assenze tengono i loro colori.',
  }) + sidebarSection(ctx) + section([
    row('Angoli', select(Object.entries(Corners), p.get('corners'), 'pref-corners', { label: 'Angoli' }), { iconName: 'corners' }),
    row('Animazioni', select(Object.entries(Motion), p.get('motion'), 'pref-motion', { label: 'Animazioni' }), { iconName: 'motion' }),
    row('Caratteri arrotondati', select(Object.entries(RoundedText), p.get('roundedText'), 'pref-rounded-text', { label: 'Caratteri arrotondati' }), { iconName: 'textStyle' }),
    p.isDefaultAppearance ? '' : buttonRow("Ripristina l'aspetto di BCW", 'appearance-reset', 'refresh'),
  ], {
    header: 'Forme e movimento',
    footer: 'Espressive: molle con un piccolo rimbalzo. Standard: senza rimbalzo. Ridotte: animazioni brevi, senza movimenti ampi.',
  });
}

/**
 * Barra laterale (solo web): la spaziatura delle voci (4.0.1) e quali sezioni ci sono, in che ordine (4.2,
 * `sidebar-settings.js`). C'è solo sugli schermi larghi, dove la barra si vede accanto alle Impostazioni e
 * cambia subito.
 */
function sidebarSection(ctx) {
  if (!ctx.wide) return '';
  return section([
    row('Spaziatura', select(Object.entries(RailDensity), ctx.prefs.get('railDensity'), 'pref-rail-density', { label: 'Spaziatura della barra laterale' }), { iconName: 'densityMedium' }),
    listItem({
      title: 'Personalizza', subtitle: 'Sposta e nascondi le sezioni', action: 'settings-sub', params: { pane: 'sidebar' }, cls: 'form-row',
      leading: `<span class="form-icon">${icon('sideNavigation')}</span>`, trailing: icon('chevronRight', { cls: 'trailing-icon' }),
    }),
  ], { header: 'Barra laterale', footer: 'La spaziatura vale solo per questo browser.' });
}

function dataSection() {
  return section([
    buttonRow('Aggiorna tutto', 'refresh-all', 'refresh'),
    buttonRow('Azzera compiti segnati come fatti', 'clear-completed', 'listUnchecked'),
  ], { header: 'Dati' });
}

function serverSection() {
  let host = Proxy.base;
  try { host = new URL(Proxy.base).host; } catch { /* relativo */ }
  return section([
    row('Proxy', `<span class="form-value">${esc(Proxy.isCustom ? host : (Proxy.defaultFromConfig ? `${host} (predefinito)` : 'Questo sito'))}</span>`, { iconName: 'server', cls: 'value-row' }),
    buttonRow('Cambia server…', 'proxy-sheet', 'edit'),
  ], { header: 'Server', footer: 'Il browser non può contattare direttamente Classeviva: le richieste passano da un piccolo proxy che le inoltra solo ai server di Spaggiari.' });
}

function aboutSection(ctx) {
  const loading = ctx.state('release-notes', { loading: false }).loading;
  return section([
    // 7 tocchi di fila mostrano il menu di debug (4.1, come nell'app).
    `<div class="list-item form-row value-row" data-action="version-tap"><span class="li-text"><strong>Versione</strong></span><span class="form-value mono">${esc(VERSION)}</span></div>`,
    // Le note della release su GitHub (4.0, come nell'app), nello stesso foglio che si apre dopo un
    // aggiornamento.
    listItem({
      title: 'Note di rilascio', subtitle: "Le novità dell'ultima versione di BCW", action: 'release-notes', disabled: loading,
      leading: `<span class="form-icon">${icon('newReleases')}</span>`, trailing: loading ? spinner() : icon('chevronRight', { cls: 'trailing-icon' }),
    }),
    listItem({ title: 'Apri Classeviva sul web', href: 'https://web.spaggiari.eu', leading: `<span class="form-icon">${icon('compass')}</span>`, trailing: icon('externalLink', { cls: 'small trailing-icon' }) }),
  ], {
    header: 'Informazioni',
    footer: ctx.model.isCloud
      ? "BCW (Better ClasseViVa) è un'app non ufficiale, non affiliata a Gruppo Spaggiari Parma S.p.A. Le credenziali sono salvate cifrate nel tuo account BCW e in questo browser."
      : "BCW (Better ClasseViVa) è un'app non ufficiale, non affiliata a Gruppo Spaggiari Parma S.p.A. Le credenziali restano in questo browser e vanno solo ai server di Classeviva.",
  });
}

/**
 * BCW+: lo stato o l'acquisto, l'immagine profilo di chi ce l'ha, il banner delle Impostazioni e l'avviso
 * dell'Orario da rimostrare. In una copia propria di BCW dice che è tutto sbloccato.
 */
function plusSection(ctx) {
  const p = ctx.prefs;
  const { plus } = ctx.model;
  loadPlusOffer(ctx);
  let title = null;
  if (plus.active) title = 'BCW+ è attiva';
  else if (plus.isRequired) title = plus.canBuy ? 'Acquista BCW+' : 'Scopri BCW+';
  let footer = PLUS_SUMMARY;
  if (plus.simulates) footer = 'BCW+ simulata dal menu di debug.';
  else if (plus.active) footer = `Legata all'account BCW ${ctx.model.cloudUser?.username ?? ''}: la ritrovi in ogni browser in cui entri con quello.`;
  else if (plus.isSelfHosted) footer = "In questa copia di BCW è tutto sbloccato, anche orario e funzioni intelligenti. BCW+ serve solo sul sito ufficiale e nelle app degli store.";
  else if (announcesPlus(plus)) footer = `Per ora sul web le funzioni di BCW+ sono sbloccate. Tra poco orario e funzioni intelligenti la richiederanno: è un pagamento unico di ${PLUS_PRICE}, come nelle app.`;
  return section([
    title ? listItem({
      title, subtitle: plus.active ? 'Grazie per il supporto' : `Pagamento unico di ${PLUS_PRICE}`, action: 'plus-sheet', cls: 'form-row',
      leading: `<span class="form-icon">${icon('workspacePremium')}</span>`, trailing: icon('chevronRight', { cls: 'trailing-icon' }),
    }) : '',
    plus.active ? plusAvatarRow(ctx) : '',
    // L'invito all'acquisto resta, come nelle app.
    plus.isUnlocked ? toggleRow('Mostra il banner nelle Impostazioni', p.showsPlusBanner, 'pref-plus-banner', { iconName: 'globe' }) : '',
    plus.active || !announcesPlus(plus) ? '' : toggleRow("Mostra l'avviso nell'Orario", p.showsTimetablePlusNotice, 'pref-plus-notice', { iconName: 'timetable' }),
    // Il menu di debug, di serie nascosto (4.1): la voce va in fondo alle Impostazioni.
    toggleRow('Mostra il menu di debug', DebugOverrides.menuVisible, 'debug-menu-visible', { iconName: 'tune', subtitle: 'In fondo alle Impostazioni' }),
  ], { header: 'BCW+', footer });
}

/** Rivedere l'introduzione (3.3, come nell'app) e, con una tastiera, le scorciatoie (4.2). */
function onboardingSection() {
  return section([buttonRow("Rivedi l'introduzione", 'ob-replay', 'sparkles'), hasKeyboard() ? buttonRow('Scorciatoie da tastiera', 'shortcuts', 'keyboard') : '']);
}

/**
 * Il codice di BCW su GitHub e i profili (3.3, come nell'app): le versioni di BCW, poi il server e le
 * persone in gruppi a parte (l'autore e, dalla 4.0, mikqsdev, che contribuisce a BCW per Android).
 */
function githubSection() {
  const link = ([title, subtitle, iconName, href]) => listItem({
    title, subtitle, href, leading: `<span class="form-icon">${icon(iconName)}</span>`, trailing: icon('externalLink', { cls: 'small trailing-icon' }),
    attrs: ' title="Apre GitHub in una nuova scheda"',
  });
  // Le versioni di BCW, poi il server e le persone, in gruppi separati.
  const groups = [
    [
      ['BCW', 'BCW per iOS', 'ios', 'https://github.com/kubos5/BCW'],
      ['BCW-web', 'BCW per Web', 'globe', 'https://github.com/kubos5/BCW-web'],
      ['BCW-android', 'BCW per Android', 'android', 'https://github.com/kubos5/BCW-android'],
    ],
    [['BCW-api', 'Backend', 'api', 'https://github.com/kubos5/BCW-api']],
    [
      ['kubos5', 'Autore di BCW <3', 'favorite', 'https://github.com/kubos5'],
      ['mikqsdev', 'Contributore di BCW per Android', 'volunteer', 'https://github.com/mikqsdev'],
    ],
  ];
  return groups.map((items, i) => section(items.map(link), i === 0 ? { header: 'Su GitHub' } : {})).join('');
}

function generalPane(ctx) {
  return securitySection(ctx) + dataSection() + serverSection() + aboutSection(ctx) + plusSection(ctx) + onboardingSection() + githubSection();
}

function gradesPane(ctx) {
  const p = ctx.prefs;
  return section([
    row('Calcolo della media', select(Object.entries(AverageMode), p.averageMode, 'pref-average-mode', { label: 'Calcolo della media' })),
    toggleRow('Usa i pesi dei voti', p.weightedAverage, 'pref-weighted'),
    row('Media obiettivo', stepper(p.targetAverage, { action: 'goal-target', min: 4, max: 10, step: 0.25, format: GradeFormat.short })),
  ], { header: 'Voti', footer: 'I voti blu, annullati o "non fa media" sono sempre esclusi. I pesi sono quelli impostati dai docenti su Classeviva.' });
}

function dashboardPane(ctx) {
  const p = ctx.prefs;
  return section([
    // Una vista per layout (4.1.2, come BCW per Android), sincronizzate a parte: "In uso ora" dice quale si vede.
    ...[false, true].map((desktop) => {
      const title = desktop ? 'Vista nel layout desktop' : 'Vista nel layout mobile';
      return row(title, select(Object.entries(DashboardMode).map(([k, v]) => [k, v.title]), p.dashboardModeFor(desktop), 'pref-dashboard-mode',
        { label: title, params: { desktop: desktop ? '1' : '' } }), { subtitle: desktop === ctx.wide ? 'In uso ora' : null });
    }),
    ctx.model.plus.isUnlocked
      ? toggleRow('Riassunto della giornata', p.smartSummary, 'pref-smart', { subtitle: 'Verifiche, compiti, eventi e voti in poche frasi', params: { key: 'smartSummary' } })
      : plusRow('Riassunto della giornata'),
    toggleRow('Mostra "Nei prossimi giorni"', p.showUpcomingDays, 'pref-upcoming'),
  ], {
    header: 'Dashboard',
    footer: 'La vista Lista mostra in alto la settimana, la vista Calendario il mese intero. Il layout desktop è quello delle finestre larghe (da 840 px), con la barra in alto; il layout mobile quello delle altre. "Nei prossimi giorni" nel layout mobile c\'è nella vista Lista.',
  });
}

function timetablePane(ctx) {
  const store = ctx.model.timetable;
  const p = ctx.prefs;
  const hasOwner = store.owner != null;
  const synced = ctx.model.isCloud && p.syncs('timetable');
  const tab = section([
    toggleRow('Mostra la scheda Orario', p.showsTimetableTab, 'pref-tt-tab', { iconName: 'timetable' }),
  ], {
    header: 'Scheda',
    footer: `Nascosta, la scheda sparisce dalla barra, ma l'orario resta${synced ? ' e si sincronizza' : ''}. Per riaverla torna qui.`,
  });
  const options = section([
    row('Allineamento', select(Object.values(Alignment).map((a) => [a.id, a.shortTitle]), store.alignment, 'tt-alignment', { label: 'Allineamento' }), { iconName: Alignment[store.alignment].icon }),
    toggleRow('Mostra le verifiche nella lista', p.timetableShowsTests, 'pref-tt-tests', { iconName: 'test' }),
  ], {
    header: 'Vista e allineamento',
    footer: "Automatico: gli eventi iniziano all'ora o alla mezz'ora e durano 30 o 60 minuti. Libero: qualsiasi orario. Le verifiche nascoste sono nel menu ⋯ dell'orario.",
  }) + section([
    toggleRow("Card dell'evento in corso", p.timetableShowsNowCard, 'pref-tt-now-card', { iconName: 'schedule', subtitle: "In cima all'orario di oggi" }),
  ], {
    header: 'Oggi',
    footer: "La card mostra l'evento in corso o il prossimo, con il tempo che manca.",
  }) + section([
    buttonRow("Esporta un backup dell'orario", 'tt-export', 'upload', { disabled: !hasOwner }),
    buttonRow('Importa un backup…', 'tt-import', 'download', { disabled: !hasOwner }),
    buttonRow("Elimina l'orario", 'tt-delete-all', 'trash', { destructive: true, disabled: store.isEmpty }),
  ], {
    header: "Backup dell'orario",
    footer: `${synced ? "L'orario si sincronizza con il tuo account BCW." : "L'orario è salvato solo in questo browser."} Il backup contiene eventi, colori, note e file; importarlo sostituisce l'orario attuale.`,
  }) + `<input type="file" id="tt-import-input" accept=".json,application/json" hidden data-change="tt-import-file">` + section([
    buttonRow('Importa da Class Timetable…', 'ct-import-pick', 'download', { disabled: !hasOwner }),
  ], {
    // Da un'altra app (4.1, richiesta dell'utente all'app): gli orari esportati da Class Timetable.
    // Il selettore accetta qualsiasi file (i `.timetable` non hanno un tipo noto): il contenuto si
    // controlla leggendolo.
    header: "Da un'altra app",
    footer: "Gli orari esportati da Class Timetable (file .timetable), con i loro colori se vuoi. Prima di importarlo vedi un'anteprima.",
  }) + `<input type="file" id="ct-import-input" hidden data-change="ct-import-file">` + timetableSyncSection(ctx);
  if (ctx.model.plus.isUnlocked) return tab + options;
  // Senza BCW+, dove serve, restano l'invito, la scheda e un backup di ciò che c'è già: è dell'utente. Il resto si
  // vede ma non si usa (come nelle app).
  return section([plusRow("L'orario richiede BCW+", 'Scopri BCW+')], { footer: PLUS_SUMMARY }) + tab
    + (store.isEmpty ? '' : section([buttonRow("Esporta un backup dell'orario", 'tt-export', 'upload')], { header: 'Il tuo orario', footer: 'Quello che hai creato resta salvato: con BCW+ lo ritrovi com\'era.' }))
    + `<div class="locked-options" inert>${options}</div>`;
}

function timetableSyncSection(ctx) {
  const model = ctx.model;
  if (!model.isCloud) {
    return section([
      buttonRow('Accedi con un account BCW…', 'cloud-login', 'cloud'),
    ], {
      header: 'Sincronizzazione',
      footer: "Con un account BCW l'orario, con i file, si sincronizza su tutti i tuoi dispositivi e nell'app.",
    });
  }
  // La stessa scelta della voce Orario di Impostazioni › Account › Da sincronizzare.
  const on = ctx.prefs.syncs('timetable');
  const rows = model.isDemo ? [] : [syncCategoryRow(ctx, SyncCategory.timetable, { title: "Sincronizza l'orario", iconName: 'backup' })];
  if (on || model.isDemo) {
    rows.push(
      row('Sincronizzazione', `<span class="form-value">${esc(syncStatus(model.sync))}</span>`, { iconName: 'cloud', cls: 'value-row', subtitle: model.sync.fileWarning ?? undefined }),
      buttonRow('Sincronizza ora', 'cloud-sync-now', 'refresh', { disabled: model.sync.status === 'syncing' || model.isDemo }),
    );
  }
  let footer;
  if (model.isDemo) footer = "L'orario della demo non si sincronizza.";
  else if (on) footer = `L'orario di questo account, con i file allegati, si sincronizza con l'account BCW ${model.cloudUser?.username ?? ''}.`;
  else footer = "L'orario resta solo in questo browser e non cambia sugli altri dispositivi. Riaccendendo la sincronizzazione vince il lato cambiato nel frattempo (se sono cambiati entrambi, questo browser).";
  return section(rows, { header: 'Sincronizzazione', footer });
}

/** Interruttore di una voce di "Da sincronizzare" (`SyncCategory`). */
function syncCategoryRow(ctx, category, { title = category.title, iconName = category.icon, subtitle = category.subtitle } = {}) {
  return toggleRow(title, ctx.prefs.syncs(category.id), 'pref-sync-category', { iconName, subtitle: title === category.title ? subtitle : undefined, params: { kind: category.id } });
}

/**
 * Da sincronizzare (solo con l'account BCW, come `CloudSyncChoicesSection` nell'app): le voci che
 * si sincronizzano, scelte per questo browser.
 */
function syncChoicesSection(ctx) {
  // Le risposte del modello servono solo alle funzioni intelligenti.
  const categories = Object.values(SyncCategory).filter((category) => category !== SyncCategory.smart || ctx.model.plus.isUnlocked);
  return section(categories.map((category) => syncCategoryRow(ctx, category)), {
    header: 'Da sincronizzare',
    footer: "Vale solo per questo browser: una voce spenta non cambia sugli altri. Riaccendendola arrivano i valori dell'account BCW; per l'orario vince il lato cambiato nel frattempo.",
  });
}

/** Stato della sincronizzazione in poche parole. */
function syncStatus(sync) {
  switch (sync.status) {
    case 'syncing': return 'In corso…';
    case 'ok': return sync.lastSync ? `Aggiornata alle ${fmt.time(sync.lastSync)}` : 'Aggiornata';
    case 'offline': return 'Offline';
    case 'error': return 'Non riuscita';
    default: return 'Attiva';
  }
}

/**
 * Impostazioni › Notifiche (4.1, come nell'app): in alto le novità, poi i dettagli da nascondere e in
 * fondo la sottopagina dei promemoria (prima i promemoria stavano in cima, sulla pagina).
 */
function notificationsPane(ctx) {
  const p = ctx.prefs;
  const supported = Reminders.supported;
  const news = section([
    ...Object.values(NewsKind).map((kind) => toggleRow(kind.title, p.newsEnabled(kind.id), 'pref-news', { iconName: kind.icon, disabled: !supported, params: { kind: kind.id } })),
    listItem({
      title: 'Le notifiche arrivano in ritardo?', href: supportURL(SupportTopic.lateNotifications), cls: 'form-button',
      leading: `<span class="form-icon">${icon('help')}</span>`,
    }),
  ], {
    header: 'Novità',
    footer: supported
      ? 'Una notifica per ogni novità trovata aggiornando i dati mentre BCW è aperta (anche in secondo piano o installata come app).'
      : 'Questo browser non supporta le notifiche.',
  });
  const privacy = section([
    toggleRow('Nascondi i dettagli', p.notificationsHideDetails, 'pref-hide-details', { iconName: 'visibilityOff', subtitle: 'Niente voti, testi o docenti nelle notifiche' }),
  ], {
    header: 'Privacy',
    footer: 'Le notifiche dicono solo cosa c\'è di nuovo, per esempio «Nuovo voto di matematica»: il resto lo vedi aprendo BCW. Utile per la privacy, o per non rovinarti la sorpresa.',
  });
  const reminders = section([listItem({
    title: 'Promemoria', subtitle: p.get('homeworkReminders') ? `La sera prima, alle ${p.get('reminderHour')}:00` : 'Spenti',
    action: 'settings-sub', params: { pane: 'reminders' }, cls: 'form-row',
    leading: `<span class="form-icon">${icon('bell')}</span>`, trailing: icon('chevronRight', { cls: 'trailing-icon' }),
  })]);
  return news + privacy + reminders;
}

/**
 * Impostazioni › Notifiche › Promemoria (4.1, come nell'app): in alto l'anteprima della notifica,
 * sotto l'interruttore, l'orario (sempre al suo posto, spento finché i promemoria sono spenti) e
 * l'esportazione dell'agenda.
 */
function remindersPane(ctx) {
  const p = ctx.prefs;
  const enabled = p.get('homeworkReminders');
  const hours = [];
  for (let h = 14; h <= 22; h++) hours.push([h, `${h}:00`]);
  return reminderPreview({ hour: p.get('reminderHour'), enabled, hidingDetails: p.notificationsHideDetails })
    + section([
      toggleRow('Promemoria compiti e verifiche', enabled, 'pref-reminders', { iconName: 'bell', disabled: !Reminders.supported }),
    ], {
      footer: Reminders.supported
        ? 'Ricevi una notifica la sera prima di ogni compito o verifica, mentre BCW è aperta (anche in secondo piano o installata come app). I compiti segnati come fatti vengono saltati.'
        : 'Questo browser non supporta le notifiche: esporta l\'agenda nel Calendario per avere un avviso la sera prima di ogni compito o verifica.',
    })
    + section([
      row('Orario', select(hours, p.get('reminderHour'), 'pref-reminder-hour', { label: 'Orario', disabled: !enabled }), { iconName: 'clock', cls: enabled ? '' : 'dimmed' }),
      buttonRow("Esporta l'agenda nel Calendario", 'export-agenda', 'calendarPlus'),
    ], { footer: 'Per avvisi sempre affidabili, anche con BCW chiusa: ogni compito e verifica avrà un avviso all\'orario scelto.' });
}

/** Righe degli account salvati: tocco = passa a quell'account; il cestino lo rimuove. */
export function accountsSection(ctx, { showsHeader = true } = {}) {
  const model = ctx.model;
  const cloud = model.isCloud;
  const removeLabel = cloud ? 'Scollega' : 'Rimuovi';
  const removeTitle = cloud ? "Scollega l'account dal tuo account BCW" : "Rimuovi l'account e le sue credenziali da questo browser";
  const rows = model.accounts.map((a) => {
    const active = !model.isDemo && a.id === model.activeAccountID;
    return `<div class="account-row" data-context="account" data-id="${esc(a.id)}">
      ${listItem({
    title: a.name, subtitle: a.school ?? a.credentials.username, action: 'account-switch', params: { id: a.id }, cls: active ? 'selected' : '',
    leading: avatar(accountInitials(a), { size: 40, color: subjectColor(accountColorID(a)), shapeName: 'cookie9Sided' }),
    trailing: active ? `<span class="active-check">${icon('check')}</span>` : '',
  })}<button class="icon-btn account-remove" data-action="account-remove" data-id="${esc(a.id)}" aria-label="${removeLabel}" title="${removeTitle}">${icon(cloud ? 'minusCircle' : 'trash')}</button></div>`;
  });
  rows.push(buttonRow(cloud ? 'Abbina un account Classeviva' : 'Aggiungi account', 'add-account', 'userPlus'));
  if (!model.isDemo) rows.push(buttonRow('Prova la demo', 'start-demo', 'sparkles'));
  const tap = ctx.wide ? 'Fai clic su un account per passare ad esso.' : 'Tocca un account per passare ad esso.';
  let footer;
  if (model.isDemo && model.accounts.length) {
    // Nella demo si esce toccando un account (4.1, come nell'app).
    footer = `Stai usando la demo: ${ctx.wide ? 'fai clic su' : 'tocca'} un account per uscire e tornare ai tuoi dati.`;
  } else if (cloud) {
    footer = `Gli account Classeviva abbinati all'account BCW ${model.cloudUser?.username ?? ''}: li ritrovi accedendo con l'account BCW su qualsiasi dispositivo.${model.accounts.length > 1 ? ` ${tap}` : ''}`;
  } else {
    footer = model.accounts.length > 1
      ? `${tap} Usa il cestino per rimuoverlo.`
      : "Puoi aggiungere altri account Classeviva (ad esempio quelli di fratelli o sorelle) e passare dall'uno all'altro.";
  }
  return section(rows, { header: showsHeader ? (cloud ? 'Account Classeviva abbinati' : 'Account') : null, footer });
}

/**
 * Account BCW: chi ha effettuato l'accesso, la sincronizzazione e le azioni sull'account;
 * con gli account del browser, l'invito ad accedere o a crearne uno. `showsSignOut` falso nel
 * foglio "Rivedi impostazioni" dell'introduzione, che ha già "Esci da BCW" nella pagina sotto.
 */
export function cloudSection(ctx, { showsSignOut = true } = {}) {
  const model = ctx.model;
  const serverRow = listItem({
    title: 'Server BCW', subtitle: BCWServer.isConfigured ? BCWServer.displayName : 'Non impostato', action: 'cloud-server-sheet',
    leading: `<span class="form-icon">${icon('server')}</span>`, trailing: icon('chevronRight', { cls: 'trailing-icon' }), cls: 'form-button',
  });
  if (!model.isCloud) {
    return section([
      buttonRow('Accedi con un account BCW', 'cloud-login', 'cloud'),
      buttonRow('Crea un account BCW', 'cloud-register', 'userPlus'),
      serverRow,
    ], {
      header: 'Account BCW',
      footer: "Con un account BCW ritrovi i tuoi account Classeviva, le impostazioni e l'orario su ogni dispositivo e nell'app. Dopo l'accesso potrai abbinare gli account di questo browser.",
    });
  }
  const sync = model.sync;
  const user = model.cloudUser;
  return section([
    listItem({
      title: user?.username ?? '', subtitle: 'Account BCW',
      leading: avatar((user?.username ?? '?').charAt(0).toUpperCase(), { size: 40, color: 'var(--primary)', shapeName: 'cookie9Sided' }),
    }),
    row('Sincronizzazione', `<span class="form-value">${sync.status === 'syncing' ? spinner() : ''}${esc(syncStatus(sync))}</span>`, {
      iconName: 'cloud', cls: 'value-row', subtitle: (sync.status === 'error' || sync.status === 'offline' ? sync.message : sync.fileWarning) ?? undefined,
    }),
    buttonRow('Sincronizza ora', 'cloud-sync-now', 'refresh', { disabled: sync.status === 'syncing' }),
    buttonRow('Cambia password…', 'cloud-password', 'key'),
    serverRow,
    showsSignOut ? buttonRow('Esci da BCW', 'cloud-sign-out', 'logout', { destructive: true }) : '',
    buttonRow("Elimina l'account BCW…", 'cloud-delete', 'trash', { destructive: true }),
  ], {
    header: 'Account BCW',
    footer: 'Si sincronizzano impostazioni, aspetto e orario di ogni account abbinato, con i file. Blocco, promemoria e notifiche restano in questo browser.',
  }) + syncChoicesSection(ctx);
}

/**
 * Account BCW a cui è abbinato il profilo Classeviva attivo, con lo scollegamento: funziona
 * anche entrando con l'account Classeviva, senza conoscere la password di quegli account BCW.
 * Senza account BCW l'elenco si carica solo a richiesta, perché il server BCW riceve il token
 * della sessione di Classeviva per verificare l'accesso.
 */
export function linksSection(ctx) {
  const model = ctx.model;
  if (model.isDemo || !model.client || !model.activeAccountID || !BCWServer.isConfigured) return '';
  const s = ctx.state(`cvv-links-${model.activeAccountID}`, { links: null, error: null, round: 0, requested: false });
  const name = model.activeAccount?.name ?? 'questo account Classeviva';
  if (!model.isCloud && !s.requested) {
    return section([buttonRow('Mostra gli account BCW abbinati', 'cvv-links-show', 'cloud')], {
      header: 'Account BCW abbinati',
      footer: `Puoi vedere a quali account BCW è abbinato ${name} e scollegarlo. Il server BCW riceve solo il token di Classeviva, non la password.`,
    });
  }
  ctx.task(`cvv-links-${model.activeAccountID}-${s.round}`, async () => {
    try {
      s.links = await model.classevivaLinks();
      s.error = null;
    } catch (error) {
      s.error = error.message;
    }
  });
  const rows = [];
  if (s.error) {
    rows.push(row('Elenco non disponibile', '', { iconName: 'alertTriangle', subtitle: s.error }));
    rows.push(buttonRow('Riprova', 'cvv-links-reload', 'refresh'));
  } else if (!s.links) {
    rows.push(row('Caricamento…', spinner(), { iconName: 'cloud' }));
  } else if (!s.links.length) {
    rows.push(row('Nessun account BCW', '', { iconName: 'cloud', subtitle: 'Questo account Classeviva non è abbinato a nessun account BCW.' }));
  } else {
    for (const link of s.links) {
      const mine = model.isCloud && link.id === model.activeAccountID;
      rows.push(`<div class="account-row">${listItem({
        title: link.username,
        subtitle: `Abbinato il ${fmt.shortDayWithYear(new Date(link.linkedAt))}${mine ? ' · questo account BCW' : ''}`,
        leading: iconBadge('cloud', mine ? 'var(--primary)' : 'var(--secondary)', 40),
      })}<button class="icon-btn account-remove" data-action="cvv-link-remove" data-id="${esc(link.id)}" data-name="${esc(link.username)}" aria-label="Scollega" title="Scollega da questo account BCW">${icon('minusCircle')}</button></div>`);
    }
    if (s.links.length > 1) rows.push(buttonRow('Scollega da tutti', 'cvv-link-remove-all', 'trash', { destructive: true }));
  }
  return section(rows, {
    header: 'Account BCW abbinati',
    footer: `Gli account BCW che possono entrare in ${model.activeAccount?.name ?? 'questo account Classeviva'}. Scollegandone uno, non potrà più entrarci e l'orario sincronizzato verrà eliminato dal server.`,
  });
}

function accountsPane(ctx) {
  const model = ctx.model;
  return accountsSection(ctx) + linksSection(ctx) + cloudSection(ctx) + (model.isDemo ? section([row(model.demoExitMessage)]) : '');
}

// MARK: - Pagina Impostazioni

const panes = {
  general: { title: 'Generale', icon: 'gear', tint: 'var(--on-surface-variant)', render: generalPane },
  appearance: { title: 'Aspetto', icon: 'palette', tint: 'var(--tertiary)', render: appearancePane },
  // 4.2: ciò che BCW ricava dai testi del registro, con le regole o con un modello.
  smart: { title: 'Funzioni intelligenti', icon: 'sparkles', tint: 'var(--subject-6)', render: smartPane },
  grades: { title: 'Voti', icon: 'graduationCap', tint: 'var(--subject-1)', render: gradesPane },
  dashboard: { title: 'Dashboard', icon: 'dashboard', tint: 'var(--primary)', render: dashboardPane },
  timetable: { title: 'Orario', icon: 'timetable', tint: 'var(--subject-3)', render: timetablePane },
  notifications: { title: 'Notifiche', icon: 'bellActive', tint: 'var(--fair)', render: notificationsPane },
  accounts: { title: 'Account', icon: 'users', tint: 'var(--subject-5)', render: accountsPane },
  // 4.1: di serie nascosto (`DebugOverrides.menuVisible`), in fondo all'elenco.
  debug: { title: 'Debug', icon: 'tune', tint: 'var(--error)', render: (ctx) => debugPane(ctx, { section, row, toggleRow, valueRow, buttonRow }) },
};

/** Le sottopagine che si vedono: il menu di debug solo se è stato mostrato. */
const paneVisible = (key) => key !== 'debug' || DebugOverrides.menuVisible;

/**
 * Sottopagine di una sottopagina (4.1: Notifiche › Promemoria). Sui telefoni sono pagine aperte con
 * `settings/<nome>`; sugli schermi larghi stanno nel dettaglio, con la loro sottopagina scelta
 * nell'elenco e la freccia per tornarci, o per tornare alla sottopagina `back` da cui si è arrivati.
 */
const subpanes = {
  reminders: { title: 'Promemoria', parent: 'notifications', render: remindersPane },
  sidebar: { title: 'Barra laterale', parent: 'appearance', render: sidebarPane },
  ...smartSubpanes,
  ...modelSubpanes({ row, toggleRow, valueRow }),
};
const subpane = (key) => (Object.hasOwn(subpanes, key ?? '') && paneVisible(subpanes[key].parent) ? subpanes[key] : null);

export const settings = {
  title: 'Impostazioni',

  render(ctx) {
    const param = ctx.route.param;
    if (ctx.wide) {
      const s = ctx.state('settings', { pane: 'general' });
      if (param && ((panes[param] && paneVisible(param)) || subpane(param)) && s.routedPane !== param) {
        s.pane = subpanes[param]?.parent ?? param;
        s.sub = subpanes[param] ? param : null;
        s.routedPane = param;
      }
      // Il menu di debug nascosto mentre è aperto: si torna a Generale.
      if (!paneVisible(s.pane)) s.pane = 'general';
      const pane = panes[s.pane] ?? panes.general;
      const sub = subpane(s.sub)?.parent === s.pane ? subpanes[s.sub] : null;
      const back = subpanes[sub?.back] ?? pane;
      // Elenco e dettaglio affiancati (layout elenco-dettaglio di Material 3).
      // In cima all'elenco il banner di BCW+ (come nell'app, sopra le sottopagine).
      const paneItem = ([key, p]) => listItem({
        title: p.title, action: 'settings-pane', params: { value: key }, cls: key === s.pane ? 'selected' : '', leading: iconBadge(p.icon, p.tint, 40),
      });
      const list = plusBanner(ctx) + listGroup(Object.entries(panes).filter(([key]) => key !== 'debug').map(paneItem))
        + (paneVisible('debug') ? listGroup([paneItem(['debug', panes.debug])]) : '');
      const main = sub
        ? `<div class="form readable" data-key="sub-${s.sub}"><div class="settings-sub-head"><button class="icon-btn" data-action="settings-sub-back" aria-label="${esc(back.title)}" title="${esc(back.title)}">${icon('arrowBack')}</button><h2>${esc(sub.title)}</h2></div>${sub.render(ctx)}</div>`
        : `<div class="form readable" data-key="pane-${s.pane}">${pane.render(ctx)}</div>`;
      return { title: 'Impostazioni', split: { sideWidth: 320, side: list, main } };
    }
    const page = (paneVisible(param) ? panes[param] : null) ?? subpane(param);
    if (page) {
      return { title: page.title, body: `<div class="form">${page.render(ctx)}</div>`, bottomInset: true };
    }
    // Su schermi stretti: elenco delle sottopagine.
    const nav = (key) => {
      const p = panes[key];
      return listItem({ title: p.title, action: key === 'accounts' ? 'navigate' : 'settings-open', params: key === 'accounts' ? { to: 'account' } : { pane: key },
        leading: iconBadge(p.icon, p.tint, 40), trailing: icon('chevronRight', { cls: 'trailing-icon' }) });
    };
    return {
      title: 'Impostazioni',
      body: `<div class="form">${plusBanner(ctx)}${section(['general', 'appearance', 'smart'].map(nav))}${section(['grades', 'dashboard', 'timetable', 'notifications'].map(nav))}${section([nav('accounts')])}${paneVisible('debug') ? section([nav('debug')]) : ''}</div>`,
      bottomInset: true,
    };
  },

  actions: {
    ...debugActions,
    ...smartSettingsActions,
    ...sidebarSettingsActions,
    'settings-pane': (ctx, el) => {
      const s = ctx.state('settings', {});
      s.pane = el.dataset.value;
      s.sub = null;
    },
    'settings-open': (ctx, el) => ctx.navigate(`settings/${el.dataset.pane}`),
    'settings-sub': (ctx, el) => {
      if (!ctx.wide) {
        ctx.navigate(`settings/${el.dataset.pane}`);
        return;
      }
      ctx.state('settings', {}).sub = el.dataset.pane;
      ctx.afterRender(() => {
        const scroller = document.querySelector('.page.active .split-main');
        if (scroller) ctx.scrollQuietly(scroller, 0);
      });
    },
    'settings-sub-back': (ctx) => {
      const s = ctx.state('settings', {});
      s.sub = subpanes[s.sub]?.back ?? null;
    },
    'pref-hide-details': (ctx, el) => {
      ctx.prefs.set('notificationsHideDetails', el.checked);
      // I promemoria già in programma vanno riscritti.
      ctx.model.rescheduleReminders();
    },
    'pref-average-mode': (ctx, el) => ctx.prefs.set('averageMode', el.value),
    'pref-weighted': (ctx, el) => ctx.prefs.set('weightedAverage', el.checked),
    'pref-dashboard-mode': (ctx, el) => ctx.prefs.set(ctx.prefs.dashboardModeKey(el.dataset.desktop === '1'), el.value),
    'pref-upcoming': (ctx, el) => ctx.prefs.set('showUpcomingDays', el.checked),
    'pref-appearance': (ctx, el) => ctx.prefs.set('appearance', el.value),
    'pref-accent': (ctx, el) => ctx.prefs.set('accentColor', el.dataset.value),
    'pref-accent-pick': (ctx, el) => {
      const value = normalizeHex(el.value);
      if (value) ctx.prefs.set('accentColor', value);
    },
    'pref-color-style': (ctx, el) => ctx.prefs.set('colorStyle', el.value),
    'pref-contrast': (ctx, el) => ctx.prefs.set('contrast', el.value),
    'pref-corners': (ctx, el) => ctx.prefs.set('corners', el.value),
    'pref-motion': (ctx, el) => ctx.prefs.set('motion', el.value),
    'pref-rounded-text': (ctx, el) => ctx.prefs.set('roundedText', el.value),
    'pref-rail-density': (ctx, el) => { if (RailDensity[el.value]) ctx.prefs.set('railDensity', el.value); },
    'release-notes': async (ctx) => {
      const s = ctx.state('release-notes', { loading: false });
      if (s.loading) return;
      s.loading = true;
      ctx.update();
      try {
        const result = await Updates.showLatestNotes((sheet) => ctx.openSheet(sheet));
        if (result === 'unavailable') ctx.toast('Non ci sono ancora note di rilascio su GitHub', 'info');
        else if (result === 'failed') ctx.toast('Non riesco a contattare GitHub: riprova più tardi', 'wifiOff');
      } finally {
        s.loading = false;
      }
    },
    'appearance-reset': (ctx) => ctx.prefs.resetAppearance(),
    'pref-tt-tests': (ctx, el) => ctx.prefs.set('timetableShowsTests', el.checked),
    'pref-tt-tab': (ctx, el) => ctx.prefs.set('showsTimetableTab', el.checked),
    'pref-tt-now-card': (ctx, el) => ctx.prefs.set('timetableShowsNowCard', el.checked),
    'pref-sync-category': (ctx, el) => {
      const category = el.dataset.kind;
      if (!SyncCategory[category] || ctx.prefs.syncs(category) === el.checked) return;
      ctx.prefs.setSyncs(category, el.checked);
      ctx.model.sync.categoryChanged(category, el.checked);
    },
    'tt-alignment': (ctx, el) => requestAlignment(ctx, el.value),
    'pref-reminder-hour': (ctx, el) => {
      ctx.prefs.set('reminderHour', Number(el.value));
      ctx.model.rescheduleReminders();
    },
    'pref-reminders': async (ctx, el) => {
      if (el.checked && !(await askPermission(ctx))) {
        el.checked = false;
        ctx.prefs.set('homeworkReminders', false);
        return;
      }
      ctx.prefs.set('homeworkReminders', el.checked);
      ctx.model.rescheduleReminders();
    },
    'pref-news': async (ctx, el) => {
      const kind = el.dataset.kind;
      if (el.checked) {
        ctx.prefs.setNews(kind, true);
        if (!(await askPermission(ctx))) {
          el.checked = false;
          ctx.prefs.setNews(kind, false);
        }
        return;
      }
      ctx.prefs.setNews(kind, false);
    },
    'pref-lock': async (ctx, el) => {
      if (!el.checked) {
        Lock.disable();
        ctx.prefs.set('useLock', false);
        return;
      }
      if (Lock.biometryAvailable) {
        try {
          await Lock.enablePasskey();
          ctx.prefs.set('useLock', true);
          ctx.toast('Blocco attivato.');
        } catch (error) {
          el.checked = false;
          if (error.name !== 'NotAllowedError') ctx.toast(error.message, 'alertTriangle');
        }
        return;
      }
      el.checked = false;
      ctx.openSheet(pinSheet());
    },
    'pin-input': (ctx, el) => { ctx.state('pin', { first: '', second: '' })[el.dataset.field] = el.value; },
    'pin-save': async (ctx) => {
      const s = ctx.state('pin', { first: '', second: '' });
      if (!/^\d{4,}$/.test(s.first)) {
        ctx.toast('Il codice deve avere almeno 4 cifre.', 'alertTriangle');
        return;
      }
      if (s.first !== s.second) {
        ctx.toast('I due codici non coincidono.', 'alertTriangle');
        return;
      }
      await Lock.enablePin(s.first);
      ctx.app.viewState.delete('pin');
      ctx.prefs.set('useLock', true);
      ctx.closeSheet();
      ctx.toast('Blocco attivato.');
    },
    'clear-completed': (ctx) => {
      ctx.prefs.clearCompleted();
      ctx.model.rescheduleReminders();
      ctx.toast('Compiti azzerati.');
    },
    'export-agenda': (ctx) => {
      const today = startOfDay(new Date());
      const events = ctx.model.agenda.filter((e) => e.begin >= today);
      if (!events.length) {
        ctx.toast('Non ci sono compiti, verifiche o eventi in arrivo.', 'info');
        return;
      }
      downloadFile(makeICS(events, { reminderHour: ctx.prefs.get('reminderHour'), name: `BCW · ${ctx.model.displayName}` }), 'BCW-agenda.ics', 'text/calendar');
      ctx.toast(`${events.length === 1 ? '1 elemento esportato' : `${events.length} elementi esportati`} con gli avvisi alle ${ctx.prefs.get('reminderHour')}:00.`);
    },
    'account-switch': (ctx, el) => {
      if (ctx.app.sheet?.id === 'account-switcher') ctx.closeSheet();
      ctx.model.switchAccount(el.dataset.id);
    },
    'account-remove': (ctx, el) => {
      const account = ctx.model.accounts.find((a) => a.id === el.dataset.id);
      if (!account) return;
      if (ctx.model.isCloud) {
        ctx.confirm({
          title: `Scollegare ${account.name}?`,
          message: `${account.name} non sarà più disponibile con l'account BCW ${ctx.model.cloudUser?.username ?? ''}, su nessun dispositivo, e il suo orario verrà eliminato dal server. Il registro su Classeviva non cambia.`,
          confirmLabel: 'Scollega', destructive: true,
          onConfirm: async () => {
            try {
              await ctx.model.unlinkAccount(account.id);
              ctx.toast('Account scollegato.');
            } catch (error) {
              ctx.toast(error.message, 'alertTriangle');
            }
          },
        });
        return;
      }
      ctx.confirm({
        title: `Vuoi rimuovere ${account.name}?`,
        message: 'Le credenziali e i dati salvati di questo account verranno eliminati da questo browser.',
        confirmLabel: 'Rimuovi', destructive: true,
        onConfirm: () => ctx.model.removeAccount(account.id),
      });
    },
    'proxy-sheet': (ctx) => ctx.openSheet(proxySheet()),

    // Account BCW.
    'cloud-sync-now': async (ctx) => {
      const model = ctx.model;
      await model.sync.flush();
      await model.refreshCloud({ force: true });
      if (model.sync.status === 'ok') ctx.toast('Sincronizzazione completata.');
      else if (model.sync.message) ctx.toast(model.sync.message, 'alertTriangle');
    },
    'cloud-password': (ctx) => ctx.openSheet(cloudPasswordSheet()),
    'cloud-password-input': (ctx, el) => { ctx.state('cloud-password', {})[el.dataset.field] = el.value; },
    'cloud-password-save': async (ctx) => {
      const s = ctx.state('cloud-password', {});
      if ((s.next ?? '').length < 8) {
        s.error = 'La nuova password deve avere almeno 8 caratteri.';
        return;
      }
      if (s.next !== s.confirm) {
        s.error = 'Le due password nuove non coincidono.';
        return;
      }
      s.loading = true;
      s.error = null;
      ctx.update();
      try {
        await ctx.model.changeCloudPassword(s.current ?? '', s.next);
        ctx.app.viewState.delete('cloud-password');
        ctx.closeSheet();
        ctx.toast("Password cambiata. Sugli altri dispositivi va rifatto l'accesso.");
      } catch (error) {
        s.error = error.message;
      } finally {
        s.loading = false;
        ctx.update();
      }
    },
    'cloud-delete': (ctx) => ctx.openSheet(cloudDeleteSheet()),
    'cloud-delete-input': (ctx, el) => { ctx.state('cloud-delete', {}).password = el.value; },
    'cloud-delete-confirm': (ctx) => {
      const s = ctx.state('cloud-delete', {});
      if (!s.password) {
        s.error = "Inserisci la password dell'account BCW.";
        return;
      }
      ctx.confirm({
        title: `Eliminare l'account BCW ${ctx.model.cloudUser?.username ?? ''}?`,
        message: "L'account BCW, gli abbinamenti con gli account Classeviva, le impostazioni sincronizzate e gli orari salvati sul server verranno eliminati definitivamente. Gli account Classeviva non cambiano.",
        confirmLabel: 'Elimina', destructive: true,
        onConfirm: async () => {
          s.loading = true;
          s.error = null;
          ctx.update();
          try {
            await ctx.model.deleteCloudAccount(s.password);
            ctx.app.viewState.delete('cloud-delete');
            ctx.closeSheet();
            ctx.toast('Account BCW eliminato.');
          } catch (error) {
            s.error = error.message;
          } finally {
            s.loading = false;
            ctx.update();
          }
        },
      });
    },
    'cvv-links-show': (ctx) => {
      ctx.state(`cvv-links-${ctx.model.activeAccountID}`, { links: null, error: null, round: 0, requested: false }).requested = true;
    },
    'cvv-links-reload': (ctx) => {
      const s = ctx.state(`cvv-links-${ctx.model.activeAccountID}`, { links: null, error: null, round: 0 });
      s.error = null;
      s.links = null;
      s.round += 1;
    },
    'cvv-link-remove': (ctx, el) => {
      const { id, name } = el.dataset;
      const model = ctx.model;
      const mine = model.isCloud && id === model.activeAccountID;
      ctx.confirm({
        title: `Scollegare da ${name}?`,
        message: mine
          ? `È l'account BCW con cui hai effettuato l'accesso: ${model.activeAccount?.name ?? 'questo account'} non sarà più disponibile con esso e il suo orario verrà eliminato dal server.`
          : `L'account BCW ${name} non potrà più entrare in ${model.activeAccount?.name ?? 'questo account Classeviva'} e l'orario che ha sincronizzato per questo account verrà eliminato dal server.`,
        confirmLabel: 'Scollega', destructive: true,
        onConfirm: () => removeLinks(ctx, id),
      });
    },
    'cvv-link-remove-all': (ctx) => {
      const model = ctx.model;
      ctx.confirm({
        title: 'Scollegare da tutti gli account BCW?',
        message: `Nessun account BCW potrà più entrare in ${model.activeAccount?.name ?? 'questo account Classeviva'}${model.isCloud ? ", compreso quello con cui hai effettuato l'accesso" : ''}. Gli orari sincronizzati per questo account verranno eliminati dal server.`,
        confirmLabel: 'Scollega da tutti', destructive: true,
        onConfirm: () => removeLinks(ctx, null),
      });
    },

    // Backup dell'orario.
    'tt-export': async (ctx) => {
      try {
        const text = await ctx.model.timetable.makeBackup(VERSION);
        const date = new Date();
        const name = `Orario BCW ${String(date.getDate()).padStart(2, '0')}-${String(date.getMonth() + 1).padStart(2, '0')}-${date.getFullYear()}.json`;
        downloadFile(text, name, 'application/json');
        ctx.confirm({ title: 'Backup esportato', message: 'Potrai importarlo da qui in qualsiasi momento, anche su un altro dispositivo.', confirmLabel: 'OK', cancelLabel: null });
      } catch (error) {
        ctx.confirm({ title: 'Esportazione non riuscita', message: error.message, confirmLabel: 'OK', cancelLabel: null });
      }
    },
    'tt-import': () => document.getElementById('tt-import-input')?.click(),
    // Orario di Class Timetable (4.1): letto il file, il foglio con l'anteprima.
    'ct-import-pick': () => document.getElementById('ct-import-input')?.click(),
    'ct-import-file': async (ctx, el) => {
      const file = el.files?.[0];
      el.value = '';
      if (!file) return;
      let timetable;
      try {
        timetable = await readClassTimetable(await file.arrayBuffer());
      } catch (error) {
        ctx.confirm({ title: 'Importazione non riuscita', message: error.message, confirmLabel: 'OK', cancelLabel: null });
        return;
      }
      ctx.openSheet(classTimetableSheet(ctx, timetable, file.name.replace(/\.[^.]*$/, '') || file.name));
    },
    'tt-import-file': async (ctx, el) => {
      const file = el.files?.[0];
      el.value = '';
      if (!file) return;
      const store = ctx.model.timetable;
      let backup;
      try {
        backup = readBackup(await file.text());
      } catch (error) {
        ctx.confirm({ title: 'Importazione non riuscita', message: error.message, confirmLabel: 'OK', cancelLabel: null });
        return;
      }
      const events = backup.timetable.entries.length;
      const files = backup.files.length;
      const current = store.timetable.entries.length;
      const count = (n) => (n === 1 ? '1 evento' : `${n} eventi`);
      const message = `Il backup del ${fmt.day(backup.exportedAt)} ${new Intl.DateTimeFormat('it-IT', { month: 'long', year: 'numeric' }).format(backup.exportedAt)} contiene ${count(events)}` +
        (files > 0 ? ` e ${files === 1 ? '1 file' : `${files} file`}` : '') + '. ' +
        (current > 0 ? `Il tuo orario attuale (${count(current)}) verrà sostituito.` : 'Il tuo orario attuale è vuoto.');
      ctx.confirm({
        title: 'Importare questo orario?', message, confirmLabel: 'Continua',
        onConfirm: () => setTimeout(() => ctx.confirm({
          title: "Sostituire l'orario attuale?",
          message: current === 0
            ? "Colori, palette e impostazioni dell'orario di questo account verranno sostituiti da quelli del backup."
            : "L'orario attuale, con note, file, verifiche, colori e palette, verrà eliminato per sempre. Se vuoi conservarlo, annulla ed esportane prima un backup.",
          confirmLabel: 'Sostituisci', destructive: true,
          onConfirm: async () => {
            try {
              await store.restore(backup);
              const n = store.timetable.entries.length;
              setTimeout(() => ctx.confirm({ title: 'Orario importato', message: n === 1 ? "Ora l'orario contiene 1 evento." : `Ora l'orario contiene ${n} eventi.`, confirmLabel: 'OK', cancelLabel: null }), 350);
            } catch (error) {
              setTimeout(() => ctx.confirm({ title: 'Importazione non riuscita', message: error.message, confirmLabel: 'OK', cancelLabel: null }), 350);
            }
          },
        }), 350),
      });
    },
    'tt-delete-all': (ctx) => ctx.confirm({
      title: "Eliminare l'orario?",
      message: 'Verranno eliminati tutti gli eventi con note, file e verifiche segnate. Colori e palette salvati restano.',
      confirmLabel: "Elimina l'orario", destructive: true,
      onConfirm: () => ctx.model.timetable.deleteAll(),
    }),
  },
};

async function removeLinks(ctx, id) {
  const model = ctx.model;
  const key = `cvv-links-${model.activeAccountID}`;
  try {
    await model.removeClassevivaLink(id);
    ctx.toast(id ? 'Account BCW scollegato.' : 'Scollegato da tutti gli account BCW.');
  } catch (error) {
    ctx.toast(error.message, 'alertTriangle');
  }
  const s = ctx.state(key, { links: null, error: null, round: 0 });
  s.links = null;
  s.round += 1;
  ctx.update();
}

function cloudPasswordSheet() {
  return {
    id: 'cloud-password',
    render: (ctx) => {
      const s = ctx.state('cloud-password', { current: '', next: '', confirm: '', loading: false, error: null });
      const field = (name, placeholder, autocomplete) => `<input class="text-input" type="password" autocomplete="${autocomplete}" placeholder="${placeholder}" value="${esc(s[name] ?? '')}" data-input="cloud-password-input" data-field="${name}">`;
      return {
        title: 'Cambia password',
        size: 'medium',
        trailing: `<button class="btn filled xs" data-action="cloud-password-save"${s.loading ? ' disabled' : ''}>${s.loading ? spinner() : 'Salva'}</button>`,
        body: `<div class="stack gap-14 sheet-pad">
          <p class="body-text">Cambiando la password dell'account BCW ${esc(ctx.model.cloudUser?.username ?? '')} uscirai da BCW sugli altri dispositivi.</p>
          ${field('current', 'Password attuale', 'current-password')}
          ${field('next', 'Nuova password (almeno 8 caratteri)', 'new-password')}
          ${field('confirm', 'Ripeti la nuova password', 'new-password')}
          ${s.error ? loginErrorBox(s.error) : ''}
        </div>`,
      };
    },
  };
}

function cloudDeleteSheet() {
  return {
    id: 'cloud-delete',
    render: (ctx) => {
      const s = ctx.state('cloud-delete', { password: '', loading: false, error: null });
      return {
        title: "Elimina l'account BCW",
        size: 'medium',
        body: `<div class="stack gap-14 sheet-pad">
          <p class="body-text">Verranno eliminati l'account BCW ${esc(ctx.model.cloudUser?.username ?? '')}, gli abbinamenti con gli account Classeviva, le impostazioni sincronizzate e gli orari salvati sul server, con i loro file. Da questo browser spariranno gli account abbinati.</p>
          ${ctx.model.plus.isConfirmed ? '<p class="body-text"><strong>Perderai anche BCW+.</strong> Per tenerla, prima spostala: da un altro account BCW apri BCW+ e scegli "Recupera BCW+ da un altro account".</p>' : ''}
          <input class="text-input" type="password" autocomplete="current-password" placeholder="Password dell'account BCW" value="${esc(s.password)}" data-input="cloud-delete-input">
          ${s.error ? loginErrorBox(s.error) : ''}
          <button class="btn danger m wide" data-action="cloud-delete-confirm"${s.loading ? ' disabled' : ''}>${s.loading ? spinner() : "<span>Elimina l'account BCW</span>"}</button>
        </div>`,
      };
    },
  };
}

/** Chiede il permesso per le notifiche; se manca spiega come darlo. */
async function askPermission(ctx) {
  if (await Reminders.requestAuthorization()) return true;
  ctx.confirm({
    title: 'Notifiche disattivate',
    message: 'Per ricevere promemoria e novità consenti le notifiche a questo sito nelle impostazioni del browser. Su iPhone e iPad le notifiche funzionano dopo aver aggiunto BCW alla schermata Home.',
    confirmLabel: 'OK', cancelLabel: null,
  });
  return false;
}

function pinSheet() {
  return {
    id: 'pin',
    render: (ctx) => {
      const s = ctx.state('pin', { first: '', second: '' });
      return {
        title: 'Codice di blocco',
        size: 'medium',
        trailing: '<button class="btn filled xs" data-action="pin-save">Attiva</button>',
        body: `<div class="stack gap-14 sheet-pad">
          <p class="body-text">Questo browser non ha uno sblocco biometrico disponibile: scegli un codice di almeno 4 cifre per bloccare BCW.</p>
          <input class="text-input" type="password" inputmode="numeric" autocomplete="new-password" placeholder="Codice" value="${esc(s.first)}" data-input="pin-input" data-field="first">
          <input class="text-input" type="password" inputmode="numeric" autocomplete="new-password" placeholder="Ripeti il codice" value="${esc(s.second)}" data-input="pin-input" data-field="second">
        </div>`,
      };
    },
  };
}

// MARK: - Account

/** Popup degli account (dall'avatar della Dashboard, dal pulsante in Tu o tenendo premuta la scheda Tu). */
export function accountSwitcherSheet() {
  return {
    id: 'account-switcher',
    closesOnSessionChange: true,
    // Con l'account BCW anche l'uscita (3.3, come nell'app), con la conferma di Impostazioni › Account.
    // Nella demo senza account salvati anche l'uscita dalla demo (4.1, come nell'app): con un account
    // salvato si esce toccandolo.
    render: (ctx) => ({
      title: 'Account', size: 'medium',
      body: `<div class="form sheet-form">${accountsSection(ctx, { showsHeader: false })}${ctx.model.isDemo && !ctx.model.accounts.length ? section([
        buttonRow('Esci dalla demo', 'sign-out', 'logout', { destructive: true }),
      ], { footer: ctx.model.demoExitMessage }) : ''}${ctx.model.isCloud ? section([
        buttonRow('Esci da BCW', 'cloud-sign-out', 'logout', { destructive: true }),
      ], { footer: `Hai effettuato l'accesso con l'account BCW ${ctx.model.cloudUser?.username ?? ''}.` }) : ''}</div>`,
    }),
  };
}

export function accountRow(account, active) {
  return `<span class="account-line">${avatar(accountInitials(account), { size: 40, color: subjectColor(accountColorID(account)), shapeName: 'cookie9Sided' })}
    <span class="grow"><strong>${esc(account.name)}</strong><small>${esc(account.school ?? account.credentials.username)}</small></span>
    ${active ? `<span class="active-check">${icon('check')}</span>` : ''}</span>`;
}

export const account = {
  title: 'Account',

  render(ctx) {
    const model = ctx.model;
    const card = model.card;
    const header = `<div class="account-header">${avatar(model.initials, { size: 104, shapeName: 'cookie12Sided', cls: 'morph' })}<h2>${esc(model.displayName)}</h2>
      ${model.classDescription ? `<p>${esc(sentenceCased(model.classDescription))}</p>` : ''}</div>`;
    let html = header + accountsSection(ctx);
    if (card) {
      html += section([
        valueRow('Codice utente', card.ident, { mono: true }),
        valueRow('Tipo di account', card.userTypeDescription),
        card.birthDate ? valueRow('Data di nascita', fmt.shortDayWithYear(card.birthDate)) : '',
        card.fiscalCode?.trim() ? valueRow('Codice fiscale', card.fiscalCode, { mono: true }) : '',
      ], { header: 'Profilo' });
      html += section([
        card.schoolDescription ? valueRow('Istituto', card.schoolDescription) : '',
        card.schoolCity?.trim() ? valueRow('Città', `${nameCased(card.schoolCity)}${card.schoolProvince ? ` (${card.schoolProvince})` : ''}`) : '',
        card.miurSchoolCode?.trim() ? valueRow('Codice meccanografico', card.miurSchoolCode, { mono: true }) : '',
      ], { header: 'Scuola' });
    }
    html += linksSection(ctx) + cloudSection(ctx);
    if (model.isCloud && !model.isDemo && model.activeAccount) {
      html += section([buttonRow('Scollega da BCW', 'account-remove', 'minusCircle', { destructive: true, params: { id: model.activeAccount.id } })], {
        footer: `${model.activeAccount.name} non sarà più disponibile con l'account BCW ${model.cloudUser?.username ?? ''} e il suo orario verrà eliminato dal server.`,
      });
    } else if (!model.isCloud || model.isDemo) {
      const footer = model.isDemo ? model.demoExitMessage
        : model.accounts.length > 1
          ? 'Le credenziali di questo account verranno rimosse e passerai a un altro account salvato.'
          : 'Uscendo, le credenziali verranno rimosse da questo browser.';
      html += section([buttonRow(model.isDemo ? 'Esci dalla demo' : 'Esci da questo account', 'sign-out', 'logout', { destructive: true })], { footer });
    }
    return { title: 'Account', narrow: true, body: `<div class="form">${html}</div>`, bottomInset: true };
  },
};
