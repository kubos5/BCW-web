// Grafici in SVG: andamento della media e voti di una materia (come Swift Charts).
// Le viste lasciano un segnaposto `[data-chart]`; il grafico viene disegnato dopo,
// quando si conosce la larghezza reale del contenitore.

import { fmt, startOfMonth, addMonths } from './util.js';

const specs = new Map();

/** Registra un grafico e restituisce il segnaposto da inserire nella pagina. */
export function chartPlaceholder(id, spec) {
  specs.set(id, spec);
  return `<div class="chart" data-chart="${id}" data-morph-skip style="height:${spec.height}px"></div>`;
}

/** Interpolazione monotona (Fritsch–Carlson): la curva non supera mai i punti. */
function monotonePath(pts) {
  if (pts.length === 0) return '';
  if (pts.length === 1) return `M${pts[0].x},${pts[0].y}`;
  const n = pts.length;
  const dx = [];
  const slope = [];
  for (let i = 0; i < n - 1; i++) {
    dx.push(pts[i + 1].x - pts[i].x);
    slope.push(dx[i] === 0 ? 0 : (pts[i + 1].y - pts[i].y) / dx[i]);
  }
  const m = [slope[0]];
  for (let i = 1; i < n - 1; i++) {
    m.push(slope[i - 1] * slope[i] <= 0 ? 0 : (slope[i - 1] + slope[i]) / 2);
  }
  m.push(slope[n - 2]);
  for (let i = 0; i < n - 1; i++) {
    if (slope[i] === 0) {
      m[i] = 0;
      m[i + 1] = 0;
      continue;
    }
    const a = m[i] / slope[i];
    const b = m[i + 1] / slope[i];
    const h = a * a + b * b;
    if (h > 9) {
      const t = 3 / Math.sqrt(h);
      m[i] = t * a * slope[i];
      m[i + 1] = t * b * slope[i];
    }
  }
  let d = `M${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3;
    d += ` C${(pts[i].x + h).toFixed(1)},${(pts[i].y + m[i] * h).toFixed(1)} ` +
      `${(pts[i + 1].x - h).toFixed(1)},${(pts[i + 1].y - m[i + 1] * h).toFixed(1)} ` +
      `${pts[i + 1].x.toFixed(1)},${pts[i + 1].y.toFixed(1)}`;
  }
  return d;
}

function render(spec, width) {
  const { height, domain: [lo, hi], ticks, line = [], dots = [], color = 'var(--accent)', area = false } = spec;
  const axisRight = 24;
  const axisBottom = spec.monthAxis ? 18 : 6;
  const top = 6;
  const plotW = Math.max(40, width - axisRight - 4);
  const plotH = height - axisBottom - top;
  const times = [...line.map((p) => p.date.getTime()), ...dots.map((p) => p.date.getTime())];
  let t0 = Math.min(...times);
  let t1 = Math.max(...times);
  if (t0 === t1) { t0 -= 86_400_000; t1 += 86_400_000; }
  // Con una previsione (4.2) i voti si stringono a sinistra: dopo l'ultimo la linea continua fin dove potrà arrivare la media.
  const { forecast } = spec;
  const pastW = (plotW - 8) * (forecast ? 1 - FORECAST_SHARE : 1);
  const x = (date) => 4 + ((date.getTime() - t0) / (t1 - t0)) * pastW;
  const y = (v) => top + (1 - (Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo)) * plotH;

  let svg = `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${spec.label ?? 'Grafico'}">`;
  // Fascia dell'insufficienza, nel contenitore rosso.
  if (spec.band) svg += `<rect x="0" y="${y(6)}" width="${plotW}" height="${y(lo) - y(6)}" class="chart-band"/>`;
  for (const tick of ticks) {
    svg += `<line x1="0" x2="${plotW}" y1="${y(tick)}" y2="${y(tick)}" class="chart-grid"/>`;
    svg += `<text x="${plotW + 8}" y="${y(tick) + 3.5}" class="chart-label">${tick}</text>`;
  }
  if (spec.monthAxis) {
    for (let m = addMonths(startOfMonth(new Date(t0)), 1); m.getTime() <= t1; m = addMonths(m, 1)) {
      const mx = x(m);
      if (mx < 10 || mx > pastW - (forecast ? 14 : 2)) continue;
      svg += `<text x="${mx}" y="${height - 4}" class="chart-label" text-anchor="middle">${fmt.monthShort(m)}</text>`;
    }
  }
  if (forecast) svg += `<text x="${4 + pastW + (plotW - 4 - pastW) / 2}" y="${height - 4}" class="chart-label" text-anchor="middle">Previsione</text>`;
  // Linea della sufficienza (con la fascia non serve).
  if (!spec.band) svg += `<line x1="0" x2="${plotW}" y1="${y(6)}" y2="${y(6)}" class="chart-rule"/>`;
  if (line.length) {
    const pts = line.map((p) => ({ x: x(p.date), y: y(p.value) }));
    const path = monotonePath(pts);
    if (forecast) svg += forecastFan(spec, pts.at(-1), plotW - 4, y, color);
    if (area) {
      const base = y(lo);
      svg += `<path d="${path} L${pts[pts.length - 1].x.toFixed(1)},${base} L${pts[0].x.toFixed(1)},${base} Z" fill="${color}" fill-opacity=".1"/>`;
    }
    svg += `<path d="${path}" fill="none" stroke="${color}" stroke-width="${spec.lineWidth ?? 2.5}" stroke-linecap="round" stroke-linejoin="round"/>`;
  }
  for (const dot of dots) {
    svg += `<circle cx="${x(dot.date)}" cy="${y(dot.value)}" r="6" fill="${dot.color}" class="chart-dot"><title>${dot.title ?? ''}</title></circle>`;
  }
  // L'ultimo valore: un punto grande con l'anello del colore della card. Con `select` il punto è un
  // segno che si sposta sul punto scelto, con una linea tratteggiata (`chart-marker`).
  if (spec.lastDot && line.length) {
    const p = line[line.length - 1];
    if (spec.select) {
      svg += `<g class="chart-marker" style="transform:translate(${x(p.date).toFixed(1)}px,0)">`
        + `<line class="chart-sel-rule" x1="0" x2="0" y1="${top}" y2="${top + plotH}"/>`
        + `<circle class="chart-dot chart-sel-dot" cx="0" cy="0" r="7" fill="${color}" style="transform:translateY(${y(p.value).toFixed(1)}px)"/></g>`;
    } else {
      svg += `<circle cx="${x(p.date)}" cy="${y(p.value)}" r="7" fill="${color}" class="chart-dot"/>`;
    }
  }
  const points = line.map((p) => ({ x: x(p.date), y: y(p.value), date: p.date, value: p.value }));
  if (forecast) {
    points.push({ x: plotW - 4, y: y(forecast.expected), forecast });
    // L'intervallo scritto sopra al ventaglio, o sotto se in alto non c'è posto: è un dettaglio del grafico.
    const above = y(forecast.high) - 10;
    svg += `<text x="${plotW - 2}" y="${above >= 14 ? above : y(forecast.low) + 20}" class="chart-label chart-range" text-anchor="end">${forecast.label}</text>`;
  }
  return { svg: svg + '</svg>', points };
}

