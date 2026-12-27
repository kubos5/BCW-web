// Anteprima dei file scaricati (come Quick Look). Le immagini si possono ingrandire e
// scorrere: pulsanti in basso, Ctrl + rotellina (o il pizzico sul trackpad), pizzico e
// doppio tocco sui telefoni, trascinamento col mouse, tasti + − 0. PDF e testo usano il
// visore del browser. I documenti d'ufficio (4.1.2, `office.js`) si leggono nel browser e si
// mostrano nei colori del tema: testi come pagina, presentazioni una card per diapositiva, fogli
// in una griglia con lettere e numeri. A schermo intero l'anteprima riempie la finestra e i
// controlli restano in alto.

import { icon } from './icons.js';
import { esc } from './util.js';
import { emptyState, loadingIndicator, primaryTabs } from './components.js';
import { officeKind, readOffice, isEmptyParagraph, tableColumns, columnName, MAX_PART, MAX_ROWS, MAX_COLUMNS, MAX_IMAGES } from './office.js';

let viewerCount = 0;

/** Stato iniziale dell'anteprima: dimensione adattata e, sui telefoni, a schermo intero. */
export function viewerState(file) {
  return {
    ...file, id: ++viewerCount, zoom: 1, fit: null, full: window.innerWidth < 600,
    // Documento d'ufficio: si legge dopo l'apertura (`loadOffice`); `sheet` è il foglio scelto.
    office: officeKind(file.name, file.type) ? { status: 'loading', doc: null, urls: [] } : null, sheet: 0,
  };
}

/** Legge il documento d'ufficio dell'anteprima (`v.office`); gli indirizzi delle immagini vanno liberati con `releaseViewer`. */
export async function loadOffice(v) {
  let doc = null;
  const urls = [];
  try {
    const blob = v.blob ?? await (await fetch(v.url)).blob();
    if (blob.size <= 4 * MAX_PART) doc = await readOffice(new Uint8Array(await blob.arrayBuffer()), v.name, v.type);
    const lists = [];
    const collect = (blocks) => {
      lists.push(blocks);
      for (const b of blocks) if (b.type === 'table') for (const row of b.rows) for (const cell of row) lists.push(cell);
    };
    if (doc?.kind === 'text') collect(doc.blocks);
    if (doc?.kind === 'slides') for (const s of doc.slides) collect(s.blocks);
    let count = 0;
    for (const list of lists) {
      for (const block of list) {
        if (block.type !== 'image') continue;
        // Le immagini che il browser non sa leggere (EMF, WMF, TIFF) non si vedono.
        const image = count++ < MAX_IMAGES ? await imageBlob(block.data) : null;
        block.url = image ? URL.createObjectURL(image) : null;
        if (block.url) urls.push(block.url);
        block.data = null;
      }
      for (let i = list.length - 1; i >= 0; i--) if (list[i].type === 'image' && !list[i].url) list.splice(i, 1);
    }
    if (doc?.kind === 'picture') {
      const image = await imageBlob(doc.data);
      if (image) urls.push(doc.url = URL.createObjectURL(image));
      else doc = null;
    }
    if (doc?.kind === 'pdf') urls.push(doc.url = URL.createObjectURL(new Blob([doc.data], { type: 'application/pdf' })));
  } catch {
    doc = null;
  }
  v.office = { status: 'ready', doc, urls };
}

/** Libera gli indirizzi delle immagini di un'anteprima chiusa o sostituita. */
export function releaseViewer(v) {
  for (const url of v?.office?.urls ?? []) URL.revokeObjectURL(url);
  if (v?.office) v.office.urls = [];
}

/** L'immagine, se il browser la sa disegnare. */
async function imageBlob(data) {
  if (!data?.length) return null;
  const starts = (...sig) => sig.every((b, i) => data[i] === b);
  const type = starts(0x89, 0x50, 0x4E, 0x47) ? 'image/png' : starts(0xFF, 0xD8, 0xFF) ? 'image/jpeg' : starts(0x47, 0x49, 0x46) ? 'image/gif'
    : starts(0x42, 0x4D) ? 'image/bmp' : starts(0x52, 0x49, 0x46, 0x46) && data[8] === 0x57 && data[9] === 0x45 ? 'image/webp' : '';
  const blob = new Blob([data], { type });
  try {
    (await createImageBitmap(blob)).close();
    return blob;
  } catch {
    return null;
  }
}

const isImage = (v) => v.type.startsWith('image/');

/** Ingrandimento massimo rispetto alla dimensione adattata (fino a 4 volte la dimensione reale). */
const maxZoom = (v) => Math.min(30, Math.max(2, 4 / (v.fit || 1)));

