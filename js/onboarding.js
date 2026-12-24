// Introduzione (3.3, come nell'app): alla prima apertura e, a richiesta, da Impostazioni ›
// Generale › Rivedi l'introduzione. Finché non si sceglie un colore BCW è in bianco e nero
// (`data-mono` su <html>, impostato già da `js/theme-boot.js`); i colori arrivano con un cerchio
// che si allarga dal campione toccato (`revealTheme` in `app.js`). Passaggi (4.1): accoglienza,
// colori, tema (sugli schermi larghi anche la spaziatura della barra laterale, dove l'app chiede lo
// stile dell'interfaccia), vista della Dashboard, funzioni, notifiche, funzioni intelligenti e modello
// (4.2), accesso a Classeviva, account BCW (con le sue funzioni che girano attorno alla nuvola), orario ricavato dalle lezioni (con la
// scheda Orario e un account), fine. "Forme e movimento" non c'è più (si sceglie in Impostazioni ›
// Aspetto). In cima a ogni passaggio una forma di M3 Expressive che si trasforma nella successiva,
// ferma con la barra mentre il passaggio scorre sotto (colorata quando il contenuto le passa
// sotto); sotto, il contenuto che scorre di lato (asse condiviso) e le azioni ferme in fondo. Da
// 840 px, come la shell dell'app, la barra in alto sullo sfondo e un pannello in due colonne: a
// sinistra titolo, spiegazione e forma, a destra il contenuto con le azioni in fondo a destra
// (accoglienza e fine: la forma a sinistra, titolo e pulsanti a destra).

import { icon } from './icons.js';
import { flattenPath, outlineSVG, shape, shapes } from './shapes.js';
import { logo } from './logo.js';
import { esc, plural } from './util.js';
import { avatar, axisPage, button, connectedGroup, listGroup, listItem, loadingIndicator, pill, select, statusChip, subjectColor, toggle, wavyProgress } from './components.js';
import { AccentPresets, Contrast, DEFAULT_ACCENT, normalizeHex, loadColorLibrary, swatchColors, Theme } from './theme.js';
import { AppearanceMode, NewsKind } from './prefs.js';
import { Reminders } from './reminders.js';
import { Lock } from './lock.js';
import { APIError, Proxy } from './api.js';
import { BCWServer } from './cloud.js';
import { accountColorID, accountInitials } from './store.js';
import { isBreak } from './timetable.js';
import { SupportTopic, loginErrorBox, supportForClassevivaLogin, supportForCloud } from './support.js';
import { newsPreview, notificationsOverviewPreview } from './notification-previews.js';
import { generationFields, makeTimetableDraft, weekGlance } from './views/timetable-sheets.js';
import { cloudSection } from './views/settings.js';
import { downloadCell, engineChoice, gemmaInstall, offersGemma, sizeText } from './views/smart-settings.js';
import { modelReadingPreview, smartReadingPreview } from './views/smart-previews.js';
import { gemmaFile } from './smart/engine/gemma.js';
import { offerLinking, proxyWarning } from './views/login.js';

const COMPLETED_KEY = 'bcw.onboardingCompleted';

// MARK: - Prima apertura

/**
 * È la prima volta: nessuna introduzione finita e nessun segno che BCW fosse già in uso (account
 * salvati, account BCW, demo). Chi aggiorna la versione web non la vede. La stessa regola è in
 * `js/theme-boot.js`, che mette il bianco e nero prima del primo disegno.
 */
export function isFirstRun() {
  try {
    if (localStorage.getItem(COMPLETED_KEY) === '1') return false;
    const accounts = JSON.parse(localStorage.getItem('bcw.accounts') || '[]');
    const first = !(Array.isArray(accounts) && accounts.length) && !localStorage.getItem('bcw.cloud.session')
      && !JSON.parse(localStorage.getItem('bcw.demoMode') || 'null');
    if (!first) localStorage.setItem(COMPLETED_KEY, '1');
    return first;
  } catch {
    return false;
  }
}

export function markCompleted() {
  try { localStorage.setItem(COMPLETED_KEY, '1'); } catch { /* ignorato */ }
}

/** Bianco e nero: tocca solo l'interfaccia (le scelte salvate restano quelle vere). */
export function setMonochrome(on) {
  document.documentElement.toggleAttribute('data-mono', on);
}

export const isMonochrome = () => document.documentElement.hasAttribute('data-mono');

/** Lo stato dell'introduzione aperta (`app.onboarding`), che resta anche cambiando sessione. */
export function newOnboarding({ replay = false } = {}) {
  return {
    step: 'welcome', dir: 1, replay,
    // Il colore è scelto quando BCW non è più in bianco e nero.
    chosen: false, typing: false,
    username: '', password: '', error: null, errorHelp: null, loading: false, choices: [],
    bcwChoice: 'none', bcwUsername: '', bcwPassword: '', bcwConfirm: '', bcwError: null, bcwErrorHelp: null, bcwLoading: false,
    draft: null, generating: false, genError: null,
    // Rivedendo l'introduzione: il colore d'accento di prima, con il bordo nella scelta dei colori
    // (4.1); "Continua" senza sceglierne un altro lo tiene.
    previousAccent: null,
    // Il contenuto del passaggio è passato sotto la parte ferma in alto (scorrendo), che si colora.
    scrolled: false,
    // "Sei già dentro" con più account: si sceglie da quale uscire (`exiting`); scollegando
    // dall'account BCW (`unlinking`) un errore va sotto le card (`error`, come quello dell'accesso).
    exiting: false, unlinking: false,
    // Colonne dei campioni dei colori, misurate dopo il disegno (`fitSwatches`).
    swatchColumns: null,
    // Le funzioni dell'account BCW attorno alla nuvola (4.1): quella spiegata, il verso dell'ultimo
    // cambio e se l'ha scelta l'utente (allora non si alternano più da sole). `orbitDiameter` è la
    // misura dell'orbita, ricavata dallo spazio che lascia il passaggio (`fitOrbit`).
    orbit: { selected: 0, dir: 1, userPicked: false }, orbitDiameter: null, orbitTimer: null, orbitTimerFor: null,
    // C'è già un orario (in questo browser o nell'account BCW appena aperto): il passaggio dell'orario
    // non serve. Si decide all'apertura e andando avanti dall'account BCW (4.0, come nell'app), così
    // applicando la bozza il passaggio non sparisce. `null` = non ancora guardato.
    hasTimetable: null, checkingTimetable: false,
  };
}

// MARK: - Passaggi

const STEPS = {
  welcome: { shape: 'cookie12Sided', icon: null, size: 196 },
  colors: { shape: 'flower', icon: 'palette', size: 104 },
  interface: { shape: 'softBurst', icon: 'sparkles', size: 84 },
  dashboard: { shape: 'gem', icon: 'dashboard', size: 84 },
  features: { shape: 'puffy', icon: 'tune', size: 84 },
  notifications: { shape: 'clover8Leaf', icon: 'bellActive', size: 84 },
  smart: { shape: 'softBoom', icon: 'lightbulb', size: 84 },
  model: { shape: 'cookie6Sided', icon: 'memory', size: 84 },
  classeviva: { shape: 'cookie9Sided', icon: 'graduationCap', size: 84 },
  bcw: { shape: 'sunny', icon: 'cloud', size: 84 },
  timetable: { shape: 'cookie7Sided', icon: 'wand', size: 84 },
  done: { shape: 'verySunny', icon: 'check', size: 196 },
};
const ORDER = Object.keys(STEPS);

/**
 * I passaggi che si vedono: l'orario dalle lezioni solo con la scheda Orario, un account e se un
 * orario non c'è già.
 */
function visibleSteps(ctx) {
  const ob = ctx.app.onboarding;
  return ORDER.filter((step) => step !== 'timetable' || (timetableAllowed(ctx) && !ob?.hasTimetable));
}

const timetableAllowed = (ctx) => ctx.prefs.showsTimetableTab && ctx.model.phase === 'signedIn';

function go(ctx, delta) {
  const ob = ctx.app.onboarding;
  // Prima del passaggio dell'orario si guarda se l'orario c'è già: con l'account BCW appena aperto
  // può essere sul server e non ancora in questo browser (al massimo 4 secondi).
  if (delta > 0 && ob?.step === 'bcw' && timetableAllowed(ctx)) {
    if (ob.checkingTimetable) return;
    ob.checkingTimetable = true;
    ctx.model.hasTimetableData()
      .then((has) => { ob.hasTimetable = has; })
      .catch(() => {})
      .finally(() => {
        ob.checkingTimetable = false;
        if (ctx.app.onboarding === ob && ob.step === 'bcw') advance(ctx, delta);
        ctx.update();
      });
    return;
  }
  advance(ctx, delta);
}

function advance(ctx, delta) {
  const ob = ctx.app.onboarding;
  const steps = visibleSteps(ctx);
  const index = ORDER.indexOf(ob.step);
  const target = delta > 0 ? steps.find((s) => ORDER.indexOf(s) > index) : steps.findLast((s) => ORDER.indexOf(s) < index);
  if (!target) return;
  navigator.vibrate?.(4);
  document.activeElement?.blur?.();
  ob.dir = delta > 0 ? 1 : -1;
  ob.step = target;
  ob.typing = false;
  // Il passaggio nuovo parte in cima, con la parte ferma senza colore.
  ob.scrolled = false;
  ob.exiting = false;
}

/** Centro di un elemento, da cui parte il cerchio dei colori. */
function centerOf(el) {
  const rect = el?.getBoundingClientRect?.();
  return rect && rect.width ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 } : null;
}

// MARK: - Pagina

export function renderOnboarding(ctx) {
  const ob = ctx.app.onboarding;
  // Riaprendo l'introduzione con un orario già fatto il passaggio non conta fin dall'inizio.
  if (ob.hasTimetable == null && ctx.model.phase !== 'launching') ob.hasTimetable = !ctx.model.timetable.isEmpty;
  const steps = visibleSteps(ctx);
  // Un passaggio sparito (l'orario, spegnendo la scheda) porta al successivo.
  if (!steps.includes(ob.step)) ob.step = steps.find((s) => ORDER.indexOf(s) > ORDER.indexOf(ob.step)) ?? 'done';
  const step = ob.step;
  const index = steps.indexOf(step);
  const wide = !!ctx.wide;
  const typing = isTyping(ctx);
  // Lo spazio in cima ha la sua chiave: senza, passando dall'accoglienza (o alla fine) il morph lo
  // riusava per il contenitore delle pagine, che risultava nuovo, e la pagina compariva di colpo.
  const top = step === 'welcome' || step === 'done'
    ? '<div class="ob-top-spacer" data-key="ob-top-spacer"></div>'
    : `<div class="ob-top" data-key="ob-top"><button class="icon-btn" data-action="ob-back" aria-label="Indietro" title="Indietro">${icon('arrowBack')}</button>
      ${wavyProgress(index, Math.max(1, steps.length - 1), { label: "Avanzamento dell'introduzione" })}
      <button class="btn text xs" data-action="ob-skip">Salta</button></div>`;
  const parts = renderStep(ctx, step);
  // Le due pagine dell'orario (ore e anteprima) scorrono come due passaggi.
  const key = `ob-${parts.key ?? step}`;
  const attrs = 'data-key="onboarding" role="dialog" aria-modal="true" aria-label="Introduzione a BCW"';
  // L'orbita dell'account BCW, con la sua misura e l'alternanza delle funzioni (dopo il disegno).
  const orbit = orbitShown(ctx) && ob.orbitDiameter ? ob.orbitDiameter : null;
  ctx.afterRender(() => {
    fitOrbit(ctx);
    fitSwatches(ctx);
    syncOrbitTimer(ctx);
  });
  if (!wide) {
    const body = parts.center ? centerPage(parts) : page(parts);
    // Barra e forma restano ferme in alto e il passaggio scorre sotto (4.1, come nell'app): quando
    // il contenuto ci passa sotto si colorano come la barra delle pagine (`scrolled`).
    return `<div class="onboarding ${typing ? 'typing' : ''} ${ob.scrolled ? 'scrolled' : ''}" ${attrs}>
      <div class="ob-column"><div class="ob-header" data-key="ob-header">${top}${typing ? '' : hero(step, { orbit, ctx })}</div>
        ${axisPage('onboarding', ob.dir, key, body, { cls: 'ob-axis', inPlace: true })}</div></div>`;
  }
  // Schermi larghi: titolo e spiegazione scorrono di lato nella colonna a sinistra, sopra la
  // forma; il contenuto nella colonna a destra. Nell'accoglienza e alla fine la colonna a sinistra
  // ha solo la forma, più grande, e a destra titolo e pulsanti.
  const heading = parts.center ? '' : headingBlock(parts);
  const main = parts.center ? centerPage(parts) : page(parts, { heading: false });
  return `<div class="onboarding wide" ${attrs}><div class="ob-frame">${top}
      <div class="ob-panel ${parts.center ? 'center' : ''}">
        <div class="ob-aside">${axisPage('ob-aside', ob.dir, `${key}-aside`, heading, { cls: 'ob-aside-axis', inPlace: true })}${hero(step, { orbit, ctx })}</div>
        ${axisPage('onboarding', ob.dir, key, main, { cls: 'ob-axis', inPlace: true })}</div></div></div>`;
}

