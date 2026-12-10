// BCW+ sul web (4.0.1). Nell'app per iPhone e iPad BCW+ è un acquisto unico che sblocca orario,
// attività in diretta e widget; sul web per ora non si compra: come in BCW per Android tutte le
// funzioni sono sbloccate. Arriverà presto anche qui per l'orario (2,99 €), quindi:
// - in cima alle Impostazioni un banner (come "Build GitHub" dell'app e il banner di Android) dice
//   che le funzioni sono sbloccate ma che tra poco non sarà più così;
// - in cima alla scheda Orario un avviso piccolo dice che l'orario è ancora gratuito.
// Si nascondono con la X e si rimostrano da Impostazioni › Generale › BCW+ (solo in questo browser,
// come `showsPlusBanner` nell'app). Niente acquisto: verrà dopo.

import { icon } from './icons.js';
import { shape, shapes } from './shapes.js';
import { DebugOverrides } from './debug.js';
import { esc } from './util.js';

/** Prezzo di BCW+ (lo stesso dell'App Store). */
export const PLUS_PRICE = '2,99 €';

/**
 * Banner in cima alle Impostazioni: contenitore secondario con angoli ampi, una forma grande che
 * ruota piano sporgendo dall'angolo in basso a destra, l'icona in una forma, i testi e la X. Nella
 * colonna stretta delle Impostazioni degli schermi larghi i testi vanno sotto l'icona.
 */
export function plusBanner(ctx) {
  if (!ctx.prefs.showsPlusBanner) return '';
  return `<section class="plus-banner" data-key="plus-banner" aria-label="BCW per il web">
    <span class="plus-banner-deco big" aria-hidden="true">${shape('clover8Leaf')}</span>
    <span class="plus-banner-deco small" aria-hidden="true">${shape('clover4Leaf')}</span>
    <div class="plus-banner-body"><span class="plus-banner-art shaped" aria-hidden="true">${shape('cookie12Sided')}${icon('globe')}</span>
      <span class="plus-banner-text"><strong>BCW per il web</strong>
        <small>Per ora le funzioni di BCW+ sono sbloccate anche sul web, ma tra poco arriverà BCW+ e non sarà più così</small></span>
      <button class="plus-banner-close" data-action="plus-banner-hide" aria-label="Nascondi il banner" title="Nascondi il banner">${icon('x')}</button></div>
  </section>`;
}

/** Avviso piccolo in cima alla scheda Orario (non nella modifica né nell'anteprima della bozza). */
export function plusTimetableNotice(ctx) {
  if (!ctx.prefs.showsTimetablePlusNotice) return '';
  return `<div class="plus-notice" data-key="plus-notice" role="note">
    <span class="plus-notice-art shaped" aria-hidden="true">${shape('cookie9Sided')}${icon('workspacePremium')}</span>
    <span class="plus-notice-text"><strong>L'orario è ancora gratuito</strong>
      <small>Tra poco richiederà BCW+, un pagamento unico di ${PLUS_PRICE}.</small></span>
    <button class="icon-btn small plus-notice-close" data-action="plus-notice-hide" aria-label="Nascondi l'avviso" title="Nascondi l'avviso">${icon('x')}</button>
  </div>`;
}

export const plusActions = {
  'plus-banner-hide': (ctx) => {
    navigator.vibrate?.(4);
    ctx.prefs.set('showsPlusBanner', false);
    ctx.toast('Banner nascosto: lo ritrovi in Impostazioni › Generale', 'eyeOff');
  },
  'plus-notice-hide': (ctx) => {
    navigator.vibrate?.(4);
    ctx.prefs.set('showsTimetablePlusNotice', false);
    ctx.toast('Avviso nascosto: lo ritrovi in Impostazioni › Generale', 'eyeOff');
  },
  'pref-plus-banner': (ctx, el) => ctx.prefs.set('showsPlusBanner', el.checked),
  'pref-plus-notice': (ctx, el) => ctx.prefs.set('showsTimetablePlusNotice', el.checked),
};

// MARK: - BCW+ sull'avatar (4.1)

/**
 * Aspetto dell'immagine profilo in Tu con BCW+ (Impostazioni › Generale › BCW+, come
 * `PlusAvatarStyle` dell'app): l'emblema (bordo, cerchio e le scritte "BCW+" e "SBLOCCATO"), solo il
 * bordo o niente.
 */
export const PlusAvatarStyle = { emblem: 'Emblema', outline: 'Contorno', plain: 'Semplice' };

/**
 * Ha BCW+ acquistata. Sul web BCW+ non si compra ancora: solo simulata dal menu di debug (come nella
 * build GitHub dell'app, dove tutto è sbloccato ma l'emblema c'è solo con l'acquisto).
 */
export const isPlusSupporter = () => DebugOverrides.isSupporter;

/** Spessore del bordo e spazio dall'avatar (usati anche dall'emblema), come `PlusAvatarRing` dell'app. */
const ringLine = (size) => Math.max(2, Math.round(size * 0.022));
const ringGap = (size) => Math.max(2.5, Math.round(size * 0.04));

const round2 = (v) => Math.round(v * 100) / 100;
const ringMasks = new Map();

/**
 * Il bordo di BCW+ come maschera: la forma allargata di `gap + line` meno quella allargata di `gap`
 * (un tratto largo il doppio con gli angoli arrotondati allarga la forma della stessa distanza in
 * ogni punto, come `MaterialShapeOutline` dell'app). In un'immagine SVG a parte, così non servono id
 * nel documento.
 */