/** Dimensione dell'immagine ingrandita: la stessa nel disegno e durante i gesti. */
function imageSize(v) {
  return { w: Math.round(v.nw * v.fit * v.zoom), h: Math.round(v.nh * v.fit * v.zoom) };
}

export function renderViewer(v) {
  let body;
  if (v.office) {
    body = officeBody(v);
  } else if (isImage(v)) {
    const zoomed = v.zoom > 1 && v.fit;
    const size = zoomed ? imageSize(v) : null;
    body = `<div class="viewer-scroll ${zoomed ? 'zoomed' : ''}" data-scroll="viewer">
      <div class="viewer-stage"><img src="${v.url}" alt="${esc(v.name)}" draggable="false" data-dblclick="viewer-zoom-toggle"${size ? ` style="width:${size.w}px;height:${size.h}px"` : ''}></div></div>
      ${toolbar(v)}`;
  } else if (v.type.includes('pdf') || v.type.startsWith('text/')) {
    body = `<div class="viewer-body"><iframe src="${v.url}" title="${esc(v.name)}"></iframe></div>`;
  } else {
    body = `<div class="viewer-body"><div class="empty-state"><h3>${esc(v.name)}</h3><p>L'anteprima non è disponibile per questo tipo di file. Puoi aprirlo in una nuova scheda o scaricarlo.</p></div></div>`;
  }
  const fullLabel = v.full ? 'Esci dallo schermo intero' : 'Schermo intero';
  return `<div class="sheet-layer centered viewer-layer ${v.full ? 'full' : ''}" data-key="viewer">
    <div class="scrim" data-action="viewer-close"></div>
    <div class="sheet viewer large" role="dialog" aria-modal="true" tabindex="-1" aria-label="${esc(v.name)}">
      <header class="sheet-bar viewer-bar"><div class="sheet-lead"><button class="icon-btn" data-action="viewer-close" aria-label="Chiudi" title="Chiudi">${icon('x')}</button></div>
        <h2 title="${esc(v.name)}">${esc(v.name)}</h2>
        <div class="sheet-trail">
          <a class="icon-btn" href="${v.url}" target="_blank" rel="noopener" aria-label="Apri in una nuova scheda" title="Apri in una nuova scheda">${icon('externalLink')}</a>
          <button class="icon-btn" data-action="viewer-full" aria-label="${fullLabel}" title="${fullLabel}">${icon(v.full ? 'fullscreenExit' : 'fullscreen')}</button>
          <a class="btn xs tonal viewer-download" href="${v.url}" download="${esc(v.name)}" title="Scarica">${icon('download')}<span>Scarica</span></a>
        </div></header>
      ${body}</div></div>`;
}

// MARK: - Documenti d'ufficio

const previewNote = `<div class="office-note">${icon('info')}<span>Anteprima semplificata: caratteri e impaginazione possono essere diversi dall'originale.</span></div>`;

/**
 * Il documento in un pannello. Le parti lunghe (pagina, diapositive, griglia del foglio) si disegnano
 * una volta sola: hanno una chiave e `data-morph-skip`, e finché sono nel documento al loro posto va
 * un segnaposto vuoto, così un aggiornamento dell'app non ricostruisce migliaia di celle.
 */
function officeBody(v) {
  const o = v.office;
  if (o.status === 'loading') return `<div class="viewer-body">${loadingIndicator({ size: 'medium' })}</div>`;
  const doc = o.doc;
  if (!doc) {
    return `<div class="viewer-body">${emptyState('Anteprima non disponibile', 'file', 'Il file non si riesce a leggere: aprilo in una nuova scheda o scaricalo.')}</div>`;
  }
  const drawn = (name, html) => {
    // Con l'id dell'anteprima: un file aperto al posto di un altro non ritrova la pagina di prima.
    const key = `${name}-${v.id}`;
    const done = document.querySelector(`.viewer-layer [data-key="${key}"]`);
    return `<div class="office-scroll" data-key="${key}" data-morph-skip>${done ? '' : html()}</div>`;
  };
  let content;
  if (doc.kind === 'text') {
    content = doc.blocks.length ? drawn('office-text', () => `<div class="office-page">${previewNote}${blocksHTML(doc.blocks, false)}</div>`)
      : emptyState('Documento vuoto', 'fileText');
  } else if (doc.kind === 'slides') {
    content = doc.slides.length ? drawn('office-slides', () => `<div class="office-page slides">${previewNote}${doc.slides.map((s) => `<section class="card office-slide">
        <p class="eyebrow">Diapositiva ${s.number} di ${doc.slides.length}</p>${s.blocks.length ? blocksHTML(s.blocks, true) : '<p class="office-none">Nessun testo</p>'}</section>`).join('')}</div>`)
      : emptyState('Presentazione vuota', 'presentation');
  } else if (doc.kind === 'sheets') {
    content = doc.sheets.length ? sheetsHTML(v, doc, drawn) : emptyState('Foglio vuoto', 'table');
  } else if (doc.kind === 'picture') {
    content = `<div class="office-picture">${previewNote}<img src="${doc.url}" alt="Anteprima del documento"></div>`;
  } else {
    // Il PDF d'anteprima di Pages, Numbers o Keynote: lo stesso visore dei PDF.
    return `<div class="viewer-body"><iframe src="${doc.url}" title="${esc(v.name)}"></iframe></div>`;
  }
  return `<div class="viewer-body office"><div class="office-panel">${content}</div></div>`;
}

