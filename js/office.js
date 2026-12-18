// Anteprima semplificata dei documenti d'ufficio (4.1.2, come `OfficeDocument` di BCW per Android e
// Quick Look su iOS): Word, Excel e PowerPoint (Office Open XML: docx, xlsx, pptx e varianti;
// Office 97-2003: doc, xls, ppt, in `office-legacy.js`), OpenDocument (odt, ods, odp, odg), RTF, CSV
// e l'immagine d'anteprima dei file di Pages, Numbers e Keynote. Si legge solo il contenuto (testo
// con grassetto, corsivo, titoli, elenchi, tabelle, immagini, fogli e diapositive), non
// l'impaginazione: per quella ci sono "Apri in una nuova scheda" e "Scarica". Niente esce dal browser.
//
// I file arrivano da altri (docenti, scuola): limiti a dimensioni, righe e immagini, e niente DTD
// nell'XML.
//
// Il documento letto è uno di questi oggetti:
// - `{ kind: 'text', blocks }` (Word, Writer, RTF)
// - `{ kind: 'slides', slides: [{ number, blocks }] }` (PowerPoint, Impress)
// - `{ kind: 'sheets', sheets: [{ name, rows, columns, truncated }] }` (Excel, Calc, CSV)
// - `{ kind: 'picture', data }` e `{ kind: 'pdf', data }` (l'anteprima salvata nei file di iWork)
// Blocchi: `{ type: 'p', runs, heading, bullet, level, align }` (heading 0 testo, 1 titolo del
// documento o della diapositiva, 2… titoli dal primo livello in giù), `{ type: 'table', rows }` (righe
// di celle, ogni cella un elenco di paragrafi) e `{ type: 'image', data, name }`. Un tratto (`run`) è
// `{ text, bold, italic, underline, strike, link, baseline }` (baseline 1 apice, -1 pedice).

export const MAX_PART = 16 * 1024 * 1024;
export const MAX_ROWS = 1000;
export const MAX_COLUMNS = 52;
export const MAX_IMAGES = 60;

const wordTypes = new Set(['docx', 'docm', 'dotx', 'dotm']);
const excelTypes = new Set(['xlsx', 'xlsm', 'xltx', 'xltm']);
const powerPointTypes = new Set(['pptx', 'pptm', 'ppsx', 'ppsm', 'potx', 'potm']);
const openDocumentTypes = new Set(['odt', 'ott', 'ods', 'ots', 'odp', 'otp', 'odg', 'otg']);
const iWorkTypes = new Set(['pages', 'numbers', 'key']);
const legacyTypes = new Set(['doc', 'dot', 'xls', 'xlt', 'ppt', 'pps', 'pot']);
const legacyMime = new Set(['application/msword', 'application/vnd.ms-excel', 'application/vnd.ms-powerpoint']);

/** Il tipo di documento d'ufficio, dal nome o, se il nome non basta, dal tipo; `null` se non lo è. */
export function officeKind(name, type) {
  const base = String(name ?? '');
  const dot = base.lastIndexOf('.');
  const ext = dot >= 0 ? base.slice(dot + 1).toLowerCase() : '';
  const t = String(type ?? '').toLowerCase();
  if (wordTypes.has(ext) || excelTypes.has(ext) || powerPointTypes.has(ext) || t.startsWith('application/vnd.openxmlformats-officedocument.')
    || t.startsWith('application/vnd.ms-word.document.macroenabled') || t.startsWith('application/vnd.ms-excel.sheet.macroenabled')
    || t.startsWith('application/vnd.ms-powerpoint.presentation.macroenabled')) return 'ooxml';
  if (openDocumentTypes.has(ext) || t.startsWith('application/vnd.oasis.opendocument.')) return 'odf';
  if (iWorkTypes.has(ext) || t.startsWith('application/vnd.apple.') || t.startsWith('application/x-iwork')) return 'iwork';
  if (legacyTypes.has(ext) || legacyMime.has(t)) return 'legacy';
  if (ext === 'rtf' || t === 'application/rtf' || t === 'text/rtf') return 'rtf';
  if (ext === 'csv' || ext === 'tsv' || t === 'text/csv' || t === 'text/tab-separated-values') return 'csv';
  return null;
}

/**
 * Il contenuto del file (`bytes`: `Uint8Array` o `ArrayBuffer`), o `null` se non si riesce a leggere.
 * Il formato vero si riconosce dai primi byte: capita che un ".doc" sia un RTF o un docx rinominato,
 * o un ".xls" un CSV.
 */
export async function readOffice(input, name, type) {
  try {
    const kind = officeKind(name, type);
    if (!kind) return null;
    const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
    const starts = (...sig) => bytes.length >= sig.length && sig.every((b, i) => bytes[i] === b);
    if (starts(0x50, 0x4B, 0x03, 0x04)) {
      const zip = new Zip(bytes);
      if (kind === 'iwork') return await iWorkPreview(zip);
      await zip.preload((n) => /\.(xml|rels)$/i.test(n));
      const doc = new OoxmlReader(zip).read() ?? new OdfReader(zip).read();
      if (doc) {
        await loadImages(zip, doc);
        return doc;
      }
      return await iWorkPreview(zip);
    }
    if (starts(0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1)) {
      const { readLegacyOffice } = await import('./office-legacy.js');
      return readLegacyOffice(bytes);
    }
    if (starts(0x7B, 0x5C, 0x72, 0x74, 0x66) || starts(0xEF, 0xBB, 0xBF, 0x7B, 0x5C, 0x72, 0x74, 0x66)) return parseRtf(decodeText(bytes));
    if (kind === 'csv') return parseCsv(decodeText(bytes), name);
    return null;
  } catch {
    return null;
  }
}

/** UTF-8 se valido, altrimenti Windows-1252 (i CSV di Excel e gli RTF vecchi). */
function decodeText(bytes) {
  const data = bytes.length > MAX_PART ? bytes.subarray(0, MAX_PART) : bytes;
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(data); } catch { text = new TextDecoder('windows-1252').decode(data); }
  return text.replace(/^\uFEFF/, '');
}

async function iWorkPreview(zip) {
  for (const name of ['preview.jpg', 'preview-web.jpg', 'QuickLook/Thumbnail.jpg', 'preview-micro.jpg']) {
    const data = await zip.bytes(name);
    if (data) return { kind: 'picture', data };
  }
  const pdf = await zip.bytes('QuickLook/Preview.pdf');
  return pdf ? { kind: 'pdf', data: pdf } : null;
}

/** Le immagini del documento si estraggono alla fine (lo ZIP si apre in modo asincrono); quelle che non si leggono spariscono. */
async function loadImages(zip, doc) {
  const lists = [];
  const collect = (blocks) => {
    lists.push(blocks);
    for (const b of blocks) if (b.type === 'table') for (const row of b.rows) for (const cell of row) lists.push(cell);
  };
  if (doc.kind === 'text') collect(doc.blocks);
  if (doc.kind === 'slides') for (const s of doc.slides) collect(s.blocks);
  for (const list of lists) {
    for (const block of list) if (block.type === 'image' && !block.data) block.data = await zip.bytes(block.name);
    for (let i = list.length - 1; i >= 0; i--) if (list[i].type === 'image' && !list[i].data) list.splice(i, 1);
  }
}

// MARK: - Testo, paragrafi e aiuti comuni

const plainRun = { text: '', bold: false, italic: false, underline: false, strike: false, link: null, baseline: 0 };

/** Un tratto: `base` con le proprietà cambiate. */
export const run = (base, changes = {}) => ({ ...plainRun, ...base, ...changes });

/** Lo stesso stile (il testo non conta). */
export const sameStyle = (a, b) => a.bold === b.bold && a.italic === b.italic && a.underline === b.underline
  && a.strike === b.strike && (a.link ?? null) === (b.link ?? null) && a.baseline === b.baseline;

export function paragraph(runs, heading = 0, bullet = null, level = 0, align = 'start') {
  return { type: 'p', runs, heading, bullet, level, align };
}

export const paragraphText = (p) => p.runs.map((r) => r.text).join('');
export const isBlank = (text) => !/\S/.test(text);
export const isEmptyParagraph = (b) => b.type === 'p' && b.bullet == null && isBlank(paragraphText(b));