function ringMask(shapeName, size) {
  const key = `${shapeName}:${size}`;
  if (!ringMasks.has(key)) {
    const line = ringLine(size);
    const gap = ringGap(size);
    const pad = gap + line;
    const outer = size + 2 * pad;
    const k = size / 100;
    const d = shapes[shapeName] ?? shapes.circle;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${outer} ${outer}"><mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="${outer}" height="${outer}"><g transform="translate(${pad} ${pad}) scale(${k})" stroke-linejoin="round"><path d="${d}" fill="white" stroke="white" stroke-width="${round2((2 * pad) / k)}"/><path d="${d}" fill="black" stroke="black" stroke-width="${round2((2 * gap) / k)}"/></g></mask><rect width="${outer}" height="${outer}" mask="url(#m)"/></svg>`;
    ringMasks.set(key, `url("data:image/svg+xml,${encodeURIComponent(svg)}")`);
  }
  return ringMasks.get(key);
}

/**
 * Il bordo di BCW+ attorno a un avatar (`size` px, forma `shapeName`): nel colore primario, alla
 * distanza `gap` dalla forma, che segue anche quando gira (`--turn`). Sta sopra l'avatar senza
 * occupare spazio: chi lo usa lascia `plusRingPad(size)` attorno.
 */
export function plusRing(shapeName, size) {
  const pad = ringGap(size) + ringLine(size);
  return `<span class="plus-ring" aria-hidden="true" style="${esc(`--ring-pad:${pad}px;--ring-mask:${ringMask(shapeName, size)}`)}"></span>`;
}

export const plusRingPad = (size) => ringGap(size) + ringLine(size);

/**
 * Larghezze delle lettere dell'emblema in Google Sans Flex 850 (in em; uguali con ogni ROND) e
 * altezza delle maiuscole, misurate nel browser: l'emblema si disegna senza misurare il testo.
 */
const GLYPH_WIDTHS = { B: 0.6695, C: 0.6995, W: 1.036, '+': 0.612, S: 0.6145, L: 0.5815, O: 0.809, T: 0.608, A: 0.7205 };
const CAP_HEIGHT = 0.719;

/**
 * L'emblema di BCW+ attorno all'avatar in Tu (disegno dell'utente, 4.1, come `PlusEmblem` dell'app):
 * un cerchio nel primario a 0,685 volte l'avatar, interrotto in alto da "BCW+" e in basso da
 * "SBLOCCATO" (850, ROND 100; "BCW+" un po' più grande, con la base delle maiuscole alla stessa
 * distanza dal cerchio), scritte lettera per lettera con il centro delle maiuscole sul cerchio. Gli
 * archi finiscono arrotondati a `padding` dalle scritte. Fermo: non gira con l'avatar e non si tocca.
 * Restituisce l'SVG e il lato.
 */
export function plusEmblem(size) {
  const line = ringLine(size);
  const radius = Math.round(size * 0.685);
  const fontSize = Math.round(size * 0.165);
  const topFontSize = Math.round(size * 0.195);
  const capHeight = CAP_HEIGHT * fontSize;
  const topCapHeight = CAP_HEIGHT * topFontSize;
  // Centro delle maiuscole di "BCW+": la base sta a `radius - capHeight / 2`, come per "SBLOCCATO".
  const topRadius = radius - capHeight / 2 + topCapHeight / 2;
  const diameter = Math.ceil(2 * (topRadius + topCapHeight / 2 + 2));
  const c = diameter / 2;
  const padding = Math.max(3, size * 0.035);

  // Scrive il testo lungo il cerchio, centrato in alto (`top`) o in basso; restituisce le lettere e
  // metà dell'angolo occupato, in radianti.
  const write = (text, top) => {
    const fs = top ? topFontSize : fontSize;
    const r = top ? topRadius : radius;
    const cap = top ? topCapHeight : capHeight;
    const tracking = fs * 0.08;
    const widths = [...text].map((ch) => (GLYPH_WIDTHS[ch] ?? 0.65) * fs);
    const width = widths.reduce((a, b) => a + b, 0) + tracking * (widths.length - 1);
    let offset = -width / 2;
    const glyphs = [...text].map((ch, i) => {
      // Angolo del centro della lettera, da sinistra a destra.
      const angle = (offset + widths[i] / 2) / r;
      offset += widths[i] + tracking;
      const x = c + r * Math.sin(angle);
      const y = top ? c - r * Math.cos(angle) : c + r * Math.cos(angle);
      const deg = ((top ? angle : -angle) * 180) / Math.PI;
      return `<text font-size="${fs}" y="${round2(cap / 2)}" transform="translate(${round2(x)} ${round2(y)}) rotate(${round2(deg)})">${esc(ch)}</text>`;
    }).join('');
    return { glyphs, half: width / 2 / r };
  };
  const top = write('BCW+', true);
  const bottom = write('SBLOCCATO', false);
  // Gli archi: lo spazio delle scritte più il margine e la punta arrotondata del tratto. A destra
  // dall'alto in basso, a sinistra dal basso in alto (angoli da +x in senso orario).
  const extra = (padding + line / 2) / radius;
  const topGap = top.half + extra;
  const bottomGap = bottom.half + extra;
  const sweep = Math.PI - topGap - bottomGap;
  const point = (a) => `${round2(c + radius * Math.cos(a))} ${round2(c + radius * Math.sin(a))}`;
  const arcs = sweep > 0 ? [-Math.PI / 2 + topGap, Math.PI / 2 + bottomGap]
    .map((start) => `<path d="M${point(start)}A${radius} ${radius} 0 ${sweep > Math.PI ? 1 : 0} 1 ${point(start + sweep)}" stroke-width="${line}"/>`).join('') : '';
  const svg = `<svg class="plus-emblem" viewBox="0 0 ${diameter} ${diameter}" width="${diameter}" height="${diameter}" role="img" aria-label="BCW+ sbloccato" data-morph-skip>${arcs}${top.glyphs}${bottom.glyphs}</svg>`;
  return { svg, diameter };
}