function blocksHTML(blocks, compact) {
  return blocks.map((b) => {
    if (b.type === 'table') return tableHTML(b);
    if (b.type === 'image') return `<img class="office-image" src="${b.url}" alt="Immagine" loading="lazy">`;
    return paragraphHTML(b, compact);
  }).join('');
}

function paragraphHTML(p, compact) {
  if (isEmptyParagraph(p)) return `<div class="office-gap${compact ? ' compact' : ''}"></div>`;
  const heading = p.heading > 0 ? Math.min(p.heading, 4) : 0;
  const attrs = heading ? ` role="heading" aria-level="${heading}"` : '';
  const style = `${p.level ? `--indent:${p.level * 20}px;` : ''}${p.align !== 'start' ? `text-align:${p.align};` : ''}`;
  const bullet = p.bullet != null ? `<span class="office-bullet" aria-hidden="true">${esc(p.bullet)}</span>` : '';
  return `<div class="office-p${heading ? ` h${heading}` : ''}${compact ? ' compact' : ''}"${attrs}${style ? ` style="${style}"` : ''}>${bullet}<span class="office-text">${p.runs.map(runHTML).join('')}</span></div>`;
}

/** Un tratto con grassetto, corsivo, sottolineato, barrato, apici e collegamenti (solo web e posta). */
function runHTML(r) {
  let html = esc(r.text);
  if (r.baseline === 1) html = `<sup>${html}</sup>`;
  else if (r.baseline === -1) html = `<sub>${html}</sub>`;
  if (r.strike) html = `<s>${html}</s>`;
  if (r.underline && !r.link) html = `<u>${html}</u>`;
  if (r.italic) html = `<em>${html}</em>`;
  if (r.bold) html = `<strong>${html}</strong>`;
  if (r.link && /^(https?:|mailto:)/i.test(r.link)) html = `<a href="${esc(r.link)}" target="_blank" rel="noopener noreferrer">${html}</a>`;
  return html;
}

/** Una tabella del documento: la prima riga come intestazione, colonne di almeno 120 px (si scorre di lato). */
function tableHTML(t) {
  const columns = tableColumns(t);
  if (!columns) return '';
  const rows = t.rows.map((row, i) => `<tr${i === 0 ? ' class="head"' : ''}>${Array.from({ length: columns }, (_, c) => `<td>${(row[c] ?? []).map((p) => paragraphHTML(p, true)).join('')}</td>`).join('')}</tr>`).join('');
  return `<div class="office-table" style="--cols:${columns}"><table>${rows}</table></div>`;
}

const isNumeric = (text) => /^[\d,.\-%€ /:]+$/.test(text) && /\d/.test(text);

/** I fogli: una scheda per foglio (se sono più di uno), la nota e la griglia. */
function sheetsHTML(v, doc, drawn) {
  const index = Math.min(Math.max(0, v.sheet), doc.sheets.length - 1);
  const sheet = doc.sheets[index];
  const tabs = doc.sheets.length > 1 ? primaryTabs(doc.sheets.map((s, i) => [i, s.name]), index, 'viewer-sheet', { scrollable: true }) : '';
  const grid = sheet.rows.length && sheet.columns ? drawn(`office-sheet-${index}`, () => sheetGrid(sheet)) : emptyState('Foglio vuoto', 'table');
  return `${tabs}<div class="office-note-row">${previewNote}</div>${grid}`;
}

/**
 * Un foglio come griglia: in cima le lettere delle colonne (ferme scorrendo in giù), a sinistra i
 * numeri delle righe (fermi scorrendo di lato). Ogni colonna è larga quanto serve al suo testo più
 * lungo, entro un limite.
 */