/** Con la tastiera aperta sui telefoni (sugli schermi larghi c'è posto per tutto). */
const isTyping = (ctx) => !!ctx.app.onboarding?.typing && !ctx.wide;

/**
 * Le parti di un passaggio: `{ title, subtitle, content, actions }`, oppure per accoglienza e fine
 * `{ center: true, title, text, actions: [html…] }`; `key` distingue le pagine di uno stesso passaggio.
 */
function renderStep(ctx, step) {
  switch (step) {
    case 'welcome': return welcomePage();
    case 'colors': return colorsPage(ctx);
    case 'interface': return interfacePage(ctx);
    case 'dashboard': return dashboardPage(ctx);
    case 'features': return featuresPage(ctx);
    case 'notifications': return notificationsPage(ctx);
    case 'smart': return smartPage(ctx);
    case 'model': return modelPage(ctx);
    case 'classeviva': return classevivaPage(ctx);
    case 'bcw': return bcwPage(ctx);
    case 'timetable': return timetablePage(ctx);
    default: return donePage(ctx);
  }
}

/** Le parti di un passaggio con titolo, spiegazione, contenuto e azioni. */
const stepParts = (title, subtitle, content, actions) => ({ title, subtitle, content, actions });

const headingBlock = ({ title, subtitle }) => `<div class="ob-heading stagger" style="--i:0"><h1>${esc(title)}</h1><p>${esc(subtitle)}</p></div>`;

/** Titolo, spiegazione e contenuto che scorrono, con le azioni ferme in fondo. */
function page(parts, { heading = true } = {}) {
  return `<div class="ob-page"><div class="ob-scroll" data-bar-ignore><div class="ob-content">
      ${heading ? headingBlock(parts) : ''}${parts.content}</div></div>
    <div class="ob-actions">${parts.actions}</div></div>`;
}

/** Accoglienza e fine: titolo grande, testo e pulsanti. */
function centerPage({ title, text, done = false, actions }) {
  return `<div class="ob-page ob-center-page"><div class="ob-center">
      ${stagger(0, `<h1 class="ob-big${done ? ' done' : ''}">${esc(title)}</h1>`)}${stagger(1, `<p>${esc(text)}</p>`)}</div>
    <div class="ob-actions">${actions.map((html, i) => stagger(i + 2, html)).join('')}</div></div>`;
}

/** Il pulsante principale: "Continua" con la freccia. */
function nextButton({ title = 'Continua', action = 'ob-next', disabled = false, loading = false, attrs = '' } = {}) {
  return `<button class="btn filled m wide ob-next" data-action="${action}"${disabled ? ' disabled' : ''}${attrs}>
    ${loading ? loadingIndicator({ size: 'small' }) : `<span>${esc(title)}</span>${icon('arrowBack', { cls: 'ob-arrow' })}`}</button>`;
}

const stagger = (index, html) => `<div class="stagger" style="--i:${index}">${html}</div>`;

function formRow(label, control, { iconName, subtitle, cls = '' } = {}) {
  return `<div class="list-item form-row ${cls}">${iconName ? `<span class="form-icon">${icon(iconName)}</span>` : ''}<span class="li-text"><strong>${esc(label)}</strong>${subtitle ? `<small>${esc(subtitle)}</small>` : ''}</span>${control}</div>`;
}

function toggleRow(label, checked, action, { iconName, subtitle, disabled = false, params = {}, cls = '' } = {}) {
  return `<label class="list-item form-row toggle-row ${disabled ? 'disabled' : ''} ${cls}">${iconName ? `<span class="form-icon">${icon(iconName)}</span>` : ''}<span class="li-text"><strong>${esc(label)}</strong>${subtitle ? `<small>${esc(subtitle)}</small>` : ''}</span>${toggle(checked, action, { label, disabled, params })}</label>`;
}

/** Un errore, con "Hai bisogno di aiuto?" e la domanda giusta del sito di supporto (4.1) se c'è. */
function errorBox(message, help = null) {
  return message ? loginErrorBox(message, help).replace('class="login-error', 'class="login-error ob-error') : '';
}

// MARK: - Forma in cima

/**
 * La forma di ogni passaggio, che si trasforma nella successiva e ruota lentamente, con l'icona al
 * centro e altre due forme più piccole attorno; nell'accoglienza al centro c'è il logo. Le forme
 * sono disegnate da `animateMorphShapes` (fuori dal morph, `data-morph-skip`).
 */
const SATELLITES_A = ['pill', 'gem', 'cookie6Sided', 'pentagon', 'sunny', 'clover4Leaf', 'pentagon', 'flower', 'puffyDiamond', 'arch', 'pill', 'flower'];
const SATELLITES_B = ['cookie9Sided', 'pill', 'sunny', 'gem', 'puffy', 'softBoom', 'gem', 'sunny', 'pill', 'cookie7Sided', 'clover4Leaf', 'clover8Leaf'];

function hero(step, { orbit = null, ctx = null } = {}) {
  const info = STEPS[step];
  const index = ORDER.indexOf(step);
  const side = index % 2 === 0 ? 1 : -1;
  // Con la forma grande più vicine e più piccole: non devono toccare i bordi dello schermo.
  const big = info.size >= 190;
  const a = big ? { x: 0.56 * side, y: -0.42, s: 0.24 } : { x: 0.62 * side, y: -0.42, s: 0.3 };
  const b = big ? { x: -0.6 * side, y: 0.36, s: 0.3 } : { x: -0.66 * side, y: 0.34, s: 0.38 };
  const center = info.icon
    ? `<span class="ob-hero-center" data-key="ob-center-${info.icon}">${icon(info.icon)}</span>`
    : `<span class="ob-hero-center logo" data-key="ob-center-logo">${logo('ob-logo', { stacked: true })}</span>`;
  // Sugli schermi larghi più grande (`--wide`, limitata dalla finestra nel CSS). La forma con le
  // altre due scivola con la molla quando cambia posto (`data-flip`). Con l'orbita dell'account
  // BCW la forma al centro è il 30% dell'orbita e le due forme piccole lasciano il posto alle orbite.
  const wide = Math.round(info.size * (big ? 1.35 : 1.95));
  const size = orbit ? `--orbit:${orbit}px;--size:${Math.round(orbit * 0.3)}px;` : '';
  // Solo l'orbita si legge con gli screen reader (le sue funzioni sono pulsanti).
  return `<div class="ob-hero ${step === 'welcome' ? 'welcome' : ''} ${orbit ? 'orbiting' : ''}" style="--base:${info.size}px;--wide:${wide}px;${size}"${orbit ? '' : ' aria-hidden="true"'} data-key="ob-hero">
    <div class="ob-hero-art" data-flip="ob-hero">
    ${orbit ? orbitView(ctx, orbit) : `<span class="ob-sat a" style="--x:${a.x};--y:${a.y};--s:${a.s}">${morphSVG('ob-sat-a', SATELLITES_A[index])}</span>
    <span class="ob-sat b" style="--x:${b.x};--y:${b.y};--s:${b.s}">${morphSVG('ob-sat-b', SATELLITES_B[index])}</span>`}
    <span class="ob-main" aria-hidden="true">${morphSVG('ob-main', info.shape)}</span>${center.replace('<span class="ob-hero-center', '<span aria-hidden="true" class="ob-hero-center')}
    ${step === 'done' ? shapeBurst() : ''}</div></div>`;
}

function morphSVG(key, name) {
  return `<svg class="ob-shape" viewBox="0 0 100 100" data-key="${key}" data-shape="${name}" data-morph-skip><path d="${shapes[name]}"/></svg>`;
}

/** Coriandoli di forme che escono dal centro, ruotano e svaniscono (pagina finale). */
function shapeBurst() {
  const names = ['cookie9Sided', 'sunny', 'pill', 'clover4Leaf', 'gem', 'flower', 'puffy', 'pentagon'];
  const colors = ['var(--primary)', 'var(--tertiary)', 'var(--secondary)', 'var(--primary-container)', 'var(--tertiary-container)'];
  const pieces = Array.from({ length: 18 }, (_, i) => {
    const angle = ((i * 20 + (i % 2 === 0 ? 6 : -6)) * Math.PI) / 180;
    const distance = i % 3 === 0 ? 190 : (i % 2 === 0 ? 150 : 120);
    const size = i % 3 === 0 ? 26 : 16;
    return `<i style="--dx:${(Math.cos(angle) * distance).toFixed(1)}px;--dy:${(Math.sin(angle) * distance).toFixed(1)}px;--spin:${i % 2 === 0 ? 180 : -220}deg;--piece:${size}px;color:${colors[i % 5]}">${shape(names[i % names.length])}</i>`;
  }).join('');
  return `<span class="ob-burst" data-key="ob-burst">${pieces}</span>`;
}

// MARK: Forme che si trasformano

/**
 * Come `MorphShape` nell'app: ogni forma è campionata in 180 punti alla stessa distanza lungo il
 * contorno, in senso orario, dal punto più in alto al centro; la trasformazione interpola i punti
 * con una molla. Cambiando forma a metà si riparte da dove si è, senza salti.
 */
const SAMPLES = 180;
const sampled = new Map();

function samplePoints(name) {
  if (sampled.has(name)) return sampled.get(name);
  const poly = flattenPath(shapes[name] ?? shapes.circle);
  // Lunghezze progressive lungo il contorno chiuso.
  const lengths = [0];
  for (let i = 1; i <= poly.length; i++) {
    const [ax, ay] = poly[i - 1];
    const [bx, by] = poly[i % poly.length];
    lengths.push(lengths[i - 1] + Math.hypot(bx - ax, by - ay));
  }
  const total = lengths[lengths.length - 1];
  const count = SAMPLES * 4;
  const dense = [];
  let segment = 0;
  for (let i = 0; i < count; i++) {
    const target = (total * i) / count;
    while (segment < poly.length - 1 && lengths[segment + 1] < target) segment++;
    const [ax, ay] = poly[segment];
    const [bx, by] = poly[(segment + 1) % poly.length];
    const span = lengths[segment + 1] - lengths[segment] || 1;
    const t = (target - lengths[segment]) / span;
    dense.push([ax + (bx - ax) * t, ay + (by - ay) * t]);
  }
  // Senso orario sullo schermo (y verso il basso): area con il segno positivo.
  let area = 0;
  for (let i = 0; i < count; i++) {
    const [x1, y1] = dense[i];
    const [x2, y2] = dense[(i + 1) % count];
    area += x1 * y2 - x2 * y1;
  }
  if (area < 0) dense.reverse();
  // Si parte dal punto che sta più dritto sopra il centro.
  let start = 0;
  let best = Infinity;
  dense.forEach(([x, y], i) => {
    let diff = Math.atan2(y - 50, x - 50) + Math.PI / 2;
    diff = Math.abs(Math.atan2(Math.sin(diff), Math.cos(diff)));
    if (diff < best) { best = diff; start = i; }
  });
  const points = Array.from({ length: SAMPLES }, (_, k) => dense[(start + k * 4) % count]);
  sampled.set(name, points);
  return points;
}