/** La parte del grafico che resta alla previsione. */
const FORECAST_SHARE = 0.24;

/** Il ventaglio della previsione: si apre dalla media di adesso all'intervallo, con la linea tratteggiata verso il valore più probabile. */
function forecastFan({ forecast }, start, end, y, color) {
  const center = y(forecast.expected);
  // Un intervallo stretto si deve comunque vedere.
  const top = Math.min(y(forecast.high), center - 5);
  const bottom = Math.max(y(forecast.low), center + 5);
  const middle = (start.x + end) / 2;
  const to = (value) => `C${middle.toFixed(1)},${start.y.toFixed(1)} ${middle.toFixed(1)},${value.toFixed(1)} ${end.toFixed(1)},${value.toFixed(1)}`;
  const from = `M${start.x.toFixed(1)},${start.y.toFixed(1)}`;
  return `<defs><linearGradient id="chart-fan"><stop offset="0" stop-color="${color}" stop-opacity=".16"/><stop offset="1" stop-color="${color}" stop-opacity=".42"/></linearGradient></defs>
    <path d="${from} ${to(top)} V${bottom.toFixed(1)} C${middle.toFixed(1)},${bottom.toFixed(1)} ${middle.toFixed(1)},${start.y.toFixed(1)} ${start.x.toFixed(1)},${start.y.toFixed(1)}Z" fill="url(#chart-fan)"/>
    <g fill="none" stroke="${color}" stroke-linecap="round"><path d="M${end.toFixed(1)},${top.toFixed(1)}V${bottom.toFixed(1)}" stroke-width="4"/><path d="${from} ${to(center)}" stroke-width="3" stroke-dasharray="3 7"/></g>
    <circle cx="${end.toFixed(1)}" cy="${center.toFixed(1)}" r="5" fill="${color}" class="chart-dot"/>`;
}