function sheetGrid(sheet) {
  const widths = Array.from({ length: sheet.columns }, (_, c) => {
    let longest = 0;
    for (const row of sheet.rows) for (const line of (row[c] ?? '').split('\n')) longest = Math.max(longest, line.length);
    return Math.min(260, Math.max(56, longest * 8 + 20));
  });
  const total = 44 + widths.reduce((a, b) => a + b, 0);
  const head = `<tr><th class="corner"></th>${widths.map((_, c) => `<th>${columnName(c)}</th>`).join('')}</tr>`;
  const body = sheet.rows.map((row, r) => `<tr><th>${r + 1}</th>${widths.map((_, c) => {
    const text = row[c] ?? '';
    return `<td${isNumeric(text) ? ' class="num"' : ''}>${text ? `<div>${esc(text)}</div>` : ''}</td>`;
  }).join('')}</tr>`).join('');
  const truncated = sheet.truncated ? `<p class="office-truncated">Il foglio continua: qui ci sono le prime ${MAX_ROWS} righe e ${MAX_COLUMNS} colonne. Scaricalo per vederlo tutto.</p>` : '';
  return `<table class="office-grid" style="width:${total}px"><colgroup><col style="width:44px">${widths.map((w) => `<col style="width:${w}px">`).join('')}</colgroup>
    <thead>${head}</thead><tbody>${body}</tbody></table>${truncated}`;
}

/** Barra galleggiante dello zoom (come le barre degli strumenti di M3 Expressive). */
function toolbar(v) {
  const label = v.zoom > 1 && v.fit ? `${Math.round(v.fit * v.zoom * 100)}%` : 'Adatta';
  return `<div class="viewer-toolbar" role="toolbar" aria-label="Zoom">
    <button class="icon-btn" data-action="viewer-zoom" data-delta="-1" aria-label="Riduci" title="Riduci (−)"${v.zoom <= 1 ? ' disabled' : ''}>${icon('zoomOut')}</button>
    <button class="viewer-zoom-label numeral" data-action="viewer-zoom-fit" title="Adatta alla finestra (0)">${label}</button>
    <button class="icon-btn" data-action="viewer-zoom" data-delta="1" aria-label="Ingrandisci" title="Ingrandisci (+)"${v.fit && v.zoom >= maxZoom(v) ? ' disabled' : ''}>${icon('zoomIn')}</button>
    <span class="viewer-toolbar-divider"></span>
    <button class="icon-btn" data-action="viewer-zoom-width" aria-label="Adatta alla larghezza" title="Adatta alla larghezza">${icon('fitWidth')}</button>
  </div>`;
}

// MARK: - Zoom

function elements() {
  const scroller = document.querySelector('.viewer-layer .viewer-scroll');
  const img = scroller?.querySelector('img');
  return img?.naturalWidth ? { scroller, img } : null;
}

/**
 * Porta lo zoom a `target` tenendo fermo il punto sotto `focal` (coordinate della finestra;
 * il centro dell'area se manca). Aggiorna subito l'immagine, poi l'interfaccia (`update`).
 */
function setZoom(app, target, focal, { live = false } = {}) {
  const v = app.viewer;
  const found = elements();
  if (!v || !found) return;
  const { scroller, img } = found;
  if (v.zoom <= 1 || !v.fit) {
    // Dimensione adattata: quella dell'immagine non ingrandita.
    v.nw = img.naturalWidth;
    v.nh = img.naturalHeight;
    v.fit = img.clientWidth / img.naturalWidth || 1;
  }
  const zoom = Math.min(maxZoom(v), Math.max(1, target));
  if (zoom === v.zoom) return;
  const area = scroller.getBoundingClientRect();
  const fx = focal ? focal.x : area.left + scroller.clientWidth / 2;
  const fy = focal ? focal.y : area.top + scroller.clientHeight / 2;
  const before = img.getBoundingClientRect();
  const px = Math.min(1, Math.max(0, (fx - before.left) / before.width));
  const py = Math.min(1, Math.max(0, (fy - before.top) / before.height));
  v.zoom = zoom;
  const zoomed = zoom > 1;
  scroller.classList.toggle('zoomed', zoomed);
  const size = imageSize(v);
  img.style.width = zoomed ? `${size.w}px` : '';
  img.style.height = zoomed ? `${size.h}px` : '';
  const after = img.getBoundingClientRect();
  scroller.scrollLeft += after.left + px * after.width - fx;
  scroller.scrollTop += after.top + py * after.height - fy;
  if (!live) app.update();
}