const pathOf = (points) => `M${points.map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`).join('L')}Z`;

/** Molla smorzata (risposta 0,5 s, smorzamento 0,8), come `Motion.spatial` nell'app. */
function springEase(seconds) {
  const omega = (2 * Math.PI) / 0.5;
  const zeta = 0.8;
  const damped = omega * Math.sqrt(1 - zeta * zeta);
  return 1 - Math.exp(-zeta * omega * seconds) * (Math.cos(damped * seconds) + ((zeta * omega) / damped) * Math.sin(damped * seconds));
}

const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.motion === 'reduced';

/** Dopo ogni disegno: le forme a cui è cambiato `data-shape` si trasformano nella nuova. */
export function animateMorphShapes(root) {
  for (const svg of root.querySelectorAll('svg.ob-shape[data-shape]')) {
    const target = svg.dataset.shape;
    if (svg.morphShape === target) continue;
    const previous = svg.morphShape;
    svg.morphShape = target;
    if (!previous) continue;
    const path = svg.firstElementChild;
    const to = samplePoints(target);
    const from = svg.morphPoints ?? samplePoints(previous);
    cancelAnimationFrame(svg.morphFrame);
    if (reducedMotion()) {
      svg.morphPoints = to;
      path.setAttribute('d', pathOf(to));
      continue;
    }
    const begin = performance.now();
    const frame = (now) => {
      const seconds = (now - begin) / 1000;
      const done = seconds >= 0.75;
      const t = done ? 1 : springEase(seconds);
      const points = from.map(([x, y], i) => [x + (to[i][0] - x) * t, y + (to[i][1] - y) * t]);
      svg.morphPoints = points;
      path.setAttribute('d', pathOf(points));
      if (!done) svg.morphFrame = requestAnimationFrame(frame);
    };
    svg.morphFrame = requestAnimationFrame(frame);
  }
}

// MARK: - Accoglienza

function welcomePage() {
  return {
    center: true,
    title: 'Ciao! Questa è BCW',
    text: "Better ClasseViVa: voti, compiti, orario e comunicazioni di Classeviva, in un'app fatta su misura per te.",
    actions: [nextButton({ title: 'Inizia' }), '<button class="btn text m wide" data-action="ob-skip">Salta introduzione</button>'],
  };
}

// MARK: - Colori

/** Le forme dei campioni: ogni colore la sua. */
const SWATCH_SHAPES = ['cookie9Sided', 'sunny', 'clover4Leaf', 'cookie6Sided', 'gem', 'softBurst', 'flower', 'puffy', 'cookie12Sided', 'pentagon'];

const maskOf = (name) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="${shapes[name]}"/></svg>`)}")`;