/** Unisce i tratti vicini con lo stesso stile. */
export function merge(runs) {
  const out = [];
  for (const r of runs) {
    if (!r.text) continue;
    const last = out[out.length - 1];
    if (last && sameStyle(last, r)) out[out.length - 1] = { ...last, text: last.text + r.text };
    else out.push(r);
  }
  return out;
}

/** Al più un paragrafo vuoto di seguito (servono solo da spazio), nessuno all'inizio né in fondo. */
export function collapse(blocks) {
  const out = [];
  for (const b of blocks) {
    const empty = isEmptyParagraph(b);
    if (empty && (!out.length || isEmptyParagraph(out[out.length - 1]))) continue;
    out.push(b);
  }
  while (out.length && isEmptyParagraph(out[out.length - 1])) out.pop();
  return out;
}

/** Toglie righe e colonne vuote in fondo a una tabella. */
function trimTable(rows) {
  let lastRow = -1;
  rows.forEach((r, i) => { if (r.some((c) => c.length)) lastRow = i; });
  const kept = rows.slice(0, lastRow + 1);
  const columns = Math.max(0, ...kept.map((r) => lastIndex(r, (c) => c.length > 0) + 1));
  return kept.map((r) => r.slice(0, columns));
}

const lastIndex = (list, test) => {
  for (let i = list.length - 1; i >= 0; i--) if (test(list[i])) return i;
  return -1;
};

export const tableColumns = (table) => Math.max(0, ...table.rows.map((r) => r.length));

const bullets = ['•', '◦', '▪'];
export const bulletFor = (level) => bullets[level % 3];

/** Il numero di un elenco nel formato di Word (decimal, lowerLetter, upperRoman…). */
export function listNumber(n, format) {
  switch (format) {
    case 'lowerLetter': return letters(n).toLowerCase();
    case 'upperLetter': return letters(n);
    case 'lowerRoman': return roman(n).toLowerCase();
    case 'upperRoman': return roman(n);
    case 'decimalZero': return String(n).padStart(2, '0');
    default: return String(n);
  }
}

function letters(n) {
  let v = n;
  let out = '';
  while (v > 0) {
    v -= 1;
    out = String.fromCharCode(65 + (v % 26)) + out;
    v = Math.floor(v / 26);
  }
  return out;
}

function roman(n) {
  if (n <= 0 || n >= 4000) return String(n);
  const values = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
  let v = n;
  let out = '';
  for (const [value, symbol] of values) while (v >= value) { out += symbol; v -= value; }
  return out;
}

/** "B12" → 1 (colonna da 0). */
function columnIndex(ref) {
  let col = 0;
  let seen = false;
  for (const ch of ref) {
    if (!/[A-Za-z]/.test(ch)) break;
    col = col * 26 + (ch.toUpperCase().charCodeAt(0) - 64);
    seen = true;
  }
  return seen ? col - 1 : null;
}

/** "A", "B", … "AA": il nome di una colonna di un foglio. */
export const columnName = (index) => letters(index + 1);

/** Il tipo di un formato numerico di Excel (anche dei file .xls): i formati predefiniti per numero, gli altri dal codice. */
export function cellFormat(id, code) {
  if (id >= 14 && id <= 17) return 'date';
  if ((id >= 18 && id <= 21) || (id >= 45 && id <= 47)) return 'time';
  if (id === 22) return 'dateTime';
  if (id === 9 || id === 10) return 'percent';
  if (code != null) return formatOf(code);
  return 'general';
}

function formatOf(code) {
  // Senza le parti tra virgolette, i colori e i caratteri con la barra davanti.
  const clean = code.replace(/"[^"]*"/g, '').replace(/\[[^\]]*]/g, '').replace(/\\./g, '').toLowerCase();
  const date = clean.includes('y') || clean.includes('d') || (clean.includes('m') && !clean.includes('h') && !clean.includes('s'));
  const time = clean.includes('h') || clean.includes('s');
  if (clean.includes('%')) return 'percent';
  if (date && time) return 'dateTime';
  if (date) return 'date';
  if (time) return 'time';
  return 'general';
}

const pad2 = (n) => String(n).padStart(2, '0');

