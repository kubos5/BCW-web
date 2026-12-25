// BCW+ sul web: banner in cima alle Impostazioni, avviso in cima all'Orario ed emblema sull'avatar. Lo
// stato (acquisto e conferma del server) è in `js/plus-state.js`, le schermate in `js/views/plus.js`.
//
// Nell'app per iPhone e iPad BCW+ è un acquisto unico che sblocca orario, attività in diretta, widget e
// funzioni intelligenti. Sul web per ora tutto è sbloccato: BCW+ si può comprare con un account BCW (se
// il server la vende) ma non serve ancora a nulla di più dell'immagine profilo, e i testi lo dicono.
// Tra poco servirà per l'orario. Banner e avviso si nascondono con la X e si rimostrano da Impostazioni ›
// Generale › BCW+ (solo in questo browser, come `showsPlusBanner` nell'app).

import { icon } from './icons.js';
import { outlineSVG, shape } from './shapes.js';
import { esc } from './util.js';

/** Prezzo di BCW+ (lo stesso dell'App Store). */
export const PLUS_PRICE = '2,99 €';

/** Chiede una volta al server se vende BCW+, quando c'è da mostrarlo. */
export function loadPlusOffer(ctx) {
  const { plus } = ctx.model;
  if (plus.isSupported && !plus.currentOffer) ctx.task('plus-offer', () => plus.loadOffer());
}

const closeButton = (action, label, cls) => `<button class="${cls}" data-action="${action}" aria-label="${label}" title="${label}">${icon('x')}</button>`;

/**
 * Banner in cima alle Impostazioni, come nell'app: una forma grande che ruota piano sporgendo
 * dall'angolo in basso a destra, l'icona in una forma, i testi e la X. Con BCW+ ringrazia, se è in
 * vendita apre la schermata di BCW+, altrimenti avvisa che arriverà. Nella colonna stretta delle
 * Impostazioni degli schermi larghi i testi vanno sotto l'icona.
 */
export function plusBanner(ctx) {
  if (!ctx.prefs.showsPlusBanner) return '';
  loadPlusOffer(ctx);
  const { plus } = ctx.model;
  const banner = ({ kind, art, iconName, title, text, action, decorations }) => {
    const content = `<span class="plus-banner-art shaped" aria-hidden="true">${shape(art)}${icon(iconName)}</span>
      <span class="plus-banner-text"><strong>${esc(title)}</strong><small>${esc(text)}</small></span>`;
    return `<section class="plus-banner ${kind}" data-key="plus-banner" aria-label="${esc(title)}">
    <span class="plus-banner-deco big" aria-hidden="true">${shape(decorations[0])}</span>
    <span class="plus-banner-deco small" aria-hidden="true">${shape(decorations[1])}</span>
    <div class="plus-banner-body">${content}${closeButton('plus-banner-hide', 'Nascondi il banner', 'plus-banner-close')}</div>
    ${action ? `<button class="plus-banner-link" data-action="plus-sheet" aria-label="${esc(action)}" title="${esc(action)}"></button>` : ''}
  </section>`;
  };
  if (plus.active) {
    return banner({
      kind: 'thanks', art: 'sunny', iconName: 'volunteer', decorations: ['heart', 'heart'], action: 'Apri BCW+',
      title: 'Grazie per il supporto', text: 'BCW+ è attiva sul tuo account BCW',
    });
  }
  if (plus.canBuy) {
    return banner({
      kind: 'sale', art: 'cookie9Sided', iconName: 'plus', decorations: ['cookie12Sided', 'clover4Leaf'], action: 'Scopri BCW+',
      title: 'Acquista BCW+', text: `Un pagamento unico di ${PLUS_PRICE}. Per ora sul web l'orario è gratuito, ma tra poco servirà`,
    });
  }
  return banner({
    kind: '', art: 'cookie12Sided', iconName: 'globe', decorations: ['clover8Leaf', 'clover4Leaf'],
    title: 'BCW per il web', text: 'Per ora le funzioni di BCW+ sono sbloccate anche sul web, ma tra poco arriverà BCW+ e non sarà più così',
  });
}

/** Avviso piccolo in cima alla scheda Orario (non nella modifica né nell'anteprima della bozza). */
export function plusTimetableNotice(ctx) {
  const { plus } = ctx.model;
  if (!ctx.prefs.showsTimetablePlusNotice || plus.active) return '';
  loadPlusOffer(ctx);
  const text = `<strong>L'orario è ancora gratuito</strong><small>Tra poco richiederà BCW+, un pagamento unico di ${PLUS_PRICE}.${plus.canBuy ? ' <u>Scoprila</u>' : ''}</small>`;
  return `<div class="plus-notice" data-key="plus-notice" role="note">
    <span class="plus-notice-art shaped" aria-hidden="true">${shape('cookie9Sided')}${icon('workspacePremium')}</span>
    ${plus.canBuy ? `<button class="plus-notice-text" data-action="plus-sheet">${text}</button>` : `<span class="plus-notice-text">${text}</span>`}
    ${closeButton('plus-notice-hide', "Nascondi l'avviso", 'icon-btn small plus-notice-close')}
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

/** Spessore del bordo e spazio dall'avatar (usati anche dall'emblema), come `PlusAvatarRing` dell'app. */
const ringLine = (size) => Math.max(2, Math.round(size * 0.022));
const ringGap = (size) => Math.max(2.5, Math.round(size * 0.04));

const round2 = (v) => Math.round(v * 100) / 100;
/**
 * Il bordo di BCW+ attorno a un avatar (`size` px, forma `shapeName`), come `PlusAvatarRing` dell'app:
 * il contorno della forma gonfiata (`shapeOutline`, a metà del tratto: a `gap` dall'avatar comincia il
 * bordo), nel colore primario, che segue anche quando gira (`--turn`). Un SVG in linea con il margine
 * arrotondato ai pixel interi: la maschera di prima, larga `size + 9` px, a schermi con densità 1
 * finiva spostata di mezzo pixel (segnalato dall'utente a 1080p). Sta sopra l'avatar senza occupare
 * spazio: chi lo usa lascia `plusRingPad(size)` attorno.
 */
export function plusRing(shapeName, size) {
  const line = ringLine(size);
  const pad = plusRingPad(size);
  const box = size + 2 * pad;
  const outline = outlineSVG(shapeName, size, ringGap(size) + line / 2, box, { cls: 'plus-ring', pathAttrs: `stroke-width="${line}"` });
  return outline.replace('<svg ', `<svg style="--ring-pad:${pad}px" `);
}

/** Lo spazio attorno all'avatar per il bordo, in pixel interi (così bordo e avatar restano concentrici). */
export const plusRingPad = (size) => Math.ceil(ringGap(size) + ringLine(size));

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