function isDark(ctx) {
  const mode = ctx.prefs.get('appearance');
  return mode === 'dark' || (mode === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
}

function colorsPage(ctx) {
  const ob = ctx.app.onboarding;
  const prefs = ctx.prefs;
  const lib = Theme.library;
  // La libreria dei colori serve per i campioni: si carica una volta sola.
  if (!lib) ctx.task('color-library', () => loadColorLibrary().catch(() => {}));
  const accent = normalizeHex(prefs.get('accentColor')) ?? DEFAULT_ACCENT;
  const dark = isDark(ctx);
  const isCustom = !AccentPresets.some(([hex]) => hex === accent);
  // Rivedendo l'introduzione il colore di prima ha un bordo attorno alla sua forma (4.1) e
  // "Continua" senza sceglierne un altro lo tiene.
  const previous = ob.previousAccent;
  const previousIsCustom = !!previous && !AccentPresets.some(([hex]) => hex === previous);
  const check = `<span class="ob-swatch-check">${icon('check')}</span>`;
  const items = AccentPresets.map(([hex, name], i) => {
    const [c1, c2, c3] = lib ? swatchColors(lib, hex, prefs.get('colorStyle'), dark) : [hex, hex, hex];
    const selected = ob.chosen && hex === accent;
    const isPrevious = hex === previous;
    const title = name.replace(' (BCW)', '');
    const shapeName = SWATCH_SHAPES[i % SWATCH_SHAPES.length];
    return stagger(i + 1, `<button class="ob-swatch ${selected ? 'selected' : ''} ${isPrevious ? 'previous' : ''}" style="--side:${swatchSide(ctx, selected)}px" data-action="ob-color" data-value="${hex}" aria-label="${esc(title)}${isPrevious ? ', colore attuale' : ''}" aria-pressed="${selected}">
      <span class="ob-swatch-art">${isPrevious ? swatchRing(ctx, shapeName, selected) : ''}<span class="ob-swatch-fill" style="--c1:${c1};--c2:${c2};--c3:${c3};--mask:${esc(maskOf(shapeName))}"></span>${selected ? check : ''}</span>
      <span class="ob-swatch-name">${esc(title)}</span></button>`);
  });
  // Un colore qualsiasi, come "Altro" nell'app (qui il selettore dei colori del browser).
  const customSelected = ob.chosen && isCustom;
  items.push(stagger(AccentPresets.length + 1, `<label class="ob-swatch custom ${customSelected ? 'selected' : ''} ${previousIsCustom ? 'previous' : ''}" style="--side:${swatchSide(ctx, customSelected)}px" title="Scegli un colore qualsiasi">
    <span class="ob-swatch-art">${previousIsCustom ? swatchRing(ctx, 'arch', customSelected) : ''}<span class="ob-swatch-fill rainbow" style="--mask:${esc(maskOf('arch'))}"></span>${customSelected ? check : ''}</span>
    <span class="ob-swatch-name">Altro</span><input type="color" value="${accent}" data-change="ob-color-pick" aria-label="Scegli un colore qualsiasi${previousIsCustom ? ', colore attuale' : ''}"></label>`));
  // Quattro per riga (sei sugli schermi larghi), o meno se non ci stanno, ognuna con lo stesso
  // spazio prima, tra e dopo i campioni: l'ultima, più corta, resta centrata (4.1, come nell'app).
  const columns = swatchColumns(ctx);
  const rows = [];
  for (let i = 0; i < items.length; i += columns) rows.push(`<div class="ob-swatch-row">${items.slice(i, i + columns).join('')}</div>`);
  return stepParts('Scegli i tuoi colori',
    previous
      ? "Da qui comincia tutto: l'app prende il colore che tocchi. Quello con il bordo è il colore che hai ora."
      : "Da qui comincia tutto: l'app prende il colore che tocchi. Potrai cambiarlo quando vuoi in Impostazioni › Aspetto.",
    `<div class="ob-swatches" style="--columns:${columns}">${rows.join('')}</div>`,
    nextButton({ action: 'ob-colors-next', disabled: !ob.chosen && !previous }));
}

/** Lato della forma di un campione (più grande quello scelto) e del suo riquadro, in px. */
const swatchSide = (ctx, selected) => (ctx.wide ? (selected ? 74 : 66) : (selected ? 60 : 54));
const swatchBox = (ctx) => (ctx.wide ? 86 : 74);

/**
 * Il bordo del colore di prima: il contorno della forma a 5 px (`shapeOutline`, come
 * `MaterialShapeOutline(distance: 5)` dell'app), largo 2 px. Diventando il colore scelto la forma
 * cresce e il contorno la segue (`transition: d`).
 */
const swatchRing = (ctx, name, selected) => outlineSVG(name, swatchSide(ctx, selected), 5, swatchBox(ctx), { cls: 'ob-swatch-ring' });

/** Larghezza di un campione (con il nome) e quanti al massimo per riga. */
const swatchLayout = (ctx) => (ctx.wide ? { item: 88, perRow: 6 } : { item: 76, perRow: 4 });

/**
 * Campioni per riga: al massimo quattro (sei sugli schermi larghi), meno se non ci stanno (come
 * `EvenRows` nell'app). Prima del disegno una stima dalla finestra; dopo, la misura vera.
 */
function swatchColumns(ctx) {
  const ob = ctx.app.onboarding;
  const { item, perRow } = swatchLayout(ctx);
  if (ob.swatchColumns) return Math.min(perRow, ob.swatchColumns);
  const width = window.innerWidth;
  const room = ctx.wide
    ? ((Math.min(1240, width) - 48 - 96 - 56) * 7) / 12
    : Math.min(560, width) - (width >= 600 ? 64 : 48);
  return Math.max(1, Math.min(perRow, Math.floor(room / item)));
}

function fitSwatches(ctx) {
  const ob = ctx.app.onboarding;
  if (ob?.step !== 'colors') return;
  const el = document.querySelector('.onboarding .ob-axis > .axis-page:not([data-exiting]) .ob-swatches');
  if (!el?.clientWidth) return;
  const { item, perRow } = swatchLayout(ctx);
  const columns = Math.max(1, Math.min(perRow, Math.floor(el.clientWidth / item)));
  if (columns === swatchColumns(ctx)) return;
  ob.swatchColumns = columns;
  ctx.update();
}

/** Sceglie un colore: BCW esce dal bianco e nero con un cerchio che parte dal campione. */
function chooseColor(ctx, hex, point) {
  const ob = ctx.app.onboarding;
  navigator.vibrate?.(6);
  ctx.revealTheme(point, async () => {
    setMonochrome(false);
    ctx.prefs.set('accentColor', hex);
    ob.chosen = true;
    await Theme.applyColors(ctx.prefs);
  });
}

// MARK: - Tema

function interfacePage(ctx) {
  const prefs = ctx.prefs;
  const icons = { system: 'contrast', light: 'sun', dark: 'circleFill' };
  const modes = connectedGroup(Object.entries(AppearanceMode).map(([value, title]) => [value, `<span class="ob-mode">${icon(icons[value])}<span>${esc(title)}</span></span>`]),
    prefs.get('appearance'), 'ob-appearance', { height: 64 });
  // Sugli schermi larghi, dove l'app chiede lo stile dell'interfaccia (Material 3 o Liquid Glass),
  // la spaziatura della barra laterale; con il layout dei telefoni la barra non c'è.
  const rail = ctx.wide ? stagger(3, railChoices(ctx)) : '';
  return stepParts("Com'è la tua app?",
    ctx.wide
      ? 'Chiara o scura, con quanto contrasto e quanto spazio nella barra laterale. Si cambia anche dopo, in Impostazioni › Aspetto.'
      : 'Chiara o scura, e con quanto contrasto tra i colori. Si cambia anche dopo, in Impostazioni › Aspetto.',
    stagger(1, `<div class="stack gap-8"><h3 class="list-header">Tema</h3>${modes}</div>`)
      + stagger(2, listGroup([formRow('Contrasto', select(Object.entries(Contrast), prefs.get('contrast'), 'pref-contrast', { label: 'Contrasto' }), { iconName: 'contrast' })],
        { footer: 'Più contrasto rende testi e pulsanti più netti sullo sfondo.' }))
      + rail,
    nextButton());
}

// MARK: - Dashboard

/** Una scelta tra due, in una card grande con un'anteprima stilizzata. */
function previewChoice(title, subtitle, selected, action, value, preview) {
  return `<button class="ob-choice ${selected ? 'selected' : ''}" data-action="${action}" data-value="${value}" aria-pressed="${selected}">
    <span class="ob-choice-preview">${preview}</span>
    <span class="ob-choice-text"><strong>${esc(title)}</strong><small>${esc(subtitle)}</small></span>
    ${selected ? `<span class="ob-choice-check">${icon('checkCircleFill')}</span>` : ''}</button>`;
}

function dashboardPreview(mode) {
  const row = (cls) => `<i class="ob-pv-row ${cls}"></i>`;
  if (mode === 'list') {
    const week = Array.from({ length: 5 }, (_, i) => `<i class="${i === 2 ? 'on' : ''}"></i>`).join('');
    return `<span class="ob-pv"><span class="ob-pv-week">${week}</span><i class="ob-pv-title"></i>${row('accent')}${row('')}${row('')}</span>`;
  }
  const month = Array.from({ length: 28 }, (_, i) => `<i class="${i === 10 ? 'on' : ''}"></i>`).join('');
  return `<span class="ob-pv"><span class="ob-pv-month">${month}</span>${row('accent')}${row('')}</span>`;
}

function dashboardPage(ctx) {
  // La vista del layout in cui si sta facendo l'introduzione (4.1.2: desktop da 840 px, come la shell).
  const mode = ctx.prefs.dashboardModeFor(ctx.wide);
  // Il consiglio sotto la scelta adatta allo schermo (4.1, come nell'app): la Lista sui telefoni, il
  // Calendario (con i prossimi giorni accanto) sugli schermi larghi.
  const recommended = ctx.wide ? 'calendar' : 'list';
  const badge = `<span class="ob-badge">${icon('thumbsUp')}<span>${ctx.wide ? 'Consigliato per schermi larghi' : 'Consigliato'}</span></span>`;
  return stepParts('Come vuoi la Dashboard?',
    'È la prima cosa che vedi: i prossimi compiti, le verifiche e gli eventi. Si cambia anche dopo, in Impostazioni › Dashboard.',
    stagger(1, `<div class="stack gap-10"><div class="ob-choices">${previewChoice('Lista', 'Vista compatta', mode === 'list', 'ob-dashboard', 'list', dashboardPreview('list'))}
      ${previewChoice('Calendario', 'Vista estesa', mode === 'calendar', 'ob-dashboard', 'calendar', dashboardPreview('calendar'))}</div>
      <div class="ob-choices ob-badges">${['list', 'calendar'].map((value) => `<span>${value === recommended ? badge : ''}</span>`).join('')}</div></div>`),
    nextButton());
}

// MARK: - Barra laterale (solo web, nel passaggio del tema sugli schermi larghi)

const RAIL_CHOICES = [
  ['spacious', 'Spaziosa', 'Voci ampie e ariose'],
  ['normal', 'Normale', 'Più raccolta'],
  ['compact', 'Compatta', 'Tutto a colpo d\'occhio'],
];

/**
 * Una barra laterale in piccolo con il pannello della pagina accanto: le voci (la prima scelta,
 * nella pillola) e i titoli dei gruppi alla distanza della spaziatura, così si vede quante sezioni
 * stanno nello stesso spazio.
 */
function railPreview(density) {
  const item = (width, on = false) => `<span class="ob-pv-item ${on ? 'on' : ''}"><b></b><em style="width:${width}%"></em></span>`;
  const head = '<span class="ob-pv-head"></span>';
  const rows = [item(62, true), item(44), item(36), item(28), head, item(58), item(70), head, item(52), item(40), head, item(46), item(60), item(38), item(54), item(42), item(50)].join('');
  return `<span class="ob-pv ob-pv-shell ${density}"><span class="ob-pv-rail">${rows}</span>
    <span class="ob-pv-panel"><i></i><i></i><i></i><i></i></span></span>`;
}

/** Le tre spaziature, nel passaggio del tema (solo sugli schermi larghi). */
function railChoices(ctx) {
  const current = ctx.prefs.get('railDensity');
  return `<div class="stack gap-8"><h3 class="list-header">Barra laterale</h3>
    <div class="ob-choices three">${RAIL_CHOICES.map(([value, title, subtitle]) => previewChoice(title, subtitle, current === value, 'ob-rail-density', value, railPreview(value))).join('')}</div></div>`;
}

// MARK: - Funzioni

function featuresPage(ctx) {
  const p = ctx.prefs;
  const lockLabel = Lock.biometryAvailable ? 'Blocca con passkey' : 'Blocca con un codice';
  // Senza la scheda Orario le verifiche nell'orario sono spente e grigie (4.1, come nell'app).
  const timetable = p.showsTimetableTab;
  return stepParts('Cosa ti serve?', "Puoi tenere tutto così com'è: ogni scelta si cambia in Impostazioni.",
    stagger(1, listGroup([
      toggleRow('Scheda Orario', timetable, 'pref-tt-tab', { iconName: 'timetable', subtitle: 'Il tuo orario settimanale, tra Dashboard e Voti' }),
      toggleRow("Verifiche nell'orario", p.timetableShowsTests, 'pref-tt-tests', { iconName: 'test', subtitle: 'Segna nella lista le verifiche di Classeviva', disabled: !timetable, cls: timetable ? '' : 'dimmed' }),
    ], { header: 'Orario' }))
    + stagger(2, listGroup([
      toggleRow(lockLabel, p.get('useLock') && !!Lock.method, 'pref-lock', { iconName: 'lock', subtitle: 'Ogni volta che torni su BCW' }),
    ], { header: 'Sicurezza' })),
    nextButton());
}

// MARK: - Notifiche

/**
 * "Non perderti le cose importanti" (4.1, prima le notifiche stavano in "Cosa ti serve?"):
 * l'anteprima delle notifiche, che cambia con le scelte, poi le novità con "Scegli le novità" (i
 * tipi uno per uno e i dettagli da nascondere, in un foglio) e a parte i promemoria con l'orario.
 */
function notificationsPage(ctx) {
  const p = ctx.prefs;
  const supported = Reminders.supported;
  const news = newsCount(p) > 0;
  const reminders = p.get('homeworkReminders');
  const hours = [];
  for (let h = 14; h <= 22; h++) hours.push([h, `${h}:00`]);
  return stepParts('Non perderti le cose importanti',
    'Nuovi voti, comunicazioni e compiti ti raggiungono anche mentre fai altro, con BCW aperta in una scheda o installata come app. Si cambia anche dopo, in Impostazioni › Notifiche.',
    stagger(1, notificationsOverviewPreview({ news, reminders, hidingDetails: p.notificationsHideDetails, reminderHour: p.get('reminderHour') }))
      + stagger(2, listGroup([
        toggleRow('Novità', news, 'ob-news', { iconName: 'bellActive', subtitle: 'Voti, comunicazioni, note, assenze e compiti', disabled: !supported }),
        listItem({
          title: 'Scegli le novità', subtitle: newsSummary(p), action: 'ob-news-choices', cls: 'form-row', disabled: !supported,
          leading: `<span class="form-icon">${icon('tune')}</span>`, trailing: icon('chevronRight', { cls: 'trailing-icon' }),
        }),
      ], { footer: supported ? '' : 'Questo browser non supporta le notifiche.' }))
      // L'orario direttamente qui (4.1), come in Impostazioni › Notifiche › Promemoria: sempre al
      // suo posto, spento e grigio finché i promemoria sono spenti.
      + stagger(3, listGroup([
        toggleRow('Promemoria', reminders, 'pref-reminders', { iconName: 'bell', subtitle: 'La sera prima di compiti e verifiche', disabled: !supported }),
        formRow('Orario', select(hours, p.get('reminderHour'), 'pref-reminder-hour', { label: 'Orario', disabled: !reminders }), { iconName: 'clock', cls: reminders ? '' : 'dimmed' }),
      ])),
    nextButton());
}

/** Tipi di novità accesi (solo quelli che esistono). */
const newsCount = (p) => p.get('newsNotifications').filter((kind) => NewsKind[kind]).length;

/** Quanti tipi di novità sono accesi e se i dettagli sono nascosti. */
function newsSummary(p) {
  const count = newsCount(p);
  const total = Object.keys(NewsKind).length;
  let kinds;
  if (count === total) kinds = 'Tutti i tipi';
  else if (count === 0) kinds = 'Nessun tipo';
  else kinds = `${count} ${count === 1 ? 'tipo' : 'tipi'} su ${total}`;
  return p.notificationsHideDetails ? `${kinds}, senza dettagli` : kinds;
}

/** "Scegli le novità": l'anteprima, i tipi uno per uno e i dettagli da nascondere (4.1). */
function newsChoicesSheet() {
  return {
    id: 'ob-news',
    render: (ctx) => {
      const p = ctx.prefs;
      const supported = Reminders.supported;
      return {
        title: 'Novità',
        body: `<div class="sheet-pad stack gap-24">${newsPreview({ grades: p.newsEnabled('grades'), notices: p.newsEnabled('notices'), hidingDetails: p.notificationsHideDetails })}
          ${listGroup(Object.values(NewsKind).map((kind) => toggleRow(kind.title, p.newsEnabled(kind.id), 'pref-news', { iconName: kind.icon, disabled: !supported, params: { kind: kind.id } })), {
    header: 'Novità',
    footer: supported ? 'Una notifica per ogni novità trovata mentre BCW è aperta, anche in secondo piano o installata come app.' : 'Questo browser non supporta le notifiche.',
  })}
          ${listGroup([toggleRow('Nascondi i dettagli', p.notificationsHideDetails, 'pref-hide-details', { iconName: 'visibilityOff', subtitle: 'Niente voti, testi o docenti' })], {
    header: 'Privacy',
    footer: "Le notifiche dicono solo cosa c'è di nuovo: utile per la privacy, o per non rovinarti la sorpresa. Vale anche per i promemoria.",
  })}</div>`,
      };
    },
  };
}

// MARK: - Funzioni intelligenti (4.2)

const SMART_FEATURES = [
  ['smartEvents', 'test', 'Riconosci verifiche e compiti', 'Anche se il docente li segna come eventi'],
  ['smartSummary', 'sparkles', 'Riassunto della giornata', 'Verifiche, compiti, eventi e voti in poche frasi'],
  ['smartSearch', 'search', 'Ricerca con le frasi', 'Per esempio "voti sotto il 6"'],
  ['smartNotices', 'hourglass', 'Scadenze delle comunicazioni', 'Moduli, pagamenti e appuntamenti da ricordare'],
  ['smartStudy', 'target', 'Cosa studiare', 'Lezioni, materiale e un piano fino alla verifica'],
  ['smartForecast', 'trendingUp', 'Previsione della media', 'Dove può arrivare a fine periodo'],
];

/** Ciò che BCW fa da sola leggendo il registro: un esempio che cambia con gli interruttori, e le funzioni una per una. */
function smartPage(ctx) {
  const p = ctx.prefs;
  return stepParts('BCW ti dà una mano', 'Legge quello che scrivono i docenti e lo mette in ordine per te. Spegni ciò che non ti serve.',
    stagger(1, `${smartReadingPreview({ events: p.smartEvents, summary: p.smartSummary })}<p class="ob-sample-note">Dati di esempio, non veri.</p>`)
      + stagger(2, listGroup(SMART_FEATURES.map(([key, iconName, title, subtitle]) => toggleRow(title, p.get(key), 'pref-smart', { iconName, subtitle, params: { key } })))),
    nextButton());
}

/** Dove un modello aggiunge qualcosa alle regole. */
const MODEL_EXTRAS = [['Avvisi ambigui', 'test'], ['Ricerca estesa', 'search'], ['Orario preciso', 'timetable'], ['Nomi più corti', 'library']];

/**
 * Chi legge il registro: solo le regole, un modello su questo computer o un servizio con la propria chiave. Il modello
 * si scarica da qui e intanto si va avanti; l'esempio sotto mostra che cosa cambia.
 */
function modelPage(ctx) {
  const { smart } = ctx.model;
  const { gemma } = smart;
  const usesGemma = smart.chosen === 'device' && gemma.isSupported;
  const install = usesGemma ? gemmaInstall(gemma) : null;
  // Senza la scheda grafica il modello è troppo lento per consigliarlo.
  if (offersGemma() && gemma.isSupported) ctx.task('gemma-gpu', () => gemma.findGPU());
  const recommended = offersGemma() && gemma.isSupported && !gemma.isSlow ? 'device' : 'rules';
  const choice = (kind, title, subtitle) => engineChoice(smart, kind, title, subtitle, kind === recommended ? pill('Consigliato', { color: 'var(--tertiary)' }) : '');
  const choices = [
    choice('rules', 'Solo regole', 'Niente da scaricare'),
    offersGemma() && gemma.isSupported ? choice('device', 'Gemma 4', gemma.isReady ? 'Sul computer, da dove i testi non escono' : `${sizeText(gemmaFile.bytes)}, i testi restano sul computer`) : '',
    choice('cloud', 'Servizio con la tua chiave', smart.serviceIsComplete ? `${smart.serviceHost} · ${smart.service.model}` : 'Un servizio online scelto da te'),
  ];
  return stepParts('Aggiungi un modello', 'Tutto quello che hai visto lo fanno già le regole di BCW. Un modello AI capisce anche gli avvisi scritti in modo strano.',
    stagger(1, `<div class="stack gap-12">${listGroup(choices)}${install ? installStatus(install, gemma.isSlow) : ''}</div>`)
      + stagger(2, modelReadingPreview(smart.chosen !== 'rules'))
      + stagger(3, `<div class="ob-extras">${MODEL_EXTRAS.map(([text, iconName]) => statusChip(text, iconName)).join('')}</div>`),
    install?.type === 'missing'
      ? `${button(install.title, { action: 'gemma-download', iconName: 'download', style: 'filled', cls: 'm wide' })}<button class="btn text s wide" data-action="ob-next">Lo farò dopo</button>`
      : nextButton());
}

/** A che punto è il modello scelto. */
function installStatus(install, isSlow) {
  const row = (title, subtitle, iconName, color = 'var(--primary)') => listItem({ title, subtitle, cls: 'multiline', leading: `<span class="form-icon" style="color:${color}">${icon(iconName)}</span>` });
  const cell = install.type === 'arriving' ? downloadCell(install)
    : install.type === 'ready' ? row(install.title, install.detail, 'checkCircle')
      : install.failed ? row('Non si è scaricato', install.detail, 'alertCircle', 'var(--error)') : row('Da scaricare', install.detail, 'download');
  return listGroup([cell], { footer: isSlow ? 'Questo browser non usa la scheda grafica: una risposta può volere un minuto o più.' : '' });
}

/** Il modello scelto si sta ancora scaricando. */
const modelIsArriving = ({ model: { smart } }) => smart.chosen === 'device' && gemmaInstall(smart.gemma).type === 'arriving';

// MARK: - Classeviva

/**
 * L'accesso a Classeviva, spiegato. Chi ha già un account vede "Sei già dentro" (4.1, come
 * nell'app): un account in una card grande, più account in card una sotto l'altra, e può
 * aggiungerne un altro o uscire.
 */
function classevivaPage(ctx) {
  const ob = ctx.app.onboarding;
  const model = ctx.model;
  if (model.phase === 'signedIn' && !model.isDemo) return signedInPage(ctx);
  ctx.task(`proxy-check-${Proxy.base}`, () => Proxy.check());
  const focus = ' data-focus="ob-focus" data-blur="ob-blur"';
  const form = `${proxyWarning()}<form class="login-form ob-form" data-submit="ob-signin" autocomplete="on">
    <div class="login-fields">
      <label class="login-field" data-key="ob-user">${icon('person')}<input name="username" type="text" inputmode="email" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false"
        placeholder="Codice utente o email" value="${esc(ob.username)}" data-input="ob-field" data-field="username" aria-label="Codice utente o email"${focus}></label>
      <label class="login-field" data-key="ob-pass">${icon('key')}<input name="password" type="password" autocomplete="current-password"
        placeholder="Password" value="${esc(ob.password)}" data-input="ob-field" data-field="password" aria-label="Password"${focus}></label>
    </div>${errorBox(ob.error, ob.errorHelp)}<p class="ob-note">BCW non è affiliata a Gruppo Spaggiari Parma.</p>
    <button type="submit" hidden></button></form>`;
  const disabled = !ob.username || !ob.password || ob.loading;
  return stepParts('Accedi a Classeviva',
    'Usa le stesse credenziali del registro: codice utente (o email) e password. Restano solo in questo browser e vanno soltanto ai server di Classeviva.',
    stagger(1, form),
    nextButton({ title: model.isCloud ? 'Abbina' : 'Accedi', action: 'ob-signin', disabled, loading: ob.loading })
      + (isTyping(ctx) ? '' : `<div class="ob-row">${button('Prova la demo', { action: 'ob-demo', iconName: 'sparkles', style: 'tonal', cls: 's wide' })}
        <button class="btn text s wide" data-action="ob-next">Più tardi</button></div>`));
}

async function signIn(ctx, ident = null) {
  const ob = ctx.app.onboarding;
  if (!ob || !ob.username || !ob.password || ob.loading) return;
  document.activeElement?.blur?.();
  ob.loading = true;
  ob.error = null;
  ob.errorHelp = null;
  ctx.update();
  try {
    await ctx.model.signIn(ob.username.trim(), ob.password, ident);
    ob.password = '';
    ob.choices = [];
    navigator.vibrate?.(10);
    if (ctx.app.onboarding === ob && ob.step === 'classeviva') go(ctx, 1);
  } catch (error) {
    if (error instanceof APIError && error.kind === 'needsProfileChoice') {
      ob.choices = error.choices;
      ctx.openSheet(profileSheet());
    } else {
      ob.error = error.message;
      ob.errorHelp = supportForClassevivaLogin(error);
    }
  } finally {
    ob.loading = false;
    ctx.update();
  }
}

/**
 * "Sei già dentro": con più account "Esci da Classeviva…" fa scorrere le card e mostra "Esci"
 * accanto a ognuna, con "Esci da tutti" e "Annulla"; finché si sceglie, "Continua" è spento. Con
 * l'account BCW uscire vuol dire scollegare dall'account BCW, quindi si conferma sempre.
 */
function signedInPage(ctx) {
  const ob = ctx.app.onboarding;
  const model = ctx.model;
  const cloud = model.isCloud;
  const accounts = model.accounts;
  const multiple = accounts.length > 1;
  // Con un account solo non si sceglie più niente.
  if (!multiple) ob.exiting = false;
  let cards;
  if (multiple) {
    cards = `<div class="ob-accounts ${ob.exiting ? 'exiting' : ''}">${accounts.map((account, i) => accountRow(ctx, account, i)).join('')}</div>`;
  } else {
    const account = accounts[0];
    cards = accountHero({
      initials: model.card?.initials || (account ? accountInitials(account) : model.initials),
      name: model.card || !account ? model.displayName : account.name,
      detail: model.card?.schoolDescription ?? account?.school,
    });
  }
  const buttons = ob.exiting
    ? button(cloud ? 'Scollega tutti' : 'Esci da tutti', { action: 'ob-exit-all', style: 'danger', cls: 's wide', disabled: ob.unlinking })
      + button('Annulla', { action: 'ob-exit-cancel', style: 'outlined', cls: 's wide' })
    : button(cloud ? 'Abbina un altro account' : 'Aggiungi account', { action: 'add-account', iconName: 'plus', style: 'tonal', cls: 's wide' })
      + button(cloud ? (multiple ? 'Scollega da BCW…' : 'Scollega da BCW') : (multiple ? 'Esci da Classeviva…' : 'Esci da Classeviva'),
        { action: 'ob-exit', iconName: cloud ? 'minusCircle' : 'logout', style: 'outlined', cls: 's wide', disabled: ob.unlinking });
  return stepParts('Sei già dentro', cloud ? "Account Classeviva abbinati all'account BCW" : 'Account Classeviva',
    stagger(1, `<div class="stack gap-12">${cards}${errorBox(ob.error, ob.errorHelp)}${buttons}</div>`),
    nextButton({ disabled: ob.exiting || ob.unlinking }));
}

/** Forme di M3 Expressive negli angoli delle card degli account, tagliate dai bordi. */
const CARD_DECORATIONS = [['softBurst', 'arch'], ['flower', 'pill'], ['sunny', 'clover4Leaf'], ['puffy', 'gem']];

function cardDecoration(index, large) {
  const [a, b] = CARD_DECORATIONS[index % CARD_DECORATIONS.length];
  return `<span class="ob-deco ${large ? 'large' : ''}" aria-hidden="true"><i class="a">${shape(a)}</i><i class="b">${shape(b)}</i></span>`;
}

/**
 * Un account in grande ("Sei già dentro"): l'avatar (o l'icona, per l'account BCW) e il nome in
 * una card con le forme negli angoli.
 */
function accountHero({ initials = '', iconName = null, name, detail, shapeName = 'cookie12Sided' }) {
  const art = iconName
    ? `<span class="ob-account-art shaped">${shape(shapeName)}${icon(iconName)}</span>`
    : avatar(initials, { size: 96, shapeName });
  return `<div class="ob-account-hero">${cardDecoration(0, true)}${art}
    <span class="ob-account-hero-text"><strong>${esc(name ?? '')}</strong>${detail ? `<small>${esc(detail)}</small>` : ''}</span></div>`;
}

/**
 * Un account tra più: la card e, scegliendo da quale uscire, "Esci" accanto (la card scorre a
 * sinistra come una voce da eliminare). Il pulsante c'è sempre, largo zero finché non serve.
 */
function accountRow(ctx, account, index) {
  const ob = ctx.app.onboarding;
  const model = ctx.model;
  const active = account.id === model.activeAccountID;
  return `<div class="ob-account-row" data-key="ob-account-${esc(account.id)}">
    <div class="ob-account-card">${cardDecoration(index, false)}
      ${avatar(accountInitials(account), { size: 44, color: subjectColor(accountColorID(account)), shapeName: 'cookie9Sided' })}
      <span class="ob-account-text"><strong>${esc(account.name)}</strong><small>${esc(account.school ?? account.credentials?.username ?? '')}</small></span>
      ${active ? `<span class="ob-account-check" role="img" aria-label="In uso">${icon('check')}</span>` : ''}</div>
    <button class="btn danger s ob-exit-one" data-action="ob-exit-account" data-id="${esc(account.id)}"${ob.unlinking ? ' disabled' : ''}${ob.exiting ? '' : ' inert'}>
      <span>${model.isCloud ? 'Scollega' : 'Esci'}</span></button></div>`;
}

/** Conferma l'uscita da alcuni account (`null` = da tutti). */
function confirmExit(ctx, accounts) {
  const model = ctx.model;
  const cloud = model.isCloud;
  const bcw = model.cloudUser?.username ?? '';
  const name = accounts?.[0]?.name ?? '';
  let title;
  let message;
  if (!accounts) {
    title = cloud ? 'Scollegare tutti gli account?' : 'Vuoi uscire da tutti gli account?';
    message = cloud
      ? `Gli account non saranno più disponibili con l'account BCW ${bcw}, su nessun dispositivo, e i loro orari verranno eliminati dal server. Il registro su Classeviva non cambia.`
      : 'Le credenziali di tutti gli account verranno rimosse da questo browser.';
  } else {
    title = cloud ? `Scollegare ${name}?` : `Vuoi uscire da ${name}?`;
    message = cloud
      ? `${name} non sarà più disponibile con l'account BCW ${bcw}, su nessun dispositivo, e il suo orario verrà eliminato dal server. Il registro su Classeviva non cambia.`
      : 'Le credenziali di questo account verranno rimosse da questo browser.';
  }
  ctx.confirm({
    title, message, confirmLabel: cloud ? 'Scollega' : 'Esci', destructive: true,
    onConfirm: () => performExit(ctx, accounts ?? [...model.accounts], !accounts),
  });
}

/** Esce dagli account (o li scollega dall'account BCW, uno alla volta). */
async function performExit(ctx, accounts, all) {
  const ob = ctx.app.onboarding;
  const model = ctx.model;
  if (!ob) return;
  ob.error = null;
  ob.errorHelp = null;
  // Prima gli altri, poi quello in uso: togliendolo si passa a un altro o si esce.
  const isActive = (account) => (account.id === model.activeAccountID ? 1 : 0);
  const ordered = [...accounts].sort((a, b) => isActive(a) - isActive(b));
  if (!model.isCloud) {
    navigator.vibrate?.(10);
    if (all) ob.exiting = false;
    for (const account of ordered) model.removeAccount(account.id);
    ctx.update();
    return;
  }
  ob.unlinking = true;
  ctx.update();
  try {
    for (const account of ordered) await model.unlinkAccount(account.id);
    navigator.vibrate?.(10);
  } catch (error) {
    ob.error = error.message;
    ob.errorHelp = supportForCloud(error);
  } finally {
    ob.unlinking = false;
    ctx.update();
  }
}

/** Account genitore con più figli: si sceglie il profilo. */
function profileSheet() {
  return {
    id: 'ob-profile',
    render: (ctx) => ({
      title: 'Scegli il profilo',
      size: 'medium',
      body: `<div class="sheet-pad"><div class="list-group">${(ctx.app.onboarding?.choices ?? []).map((c, i) => `<button class="list-item" data-action="ob-profile" data-index="${i}">
        <span class="li-text"><strong>${esc(c.name)}</strong><small>${esc(c.school)}</small></span>${icon('chevronRight', { cls: 'trailing-icon' })}</button>`).join('')}</div></div>`,
    }),
  };
}

// MARK: - Account BCW

/**
 * L'account BCW, facoltativo: a cosa serve (le funzioni che girano attorno alla nuvola, 4.1), e
 * crearlo o accedere. Chi è già dentro vede l'account in grande, "Rivedi impostazioni" (account e
 * voci da sincronizzare, come in Impostazioni › Account) e l'uscita.
 */
function bcwPage(ctx) {
  const ob = ctx.app.onboarding;
  const model = ctx.model;
  if (model.isCloud) {
    return stepParts('Sei già dentro', 'Account BCW',
      stagger(1, `<div class="stack gap-12">${accountHero({ iconName: 'cloud', name: model.cloudUser?.username ?? '', detail: BCWServer.isConfigured ? BCWServer.displayName : null, shapeName: 'cookie9Sided' })}
        ${button('Rivedi impostazioni', { action: 'ob-cloud-review', iconName: 'tune', style: 'tonal', cls: 's wide' })}
        ${button('Esci da BCW', { action: 'cloud-sign-out', iconName: 'logout', style: 'outlined', cls: 's wide' })}</div>`),
      nextButton({ loading: ob.checkingTimetable }));
  }
  const subtitle = 'È facoltativo. Con un nome utente e una password ritrovi tutto su ogni dispositivo.';
  if (ob.bcwChoice === 'none') {
    // Le funzioni girano attorno alla nuvola in cima: qui la spiegazione di quella scelta; sugli
    // schermi larghi, dove c'è posto, tutte in elenco.
    return stepParts('Crea un account BCW', subtitle,
      stagger(1, ctx.wide ? featureList(ctx) : featureCard(ctx)),
      `${button('Crea un account BCW', { action: 'ob-bcw-choice', params: { value: 'create' }, iconName: 'userPlus', style: 'filled', cls: 'm wide' })}
      <div class="ob-row">${button('Ho già un account', { action: 'ob-bcw-choice', params: { value: 'signIn' }, style: 'tonal', cls: 's wide' })}
        <button class="btn text s wide" data-action="ob-next">No, grazie</button></div>`);
  }
  const create = ob.bcwChoice === 'create';
  const focus = ' data-focus="ob-focus" data-blur="ob-blur"';
  const missing = !BCWServer.isConfigured
    ? `<div class="proxy-warning"><div class="row gap-8">${icon('server')}<strong>Manca il server BCW</strong></div>
      <p>Per usare un account BCW inserisci l'indirizzo del server (BCW-api).</p>
      <div class="row gap-8"><button class="btn filled xs" type="button" data-action="cloud-server-sheet">Imposta il server</button></div></div>` : '';
  // Il server sotto i campi, con "Modifica" (4.1, come nell'app).
  const server = BCWServer.isConfigured
    ? `<p class="ob-server">${icon('cloud')}<span class="ob-server-name">${esc(BCWServer.isOfficial ? BCWServer.displayName : `Server BCW: ${BCWServer.host}`)}</span><span aria-hidden="true">·</span>
      <button class="link-button" type="button" data-action="cloud-server-sheet">Modifica</button></p>` : '';
  const form = `${missing}<form class="login-form ob-form" data-submit="ob-bcw-submit" autocomplete="on"><div class="login-fields">
      <label class="login-field" data-key="ob-bcw-user">${icon('person')}<input name="bcw-username" type="text" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false"
        placeholder="Nome utente BCW" value="${esc(ob.bcwUsername)}" data-input="ob-field" data-field="bcwUsername" aria-label="Nome utente BCW"${focus}></label>
      <label class="login-field" data-key="ob-bcw-pass">${icon('key')}<input name="bcw-password" type="password" autocomplete="${create ? 'new-password' : 'current-password'}"
        placeholder="Password" value="${esc(ob.bcwPassword)}" data-input="ob-field" data-field="bcwPassword" aria-label="Password"${focus}></label>
      ${create ? `<label class="login-field" data-key="ob-bcw-confirm">${icon('key')}<input name="bcw-confirm" type="password" autocomplete="new-password"
        placeholder="Ripeti la password" value="${esc(ob.bcwConfirm)}" data-input="ob-field" data-field="bcwConfirm" aria-label="Ripeti la password"${focus}></label>` : ''}</div>
    ${create ? '<p class="login-hint">Da 3 a 32 caratteri tra lettere, cifre, punto, trattino e trattino basso. La password deve avere almeno 8 caratteri.</p>' : ''}
    ${errorBox(ob.bcwError, ob.bcwErrorHelp)}${server}
    <button type="submit" hidden></button></form>`;
  const disabled = !ob.bcwUsername || !ob.bcwPassword || (create && !ob.bcwConfirm) || ob.bcwLoading;
  return stepParts(create ? 'Crea un account BCW' : 'Accedi con un account BCW', subtitle,
    stagger(1, form),
    nextButton({ title: create ? 'Crea account' : 'Accedi', action: 'ob-bcw-submit', disabled, loading: ob.bcwLoading })
      + (isTyping(ctx) ? '' : '<button class="btn text s wide" data-action="ob-bcw-choice" data-value="none">Indietro</button>'));
}

/** "Rivedi impostazioni": l'account BCW e le voci da sincronizzare, in un foglio (4.1). */
function cloudReviewSheet() {
  return {
    id: 'ob-cloud-review',
    render: (ctx) => {
      // Uscendo dall'account BCW il foglio non serve più.
      if (!ctx.model.isCloud) ctx.afterRender(() => { if (ctx.app.sheet?.id === 'ob-cloud-review') ctx.closeSheet(); });
      return {
        title: 'Account BCW',
        // "Esci da BCW" c'è già nella pagina sotto il foglio.
        body: `<div class="sheet-pad stack gap-24">${ctx.model.isCloud ? cloudSection(ctx, { showsSignOut: false }) : ''}</div>`,
      };
    },
  };
}

async function bcwSubmit(ctx) {
  const ob = ctx.app.onboarding;
  if (!ob) return;
  const name = ob.bcwUsername.trim();
  if (!name || !ob.bcwPassword || ob.bcwLoading) return;
  const create = ob.bcwChoice === 'create';
  if (create) {
    if (ob.bcwPassword.length < 8) {
      ob.bcwError = 'La password deve avere almeno 8 caratteri.';
      ob.bcwErrorHelp = SupportTopic.bcwLocked;
      return;
    }
    if (ob.bcwPassword !== ob.bcwConfirm) {
      ob.bcwError = 'Le due password non coincidono.';
      ob.bcwErrorHelp = SupportTopic.bcwLocked;
      return;
    }
  }
  document.activeElement?.blur?.();
  ob.bcwLoading = true;
  ob.bcwError = null;
  ob.bcwErrorHelp = null;
  ctx.update();
  try {
    const candidates = await ctx.model.cloudSignIn(name, ob.bcwPassword, { register: create });
    ob.bcwPassword = '';
    ob.bcwConfirm = '';
    navigator.vibrate?.(10);
    if (candidates.length) offerLinking(ctx, candidates);
    if (ctx.app.onboarding === ob && ob.step === 'bcw') go(ctx, 1);
  } catch (error) {
    ob.bcwError = error.message;
    ob.bcwErrorHelp = supportForCloud(error);
  } finally {
    ob.bcwLoading = false;
    ctx.update();
  }
}

// MARK: - Funzioni dell'account BCW

/**
 * Le funzioni dell'account BCW che girano attorno alla nuvola (4.1, come `BCWOrbit` nell'app): tre
 * sull'orbita interna e tre su quella esterna (ondulata), che girano piano in versi opposti con le
 * icone sempre dritte. Toccandone una (o i puntini, o la voce nell'elenco) la spiegazione cambia e
 * le funzioni non si alternano più da sole; toccando la nuvola riprendono.
 */
const BCW_FEATURES = [
  { icon: 'users', title: 'Tutti i tuoi account insieme', detail: "Abbina più account Classeviva e passa dall'uno all'altro con un solo accesso.", shape: 'cookie6Sided' },
  { icon: 'timetable', title: "L'orario ti segue", detail: "Eventi, note, colori e file dell'orario sono uguali ovunque, e al sicuro se cambi telefono.", shape: 'clover4Leaf' },
  { icon: 'palette', title: 'Impostazioni e aspetto', detail: 'Colori, tema e preferenze si sincronizzano. Scegli tu cosa tenere solo in questo browser.', shape: 'flower' },
  { icon: 'doneAll', title: 'Compiti fatti', detail: 'Quello che segni come fatto resta fatto anche sugli altri dispositivi.', shape: 'pentagon' },
  { icon: 'globe', title: 'Su ogni dispositivo', detail: 'Entra con lo stesso account da qualsiasi browser e dalle app di BCW per iPhone, iPad e Android.', shape: 'gem' },
  { icon: 'lock', title: 'Credenziali cifrate', detail: 'Le password di Classeviva sono salvate cifrate sul server di BCW.', shape: 'cookie9Sided' },
];

/** Ogni quanto le funzioni si alternano da sole: la pillola dei puntini si riempie in questo tempo. */
const ORBIT_INTERVAL = 4500;

/** L'orbita si vede nel passaggio dell'account BCW, senza account BCW e senza il modulo aperto. */
function orbitShown(ctx) {
  const ob = ctx.app.onboarding;
  return ob?.step === 'bcw' && !ctx.model.isCloud && ob.bcwChoice === 'none' && !isTyping(ctx);
}

/** Le funzioni si alternano da sole finché non se ne sceglie una (non con le animazioni ridotte). */
const orbitCycles = (ctx) => orbitShown(ctx) && !ctx.app.onboarding.orbit.userPicked && !reducedMotion();

/** Toccare e fare clic: i testi dei suggerimenti seguono il puntatore. */
const touches = () => matchMedia('(pointer: coarse)').matches;

/** Mostra una funzione; `byUser` ferma l'alternanza, `forward` dà il verso della spiegazione. */
function showFeature(ob, index, { forward = null, byUser = true } = {}) {
  const count = BCW_FEATURES.length;
  const target = ((index % count) + count) % count;
  if (byUser) {
    navigator.vibrate?.(4);
    ob.orbit.userPicked = true;
  }
  if (target === ob.orbit.selected) return;
  ob.orbit.dir = (forward ?? target > ob.orbit.selected) ? 1 : -1;
  ob.orbit.selected = target;
}

/** Un cerchio con onde lungo il bordo (l'orbita esterna), come le linee ondulate di M3 Expressive. */
function wavyCircle(radius, waves, amplitude) {
  const base = radius - amplitude;
  const steps = Math.max(90, waves * 16);
  let d = '';
  for (let step = 0; step <= steps; step++) {
    const t = (step / steps) * 2 * Math.PI;
    const r = base + amplitude * Math.sin(t * waves);
    d += `${step ? 'L' : 'M'}${(r * Math.cos(t)).toFixed(2)} ${(r * Math.sin(t)).toFixed(2)}`;
  }
  return `${d}Z`;
}

/**
 * Le orbite con le funzioni, attorno alla nuvola (che disegna la forma in cima, così si trasforma
 * da quella del passaggio prima). Le icone partono dal centro e si sistemano sulle orbite; poi
 * girano piano. Nel browser le icone che girano si toccano dove sono (nell'app il tocco cercava la
 * più vicina).
 */
function orbitView(ctx, diameter) {
  const ob = ctx.app.onboarding;
  const chip = Math.round(diameter * 0.15);
  const radii = { inner: diameter * 0.285, outer: diameter * 0.5 - chip * 0.58 };
  const ring = (kind) => {
    const radius = radii[kind];
    const box = 2 * radius + 8;
    const line = kind === 'inner'
      ? `<circle cx="0" cy="0" r="${radius.toFixed(2)}"/>`
      : `<path d="${wavyCircle(radius, 18, Math.max(1.5, diameter * 0.008))}"/>`;
    const chips = BCW_FEATURES.map((feature, i) => ({ feature, i })).filter(({ i }) => (i < 3) === (kind === 'inner')).map(({ feature, i }) => {
      const angle = ((kind === 'inner' ? i * 120 : 60 + (i - 3) * 120) * Math.PI) / 180;
      const selected = ob.orbit.selected === i;
      return `<span class="ob-chip-pos ${selected ? 'selected' : ''}" style="--x:${(radius * Math.sin(angle)).toFixed(2)}px;--y:${(-radius * Math.cos(angle)).toFixed(2)}px;--i:${i}">
        <span class="ob-chip-spin"><button class="ob-chip ${selected ? 'selected' : ''}" data-action="ob-orbit-pick" data-index="${i}" aria-label="${esc(feature.title)}" aria-pressed="${selected}">
          ${outlineSVG(feature.shape, chip, 4, chip + 12, { cls: 'ob-chip-ring' })}
          <span class="ob-chip-shape" aria-hidden="true">${shape(feature.shape)}</span>${icon(feature.icon)}</button></span></span>`;
    }).join('');
    // L'orbita della funzione scelta sta sopra l'altra (4.1.2, come BCW per Android): dove due icone
    // si sovrappongono quella scelta resta davanti (prima l'esterna copriva sempre l'interna).
    const front = (ob.orbit.selected < 3) === (kind === 'inner');
    return `<span class="ob-ring ${kind} ${front ? 'front' : ''}"><svg class="ob-ring-line" viewBox="${(-box / 2).toFixed(2)} ${(-box / 2).toFixed(2)} ${box.toFixed(2)} ${box.toFixed(2)}" style="width:${box.toFixed(2)}px;height:${box.toFixed(2)}px" aria-hidden="true">${line}</svg>${chips}</span>`;
  };
  const resumable = ob.orbit.userPicked && !reducedMotion();
  return `<div class="ob-orbit" style="--d:${diameter}px;--chip:${chip}px" role="group" aria-label="Funzioni dell'account BCW" data-key="ob-orbit">
    ${ring('inner')}${ring('outer')}
    <button class="ob-orbit-center ${resumable ? 'resumable' : ''}" data-action="ob-orbit-resume"${resumable ? ' aria-label="Riprendi lo scorrimento automatico"' : ' tabindex="-1" aria-hidden="true"'}></button></div>`;
}

/** Icona nella sua forma, titolo e spiegazione di una funzione. */
function featureContent(feature, { contour = null } = {}) {
  return `<span class="ob-feature-art shaped">${shape(feature.shape)}${icon(feature.icon)}${contour ?? ''}</span>
    <span class="ob-feature-text"><strong>${esc(feature.title)}</strong><small>${esc(feature.detail)}</small></span>`;
}

/**
 * La spiegazione della funzione scelta (telefoni): alta quanto la più lunga, così cambiando
 * funzione nulla si sposta. Come un carosello: si scorre di lato tra le funzioni, un tocco passa
 * alla successiva e la spiegazione scorre nel verso del cambio. Sotto, i puntini: la scelta è una
 * pillola che, mentre le funzioni si alternano da sole, si riempie nel tempo che resta.
 */
function featureCard(ctx) {
  const ob = ctx.app.onboarding;
  const selected = ob.orbit.selected;
  const feature = BCW_FEATURES[selected];
  const ghosts = BCW_FEATURES.map((f) => `<span class="ob-feature-row ghost" aria-hidden="true">${featureContent(f)}</span>`).join('');
  const dots = BCW_FEATURES.map((f, i) => `<button class="ob-dot ${i === selected ? 'selected' : ''}" data-action="ob-orbit-pick" data-index="${i}" tabindex="-1" aria-hidden="true">${i === selected ? '<i></i>' : ''}</button>`).join('');
  return `<div class="ob-feature">
    <div class="ob-feature-card" data-action="ob-orbit-step" data-delta="1" data-swipe="ob-orbit-step" role="button" tabindex="0"
      aria-label="${esc(`${feature.title}. ${feature.detail}`)}" title="Funzione successiva">
      <span class="ob-feature-stack">${ghosts}${axisPage('ob-feature', ob.orbit.dir, `ob-feature-${selected}`, `<span class="ob-feature-row">${featureContent(feature)}</span>`, { cls: 'ob-feature-axis', inPlace: true })}</span></div>
    <div class="ob-feature-foot"><span>${touches() ? 'Tocca le icone per saperne di più' : 'Fai clic sulle icone per saperne di più'}</span>
      <span class="ob-dots ${orbitCycles(ctx) ? 'cycling' : ''}">${dots}</span></div></div>`;
}

/**
 * Sugli schermi larghi, al posto della card: tutte le funzioni in una lista segmentata. Quella
 * spiegata nell'orbita è evidenziata e, mentre si alternano da sole, attorno alla sua forma si
 * disegna un contorno nel tempo che resta (con l'alternanza ferma è intero).
 */
function featureList(ctx) {
  const ob = ctx.app.onboarding;
  const cycling = orbitCycles(ctx);
  const rows = BCW_FEATURES.map((feature, i) => {
    const selected = ob.orbit.selected === i;
    const contour = selected
      // A 4 px dalla forma di 44 px, dall'alto in senso orario (`MaterialShapeContour` dell'app).
      ? outlineSVG(feature.shape, 44, 4, 52, { cls: `ob-feature-contour ${cycling ? 'cycling' : ''}`, pathAttrs: 'pathLength="1"' })
      : '';
    return `<button class="ob-feature-item ${selected ? 'selected' : ''}" data-action="ob-orbit-pick" data-index="${i}" aria-pressed="${selected}">${featureContent(feature, { contour })}</button>`;
  }).join('');
  const hint = reducedMotion() ? '' : `<p class="ob-feature-hint">${touches() ? 'Tocca una funzione per fermarti lì' : 'Fai clic su una funzione per fermarti lì'}</p>`;
  return `<div class="ob-feature-list"><div class="ob-feature-items">${rows}</div>${hint}</div>`;
}

/**
 * La misura dell'orbita, dopo il disegno. Sui telefoni prende lo spazio lasciato da barra, margini
 * della forma e pagina, che così non scorre (sotto i 180 px scorre); sugli schermi larghi lo spazio
 * della forma nella colonna a sinistra.
 */
function fitOrbit(ctx) {
  const ob = ctx.app.onboarding;
  if (!ob || !orbitShown(ctx)) return;
  const el = document.querySelector('.onboarding');
  if (!el) return;
  let diameter;
  if (ctx.wide) {
    const hero = el.querySelector('.ob-aside .ob-hero');
    if (!hero?.clientWidth) return;
    diameter = Math.max(180, Math.min(hero.clientWidth, hero.clientHeight - 8, 460));
  } else {
    const column = el.querySelector('.ob-column');
    const top = el.querySelector('.ob-top');
    const page = el.querySelector('.ob-axis > .axis-page:not([data-exiting]) .ob-page');
    if (!column || !top || !page) return;
    const style = getComputedStyle(column);
    const height = column.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
    const needed = (page.querySelector('.ob-content')?.offsetHeight ?? 0) + (page.querySelector('.ob-actions')?.offsetHeight ?? 0);
    // Barra, 8 px sopra e sotto la forma, la pagina e un pixel di scarto per gli arrotondamenti.
    const fit = height - top.offsetHeight - 16 - needed - 1;
    diameter = Math.max(180, Math.min(window.innerWidth - 40, height * 0.38, 330, fit));
  }
  diameter = Math.floor(diameter);
  if (!(diameter > 0) || diameter === ob.orbitDiameter) return;
  ob.orbitDiameter = diameter;
  ctx.update();
}

/** L'alternanza delle funzioni: l'attesa riparte a ogni cambio, come la pillola dei puntini. */
function syncOrbitTimer(ctx) {
  const ob = ctx.app.onboarding;
  if (!ob) return;
  const key = orbitCycles(ctx) ? ob.orbit.selected : null;
  if (ob.orbitTimerFor === key && (key == null || ob.orbitTimer)) return;
  clearTimeout(ob.orbitTimer);
  ob.orbitTimer = null;
  ob.orbitTimerFor = key;
  if (key == null) return;
  ob.orbitTimer = setTimeout(() => {
    ob.orbitTimer = null;
    ob.orbitTimerFor = null;
    if (ctx.app.onboarding !== ob || !orbitCycles(ctx)) return;
    showFeature(ob, ob.orbit.selected + 1, { forward: true, byUser: false });
    ctx.update();
  }, ORBIT_INTERVAL);
}

// MARK: - Orario

/**
 * L'orario ricavato dalle lezioni già registrate, passo per passo: quando cominciano le ore (gli
 * stessi campi del foglio del generatore), un'anteprima della settimana e la scelta se applicarla.
 * La bozza resta qui (non in `store.draft`), così sotto l'Orario non va in anteprima. Con ore fuori
 * dalle mezz'ore applicando l'orario passa all'allineamento libero (`applyDraft`).
 */
const GEN_ID = 'ob-gen';

function genState(ctx) {
  return ctx.state(`sheet:${GEN_ID}`, () => {
    const g = ctx.model.timetable.timetable.generation;
    return { settings: { ...g, breaks: g.breaks.map((b) => ({ ...b })) } };
  });
}

function timetablePage(ctx) {
  const ob = ctx.app.onboarding;
  return ob.draft
    ? { ...previewPage(ctx, ob.draft), key: 'timetable-preview' }
    : { ...setupPage(ctx), key: 'timetable-setup' };
}

function setupPage(ctx) {
  const ob = ctx.app.onboarding;
  const store = ctx.model.timetable;
  const g = genState(ctx).settings;
  const events = store.timetable.entries.length;
  const intro = events > 0 ? `Hai già un orario con ${plural(events, '1 evento', '# eventi')}. Puoi ricavarne un altro` : 'BCW può ricavarlo';
  return stepParts('Crea il tuo orario',
    `${intro} dalle lezioni già registrate su Classeviva: indica quando comincia la prima ora e quanto dura. Prima di applicarlo vedrai un'anteprima.`,
    stagger(1, generationFields(ctx, GEN_ID, g))
      + (modelIsArriving(ctx) && !ctx.model.smart.canWrite ? '<p class="list-footer">Gemma 4 si sta ancora scaricando: per ora l\'orario lo ricava BCW con le regole.</p>' : '')
      + errorBox(ob.genError),
    `<button class="btn filled m wide" data-action="ob-generate"${ob.generating ? ' disabled' : ''}>${ob.generating ? loadingIndicator({ size: 'small' }) : icon('wand')}<span>Crea l'anteprima</span></button>
    <button class="btn text s wide" data-action="ob-next">Lo farò dopo</button>`);
}

function previewPage(ctx, draft) {
  const lessons = draft.entries.filter((e) => !isBreak(e)).length;
  return stepParts('Ecco la tua settimana',
    `${plural(lessons, '1 lezione ricavata', '# lezioni ricavate')} da ${plural(draft.analyzedDays, '1 giorno', '# giorni')} di registro. ${draft.byModel ? "L'ha ricavato il modello: dove non era sicuro decidono le ripetizioni. " : ''}Controlla che torni: potrai cambiarla quando vuoi nella scheda Orario.`,
    stagger(1, weekGlance(ctx, draft.entries)),
    `${nextButton({ title: "Applica l'orario", action: 'ob-apply' })}
    <div class="ob-row">${button('Cambia le ore', { action: 'ob-regenerate', style: 'tonal', cls: 's wide' })}
      <button class="btn text s wide" data-action="ob-next">Non ora</button></div>`);
}

async function generate(ctx) {
  const ob = ctx.app.onboarding;
  if (!ob || ob.generating) return;
  ob.generating = true;
  ob.genError = null;
  ctx.update();
  try {
    const draft = await makeTimetableDraft(ctx.model, genState(ctx).settings);
    navigator.vibrate?.(10);
    ob.dir = 1;
    ob.draft = draft;
    ob.scrolled = false;
  } catch (error) {
    ob.genError = error.message;
  } finally {
    ob.generating = false;
    ctx.update();
  }
}

function applyDraft(ctx, replacing) {
  const ob = ctx.app.onboarding;
  const store = ctx.model.timetable;
  if (!ob?.draft) return;
  navigator.vibrate?.(10);
  store.setDraft(ob.draft);
  // Con ore fuori dalle mezz'ore passa da sé all'allineamento libero.
  store.applyDraft(replacing);
  ob.draft = null;
  go(ctx, 1);
}

// MARK: - Fine

function donePage(ctx) {
  const model = ctx.model;
  const signedIn = model.phase === 'signedIn';
  // Niente nome con un account genitore: quello sulla tessera è dello studente (4.1).
  const firstName = model.isParentAccount ? '' : String(model.displayName ?? '').split(' ')[0];
  const title = signedIn && !model.isDemo && firstName ? `Tutto pronto, ${firstName}!` : 'Tutto pronto!';
  const text = (signedIn
    ? 'BCW è fatta su misura per te. Puoi rivedere questa introduzione quando vuoi, in Impostazioni › Generale.'
    : "Manca solo l'accesso a Classeviva: lo trovi nella prossima schermata.")
    + (modelIsArriving(ctx) ? ' Gemma 4 si sta ancora scaricando: tieni aperta BCW, quando è pronto si accende da solo.' : '');
  return { center: true, done: true, title, text, actions: [nextButton({ title: signedIn ? 'Apri BCW' : "Vai all'accesso", action: 'ob-finish' })] };
}

/**
 * Fine dell'introduzione (anche saltandola): un cerchio da `point` mostra l'accesso o BCW con i
 * colori veri.
 */
function finish(ctx, point) {
  const ob = ctx.app.onboarding;
  if (!ob) return;
  clearTimeout(ob.orbitTimer);
  markCompleted();
  navigator.vibrate?.(10);
  document.activeElement?.blur?.();
  ctx.revealTheme(point, () => {
    setMonochrome(false);
    ctx.app.onboarding = null;
  });
}

/**
 * "Salta" (in alto) e "Salta introduzione" (accoglienza) chiedono prima conferma (4.1), tranne
 * quando l'introduzione è rivista con un accesso già fatto: saltarla riporta a BCW com'era, e il
 * cerchio dei colori parte subito dal pulsante toccato.
 */
function skip(ctx, el) {
  const ob = ctx.app.onboarding;
  if (!ob) return;
  document.activeElement?.blur?.();
  const point = centerOf(el);
  if (ob.replay && (ctx.model.phase === 'signedIn' || ctx.model.isCloud)) {
    finish(ctx, point);
    return;
  }
  ctx.confirm({
    title: "Saltare l'introduzione?",
    message: ob.replay
      ? 'Le scelte fatte finora restano.'
      : 'Le scelte fatte finora restano. Potrai rivederla quando vuoi da Impostazioni › Generale.',
    confirmLabel: 'Salta',
    // Il cerchio dei colori parte dal pulsante "Salta" del dialogo.
    onConfirm: (info) => finish(ctx, info?.point ?? point),
  });
}

/**
 * La riapre dalle Impostazioni: un cerchio svuota BCW dei colori e sotto c'è l'introduzione. `from`:
 * il passaggio da cui cominciare (menu di debug, 4.1); dopo i colori il colore è già scelto, quindi
 * niente bianco e nero.
 */
export function presentOnboarding(ctx, { from = null } = {}) {
  if (ctx.app.onboarding) return;
  const start = ORDER.includes(from) ? from : 'welcome';
  const colorChosen = ORDER.indexOf(start) > ORDER.indexOf('colors');
  ctx.revealTheme(null, () => {
    setMonochrome(!colorChosen);
    const ob = newOnboarding({ replay: true });
    ob.step = start;
    ob.chosen = colorChosen;
    // Il colore di prima: nella scelta dei colori ha un bordo, e "Continua" lo tiene (4.1).
    ob.previousAccent = normalizeHex(ctx.prefs.get('accentColor')) ?? DEFAULT_ACCENT;
    ctx.app.onboarding = ob;
  });
}

// MARK: - Azioni

const appearancePoint = (el) => centerOf(el);

export const onboardingActions = {
  'ob-next': (ctx) => go(ctx, 1),
  'ob-back': (ctx) => go(ctx, -1),
  'ob-skip': (ctx, el) => skip(ctx, el),
  'ob-finish': (ctx, el) => finish(ctx, centerOf(el)),
  'ob-replay': (ctx, el) => presentOnboarding(ctx, { from: el?.dataset?.from }),
  'ob-color': (ctx, el) => chooseColor(ctx, el.dataset.value, centerOf(el)),
  // Rivedendo l'introduzione senza scegliere un colore torna quello di prima, con il cerchio dal
  // pulsante, e intanto si va avanti.
  'ob-colors-next': (ctx, el) => {
    const ob = ctx.app.onboarding;
    if (!ob) return;
    if (ob.chosen || !ob.previousAccent) {
      go(ctx, 1);
      return;
    }
    const hex = ob.previousAccent;
    ctx.revealTheme(centerOf(el), async () => {
      setMonochrome(false);
      ctx.prefs.set('accentColor', hex);
      ob.chosen = true;
      await Theme.applyColors(ctx.prefs);
      if (ctx.app.onboarding === ob && ob.step === 'colors') go(ctx, 1);
    });
  },
  'ob-color-pick': (ctx, el) => {
    const hex = normalizeHex(el.value);
    if (hex) chooseColor(ctx, hex, centerOf(el.closest('.ob-swatch')));
  },
  // Anche chiaro e scuro arrivano con il cerchio, dal pulsante toccato.
  'ob-appearance': (ctx, el) => {
    const value = el.dataset.value;
    if (ctx.prefs.get('appearance') === value) return;
    ctx.revealTheme(appearancePoint(el), () => { ctx.prefs.set('appearance', value); });
  },
  'ob-dashboard': (ctx, el) => {
    if (ctx.prefs.dashboardModeFor(ctx.wide) === el.dataset.value) return;
    navigator.vibrate?.(4);
    ctx.prefs.set(ctx.prefs.dashboardModeKey(ctx.wide), el.dataset.value);
  },
  'ob-rail-density': (ctx, el) => {
    if (ctx.prefs.get('railDensity') === el.dataset.value) return;
    navigator.vibrate?.(4);
    ctx.prefs.set('railDensity', el.dataset.value);
  },
  'ob-news': async (ctx, el) => {
    const kinds = Object.keys(NewsKind);
    if (!el.checked) {
      ctx.prefs.set('newsNotifications', []);
      return;
    }
    ctx.prefs.set('newsNotifications', kinds);
    if (!(await Reminders.requestAuthorization())) {
      el.checked = false;
      ctx.prefs.set('newsNotifications', []);
      ctx.confirm({
        title: 'Notifiche disattivate',
        message: 'Per ricevere le notifiche consentile a questo sito nelle impostazioni del browser. Su iPhone e iPad le notifiche funzionano dopo aver aggiunto BCW alla schermata Home.',
        confirmLabel: 'OK', cancelLabel: null,
      });
    }
  },
  'ob-news-choices': (ctx) => ctx.openSheet(newsChoicesSheet()),
  'ob-exit': (ctx) => {
    const ob = ctx.app.onboarding;
    const model = ctx.model;
    if (!ob || ob.unlinking) return;
    navigator.vibrate?.(4);
    if (model.accounts.length > 1) {
      ob.exiting = true;
      ob.error = null;
      return;
    }
    const account = model.accounts.find((a) => a.id === model.activeAccountID) ?? model.accounts[0];
    if (account) confirmExit(ctx, [account]);
  },
  // Senza account BCW "Esci" toglie subito l'account; con l'account BCW si conferma.
  'ob-exit-account': (ctx, el) => {
    const account = ctx.model.accounts.find((a) => a.id === el.dataset.id);
    if (!account || ctx.app.onboarding?.unlinking) return;
    if (ctx.model.isCloud) confirmExit(ctx, [account]);
    else performExit(ctx, [account], false);
  },
  'ob-exit-all': (ctx) => confirmExit(ctx, null),
  'ob-exit-cancel': (ctx) => {
    const ob = ctx.app.onboarding;
    if (!ob) return;
    navigator.vibrate?.(4);
    ob.exiting = false;
  },
  'ob-cloud-review': (ctx) => ctx.openSheet(cloudReviewSheet()),
  'ob-orbit-pick': (ctx, el) => {
    const ob = ctx.app.onboarding;
    if (ob) showFeature(ob, Number(el.dataset.index) || 0);
  },
  // Tocco sulla card (la successiva) o scorrimento di lato (verso sinistra la successiva).
  'ob-orbit-step': (ctx, el) => {
    const ob = ctx.app.onboarding;
    if (!ob) return;
    const delta = Number(el.dataset.delta) < 0 ? -1 : 1;
    showFeature(ob, ob.orbit.selected + delta, { forward: delta > 0 });
  },
  // Toccando la nuvola le funzioni riprendono ad alternarsi da sole.
  'ob-orbit-resume': (ctx) => {
    const ob = ctx.app.onboarding;
    if (!ob?.orbit.userPicked || reducedMotion()) return;
    navigator.vibrate?.(4);
    ob.orbit.userPicked = false;
  },
  'ob-field': (ctx, el) => {
    const ob = ctx.app.onboarding;
    if (ob) ob[el.dataset.field] = el.value;
  },
  // Con la tastiera aperta (telefoni) la forma in cima lascia spazio ai campi, come nell'app.
  'ob-focus': (ctx) => { if (ctx.app.onboarding && !ctx.wide && matchMedia('(pointer: coarse)').matches) ctx.app.onboarding.typing = true; },
  'ob-blur': (ctx) => { if (ctx.app.onboarding) ctx.app.onboarding.typing = false; },
  'ob-signin': (ctx, el) => {
    const ob = ctx.app.onboarding;
    const form = el.tagName === 'FORM' ? el : el.closest('.onboarding')?.querySelector('form.ob-form');
    // I gestori di password a volte compilano i campi senza l'evento "input".
    if (ob && form) {
      ob.username = form.querySelector('[name="username"]')?.value ?? ob.username;
      ob.password = form.querySelector('[name="password"]')?.value ?? ob.password;
    }
    return signIn(ctx);
  },
  'ob-profile': (ctx, el) => {
    const choice = ctx.app.onboarding?.choices[Number(el.dataset.index)];
    ctx.closeSheet();
    if (choice) return signIn(ctx, choice.ident);
    return undefined;
  },
  'ob-demo': (ctx) => {
    ctx.model.startDemo();
    go(ctx, 1);
  },
  'ob-bcw-choice': (ctx, el) => {
    const ob = ctx.app.onboarding;
    if (!ob) return;
    ob.bcwChoice = el.dataset.value;
    ob.bcwError = null;
    ob.bcwErrorHelp = null;
    if (ob.bcwChoice !== 'none' && !ob.bcwUsername) ob.bcwUsername = ctx.model.lastCloudUsername ?? '';
  },
  'ob-bcw-submit': (ctx) => bcwSubmit(ctx),
  'ob-generate': (ctx) => generate(ctx),
  'ob-regenerate': (ctx) => {
    const ob = ctx.app.onboarding;
    if (!ob) return;
    ob.dir = -1;
    ob.draft = null;
    ob.scrolled = false;
  },
  'ob-apply': (ctx) => {
    if (ctx.model.timetable.isEmpty) {
      applyDraft(ctx, true);
      return;
    }
    ctx.confirm({
      title: 'Hai già un orario',
      message: "Sostituendolo, eventi, note, file e verifiche segnate a mano dell'orario attuale verranno eliminati.",
      actions: [
        { label: "Sostituisci l'orario attuale", destructive: true, run: () => applyDraft(ctx, true) },
        { label: 'Aggiungi solo dove è libero', run: () => applyDraft(ctx, false) },
        { label: 'Annulla', cancel: true },
      ],
    });
  },
};