/**
 * Toccando, trascinando o passando con il puntatore sul grafico si legge il valore del punto più
 * vicino (come nell'app: la media di quel giorno in grande sopra il grafico, una linea tratteggiata
 * e il punto grande lì); lasciando torna l'ultimo. Cambia solo il segno e l'intestazione, senza
 * ridisegnare il grafico. `spec.select`: `{ value, detail }` (selettori nella card, dal contenitore
 * `.card`), `format(valore)`, `date(data)` (un testo, o più dal più lungo al più corto: si usa il
 * primo che sta su una riga) e `lastLabel`.
 */
function makeSelectable(el) {
  if (el.chartSelectable) return;
  el.chartSelectable = true;
  el.style.touchAction = 'pan-y';
  let index = null;
  const apply = (next) => {
    const spec = specs.get(el.dataset.chart);
    const points = el.chartPoints ?? [];
    if (!spec?.select || !points.length) return;
    if (next != null && next >= points.length) next = null;
    if (next === index) return;
    index = next;
    // Senza scelta il segno sta sull'ultimo voto, non sulla previsione.
    const point = points[index ?? points.findLastIndex((p) => !p.forecast)];
    const marker = el.querySelector('.chart-marker');
    if (marker) {
      marker.style.transform = `translate(${point.x.toFixed(1)}px,0)`;
      marker.classList.toggle('active', index != null && !point.forecast);
      marker.querySelector('.chart-sel-dot')?.style.setProperty('transform', `translateY(${point.y.toFixed(1)}px)`);
    }
    const card = el.closest('.card');
    const value = card?.querySelector(spec.select.value);
    const detail = card?.querySelector(spec.select.detail);
    if (value) value.textContent = point.forecast?.label ?? spec.select.format(point.value);
    if (detail) fitText(detail, point.forecast?.detail ?? (index == null ? spec.select.lastLabel : spec.select.date(point.date)));
    if (index != null) navigator.vibrate?.(5);
  };
  const nearest = (event) => {
    const points = el.chartPoints ?? [];
    if (!points.length) return null;
    const x = event.clientX - el.getBoundingClientRect().left;
    let best = 0;
    for (let i = 1; i < points.length; i++) {
      if (Math.abs(points[i].x - x) <= Math.abs(points[best].x - x)) best = i;
    }
    return best;
  };
  let pressed = false;
  el.addEventListener('pointerdown', (event) => {
    pressed = true;
    apply(nearest(event));
  });
  el.addEventListener('pointermove', (event) => {
    // Con il mouse basta passare sopra; con il dito o la penna solo trascinando.
    if (pressed || event.pointerType === 'mouse') apply(nearest(event));
  });
  const end = (event) => {
    pressed = false;
    if (event.type !== 'pointerup' || event.pointerType !== 'mouse') apply(null);
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  el.addEventListener('pointerleave', end);
  el.chartReset = () => { index = -1; apply(null); };
}

/**
 * Una riga sola che non va mai a capo (4.1.2, come `FittingText` di BCW per Android): il primo dei
 * testi che entra nell'elemento, dal più lungo al più corto; se non ne entra nessuno resta l'ultimo,
 * con i puntini del CSS. Così trascinando il grafico il giorno non scende su una seconda riga.
 */
function fitText(el, candidates) {
  const list = Array.isArray(candidates) ? candidates : [candidates];
  for (const text of list) {
    el.textContent = text;
    if (el.scrollWidth <= el.clientWidth + 0.5) return;
  }
}

/** Disegna (o ridisegna, se cambiati) i grafici presenti nella pagina. */
export function drawCharts(root) {
  for (const el of root.querySelectorAll('[data-chart]')) {
    const spec = specs.get(el.dataset.chart);
    if (!spec) continue;
    const width = Math.floor(el.clientWidth);
    if (!width) continue;
    const signature = `${width}|${spec.signature}`;
    if (el.dataset.signature === signature) continue;
    el.dataset.signature = signature;
    const { svg, points } = render(spec, width);
    el.innerHTML = svg;
    el.chartPoints = points;
    if (spec.select) {
      makeSelectable(el);
      // Altri punti (periodo, materia, misura): la scelta di prima non vale più.
      el.chartReset();
    }
  }
}