/** Un numero di Excel come lo mostrerebbe un foglio in italiano (date dal numero seriale). */
export function excelNumber(value, kind, date1904) {
  const epoch = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
  const date = () => {
    const d = new Date(epoch + Math.floor(value) * 86_400_000);
    return `${pad2(d.getUTCDate())}/${pad2(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
  };
  const time = () => {
    const seconds = Math.round((value - Math.floor(value)) * 86400);
    return `${pad2(Math.floor(seconds / 3600) % 24)}:${pad2(Math.floor(seconds / 60) % 60)}`;
  };
  switch (kind) {
    case 'date': return date();
    case 'time': return time();
    case 'dateTime': return `${date()} ${time()}`;
    case 'percent': return `${plainNumber(value * 100)}%`;
    default: return plainNumber(value);
  }
}

const plainFormat = new Intl.NumberFormat('en-US', { useGrouping: false, maximumFractionDigits: 20 });

/** Il numero con 12 cifre significative, senza zeri in fondo né esponenti, con la virgola. */
function plainNumber(value) {
  if (!Number.isFinite(value)) return String(value);
  let rounded = Number(value.toPrecision(12));
  if (Object.is(rounded, -0)) rounded = 0;
  return plainFormat.format(rounded).replace('.', ',');
}

// MARK: - ZIP

/**
 * Un file ZIP (Office Open XML, OpenDocument, iWork) letto dalla directory centrale, con le parti
 * salvate così come sono o compresse con DEFLATE (`DecompressionStream`) e un limite per ognuna.
 * Le parti XML si estraggono prima (`preload`), così la lettura del documento non aspetta.
 */
class Zip {
  constructor(bytes) {
    this.data = bytes;
    this.entries = new Map();
    this.cache = new Map();
    const u16 = (o) => bytes[o] | (bytes[o + 1] << 8);
    const u32 = (o) => (u16(o) | (u16(o + 2) << 16)) >>> 0;
    if (bytes.length < 22) throw new Error('ZIP non valido');
    let end = -1;
    for (let offset = bytes.length - 22; offset >= Math.max(0, bytes.length - 22 - 65_535); offset--) {
      if (u32(offset) === 0x06054B50) { end = offset; break; }
    }
    if (end < 0) throw new Error('ZIP non valido');
    let position = u32(end + 16);
    const total = u16(end + 10);
    const decoder = new TextDecoder('utf-8');
    for (let i = 0; i < total; i++) {
      if (position + 46 > bytes.length || u32(position) !== 0x02014B50) break;
      const nameLength = u16(position + 28);
      const extraLength = u16(position + 30);
      const commentLength = u16(position + 32);
      let compressed = u32(position + 20);
      let size = u32(position + 24);
      let local = u32(position + 42);
      const name = decoder.decode(bytes.subarray(position + 46, position + 46 + nameLength));
      // ZIP64: le misure che non stanno in 32 bit sono nel campo in più 0x0001.
      if (compressed === 0xFFFFFFFF || size === 0xFFFFFFFF || local === 0xFFFFFFFF) {
        let at = position + 46 + nameLength;
        const stop = at + extraLength;
        while (at + 4 <= stop) {
          const id = u16(at);
          const length = u16(at + 2);
          if (id === 1) {
            let p = at + 4;
            const u64 = () => { const v = u32(p) + u32(p + 4) * 2 ** 32; p += 8; return v; };
            if (size === 0xFFFFFFFF) size = u64();
            if (compressed === 0xFFFFFFFF) compressed = u64();
            if (local === 0xFFFFFFFF) local = u64();
            break;
          }
          at += 4 + length;
        }
      }
      this.entries.set(name.toLowerCase(), {
        name, flags: u16(position + 8), method: u16(position + 10), compressed, size, local,
      });
      position += 46 + nameLength + extraLength + commentLength;
    }
  }

  entry(name) { return this.entries.get(String(name).replace(/^\/+/, '').toLowerCase()) ?? null; }

  has(name) { return this.entry(name) != null; }

  /** I byte di una parte, o `null` se manca, è una cartella, è cifrata o troppo grande. */
  async bytes(name) {
    const e = this.entry(name);
    if (!e || e.name.endsWith('/') || (e.flags & 1) !== 0 || e.size > MAX_PART) return null;
    if (this.cache.has(e.name)) return this.cache.get(e.name);
    const d = this.data;
    const u16 = (o) => d[o] | (d[o + 1] << 8);
    let result = null;
    if (e.local + 30 <= d.length && (u16(e.local) | (u16(e.local + 2) << 16)) >>> 0 === 0x04034B50) {
      const start = e.local + 30 + u16(e.local + 26) + u16(e.local + 28);
      if (start + e.compressed <= d.length) {
        const raw = d.subarray(start, start + e.compressed);
        if (e.method === 0) result = raw.length === e.size ? raw.slice() : null;
        else if (e.method === 8) result = await inflate(raw, e.size);
      }
    }
    this.cache.set(e.name, result);
    return result;
  }

  /** Estrae subito le parti che servono alla lettura (quelle che `test` accetta). */
  async preload(test) {
    for (const e of this.entries.values()) if (test(e.name)) await this.bytes(e.name);
  }

  /** Una parte già estratta (`preload`), come XML. */
  xml(name) {
    const bytes = this.loaded(name);
    return bytes ? parseXML(bytes) : null;
  }

  /** Una parte già estratta (`preload`), come testo. */
  text(name) {
    const bytes = this.loaded(name);
    return bytes ? xmlText(bytes) : null;
  }

  loaded(name) {
    const e = this.entry(name);
    return e ? this.cache.get(e.name) ?? null : null;
  }
}

async function inflate(raw, size) {
  if (size === 0) return new Uint8Array(0);
  if (!(size > 0) || size > MAX_PART || !raw.length || typeof DecompressionStream === 'undefined') return null;
  try {
    const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    const output = new Uint8Array(await new Response(stream).arrayBuffer());
    return output.length === size ? output : null;
  } catch {
    return null;
  }
}

// MARK: - XML

/** L'elemento radice, o `null`. Niente DTD (file di altri): un documento d'ufficio non ne ha. */
function parseXML(bytes) {
  return parseXMLText(xmlText(bytes));
}

function xmlText(bytes) {
  const utf16 = bytes[0] === 0xFF && bytes[1] === 0xFE;
  return new TextDecoder(utf16 ? 'utf-16le' : 'utf-8').decode(bytes);
}

function parseXMLText(text) {
  if (/<!DOCTYPE/i.test(text.slice(0, 4096))) return null;
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) return null;
  return doc.documentElement;
}

const local = (n) => n.localName ?? String(n.nodeName).split(':').pop();

function children(e) {
  const out = [];
  for (let n = e?.firstElementChild; n; n = n.nextElementSibling) out.push(n);
  return out;
}

function child(e, name) {
  for (let n = e?.firstElementChild; n; n = n.nextElementSibling) if (local(n) === name) return n;
  return null;
}

const path = (e, ...names) => names.reduce((el, name) => (el ? child(el, name) : null), e);

/** Il primo discendente con questo nome (in profondità, in ordine). */
function descendant(e, name) {
  for (const c of children(e)) {
    if (local(c) === name) return c;
    const found = descendant(c, name);
    if (found) return found;
  }
  return null;
}

/** Un attributo dal nome locale (senza prefisso); con `ns` solo di quel namespace (che finisce così). */
function attr(e, name, ns = null) {
  if (!e) return null;
  // Senza prefisso (come quelli di Excel e PowerPoint) basta chiederlo per nome: è la via veloce.
  if (ns == null) {
    const plain = e.getAttribute(name);
    if (plain != null) return plain;
  }
  for (const a of e.attributes) {
    if (local(a) !== name) continue;
    if (ns != null && !a.namespaceURI?.endsWith(ns)) continue;
    if (ns == null && a.namespaceURI?.endsWith('relationships') && a.name.includes(':')) continue;
    return a.value;
  }
  return null;
}

/** Attributo di relazione di Office (`r:id`, `r:embed`), anche nel formato Strict. */
const rel = (e, name) => attr(e, name, 'relationships');

const toInt = (value) => {
  if (value == null || !/^[+-]?\d+$/.test(String(value).trim())) return null;
  return Number.parseInt(value, 10);
};
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const firstChoice = (e) => child(e, 'Choice') ?? child(e, 'Fallback');

// MARK: - Office Open XML

/** Word, Excel e PowerPoint dal 2007 (docx, xlsx, pptx e varianti con macro o modelli). */
class OoxmlReader {
  constructor(zip) {
    this.zip = zip;
    this.images = 0;
  }

  read() {
    const main = [...this.relationships('').values()].find((r) => r.type.endsWith('/officeDocument'))?.target
      ?? ['word/document.xml', 'xl/workbook.xml', 'ppt/presentation.xml'].find((n) => this.zip.has(n));
    if (!main) return null;
    const root = this.zip.xml(main);
    if (!root) return null;
    switch (local(root)) {
      case 'document': return this.word(main, root);
      case 'workbook': return this.excel(main, root);
      case 'presentation': return this.powerPoint(main, root);
      default: return null;
    }
  }

  /** Le relazioni di una parte, con i percorsi risolti dalla radice del file. */
  relationships(part) {
    const cut = part.lastIndexOf('/');
    const dir = cut >= 0 ? part.slice(0, cut) : '';
    const relsName = part === '' ? '_rels/.rels' : `${dir}/_rels/${part.slice(cut + 1)}.rels`.replace(/^\/+/, '');
    const root = this.zip.xml(relsName);
    const out = new Map();
    if (!root) return out;
    for (const r of children(root)) {
      if (local(r) !== 'Relationship') continue;
      const id = attr(r, 'Id');
      const target = attr(r, 'Target');
      if (id == null || target == null) continue;
      const type = attr(r, 'Type') ?? '';
      out.set(id, { target: attr(r, 'TargetMode') === 'External' ? target : resolvePath(dir, target), type });
    }
    return out;
  }

  /** Un'immagine da estrarre alla fine (`loadImages`). */
  image(rels, id) {
    if (id == null || this.images >= MAX_IMAGES) return null;
    const r = rels.get(id);
    if (!r || !this.zip.has(r.target)) return null;
    this.images += 1;
    return { type: 'image', data: null, name: r.target };
  }

  // MARK: Word

  word(part, root) {
    const rels = this.relationships(part);
    const values = [...rels.values()];
    const stylesPart = values.find((r) => r.type.endsWith('/styles'));
    const numberingPart = values.find((r) => r.type.endsWith('/numbering'));
    const stylesXML = stylesPart ? this.zip.xml(stylesPart.target) : null;
    const numberingXML = numberingPart ? this.zip.xml(numberingPart.target) : null;
    const styles = stylesXML ? wordStyles(stylesXML) : { headings: new Map(), lists: new Map() };
    const numbering = new Numbering(numberingXML ? wordNumbering(numberingXML) : new Map());
    const body = child(root, 'body');
    if (!body) return { kind: 'text', blocks: [] };
    return { kind: 'text', blocks: collapse(this.wordBody(body, rels, styles, numbering)) };
  }

  wordBody(body, rels, styles, numbering) {
    const blocks = [];
    for (const c of children(body)) {
      switch (local(c)) {
        case 'p': this.wordParagraph(c, rels, styles, numbering, blocks); break;
        case 'tbl': blocks.push(this.wordTable(c, rels, styles, numbering)); break;
        case 'sdt': { const content = child(c, 'sdtContent'); if (content) blocks.push(...this.wordBody(content, rels, styles, numbering)); break; }
        case 'customXml': case 'ins': case 'smartTag': blocks.push(...this.wordBody(c, rels, styles, numbering)); break;
        case 'AlternateContent': { const choice = firstChoice(c); if (choice) blocks.push(...this.wordBody(choice, rels, styles, numbering)); break; }
        default: break;
      }
    }
    return blocks;
  }

  wordParagraph(p, rels, styles, numbering, out) {
    const pPr = child(p, 'pPr');
    const styleId = attr(child(pPr, 'pStyle'), 'val');
    const outline = toInt(attr(child(pPr, 'outlineLvl'), 'val'));
    const heading = (styleId != null ? styles.headings.get(styleId) : null) ?? (outline != null && outline >= 0 && outline <= 5 ? outline + 2 : 0);
    const numPr = child(pPr, 'numPr');
    const styleList = styleId != null ? styles.lists.get(styleId) : null;
    let bullet = null;
    let level = 0;
    const numId = attr(child(numPr, 'numId'), 'val') ?? styleList?.[0];
    if (numId != null) {
      level = clamp(toInt(attr(child(numPr, 'ilvl'), 'val')) ?? styleList?.[1] ?? 0, 0, 8);
      // `numId` 0 toglie l'elenco dello stile.
      if (numId !== '0') bullet = numbering.label(numId, level);
    }
    const align = { center: 'center', right: 'end', end: 'end', both: 'justify', distribute: 'justify' }[attr(child(pPr, 'jc'), 'val')] ?? 'start';
    const runs = [];
    const pictures = [];
    this.wordRuns(p, rels, run({}), runs, pictures);
    const para = paragraph(merge(runs), heading, bullet, bullet != null ? level : 0, align);
    // Un paragrafo che contiene solo un'immagine: solo l'immagine.
    if (!pictures.length || !isEmptyParagraph(para)) out.push(para);
    out.push(...pictures);
  }

  wordRuns(parent, rels, style, runs, pictures) {
    for (const c of children(parent)) {
      switch (local(c)) {
        case 'r': this.wordRun(c, rels, style, runs, pictures); break;
        case 'hyperlink': {
          const id = rel(c, 'id');
          const link = (id != null ? rels.get(id)?.target : null) ?? style.link;
          this.wordRuns(c, rels, run(style, { link, underline: true }), runs, pictures);
          break;
        }
        case 'ins': case 'smartTag': case 'customXml': case 'fldSimple': case 'sdt': case 'sdtContent': case 'bdo': case 'dir': case 'moveTo':
          this.wordRuns(c, rels, style, runs, pictures);
          break;
        case 'AlternateContent': { const choice = firstChoice(c); if (choice) this.wordRuns(choice, rels, style, runs, pictures); break; }
        default: break;
      }
    }
  }

  wordRun(r, rels, base, runs, pictures) {
    const rPr = child(r, 'rPr');
    const on = (e) => e != null && !['0', 'false', 'off', 'none'].includes(attr(e, 'val')?.toLowerCase());
    const vert = attr(child(rPr, 'vertAlign'), 'val');
    const style = !rPr ? base : run(base, {
      bold: base.bold || on(child(rPr, 'b')),
      italic: base.italic || on(child(rPr, 'i')),
      underline: base.underline || on(child(rPr, 'u')),
      strike: base.strike || on(child(rPr, 'strike')) || on(child(rPr, 'dstrike')),
      baseline: vert === 'superscript' ? 1 : vert === 'subscript' ? -1 : base.baseline,
    });
    const picture = (e) => {
      const id = rel(descendant(e, 'blip'), 'embed') ?? rel(descendant(e, 'imagedata'), 'id');
      const image = this.image(rels, id);
      if (image) pictures.push(image);
    };
    for (const c of children(r)) {
      switch (local(c)) {
        case 't': runs.push(run(style, { text: c.textContent ?? '' })); break;
        case 'tab': case 'ptab': runs.push(run(style, { text: '\t' })); break;
        case 'br': case 'cr': if (attr(c, 'type') !== 'page') runs.push(run(style, { text: '\n' })); break;
        case 'noBreakHyphen': runs.push(run(style, { text: '-' })); break;
        case 'drawing': case 'pict': case 'object': picture(c); break;
        case 'AlternateContent': { const choice = firstChoice(c); if (choice) picture(choice); break; }
        default: break;
      }
    }
  }

  wordTable(t, rels, styles, numbering) {
    const rows = children(t).filter((e) => local(e) === 'tr').slice(0, MAX_ROWS).map((tr) => {
      const cells = [];
      for (const tc of children(tr).filter((e) => local(e) === 'tc' || local(e) === 'sdt')) {
        const cell = local(tc) === 'sdt' ? path(tc, 'sdtContent', 'tc') : tc;
        if (!cell) continue;
        const content = this.wordBody(cell, rels, styles, numbering).flatMap((b) => {
          if (b.type === 'p') return [b];
          // Una tabella dentro una cella: una riga di testo per ogni riga.
          if (b.type === 'table') return b.rows.map((row) => paragraph([run({}, { text: row.map((c) => c.map(paragraphText).join(' ')).join(' · ') })]));
          return [];
        }).filter((p) => !isEmptyParagraph(p));
        cells.push(content);
        const span = toInt(attr(path(cell, 'tcPr', 'gridSpan'), 'val')) ?? 1;
        for (let i = 0; i < clamp(span - 1, 0, MAX_COLUMNS); i++) cells.push([]);
      }
      return cells;
    });
    return { type: 'table', rows };
  }

  // MARK: Excel

  excel(part, root) {
    const rels = this.relationships(part);
    const values = [...rels.values()];
    const sharedPart = values.find((r) => r.type.endsWith('/sharedStrings'));
    const sharedXML = sharedPart ? this.zip.xml(sharedPart.target) : null;
    const shared = sharedXML ? children(sharedXML).filter((e) => local(e) === 'si').map(sharedString) : [];
    const stylesPart = values.find((r) => r.type.endsWith('/styles'));
    const stylesXML = stylesPart ? this.zip.xml(stylesPart.target) : null;
    const formats = stylesXML ? cellFormats(stylesXML) : [];
    const date1904 = ['1', 'true'].includes(attr(child(root, 'workbookPr'), 'date1904'));
    const sheets = children(child(root, 'sheets')).filter((s) => local(s) === 'sheet' && attr(s, 'state') !== 'hidden' && attr(s, 'state') !== 'veryHidden');
    const out = [];
    for (const s of sheets) {
      const target = rels.get(rel(s, 'id'))?.target;
      if (!target) continue;
      const { xml, cut } = worksheet(this.zip, target);
      if (!xml || local(xml) !== 'worksheet') continue;
      const sheet = excelSheet(attr(s, 'name') ?? 'Foglio', xml, shared, formats, date1904);
      out.push(cut ? { ...sheet, truncated: true } : sheet);
    }
    return { kind: 'sheets', sheets: out };
  }

  // MARK: PowerPoint

  powerPoint(part, root) {
    const rels = this.relationships(part);
    const ids = children(child(root, 'sldIdLst')).map((e) => rel(e, 'id')).filter((id) => id != null);
    const slides = [];
    ids.map((id) => rels.get(id)?.target).filter(Boolean).forEach((target, index) => {
      const xml = this.zip.xml(target);
      if (!xml) return;
      slides.push({ number: index + 1, blocks: this.slide(xml, this.relationships(target)) });
    });
    return { kind: 'slides', slides };
  }

  slide(xml, rels) {
    const tree = path(xml, 'cSld', 'spTree');
    if (!tree) return [];
    // In ordine di lettura: dall'alto in basso, poi da sinistra; i titoli prima di tutto.
    return sortPlaced(this.shapes(tree, rels)).flatMap((p) => p.blocks);
  }

  shapes(tree, rels) {
    const out = [];
    for (const c of children(tree)) {
      const off = descendant(c, 'off');
      const y = Number(attr(off, 'y')) || 0;
      const x = Number(attr(off, 'x')) || 0;
      switch (local(c)) {
        case 'sp': {
          const ph = path(c, 'nvSpPr', 'nvPr', 'ph');
          const type = attr(ph, 'type');
          if (['dt', 'ftr', 'sldNum', 'hdr'].includes(type)) break;
          const title = type === 'title' || type === 'ctrTitle';
          const body = ph != null && (type == null || type === 'body' || type === 'obj');
          const txBody = child(c, 'txBody');
          const blocks = txBody ? this.drawingText(txBody, rels, title ? 1 : 0, body) : [];
          if (blocks.length) out.push({ y: title ? -Infinity : y, x, blocks });
          break;
        }
        case 'pic': {
          const image = this.image(rels, rel(descendant(c, 'blip'), 'embed'));
          if (image) out.push({ y, x, blocks: [image] });
          break;
        }
        case 'graphicFrame': {
          const tbl = descendant(c, 'tbl');
          if (!tbl) break;
          const rows = children(tbl).filter((e) => local(e) === 'tr').map((tr) => children(tr).filter((e) => local(e) === 'tc').map((tc) => {
            const tx = child(tc, 'txBody');
            return tx ? this.drawingText(tx, rels, 0, false).filter((b) => b.type === 'p' && !isEmptyParagraph(b)) : [];
          }));
          out.push({ y, x, blocks: [{ type: 'table', rows }] });
          break;
        }
        case 'grpSp': {
          const inner = this.shapes(c, rels);
          if (inner.length) out.push({ y, x, blocks: sortPlaced(inner).flatMap((p) => p.blocks) });
          break;
        }
        case 'AlternateContent': { const choice = firstChoice(c); if (choice) out.push(...this.shapes(choice, rels)); break; }
        default: break;
      }
    }
    return out;
  }

  /** Il testo di una forma (`a:p` con `a:r`): nei segnaposto del corpo i paragrafi sono elenchi puntati. */
  drawingText(body, rels, heading, bulleted) {
    const out = [];
    const counters = new Array(9).fill(0);
    for (const p of children(body).filter((e) => local(e) === 'p')) {
      const pPr = child(p, 'pPr');
      const level = clamp(toInt(attr(pPr, 'lvl')) ?? 0, 0, 8);
      const runs = [];
      for (const c of children(p)) {
        const name = local(c);
        if (name === 'r' || name === 'fld') {
          const rPr = child(c, 'rPr');
          const linkId = rel(child(rPr, 'hlinkClick'), 'id');
          const link = linkId != null ? rels.get(linkId)?.target ?? null : null;
          const b = attr(rPr, 'b');
          const i = attr(rPr, 'i');
          const u = attr(rPr, 'u');
          const strike = attr(rPr, 'strike');
          const shift = toInt(attr(rPr, 'baseline'));
          runs.push(run({}, {
            text: child(c, 't')?.textContent ?? '',
            bold: b === '1' || b === 'true', italic: i === '1' || i === 'true',
            underline: (u != null && u !== 'none') || link != null, strike: strike != null && strike !== 'noStrike',
            link, baseline: shift > 0 ? 1 : shift < 0 ? -1 : 0,
          }));
        } else if (name === 'br') runs.push(run({}, { text: '\n' }));
      }
      const text = runs.map((r) => r.text).join('');
      let bullet = null;
      if (isBlank(text) || child(pPr, 'buNone')) bullet = null;
      else if (child(pPr, 'buAutoNum')) {
        counters[level] += 1;
        for (let k = level + 1; k <= 8; k++) counters[k] = 0;
        bullet = `${listNumber(counters[level], numberFormat(attr(child(pPr, 'buAutoNum'), 'type') ?? ''))}.`;
      } else if (child(pPr, 'buChar') || bulleted) bullet = bulletFor(level);
      const align = { ctr: 'center', r: 'end', just: 'justify' }[attr(pPr, 'algn')] ?? 'start';
      out.push(paragraph(merge(runs), heading, bullet, bullet != null ? level : 0, align));
    }
    const blocks = collapse(out);
    while (blocks.length && isEmptyParagraph(blocks[0])) blocks.shift();
    return blocks;
  }
}

/** In ordine di lettura: dall'alto in basso, poi da sinistra. */
const sortPlaced = (list) => [...list].sort((a, b) => (a.y - b.y) || (a.x - b.x) || 0);

function resolvePath(dir, target) {
  if (target.startsWith('/')) return target.replace(/^\/+/, '');
  const parts = dir ? dir.split('/') : [];
  for (const p of target.split('/')) {
    if (p === '' || p === '.') continue;
    if (p === '..') parts.pop();
    else parts.push(p);
  }
  return parts.join('/');
}

function numberFormat(autoNum) {
  if (autoNum.startsWith('alphaLc')) return 'lowerLetter';
  if (autoNum.startsWith('alphaUc')) return 'upperLetter';
  if (autoNum.startsWith('romanLc')) return 'lowerRoman';
  if (autoNum.startsWith('romanUc')) return 'upperRoman';
  return 'decimal';
}

/** Gli elenchi numerati di Word: il segno di ogni voce, con i contatori di ogni elenco. */
class Numbering {
  constructor(formats) {
    this.formats = formats;
    this.counters = new Map();
  }

  /** Il segno dell'elenco per `numId` e livello: un punto o il numero (con i livelli sopra). */
  label(numId, level) {
    const levels = this.formats.get(numId);
    if (!levels) return '•';
    const [format, text] = levels.get(level) ?? ['bullet', ''];
    if (format === 'none') return null;
    if (format === 'bullet') return bulletFor(level);
    if (!this.counters.has(numId)) this.counters.set(numId, new Array(9).fill(0));
    const c = this.counters.get(numId);
    if (level >= 0 && level <= 8) {
      c[level] += 1;
      for (let i = level + 1; i <= 8; i++) c[i] = 0;
    }
    let label = text || `%${level + 1}.`;
    for (let i = 0; i <= 8; i++) {
      if (!label.includes(`%${i + 1}`)) continue;
      const f = levels.get(i)?.[0] ?? 'decimal';
      label = label.split(`%${i + 1}`).join(listNumber(Math.max(c[i], 1), f));
    }
    return label;
  }
}

/**
 * Gli stili dei paragrafi: livello del titolo (1 titolo del documento, 2… "Titolo 1"…) ed elenco
 * (`numId` e livello), perché in "Elenco puntato" e simili l'elenco sta nello stile, non nel paragrafo.
 */
function wordStyles(root) {
  const raw = new Map();
  for (const s of children(root)) {
    if (local(s) !== 'style' || attr(s, 'type') !== 'paragraph') continue;
    const id = attr(s, 'styleId');
    if (id == null) continue;
    const name = (attr(child(s, 'name'), 'val') ?? '').toLowerCase();
    const outline = toInt(attr(path(s, 'pPr', 'outlineLvl'), 'val'));
    let level = null;
    if (name === 'title' || name === 'titolo') level = 1;
    else if (name.startsWith('heading ')) { const n = toInt(name.slice(8).trim()); level = n != null ? n + 1 : null; }
    else if (outline != null && outline >= 0 && outline <= 5) level = outline + 2;
    const numPr = path(s, 'pPr', 'numPr');
    raw.set(id, { level, numId: attr(child(numPr, 'numId'), 'val'), ilvl: toInt(attr(child(numPr, 'ilvl'), 'val')), parent: attr(child(s, 'basedOn'), 'val') });
  }
  const resolve = (id, pick, depth = 0) => {
    const r = raw.get(id);
    if (!r) return null;
    return pick(r) ?? (r.parent != null && depth < 8 ? resolve(r.parent, pick, depth + 1) : null);
  };
  const headings = new Map();
  const lists = new Map();
  for (const id of raw.keys()) {
    const level = resolve(id, (r) => r.level);
    if (level != null) headings.set(id, level);
    const numId = resolve(id, (r) => r.numId);
    if (numId != null) lists.set(id, [numId, resolve(id, (r) => r.ilvl) ?? 0]);
  }
  return { headings, lists };
}

function wordNumbering(root) {
  const abstract = new Map();
  for (const a of children(root)) {
    if (local(a) !== 'abstractNum') continue;
    const id = attr(a, 'abstractNumId');
    if (id == null) continue;
    const levels = new Map();
    for (const l of children(a)) {
      if (local(l) !== 'lvl') continue;
      const level = toInt(attr(l, 'ilvl'));
      if (level == null) continue;
      levels.set(level, [attr(child(l, 'numFmt'), 'val') ?? 'decimal', attr(child(l, 'lvlText'), 'val') ?? '']);
    }
    abstract.set(id, levels);
  }
  const formats = new Map();
  for (const n of children(root)) {
    if (local(n) !== 'num') continue;
    const id = attr(n, 'numId');
    const levels = abstract.get(attr(child(n, 'abstractNumId'), 'val'));
    if (id != null && levels) formats.set(id, levels);
  }
  return formats;
}

function sharedString(si) {
  const t = child(si, 't');
  if (t) return t.textContent ?? '';
  return children(si).filter((e) => local(e) === 'r').map((r) => child(r, 't')?.textContent ?? '').join('');
}

function cellFormats(styles) {
  const custom = new Map(children(child(styles, 'numFmts')).map((e) => [attr(e, 'numFmtId') ?? '', attr(e, 'formatCode') ?? '']));
  return children(child(styles, 'cellXfs')).filter((e) => local(e) === 'xf').map((xf) => {
    const id = toInt(attr(xf, 'numFmtId')) ?? 0;
    return cellFormat(id, custom.get(String(id)) ?? null);
  });
}

/**
 * Un foglio di lavoro, senza le righe dopo le prime `MAX_ROWS` (`cut`): il testo si taglia prima della
 * riga in più e si chiude a mano, così un foglio enorme non passa tutto dal lettore XML del browser
 * (il più lento: circa un quarto di secondo per mille righe da 40 celle). Le righe sono in ordine e
 * ognuna ha un numero almeno pari alla sua posizione, quindi quelle tagliate non si sarebbero viste.
 */
function worksheet(zip, name) {
  const text = zip.text(name);
  if (text == null) return { xml: null, cut: false };
  const rows = /<([\w.-]+:)?row[\s>/]/g;
  let found = 0;
  let match;
  while ((match = rows.exec(text)) && ++found <= MAX_ROWS);
  const data = match ? /<([\w.-]+:)?sheetData[\s>]/.exec(text) : null;
  const root = match ? /<([\w.-]+:)?worksheet[\s>]/.exec(text) : null;
  if (!match || !data || !root || data.index > match.index) return { xml: parseXMLText(text), cut: false };
  const closed = `${text.slice(0, match.index)}</${data[1] ?? ''}sheetData></${root[1] ?? ''}worksheet>`;
  return { xml: parseXMLText(closed), cut: true };
}

function excelSheet(name, sheet, shared, formats, date1904) {
  const data = child(sheet, 'sheetData');
  const grid = new Map();
  let truncated = false;
  let nextRow = 0;
  let maxRow = -1;
  let maxCol = -1;
  for (const row of children(data).filter((e) => local(e) === 'row')) {
    const given = toInt(attr(row, 'r'));
    const r = given != null ? given - 1 : nextRow;
    nextRow = r + 1;
    if (r >= MAX_ROWS) {
      truncated = true;
      break;
    }
    let nextCol = 0;
    for (const c of children(row).filter((e) => local(e) === 'c')) {
      const ref = attr(c, 'r');
      const col = (ref != null ? columnIndex(ref) : null) ?? nextCol;
      nextCol = col + 1;
      if (col >= MAX_COLUMNS) {
        truncated = true;
        continue;
      }
      const text = excelValue(c, shared, formats, date1904);
      if (!text) continue;
      if (!grid.has(r)) grid.set(r, new Map());
      grid.get(r).set(col, text);
      maxRow = Math.max(maxRow, r);
      maxCol = Math.max(maxCol, col);
    }
  }
  const rows = [];
  for (let r = 0; r <= maxRow; r++) {
    const line = [];
    for (let c = 0; c <= maxCol; c++) line.push(grid.get(r)?.get(c) ?? '');
    rows.push(line);
  }
  return { name, rows, columns: maxCol + 1, truncated };
}

function excelValue(c, shared, formats, date1904) {
  const raw = child(c, 'v')?.textContent;
  const v = raw ? raw : null;
  const t = attr(c, 't');
  // Una formula mai calcolata (file scritti da programmi, non da Excel): la formula stessa.
  if (v == null && t !== 'inlineStr') {
    const f = child(c, 'f')?.textContent;
    return f && !isBlank(f) ? `=${f}` : '';
  }
  switch (t) {
    case 's': { const i = toInt(v); return i != null ? shared[i] ?? '' : ''; }
    case 'inlineStr': { const is = child(c, 'is'); return is ? sharedString(is) : ''; }
    case 'str': case 'e': return v ?? '';
    case 'b': return v === '1' ? 'VERO' : 'FALSO';
    case 'd': {
      const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v ?? '');
      return m ? `${m[3]}/${m[2]}/${m[1]}` : v ?? '';
    }
    default: {
      const number = v != null && v.trim() !== '' ? Number(v) : NaN;
      if (Number.isNaN(number)) return v ?? '';
      const index = toInt(attr(c, 's'));
      const format = (index != null ? formats[index] : null) ?? 'general';
      return excelNumber(number, format, date1904);
    }
  }
}

// MARK: - OpenDocument

const TITLE_NAMES = new Set(['title', 'titolo']);

/** LibreOffice e OpenOffice: testo, foglio di calcolo, presentazione e disegno (con i modelli). */
class OdfReader {
  constructor(zip) {
    this.zip = zip;
    this.images = 0;
    this.styles = new Map();
    /** Stile di elenco → per ogni livello (da 0) se è numerato e con che formato. */
    this.listStyles = new Map();
  }

  read() {
    const content = this.zip.xml('content.xml');
    if (!content) return null;
    const styles = this.zip.xml('styles.xml');
    if (styles) {
      const s = child(styles, 'styles');
      if (s) this.collectStyles(s);
      const a = child(styles, 'automatic-styles');
      if (a) this.collectStyles(a);
    }
    const automatic = child(content, 'automatic-styles');
    if (automatic) this.collectStyles(automatic);
    const body = child(content, 'body');
    if (!body) return null;
    const text = child(body, 'text');
    if (text) return { kind: 'text', blocks: collapse(this.textBody(text, 0, null)) };
    const spreadsheet = child(body, 'spreadsheet');
    if (spreadsheet) return { kind: 'sheets', sheets: children(spreadsheet).filter((t) => local(t) === 'table').map((t) => this.sheet(t)) };
    const presentation = child(body, 'presentation') ?? child(body, 'drawing');
    if (presentation) {
      return { kind: 'slides', slides: children(presentation).filter((e) => local(e) === 'page').map((page, i) => ({ number: i + 1, blocks: this.page(page) })) };
    }
    return null;
  }

  collectStyles(root) {
    for (const s of children(root)) {
      if (local(s) === 'style') {
        const name = attr(s, 'name');
        if (name == null) continue;
        const t = child(s, 'text-properties');
        const p = child(s, 'paragraph-properties');
        const weight = attr(t, 'font-weight');
        const fontStyle = attr(t, 'font-style');
        const underline = attr(t, 'text-underline-style');
        const strike = attr(t, 'text-line-through-style');
        const position = attr(t, 'text-position');
        let baseline = null;
        if (position != null) {
          if (position.startsWith('super')) baseline = 1;
          else if (position.startsWith('sub') || position.startsWith('-')) baseline = -1;
          else if (/^\d/.test(position) && !position.startsWith('0')) baseline = 1;
          else baseline = 0;
        }
        this.styles.set(name, {
          bold: weight == null ? null : weight === 'bold' || (toInt(weight) ?? 400) >= 600,
          italic: fontStyle == null ? null : fontStyle === 'italic' || fontStyle === 'oblique',
          underline: underline == null ? null : underline !== 'none',
          strike: strike == null ? null : strike !== 'none',
          baseline,
          align: { center: 'center', end: 'end', right: 'end', justify: 'justify' }[attr(p, 'text-align')] ?? null,
          parent: attr(s, 'parent-style-name'),
          display: attr(s, 'display-name') ?? name,
        });
      } else if (local(s) === 'list-style') {
        const name = attr(s, 'name');
        if (name == null) continue;
        const levels = new Map();
        for (const l of children(s)) {
          const level = toInt(attr(l, 'level'));
          if (level == null) continue;
          let format = null;
          if (local(l) === 'list-level-style-number') {
            const f = attr(l, 'num-format');
            format = { a: 'lowerLetter', A: 'upperLetter', i: 'lowerRoman', I: 'upperRoman' }[f] ?? (f == null || f === '' ? null : 'decimal');
          }
          levels.set(level - 1, format);
        }
        this.listStyles.set(name, levels);
      }
    }
  }

  style(name, depth = 0) {
    const empty = { bold: null, italic: null, underline: null, strike: null, baseline: null, align: null, parent: null, display: null };
    const s = name != null ? this.styles.get(name) : null;
    if (!s) return empty;
    if (s.parent == null || depth > 8) return s;
    const p = this.style(s.parent, depth + 1);
    return {
      bold: s.bold ?? p.bold, italic: s.italic ?? p.italic, underline: s.underline ?? p.underline, strike: s.strike ?? p.strike,
      baseline: s.baseline ?? p.baseline, align: s.align ?? p.align, parent: null, display: s.display,
    };
  }

  apply(base, name) {
    if (name == null) return base;
    const s = this.style(name);
    return run(base, {
      bold: s.bold ?? base.bold, italic: s.italic ?? base.italic, underline: s.underline ?? base.underline,
      strike: s.strike ?? base.strike, baseline: s.baseline ?? base.baseline,
    });
  }

  isTitleStyle(name) {
    let n = name;
    for (let depth = 0; n != null && depth < 8; depth++) {
      const s = this.styles.get(n);
      if (!s) return false;
      if (TITLE_NAMES.has(s.display?.toLowerCase())) return true;
      n = s.parent;
    }
    return false;
  }

  textBody(parent, listLevel, list) {
    const out = [];
    for (const c of children(parent)) {
      switch (local(c)) {
        case 'p': case 'h': this.paragraph(c, out, list ? [list, listLevel] : null); break;
        case 'list': {
          const state = list ?? new ListState(this.listStyles.get(attr(c, 'style-name')) ?? new Map());
          const level = list ? listLevel + 1 : 0;
          for (const item of children(c).filter((e) => local(e) === 'list-item' || local(e) === 'list-header')) {
            if (local(item) === 'list-item') state.next(level);
            state.pending = local(item) === 'list-item';
            out.push(...this.textBody(item, level, state));
          }
          break;
        }
        case 'table': out.push(this.table(c)); break;
        case 'section': case 'index-body': case 'table-of-content': case 'alphabetical-index': case 'illustration-index':
        case 'bibliography': case 'user-index': case 'text-box':
          out.push(...this.textBody(c, listLevel, list));
          break;
        case 'frame': this.frame(c, out); break;
        default: break;
      }
    }
    return out;
  }

  paragraph(p, out, list) {
    const styleName = attr(p, 'style-name');
    let heading = 0;
    if (local(p) === 'h') heading = clamp(toInt(attr(p, 'outline-level')) ?? 1, 1, 6) + 1;
    else if (this.isTitleStyle(styleName)) heading = 1;
    const runs = [];
    const pictures = [];
    this.inline(p, this.apply(run({}), styleName), runs, pictures);
    let bullet = null;
    let level = 0;
    if (list) {
      level = list[1];
      if (list[0].pending) {
        bullet = list[0].label(level);
        list[0].pending = false;
      }
    }
    out.push(paragraph(merge(runs), heading, bullet, level, this.style(styleName).align ?? 'start'));
    out.push(...pictures);
  }

  inline(parent, base, runs, pictures) {
    for (let n = parent.firstChild; n; n = n.nextSibling) {
      if (n.nodeType === 3 || n.nodeType === 4) {
        // Gli spazi di seguito valgono uno (gli altri sono `text:s`).
        const text = n.nodeValue.replace(/\s+/g, ' ');
        if (text) runs.push(run(base, { text }));
      } else if (n.nodeType === 1) {
        switch (local(n)) {
          case 'span': this.inline(n, this.apply(base, attr(n, 'style-name')), runs, pictures); break;
          case 'a': this.inline(n, run(base, { link: attr(n, 'href'), underline: true }), runs, pictures); break;
          case 's': runs.push(run(base, { text: ' '.repeat(clamp(toInt(attr(n, 'c')) ?? 1, 1, 64)) })); break;
          case 'tab': runs.push(run(base, { text: '\t' })); break;
          case 'line-break': runs.push(run(base, { text: '\n' })); break;
          case 'frame': this.frame(n, pictures); break;
          case 'note': case 'annotation': case 'bookmark': case 'bookmark-start': case 'bookmark-end': case 'soft-page-break':
          case 'reference-mark': case 'change': case 'change-start': case 'change-end':
            break;
          default: this.inline(n, base, runs, pictures);
        }
      }
    }
  }

  frame(frame, out) {
    const box = child(frame, 'text-box');
    if (box) out.push(...this.textBody(box, 0, null));
    const table = child(frame, 'table');
    if (table) out.push(this.table(table));
    const image = child(frame, 'image');
    const href = attr(image, 'href');
    if (href == null || this.images >= MAX_IMAGES || href.startsWith('http') || !this.zip.has(href)) return;
    this.images += 1;
    out.push({ type: 'image', data: null, name: href });
  }

  tableRows(table) {
    return children(table).flatMap((c) => {
      const name = local(c);
      if (name === 'table-row') return [c];
      if (name === 'table-header-rows' || name === 'table-rows' || name === 'table-row-group') return this.tableRows(c);
      return [];
    });
  }

  table(t) {
    const rows = [];
    for (const row of this.tableRows(t)) {
      const repeat = clamp(toInt(attr(row, 'number-rows-repeated')) ?? 1, 1, MAX_ROWS);
      const cells = [];
      for (const cell of children(row).filter((e) => local(e) === 'table-cell' || local(e) === 'covered-table-cell')) {
        const content = this.textBody(cell, 0, null).filter((b) => b.type === 'p' && !isEmptyParagraph(b));
        const times = clamp(toInt(attr(cell, 'number-columns-repeated')) ?? 1, 1, MAX_COLUMNS);
        for (let i = 0; i < times; i++) if (cells.length < MAX_COLUMNS) cells.push(content);
      }
      for (let i = 0; i < repeat; i++) if (rows.length < MAX_ROWS) rows.push(cells);
    }
    return { type: 'table', rows: trimTable(rows) };
  }

  sheet(t) {
    const rows = [];
    let truncated = false;
    outer: for (const row of this.tableRows(t)) {
      const cells = [];
      for (const cell of children(row).filter((e) => local(e) === 'table-cell' || local(e) === 'covered-table-cell')) {
        const text = children(cell).filter((e) => local(e) === 'p').map((p) => {
          const runs = [];
          this.inline(p, run({}), runs, []);
          return runs.map((r) => r.text).join('');
        }).join('\n');
        const times = toInt(attr(cell, 'number-columns-repeated')) ?? 1;
        // Le celle vuote ripetute in fondo (fino all'ultima colonna del foglio) non servono.
        const count = Math.max(0, Math.min(times, MAX_COLUMNS - cells.length));
        for (let i = 0; i < count; i++) cells.push(text);
        if (cells.length >= MAX_COLUMNS && text) truncated = true;
      }
      const times = toInt(attr(row, 'number-rows-repeated')) ?? 1;
      const empty = cells.every((c) => !c);
      for (let i = 0; i < times; i++) {
        if (rows.length >= MAX_ROWS) {
          if (!empty) truncated = true;
          break outer;
        }
        rows.push(cells);
        if (empty && i > 50) break;
      }
    }
    const lastRow = lastIndex(rows, (r) => r.some((c) => c));
    const kept = rows.slice(0, lastRow + 1);
    const columns = Math.max(0, ...kept.map((r) => lastIndex(r, (c) => c) + 1));
    return { name: attr(t, 'name') ?? 'Foglio', rows: kept.map((r) => Array.from({ length: columns }, (_, i) => r[i] ?? '')), columns, truncated };
  }

  page(page) {
    const out = [];
    for (const c of children(page)) {
      if (local(c) === 'notes' || local(c) === 'forms') continue;
      const cls = attr(c, 'class');
      if (['notes', 'page-number', 'footer', 'header', 'date-time'].includes(cls)) continue;
      const blocks = [];
      const name = local(c);
      if (name === 'frame') this.frame(c, blocks);
      else if (['custom-shape', 'rect', 'ellipse', 'g'].includes(name)) blocks.push(...this.textBody(c, 0, null));
      const title = cls === 'title';
      let result = blocks;
      if (title) result = blocks.map((b) => (b.type === 'p' ? { ...b, heading: 1 } : b));
      else if (cls === 'outline') result = blocks.map((b) => (b.type === 'p' && b.bullet == null && !isEmptyParagraph(b) ? { ...b, bullet: '•' } : b));
      const clean = result.filter((b) => !isEmptyParagraph(b));
      if (clean.length) out.push({ y: title ? -Infinity : odfLength(attr(c, 'y')), x: odfLength(attr(c, 'x')), blocks: clean });
    }
    return sortPlaced(out).flatMap((p) => p.blocks);
  }
}

class ListState {
  constructor(formats) {
    this.formats = formats;
    this.counters = new Array(10).fill(0);
    /** Il primo paragrafo di una voce ha il segno; gli altri della stessa voce no. */
    this.pending = false;
  }

  next(level) {
    if (level < 0 || level > 9) return;
    this.counters[level] += 1;
    for (let i = level + 1; i <= 9; i++) this.counters[i] = 0;
  }

  label(level) {
    const format = this.formats.get(level);
    if (format == null) return bulletFor(level);
    return `${listNumber(Math.max(this.counters[clamp(level, 0, 9)], 1), format)}.`;
  }
}

/** Una lunghezza di ODF ("2.5cm", "1in"…) in centimetri, per l'ordine di lettura. */
function odfLength(value) {
  if (value == null) return 0;
  const m = /^([\d.-]+)(.*)$/.exec(value);
  const number = m ? Number(m[1]) : NaN;
  if (!Number.isFinite(number)) return 0;
  switch (m[2]) {
    case 'mm': return number / 10;
    case 'in': return number * 2.54;
    case 'pt': return (number / 72) * 2.54;
    default: return number;
  }
}

// MARK: - RTF

const RTF_DESTINATIONS = new Set(['fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'object', 'header', 'footer', 'headerl', 'headerr', 'footerl',
  'footerr', 'listtable', 'listoverridetable', 'rsidtbl', 'generator', 'xmlnstbl', 'themedata', 'colorschememapping', 'latentstyles', 'datastore',
  'fldinst', 'pntext', 'pntxta', 'pntxtb', 'mmathPr', 'filetbl', 'revtbl']);

const isLetter = (ch) => (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z');
const isDigit = (ch) => ch >= '0' && ch <= '9';

/** Testo, paragrafi, grassetto, corsivo, sottolineato, barrato, apici e caratteri speciali di un RTF. */
export function parseRtf(text) {
  if (!text.trimStart().startsWith('{\\rtf')) throw new Error('Non è un RTF');
  const cp1252 = new TextDecoder('windows-1252');
  const stack = [];
  let state = { style: run({}), skip: false, unicodeSkip: 1 };
  const blocks = [];
  let runs = [];
  let align = 'start';
  let bullet = false;
  let buffer = '';
  let bytes = [];
  let pendingSkip = 0;
  const flushBytes = () => {
    if (bytes.length) {
      buffer += cp1252.decode(new Uint8Array(bytes));
      bytes = [];
    }
  };
  const append = (s) => { flushBytes(); buffer += s; };
  const flushText = () => {
    flushBytes();
    if (buffer) {
      runs.push(run(state.style, { text: buffer }));
      buffer = '';
    }
  };
  const newParagraph = () => {
    flushText();
    blocks.push(paragraph(merge(runs), 0, bullet ? '•' : null, 0, align));
    runs = [];
  };
  const setStyle = (changes) => {
    flushText();
    state.style = run(state.style, changes);
  };
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '{') {
      flushText();
      stack.push(state);
      state = { ...state };
      i++;
    } else if (ch === '}') {
      flushText();
      state = stack.pop() ?? state;
      i++;
    } else if (ch === '\\' && i + 1 < text.length) {
      const next = text[i + 1];
      if (next === '\\' || next === '{' || next === '}') {
        if (!state.skip) { if (pendingSkip > 0) pendingSkip--; else append(next); }
        i += 2;
      } else if (next === '\'' && i + 3 < text.length) {
        const hex = text.slice(i + 2, i + 4);
        const code = /^[0-9a-fA-F]{2}$/.test(hex) ? Number.parseInt(hex, 16) : null;
        if (!state.skip && code != null) { if (pendingSkip > 0) pendingSkip--; else bytes.push(code); }
        i += 4;
      } else if (next === '*') {
        state.skip = true;
        i += 2;
      } else if (next === '~') {
        if (!state.skip) append('\u00A0');
        i += 2;
      } else if (next === '-' || next === '_') {
        if (!state.skip && next === '_') append('-');
        i += 2;
      } else if (next === '\n' || next === '\r') {
        if (!state.skip) newParagraph();
        i += 2;
      } else if (isLetter(next)) {
        let j = i + 1;
        while (j < text.length && isLetter(text[j])) j++;
        const word = text.slice(i + 1, j);
        let k = j;
        if (k < text.length && (text[k] === '-' || isDigit(text[k]))) {
          k++;
          while (k < text.length && isDigit(text[k])) k++;
        }
        const param = toInt(text.slice(j, k));
        if (k < text.length && text[k] === ' ') k++;
        i = k;
        if (RTF_DESTINATIONS.has(word)) {
          state.skip = true;
          continue;
        }
        if (state.skip) continue;
        switch (word) {
          case 'par': case 'sect': case 'page': case 'row': newParagraph(); break;
          case 'line': append('\n'); break;
          case 'tab': case 'cell': append('\t'); break;
          case 'emdash': append('—'); break;
          case 'endash': append('–'); break;
          case 'bullet': append('•'); break;
          case 'lquote': append('‘'); break;
          case 'rquote': append('’'); break;
          case 'ldblquote': append('“'); break;
          case 'rdblquote': append('”'); break;
          case 'u':
            if (param != null) {
              append(String.fromCharCode(param < 0 ? param + 65536 : param));
              pendingSkip = state.unicodeSkip;
            }
            break;
          case 'uc': state.unicodeSkip = param ?? 1; break;
          case 'b': setStyle({ bold: param !== 0 }); break;
          case 'i': setStyle({ italic: param !== 0 }); break;
          case 'ul': setStyle({ underline: param !== 0 }); break;
          case 'ulnone': setStyle({ underline: false }); break;
          case 'strike': setStyle({ strike: param !== 0 }); break;
          case 'super': setStyle({ baseline: 1 }); break;
          case 'sub': setStyle({ baseline: -1 }); break;
          case 'nosupersub': setStyle({ baseline: 0 }); break;
          case 'plain': flushText(); state.style = run({}); break;
          case 'pard': align = 'start'; bullet = false; break;
          case 'qc': align = 'center'; break;
          case 'qr': align = 'end'; break;
          case 'qj': align = 'justify'; break;
          case 'ql': align = 'start'; break;
          case 'pnlvlblt': bullet = true; break;
          default: break;
        }
      } else {
        i += 2;
      }
    } else if (ch === '\r' || ch === '\n') {
      i++;
    } else {
      if (!state.skip) { if (pendingSkip > 0) pendingSkip--; else append(ch); }
      i++;
    }
  }
  flushText();
  if (runs.length) newParagraph();
  return { kind: 'text', blocks: collapse(blocks) };
}

// MARK: - CSV

/** Un CSV (o TSV) come foglio: il separatore è quello più presente nella prima riga tra tabulazione, `;` e `,`. */
export function parseCsv(text, name) {
  const first = text.split(/\r\n|\n|\r/)[0] ?? '';
  const count = (c) => first.split(c).length - 1;
  let separator = ',';
  let best = 0;
  for (const c of ['\t', ';', ',']) if (count(c) > best) { best = count(c); separator = c; }
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  let truncated = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === separator) { row.push(field); field = ''; }
    else if (ch === '\r') { /* fine riga di Windows */ }
    else if (ch === '\n') {
      row.push(field);
      field = '';
      rows.push(row);
      row = [];
      if (rows.length >= MAX_ROWS) {
        truncated = i + 1 < text.length;
        break;
      }
    } else field += ch;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  const columns = Math.min(Math.max(0, ...rows.map((r) => r.length)), MAX_COLUMNS);
  if (rows.some((r) => r.length > MAX_COLUMNS)) truncated = true;
  const base = String(name ?? '');
  const dot = base.lastIndexOf('.');
  return {
    kind: 'sheets',
    sheets: [{ name: dot >= 0 ? base.slice(0, dot) : base, rows: rows.map((r) => Array.from({ length: columns }, (_, i) => r[i] ?? '')), columns, truncated }],
  };
}