function fitWidth(app) {
  const v = app.viewer;
  const found = elements();
  if (!v || !found) return;
  const { scroller, img } = found;
  const fit = v.zoom > 1 && v.fit ? v.fit : img.clientWidth / img.naturalWidth;
  const target = scroller.clientWidth / (img.naturalWidth * fit);
  // In alto al centro: dopo lo zoom si legge dall'inizio.
  const area = scroller.getBoundingClientRect();
  setZoom(app, target, { x: area.left + scroller.clientWidth / 2, y: area.top });
}

export function viewerActions(app) {
  return {
    'viewer-close': () => { releaseViewer(app.viewer); app.viewer = null; app.update(); },
    'viewer-sheet': (ctx, el) => { app.viewer.sheet = Number(el.dataset.value) || 0; app.update(); },
    'viewer-full': () => {
      app.viewer.full = !app.viewer.full;
      // Cambiando lo spazio, lo zoom torna ad adattarsi.
      app.viewer.zoom = 1;
      app.viewer.fit = null;
      app.update();
    },
    'viewer-zoom': (ctx, el) => setZoom(app, app.viewer.zoom * (Number(el.dataset.delta) > 0 ? 1.5 : 1 / 1.5)),
    'viewer-zoom-fit': () => setZoom(app, 1),
    'viewer-zoom-width': () => fitWidth(app),
    'viewer-zoom-toggle': (ctx, el, event) => {
      const focal = event ? { x: event.clientX, y: event.clientY } : null;
      setZoom(app, app.viewer.zoom > 1 ? 1 : 2.5, focal);
    },
  };
}

/** Tasti dell'anteprima: + e − per lo zoom, 0 per adattare. Restituisce `true` se gestito. */
export function viewerKey(event, app) {
  if (!app.viewer || !isImage(app.viewer) || event.metaKey || event.ctrlKey || event.altKey) return false;
  if (event.key === '+' || event.key === '=') setZoom(app, app.viewer.zoom * 1.5);
  else if (event.key === '-') setZoom(app, app.viewer.zoom / 1.5);
  else if (event.key === '0') setZoom(app, 1);
  else return false;
  event.preventDefault();
  return true;
}

// MARK: - Gesti

const distance = (touches) => Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY);
const midpoint = (touches) => ({ x: (touches[0].clientX + touches[1].clientX) / 2, y: (touches[0].clientY + touches[1].clientY) / 2 });

export function installViewerGestures(root, app) {
  // Pizzico sui telefoni (il browser non ingrandisce la pagina: `touch-action` nel CSS).
  let pinch = null;
  root.addEventListener('touchstart', (event) => {
    if (event.touches.length !== 2 || !app.viewer || !event.target.closest('.viewer-scroll')) return;
    pinch = { distance: distance(event.touches), zoom: app.viewer.zoom };
  }, { passive: true });
  root.addEventListener('touchmove', (event) => {
    if (!pinch || event.touches.length !== 2) return;
    event.preventDefault();
    setZoom(app, pinch.zoom * distance(event.touches) / pinch.distance, midpoint(event.touches), { live: true });
  }, { passive: false });
  root.addEventListener('touchend', (event) => {
    if (!pinch || event.touches.length >= 2) return;
    pinch = null;
    app.update();
  }, { passive: true });

  // Ctrl + rotellina, o il pizzico sul trackpad (che il browser invia così).
  let wheelTimer = null;
  root.addEventListener('wheel', (event) => {
    if (!event.ctrlKey || !app.viewer || !event.target.closest?.('.viewer-scroll')) return;
    event.preventDefault();
    setZoom(app, app.viewer.zoom * Math.exp(-event.deltaY * 0.01), { x: event.clientX, y: event.clientY }, { live: true });
    clearTimeout(wheelTimer);
    wheelTimer = setTimeout(() => app.update(), 120);
  }, { passive: false });

  // Trascinamento col mouse per spostarsi nell'immagine ingrandita.
  let drag = null;
  root.addEventListener('pointerdown', (event) => {
    if (event.pointerType !== 'mouse' || event.button !== 0) return;
    const scroller = event.target.closest('.viewer-scroll.zoomed');
    if (!scroller) return;
    event.preventDefault();
    drag = { scroller, x: event.clientX, y: event.clientY, left: scroller.scrollLeft, top: scroller.scrollTop };
    scroller.classList.add('dragging');
  });
  window.addEventListener('pointermove', (event) => {
    if (!drag) return;
    drag.scroller.scrollLeft = drag.left - (event.clientX - drag.x);
    drag.scroller.scrollTop = drag.top - (event.clientY - drag.y);
  });
  window.addEventListener('pointerup', () => {
    if (!drag) return;
    drag.scroller.classList.remove('dragging');
    drag = null;
  });
}
