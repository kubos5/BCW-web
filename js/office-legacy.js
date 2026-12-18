// I file di Office 97-2003 (.doc, .xls, .ppt), ancora frequenti tra i materiali dei docenti (4.1.2,
// come `LegacyOffice` di BCW per Android): il testo, i titoli, gli elenchi e le tabelle di Word, i
// fogli di Excel e le diapositive di PowerPoint. Niente caratteri, colori e immagini: è l'anteprima
// semplificata, per il resto ci sono "Apri in una nuova scheda" e "Scarica".
//
// Sono file "Compound File Binary" (un piccolo file system dentro al file, `Cfb`), con un flusso per il
// contenuto: `WordDocument` e `0Table`/`1Table`, `Workbook`, `PowerPoint Document`. I file cifrati non
// si leggono. Si carica solo quando serve (da `readOffice` in `office.js`).

import {
  MAX_PART, MAX_ROWS, MAX_COLUMNS, run, sameStyle, paragraph, isBlank, isEmptyParagraph, merge, collapse,
  bulletFor, listNumber, cellFormat, excelNumber,
} from './office.js';

/** Il documento, riconosciuto dai flussi che contiene (non dall'estensione); `null` se non si legge. */
export function readLegacyOffice(bytes) {
  const cfb = new Cfb(bytes);
  if (cfb.has('WordDocument')) return new WordBinary(cfb).read();
  if (cfb.has('Workbook') || cfb.has('Book')) return new ExcelBinary(cfb).read();
  if (cfb.has('PowerPoint Document')) return new PowerPointBinary(cfb).read();
  // Anche "EncryptedPackage": un file di Office recente protetto da password.
  return null;
}

// MARK: - Byte in little endian (fuori dai limiti è un errore: i file arrivano da altri)

const has = (b, at, count) => at >= 0 && count >= 0 && at + count <= b.length;

function u8(b, at) {
  if (!(at >= 0 && at < b.length)) throw new RangeError('Fuori dal file');
  return b[at];
}
const u16 = (b, at) => u8(b, at) | (u8(b, at + 1) << 8);
const i32 = (b, at) => u16(b, at) | (u16(b, at + 2) << 16);
const u32 = (b, at) => i32(b, at) >>> 0;
function f64(b, at) {
  if (!has(b, at, 8)) throw new RangeError('Fuori dal file');
  return new DataView(b.buffer, b.byteOffset + at, 8).getFloat64(0, true);
}

/** Una parte di un array (una copia), controllando i limiti. */
function slice(b, at, count) {
  if (!has(b, at, count)) throw new RangeError('Fuori dal file');
  return b.slice(at, at + count);
}

const require = (ok, message) => { if (!ok) throw new Error(message); };
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

const utf16 = new TextDecoder('utf-16le');
const cp1252 = new TextDecoder('windows-1252');
const utf16Text = (b, at, count) => utf16.decode(b.subarray(at, at + Math.max(0, count - (count % 2))));
/** ISO 8859-1 a mano: per i browser "iso-8859-1" è Windows-1252. */
function latin1(b, at, count) {
  let out = '';
  for (let i = at; i < at + count; i++) out += String.fromCharCode(b[i]);
  return out;
}
/** Un carattere Windows-1252 per byte (il testo "compresso" di Word). */
const cp1252Chars = cp1252.decode(Uint8Array.from({ length: 256 }, (_, i) => i));

function concat(chunks, max) {
  const total = Math.min(max, chunks.reduce((n, c) => n + c.length, 0));
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    if (at >= total) break;
    const part = c.subarray(0, total - at);
    out.set(part, at);
    at += part.length;
  }
  return out;
}

// MARK: - Compound File Binary

/** Il contenitore dei file di Office 97-2003: settori, tabella di allocazione e cartelle. */
class Cfb {
  constructor(bytes) {
    this.bytes = bytes;
    const header = bytes.subarray(0, 512);
    require(header.length === 512 && u32(header, 0) === 0xE011CFD0 && u32(header, 4) === 0xE11AB1A1, 'Non è un file di Office 97-2003');
    const shift = u16(header, 0x1E);
    require(shift === 9 || shift === 12, 'Settori non validi');
    this.sectorSize = 1 << shift;
    this.miniSectorSize = 1 << clamp(u16(header, 0x20), 6, 12);
    this.miniCutoff = u32(header, 0x38);
    const maxSectors = Math.floor(bytes.length / this.sectorSize) + 1;
    const fatSectors = clamp(i32(header, 0x2C), 0, maxSectors);
    const fatList = [];
    for (let i = 0; i < 109; i++) {
      const s = i32(header, 0x4C + i * 4);
      if (s >= 0 && fatList.length < fatSectors) fatList.push(s);
    }
    let difat = i32(header, 0x44);
    let guard = 0;
    while (difat >= 0 && fatList.length < fatSectors && guard++ < maxSectors) {
      const sector = this.sector(difat);
      for (let i = 0; i < this.sectorSize / 4 - 1; i++) {
        const s = i32(sector, i * 4);
        if (s >= 0 && fatList.length < fatSectors) fatList.push(s);
      }
      difat = i32(sector, this.sectorSize - 4);
    }
    const perSector = this.sectorSize / 4;
    this.fat = new Int32Array(fatList.length * perSector);
    fatList.forEach((s, index) => {
      const sector = this.sector(s);
      for (let i = 0; i < perSector; i++) this.fat[index * perSector + i] = i32(sector, i * 4);
    });
    const directory = this.chain(i32(header, 0x30), 4 * 1024 * 1024);
    this.entries = [];
    for (let i = 0; i < Math.floor(directory.length / 128); i++) {
      const at = i * 128;
      const nameLength = clamp(u16(directory, at + 0x40) / 2 - 1, 0, 31);
      let name = '';
      for (let c = 0; c < nameLength; c++) name += String.fromCharCode(u16(directory, at + c * 2));
      this.entries.push({
        name, type: u8(directory, at + 0x42), start: i32(directory, at + 0x74), size: u32(directory, at + 0x78),
        left: i32(directory, at + 0x44), right: i32(directory, at + 0x48), child: i32(directory, at + 0x4C),
      });
    }
    const miniFatStart = i32(header, 0x3C);
    if (miniFatStart < 0) this.miniFat = new Int32Array(0);
    else {
      const b = this.chain(miniFatStart, 64 * 1024 * 1024);
      this.miniFat = Int32Array.from({ length: Math.floor(b.length / 4) }, (_, i) => i32(b, i * 4));
    }
    this.topLevel = this.readTopLevel();
  }

  sector(n) {
    const offset = (n + 1) * this.sectorSize;
    require(n >= 0 && offset < this.bytes.length, 'Settore fuori dal file');
    const out = new Uint8Array(this.sectorSize);
    out.set(this.bytes.subarray(offset, offset + this.sectorSize));
    return out;
  }

  /** I settori di una catena, al più `max` byte. */
  chain(start, max) {
    const chunks = [];
    let size = 0;
    let s = start;
    let steps = 0;
    while (s >= 0 && size < max) {
      require(s < this.fat.length && steps++ <= this.fat.length, 'Catena non valida');
      const sector = this.sector(s);
      chunks.push(sector);
      size += sector.length;
      s = this.fat[s];
    }
    return concat(chunks, max);
  }

  get miniStream() {
    if (!this._miniStream) {
      const root = this.entries[0];
      this._miniStream = root ? this.chain(root.start, Math.min(root.size, 4 * MAX_PART)) : new Uint8Array(0);
    }
    return this._miniStream;
  }

  miniChain(start, size) {
    const stream = this.miniStream;
    const out = new Uint8Array(size);
    let at = 0;
    let s = start;
    let steps = 0;
    while (s >= 0 && at < size) {
      require(s < this.miniFat.length && steps++ <= this.miniFat.length, 'Catena non valida');
      const from = s * this.miniSectorSize;
      require(has(stream, from, this.miniSectorSize), 'Mini settore fuori dal file');
      out.set(stream.subarray(from, from + Math.min(this.miniSectorSize, size - at)), at);
      at += this.miniSectorSize;
      s = this.miniFat[s];
    }
    return out;
  }

  /** I nomi del primo livello (le cartelle e i flussi dentro alla radice), senza quelli degli oggetti incorporati. */
  readTopLevel() {
    const out = new Map();
    const stack = [];
    const child = this.entries[0]?.child ?? -1;
    if (child >= 0) stack.push(child);
    const seen = new Set();
    while (stack.length) {
      const i = stack.pop();
      if (i < 0 || i >= this.entries.length || seen.has(i)) continue;
      seen.add(i);
      const e = this.entries[i];
      const key = e.name.toLowerCase();
      if (!out.has(key)) out.set(key, e);
      if (e.left >= 0) stack.push(e.left);
      if (e.right >= 0) stack.push(e.right);
    }
    return out;
  }

  has(name) {
    return this.topLevel.get(name.toLowerCase())?.type === 2;
  }

  /** Un flusso del primo livello, se c'è e non è troppo grande. */
  stream(name) {
    const e = this.topLevel.get(name.toLowerCase());
    if (e?.type !== 2 || e.size > MAX_PART) return null;
    if (e.size < this.miniCutoff) return this.miniChain(e.start, e.size);
    const data = this.chain(e.start, e.size);
    require(data.length === e.size, 'Flusso troncato');
    return data;
  }
}

// MARK: - Word 97-2003

const NOT_STARTED = null;

/**
 * Il testo di un .doc dalla tabella dei pezzi (`Clx`), con le proprietà dei paragrafi (`PlcBtePapx`):
 * stile (titoli e titolo del documento dal foglio stili), elenco (`PlfLst` e `PlfLfo`), allineamento e
 * tabelle; e quelle dei caratteri (`PlcBteChpx`): grassetto, corsivo, sottolineato, barrato, apici.
 */
class WordBinary {
  constructor(cfb) {
    this.cfb = cfb;
    this.defaultProps = { istd: 0, inTable: false, rowEnd: false, ilfo: 0, level: 0, align: 'start' };
    this.charRuns = [];
    /** Lo stile predefinito (`sti`) di ogni stile del documento: 1…9 titoli, 62 titolo del documento. */
    this.styleIds = [];
    /** lsid → livelli `{ format, start, text }` (nel testo i caratteri 0…8 sono i numeri dei livelli). */
    this.lists = new Map();
    this.lfos = [];
    this.counters = new Map();
  }

  read() {
    const word = this.cfb.stream('WordDocument');
    require(word, 'Manca il testo');
    require(u16(word, 0) === 0xA5EC, 'Non è un documento di Word');
    const flags = u16(word, 0x0A);
    require((flags & 0x0100) === 0, 'Documento cifrato');
    const table = this.cfb.stream((flags & 0x0200) !== 0 ? '1Table' : '0Table');
    require(table, 'Manca la tabella');
    const csw = u16(word, 32);
    const lw = 34 + csw * 2;
    const cslw = u16(word, lw);
    const ccpText = i32(word, lw + 2 + 3 * 4);
    const rgFcLcb = lw + 2 + cslw * 4 + 2;
    const fc = (i) => i32(word, rgFcLcb + i * 8);
    const lcb = (i) => i32(word, rgFcLcb + i * 8 + 4);
    const pieces = this.pieces(slice(table, fc(33), lcb(33)));
    let runs = [];
    try { runs = this.papx(word, slice(table, fc(13), lcb(13))); } catch { /* senza proprietà dei paragrafi */ }
    try { this.styleIds = this.styles(slice(table, fc(1), lcb(1))); } catch { /* senza stili */ }
    try { this.charRuns = this.chpx(word, slice(table, fc(12), lcb(12))); } catch { /* senza stili dei caratteri */ }
    if (u16(word, lw + 2 + cslw * 4) > 74) {
      try { this.readLists(table, fc(73), lcb(73), fc(74), lcb(74)); } catch { /* elenchi con il punto */ }
    }
    return { kind: 'text', blocks: collapse(this.blocks(word, pieces, runs, ccpText)) };
  }

  styles(stsh) {
    const cbStshi = u16(stsh, 0);
    const cstd = Math.min(u16(stsh, 2), 4000);
    const out = new Array(cstd).fill(0x0FFE);
    let at = 2 + cbStshi;
    for (let istd = 0; istd < cstd; istd++) {
      if (!has(stsh, at, 2)) break;
      const cb = u16(stsh, at);
      at += 2;
      if (cb >= 2 && has(stsh, at, 2)) out[istd] = u16(stsh, at) & 0x0FFF;
      at += cb;
    }
    return out;
  }

  readLists(table, fcLst, lcbLst, fcLfo, lcbLfo) {
    if (lcbLst < 2 || lcbLfo < 4) return;
    const cLst = clamp((u16(table, fcLst) << 16) >> 16, 0, 2000);
    let lvl = fcLst + lcbLst;
    for (let k = 0; k < cLst; k++) {
      const lstf = fcLst + 2 + k * 28;
      if (!has(table, lstf, 28)) return;
      const lsid = i32(table, lstf);
      const count = (u8(table, lstf + 26) & 1) !== 0 ? 1 : 9;
      const levels = [];
      for (let n = 0; n < count; n++) {
        if (!has(table, lvl, 28)) return;
        const start = i32(table, lvl);
        const format = { 1: 'upperRoman', 2: 'lowerRoman', 3: 'upperLetter', 4: 'lowerLetter', 22: 'decimalZero', 23: 'bullet', 255: 'none' }[u8(table, lvl + 4)] ?? 'decimal';
        lvl += 28 + u8(table, lvl + 25) + u8(table, lvl + 24);
        const cch = Math.min(u16(table, lvl), 64);
        const text = has(table, lvl + 2, cch * 2) ? utf16Text(table, lvl + 2, cch * 2) : '';
        lvl += 2 + cch * 2;
        levels.push({ format, start, text });
      }
      this.lists.set(lsid, levels);
    }
    const lfoMac = clamp(i32(table, fcLfo), 0, 10_000);
    for (let i = 0; i < lfoMac; i++) if (has(table, fcLfo + 4 + i * 16, 4)) this.lfos.push(i32(table, fcLfo + 4 + i * 16));
  }

  /** Il segno di una voce d'elenco: un punto, o il numero con quelli dei livelli sopra ("1.", "a)", "2.1"). */
  listLabel(ilfo, level) {
    const lsid = this.lfos[ilfo - 1];
    const levels = lsid != null ? this.lists.get(lsid) : null;
    if (!levels) return bulletFor(level);
    const lv = levels[level] ?? levels[0];
    if (!lv) return '•';
    if (lv.format === 'bullet') return bulletFor(level);
    if (lv.format === 'none') return null;
    // Le voci con lo stesso elenco (lsid) continuano la numerazione; un livello riparte dopo uno superiore.
    if (!this.counters.has(lsid)) this.counters.set(lsid, new Array(9).fill(NOT_STARTED));
    const c = this.counters.get(lsid);
    const l = clamp(level, 0, 8);
    c[l] = c[l] === NOT_STARTED ? lv.start : c[l] + 1;
    for (let i = l + 1; i <= 8; i++) c[i] = NOT_STARTED;
    let label = '';
    for (const ch of lv.text) {
      const code = ch.charCodeAt(0);
      if (code < 9) {
        const value = c[code] === NOT_STARTED ? (levels[code]?.start ?? 1) : c[code];
        label += listNumber(Math.max(0, value), levels[code]?.format ?? 'decimal');
      } else label += ch;
    }
    return label.trim() || '•';
  }

  pieces(clx) {
    let i = 0;
    while (i < clx.length && clx[i] === 1) i += 3 + u16(clx, i + 1);
    require(i < clx.length && clx[i] === 2, 'Tabella dei pezzi non valida');
    const lcb = i32(clx, i + 1);
    const plc = slice(clx, i + 5, lcb);
    const n = Math.floor((lcb - 4) / 12);
    const out = [];
    for (let k = 0; k < n; k++) {
      const fcValue = i32(plc, (n + 1) * 4 + k * 8 + 2);
      const compressed = (fcValue & 0x40000000) !== 0;
      const fc = fcValue & 0x3FFFFFFF;
      out.push({ cpStart: i32(plc, k * 4), cpEnd: i32(plc, (k + 1) * 4), fc: compressed ? Math.floor(fc / 2) : fc, compressed });
    }
    return out;
  }

  /** Le proprietà dei paragrafi per intervallo di posizioni nel flusso del testo. */
  papx(word, plc) {
    const n = Math.floor((plc.length - 4) / 8);
    const out = [];
    for (let k = 0; k < n; k++) {
      const pn = i32(plc, (n + 1) * 4 + k * 4) & 0x3FFFFF;
      const page = slice(word, pn * 512, 512);
      const crun = u8(page, 511);
      for (let r = 0; r < crun; r++) {
        const start = u32(page, r * 4);
        const end = u32(page, (r + 1) * 4);
        const bOffset = u8(page, (crun + 1) * 4 + r * 13);
        let props = this.defaultProps;
        if (bOffset !== 0) {
          const at = bOffset * 2;
          const cb = u8(page, at);
          const [from, size] = cb !== 0 ? [at + 1, 2 * cb - 1] : [at + 2, 2 * u8(page, at + 1)];
          if (has(page, from, size) && size >= 2) props = this.props(slice(page, from, size));
        }
        out.push({ fcStart: start, fcEnd: end, props });
      }
    }
    return out.sort((a, b) => a.fcStart - b.fcStart);
  }

  chpx(word, plc) {
    const n = Math.floor((plc.length - 4) / 8);
    const out = [];
    const plain = run({});
    for (let k = 0; k < n; k++) {
      const pn = i32(plc, (n + 1) * 4 + k * 4) & 0x3FFFFF;
      const page = slice(word, pn * 512, 512);
      const crun = u8(page, 511);
      for (let r = 0; r < crun; r++) {
        const offset = u8(page, (crun + 1) * 4 + r) * 2;
        let style = plain;
        if (offset !== 0) {
          const cb = u8(page, offset);
          if (has(page, offset + 1, cb)) style = this.charStyle(slice(page, offset + 1, cb));
        }
        if (!sameStyle(style, plain)) out.push({ fcStart: u32(page, r * 4), fcEnd: u32(page, (r + 1) * 4), style });
      }
    }
    return out.sort((a, b) => a.fcStart - b.fcStart);
  }

  /** Le proprietà dei caratteri che servono: 1 e 0x81 (l'opposto dello stile) valgono acceso. */
  charStyle(grpprl) {
    const style = run({});
    sprms(grpprl, 0, (op, at) => {
      const value = u8(grpprl, at);
      const on = value === 1 || value === 0x81;
      switch (op) {
        case 0x0835: style.bold = on; break;
        case 0x0836: style.italic = on; break;
        case 0x0837: case 0x2A53: style.strike = on; break;
        case 0x2A3E: style.underline = value !== 0; break;
        case 0x2A48: style.baseline = value === 1 ? 1 : value === 2 ? -1 : 0; break;
        default: break;
      }
    });
    return style;
  }

  props(grpprl) {
    let inTable = false;
    let rowEnd = false;
    let ilfo = 0;
    let level = 0;
    let align = 'start';
    sprms(grpprl, 2, (op, i) => {
      switch (op) {
        case 0x2416: inTable = u8(grpprl, i) !== 0; break;
        case 0x2417: rowEnd = u8(grpprl, i) !== 0; break;
        case 0x460B: ilfo = (u16(grpprl, i) << 16) >> 16; break;
        case 0x260A: level = clamp(u8(grpprl, i), 0, 8); break;
        case 0x2403: case 0x2461: align = ({ 1: 'center', 2: 'end', 3: 'justify', 4: 'justify', 5: 'justify' })[u8(grpprl, i)] ?? 'start'; break;
        case 0x6649: inTable = inTable || i32(grpprl, i) > 0; break;
        case 0x244B: rowEnd = rowEnd || u8(grpprl, i) !== 0; break;
        default: break;
      }
    });
    return { istd: u16(grpprl, 0), inTable, rowEnd, ilfo, level, align };
  }

  blocks(word, pieces, runs, ccpText) {
    const out = [];
    let text = '';
    let link = null;
    let style = run({});
    let runsInParagraph = [];
    // Campi: il codice (fino al separatore) non si mostra, il risultato sì; HYPERLINK diventa un collegamento.
    const fields = [];
    let rows = [];
    let row = [];
    let cell = [];

    const flushRun = () => {
      if (text) runsInParagraph.push(run(style, { text, underline: style.underline || link != null, link }));
      text = '';
    };
    const flushTable = () => {
      if (cell.length) { row.push(cell); cell = []; }
      if (row.length) { rows.push(row); row = []; }
      if (rows.length) out.push({ type: 'table', rows });
      rows = [];
    };
    const endParagraph = (props, cellMark) => {
      flushRun();
      const sti = props.istd < this.styleIds.length ? this.styleIds[props.istd] : (props.istd >= 1 && props.istd <= 9 ? props.istd : 0x0FFE);
      const heading = sti >= 1 && sti <= 9 ? sti + 1 : sti === 62 ? 1 : 0;
      const merged = merge(runsInParagraph);
      const list = props.ilfo > 0 && heading === 0 && merged.some((r) => !isBlank(r.text));
      const para = paragraph(merged, heading, list ? this.listLabel(props.ilfo, props.level) : null, list ? props.level : 0, props.align);
      runsInParagraph = [];
      if (props.inTable || cellMark) {
        if (props.rowEnd) {
          if (cell.length) { row.push(cell); cell = []; }
          if (row.length) { rows.push(row); row = []; }
        } else if (cellMark) {
          if (!isEmptyParagraph(para)) cell.push(para);
          row.push(cell);
          cell = [];
        } else if (!isEmptyParagraph(para)) cell.push(para);
        if (rows.length >= MAX_ROWS) flushTable();
      } else {
        flushTable();
        out.push(para);
      }
    };

    for (const p of pieces) {
      if (p.cpStart >= ccpText) break;
      const end = Math.min(p.cpEnd, ccpText);
      const width = p.compressed ? 1 : 2;
      for (let cp = p.cpStart; cp < end; cp++) {
        const fc = p.fc + (cp - p.cpStart) * width;
        if (fc + width > word.length) break;
        const code = p.compressed ? cp1252Chars.charCodeAt(word[fc]) : u16(word, fc);
        const ch = String.fromCharCode(code);
        const inCode = fields.some((f) => f.code != null);
        if (code === 0x13) {
          flushRun();
          fields.push({ code: '', link: null });
        } else if (code === 0x14) {
          const f = fields[fields.length - 1];
          if (f) {
            const fieldCode = (f.code ?? '').trim();
            f.code = null;
            if (/^HYPERLINK/i.test(fieldCode)) {
              f.link = /"([^"]+)"/.exec(fieldCode)?.[1] ?? null;
              flushRun();
              link = f.link;
            }
          }
        } else if (code === 0x15) {
          const f = fields.pop();
          if (f?.link != null) {
            flushRun();
            link = [...fields].reverse().find((x) => x.link != null)?.link ?? null;
          }
        } else if (inCode) {
          const f = [...fields].reverse().find((x) => x.code != null);
          if (f && f.code.length < 2000) f.code += ch;
        } else if (code >= 0x20) {
          const charStyle = this.charStyleAt(fc) ?? run({});
          if (!sameStyle(charStyle, style)) { flushRun(); style = charStyle; }
          text += ch;
        } else if (code === 0x0D || code === 0x0C) endParagraph(this.propsAt(runs, fc), false);
        else if (code === 0x07) endParagraph(this.propsAt(runs, fc), true);
        else if (code === 0x0B) text += '\n';
        else if (code === 0x09) text += '\t';
        else if (code === 0x1E) text += '-';
      }
    }
    flushRun();
    if (runsInParagraph.length) out.push(paragraph(merge(runsInParagraph)));
    flushTable();
    return out;
  }

  charStyleAt(fc) {
    return findRange(this.charRuns, fc)?.style ?? null;
  }

  propsAt(runs, fc) {
    return findRange(runs, fc)?.props ?? this.defaultProps;
  }
}

/** L'intervallo `{ fcStart, fcEnd }` (in ordine) che contiene `fc`. */
function findRange(list, fc) {
  let lo = 0;
  let hi = list.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    const r = list[mid];
    if (fc < r.fcStart) hi = mid - 1;
    else if (fc >= r.fcEnd) lo = mid + 1;
    else return r;
  }
  return null;
}

/** Le proprietà (sprm) di un elenco: codice e posizione del valore; la lunghezza dipende dal codice. */
function sprms(grpprl, from, each) {
  let i = from;
  while (i + 2 <= grpprl.length) {
    const op = u16(grpprl, i);
    i += 2;
    let size;
    switch ((op >>> 13) & 7) {
      case 0: case 1: size = 1; break;
      case 2: case 4: case 5: size = 2; break;
      case 3: size = 4; break;
      case 7: size = 3; break;
      default:
        if (op === 0xD608) {
          if (!has(grpprl, i, 2)) return;
          size = u16(grpprl, i) + 1;
        } else if (op === 0xC615) {
          if (!has(grpprl, i, 1) || u8(grpprl, i) === 255) return;
          size = u8(grpprl, i) + 1;
        } else {
          if (!has(grpprl, i, 1)) return;
          size = u8(grpprl, i) + 1;
        }
    }
    if (!has(grpprl, i, size)) return;
    each(op, i);
    i += size;
  }
}

// MARK: - Excel 97-2003

const excelErrors = { 0x00: '#NULLO!', 0x07: '#DIV/0!', 0x0F: '#VALORE!', 0x17: '#RIF!', 0x1D: '#NOME?', 0x24: '#NUM!', 0x2A: '#N/D' };
const errorText = (code) => excelErrors[code] ?? '#ERRORE';

/** I fogli di un .xls (BIFF8): testi condivisi, numeri con il loro formato, formule già calcolate. */
class ExcelBinary {
  constructor(cfb) {
    this.stream = cfb.stream('Workbook') ?? cfb.stream('Book');
    require(this.stream, 'Manca il foglio');
    this.formats = new Map();
    this.xfs = [];
    this.date1904 = false;
    this.shared = [];
  }

  *records(from) {
    const s = this.stream;
    let at = from;
    while (has(s, at, 4)) {
      const type = u16(s, at);
      const len = u16(s, at + 2);
      if (!has(s, at + 4, len)) break;
      yield { type, data: s.subarray(at + 4, at + 4 + len) };
      at += 4 + len;
    }
  }

  read() {
    const sheets = [];
    let first = true;
    let pendingSst = null;
    const rawXfs = [];
    for (const r of this.records(0)) {
      if (first) {
        require(r.type === 0x0809 && u16(r.data, 0) === 0x0600, 'Solo Excel 97 e successivi');
        first = false;
        continue;
      }
      if (pendingSst && r.type !== 0x003C) {
        this.shared = sst(pendingSst);
        pendingSst = null;
      }
      if (r.type === 0x002F) throw new Error('Foglio cifrato');
      if (r.type === 0x0022) this.date1904 = u16(r.data, 0) === 1;
      else if (r.type === 0x041E) this.formats.set(u16(r.data, 0), unicode(r.data, 2, true).text);
      else if (r.type === 0x00E0) rawXfs.push(u16(r.data, 2));
      else if (r.type === 0x0085) {
        const visible = (u8(r.data, 4) & 3) === 0 && u8(r.data, 5) === 0;
        if (visible) sheets.push({ offset: i32(r.data, 0), name: unicode(r.data, 6, false).text });
      } else if (r.type === 0x00FC) pendingSst = [r.data];
      else if (r.type === 0x003C) pendingSst?.push(r.data);
      else if (r.type === 0x000A) break;
    }
    if (pendingSst) this.shared = sst(pendingSst);
    this.xfs = rawXfs.map((id) => cellFormat(id, this.formats.get(id) ?? null));
    const out = [];
    for (const b of sheets) {
      try { out.push(this.sheet(b.name, b.offset)); } catch { /* foglio illeggibile: si salta */ }
    }
    return { kind: 'sheets', sheets: out };
  }

  number(value, xf) {
    return excelNumber(value, this.xfs[xf] ?? 'general', this.date1904);
  }

  sheet(name, offset) {
    const grid = new Map();
    let truncated = false;
    let maxRow = -1;
    let maxCol = -1;
    let pendingFormula = null;
    const put = (r, c, text) => {
      if (r >= MAX_ROWS || c >= MAX_COLUMNS) {
        if (text) truncated = true;
        return;
      }
      if (!text) return;
      if (!grid.has(r)) grid.set(r, new Map());
      grid.get(r).set(c, text);
      maxRow = Math.max(maxRow, r);
      maxCol = Math.max(maxCol, c);
    };
    let first = true;
    for (const rec of this.records(offset)) {
      const d = rec.data;
      if (first) {
        require(rec.type === 0x0809 && u16(d, 2) === 0x0010, 'Non è un foglio di lavoro');
        first = false;
        continue;
      }
      switch (rec.type) {
        case 0x00FD: put(u16(d, 0), u16(d, 2), this.shared[i32(d, 6)] ?? ''); break;
        case 0x0204: put(u16(d, 0), u16(d, 2), unicode(d, 6, true).text); break;
        case 0x0203: put(u16(d, 0), u16(d, 2), this.number(f64(d, 6), u16(d, 4))); break;
        case 0x027E: put(u16(d, 0), u16(d, 2), this.number(rk(i32(d, 6)), u16(d, 4))); break;
        case 0x00BD: {
          const row = u16(d, 0);
          const firstCol = u16(d, 2);
          const count = Math.floor((d.length - 6) / 6);
          for (let k = 0; k < count; k++) put(row, firstCol + k, this.number(rk(i32(d, 4 + k * 6 + 2)), u16(d, 4 + k * 6)));
          break;
        }
        case 0x0205: {
          const value = u8(d, 6);
          put(u16(d, 0), u16(d, 2), u8(d, 7) === 0 ? (value !== 0 ? 'VERO' : 'FALSO') : errorText(value));
          break;
        }
        case 0x0006: {
          const r = u16(d, 0);
          const c = u16(d, 2);
          if (u16(d, 12) === 0xFFFF) {
            const kind = u8(d, 6);
            if (kind === 0) pendingFormula = [r, c];
            else if (kind === 1) put(r, c, u8(d, 8) !== 0 ? 'VERO' : 'FALSO');
            else if (kind === 2) put(r, c, errorText(u8(d, 8)));
          } else put(r, c, this.number(f64(d, 6), u16(d, 4)));
          break;
        }
        case 0x0207:
          if (pendingFormula) {
            put(pendingFormula[0], pendingFormula[1], unicode(d, 0, true).text);
            pendingFormula = null;
          }
          break;
        default: break;
      }
      if (rec.type === 0x000A) break;
    }
    const rows = [];
    for (let r = 0; r <= maxRow; r++) {
      const cells = grid.get(r);
      rows.push(Array.from({ length: maxCol + 1 }, (_, c) => cells?.get(c) ?? ''));
    }
    return { name, rows, columns: maxCol + 1, truncated };
  }
}

/** Una stringa: lunghezza (1 o 2 byte), un byte di opzioni e i caratteri (1 byte o UTF-16). */
function unicode(data, at, wide) {
  const cch = wide ? u16(data, at) : u8(data, at);
  let i = at + (wide ? 2 : 1);
  const high = (u8(data, i) & 1) !== 0;
  i += 1;
  const bytes = cch * (high ? 2 : 1);
  const count = Math.max(0, Math.min(bytes, data.length - i));
  return { text: high ? utf16Text(data, i, count) : latin1(data, i, count), end: i + bytes };
}

/** Le stringhe condivise, che possono continuare nei record CONTINUE (con un nuovo byte di opzioni). */
function sst(chunks) {
  let chunk = 0;
  let at = 8;
  const total = clamp(i32(chunks[0], 4), 0, 2_000_000);
  const ensure = () => {
    while (chunk < chunks.length && at >= chunks[chunk].length) { chunk += 1; at = 0; }
  };
  const byte = () => {
    ensure();
    require(chunk < chunks.length, 'Stringhe troncate');
    return chunks[chunk][at++];
  };
  const word16 = () => byte() | (byte() << 8);
  const word32 = () => (word16() | (word16() << 16)) >>> 0;
  const skip = (n) => {
    let left = n;
    while (left > 0) {
      ensure();
      require(chunk < chunks.length, 'Stringhe troncate');
      const step = Math.min(left, chunks[chunk].length - at);
      at += step;
      left -= step;
    }
  };
  const out = [];
  try {
    for (let s = 0; s < total; s++) {
      if (chunk >= chunks.length) break;
      const cch = word16();
      const flags = byte();
      let high = (flags & 1) !== 0;
      const runs = (flags & 8) !== 0 ? word16() : 0;
      const ext = (flags & 4) !== 0 ? word32() : 0;
      const codes = [];
      for (let left = cch; left > 0; left--) {
        if (chunk < chunks.length && at >= chunks[chunk].length) {
          // Il testo continua nel record dopo, con il suo byte di opzioni.
          chunk += 1;
          at = 0;
          high = (byte() & 1) !== 0;
        }
        codes.push(high ? word16() : byte());
      }
      skip(runs * 4 + ext);
      let text = '';
      for (let k = 0; k < codes.length; k += 8192) text += String.fromCharCode(...codes.slice(k, k + 8192));
      out.push(text);
    }
  } catch {
    // Stringhe troncate: restano quelle lette.
  }
  return out;
}

/** Un numero RK: intero o le 30 cifre alte di un double, eventualmente diviso per 100. */
function rk(value) {
  let v;
  if ((value & 2) !== 0) v = value >> 2;
  else {
    const view = new DataView(new ArrayBuffer(8));
    view.setUint32(0, 0, true);
    view.setUint32(4, (value & 0xFFFFFFFC) >>> 0, true);
    v = view.getFloat64(0, true);
  }
  return (value & 1) !== 0 ? v / 100 : v;
}

// MARK: - PowerPoint 97-2003

/**
 * Le diapositive di un .ppt: il testo dei segnaposto (titolo, corpo) dall'elenco delle diapositive e
 * quello delle caselle di testo dai disegni delle diapositive, nell'ordine della presentazione.
 */
class PowerPointBinary {
  constructor(cfb) {
    this.cfb = cfb;
    this.doc = cfb.stream('PowerPoint Document');
    require(this.doc, 'Manca la presentazione');
  }

  header(at) {
    const doc = this.doc;
    if (!has(doc, at, 8)) return null;
    const verInst = u16(doc, at);
    const length = i32(doc, at + 4);
    if (length < 0 || !has(doc, at + 8, length)) return null;
    return { instance: verInst >>> 4, type: u16(doc, at + 2), length, container: (verInst & 0xF) === 0xF };
  }

  read() {
    // Dove sta ogni oggetto (la "persist directory", dall'ultima modifica salvata indietro).
    let persist = new Map();
    let documentRef = null;
    try { [persist, documentRef] = this.persistDirectory(); } catch { /* senza: le diapositive nell'ordine del file */ }
    const slides = [];
    const documentOffset = documentRef != null ? persist.get(documentRef) : undefined;
    const list = (documentOffset != null ? this.slideListIn(documentOffset) : null) ?? this.slideListIn(0);
    if (list) {
      list.forEach(([persistId, parts], index) => {
        const offset = persist.get(persistId);
        let drawing = [];
        if (offset != null) {
          try { drawing = this.slideTexts(offset); } catch { drawing = []; }
        }
        // Le caselle che ripetono il testo di un segnaposto (alcuni programmi lo scrivono in tutti e due i posti).
        slides.push({ number: index + 1, blocks: this.blocks([...parts, ...drawing.filter((d) => !parts.some((p) => p.text === d.text))]) });
      });
    } else {
      // Senza l'elenco: le diapositive nell'ordine in cui stanno nel file.
      let at = 0;
      for (;;) {
        const h = this.header(at);
        if (!h) break;
        if (h.type === 0x03EE) slides.push({ number: slides.length + 1, blocks: this.blocks(this.texts(at + 8, at + 8 + h.length)) });
        at += h.container && h.type !== 0x03EE ? 8 : 8 + h.length;
        if (slides.length >= 500) break;
      }
    }
    return { kind: 'slides', slides };
  }

  /** Dove sta ogni oggetto (persist id → posizione) e il riferimento del documento più recente. */
  persistDirectory() {
    const doc = this.doc;
    const user = this.cfb.stream('Current User');
    if (!user) return [new Map(), null];
    let edit = i32(user, 16);
    const out = new Map();
    let documentRef = null;
    let guard = 0;
    while (edit > 0 && guard++ < 1000) {
      const h = this.header(edit);
      if (!h || h.type !== 0x0FF5) break;
      const body = edit + 8;
      if (documentRef == null) documentRef = i32(doc, body + 16);
      const lastEdit = i32(doc, body + 8);
      const dirOffset = i32(doc, body + 12);
      const dir = this.header(dirOffset);
      if (!dir) break;
      if (dir.type === 0x1772) {
        let i = dirOffset + 8;
        const end = i + dir.length;
        while (i + 4 <= end) {
          const info = i32(doc, i);
          const firstId = info & 0xFFFFF;
          const count = (info >>> 20) & 0xFFF;
          i += 4;
          for (let k = 0; k < count; k++) {
            if (i + 4 > end) break;
            if (!out.has(firstId + k)) out.set(firstId + k, i32(doc, i));
            i += 4;
          }
        }
      }
      if (lastEdit === edit) break;
      edit = lastEdit;
    }
    return [out, documentRef];
  }

  /**
   * L'elenco delle diapositive (istanza 0 di SlideListWithText) nel documento che parte da `from`, o nel
   * primo che si trova da lì: per ogni diapositiva il riferimento e i testi dei segnaposto.
   */
  slideListIn(from) {
    let at = from;
    for (let steps = 0; steps < 100_000; steps++) {
      const h = this.header(at);
      if (!h) return null;
      if (h.type === 0x0FF0 && h.instance === 0) return this.slideList(at + 8, at + 8 + h.length);
      at += h.type === 0x03E8 ? 8 : 8 + h.length; // dentro al documento
    }
    return null;
  }

  slideList(from, to) {
    const doc = this.doc;
    const out = [];
    let type = 4;
    let at = from;
    while (at < to) {
      const h = this.header(at);
      if (!h) break;
      const body = at + 8;
      const parts = out[out.length - 1]?.[1];
      if (h.type === 0x03F3) out.push([i32(doc, body), []]);
      else if (h.type === 0x0F9F) type = i32(doc, body);
      else if (h.type === 0x0FA0) parts?.push({ type, text: utf16Text(doc, body, h.length), style: null });
      else if (h.type === 0x0FA8) parts?.push({ type, text: cp1252.decode(doc.subarray(body, body + h.length)), style: null });
      else if (h.type === 0x0FA1 && parts?.length) parts[parts.length - 1].style = doc.slice(body, body + h.length);
      at = body + h.length;
    }
    return out;
  }

  slideTexts(offset) {
    const h = this.header(offset);
    if (!h || h.type !== 0x03EE) return [];
    return this.texts(offset + 8, offset + 8 + h.length);
  }

  /** I testi delle caselle di testo (non dei segnaposto, già nell'elenco) dentro a un disegno. */
  texts(from, to) {
    const doc = this.doc;
    const out = [];
    let type = 4;
    let at = from;
    while (at < to) {
      const h = this.header(at);
      if (!h) break;
      const body = at + 8;
      if (h.container) { at = body; continue; }
      if (h.type === 0x0F9F) type = i32(doc, body);
      else if (h.type === 0x0FA0) out.push({ type, text: utf16Text(doc, body, h.length), style: null });
      else if (h.type === 0x0FA8) out.push({ type, text: cp1252.decode(doc.subarray(body, body + h.length)), style: null });
      else if (h.type === 0x0FA1 && out.length) out[out.length - 1].style = doc.slice(body, body + h.length);
      at = body + h.length;
    }
    return out;
  }

  /**
   * Le parti di un testo: titolo (tipi 0 e 6), corpo con o senza punti, o altro (2 sono le note, che non
   * si mostrano); con le proprietà dei paragrafi (`StyleTextPropAtom`) se ci sono.
   */
  blocks(parts) {
    const isTitle = (p) => p.type === 0 || p.type === 6;
    const ordered = [...parts.filter(isTitle), ...parts.filter((p) => !isTitle(p) && p.type !== 2)];
    const out = [];
    for (const part of ordered) {
      const title = isTitle(part);
      const bodyBullets = part.type === 1 || part.type === 7 || part.type === 8;
      let styles = [];
      if (part.style) {
        try { styles = paragraphStyles(part.style); } catch { styles = []; }
      }
      let offset = 0;
      for (const line of part.text.split('\r')) {
        // Le proprietà del paragrafo sono quelle del tratto che contiene il suo primo carattere.
        let covered = 0;
        const style = styles.find((s) => { covered += s.chars; return offset < covered; }) ?? null;
        offset += line.length + 1;
        const text = line.replace(/\u000B/g, '\n').replace(/^[ \u0000]+|[ \u0000]+$/g, '');
        if (isBlank(text)) continue;
        const bulleted = !title && (style?.bullet ?? bodyBullets);
        const level = bulleted ? style?.level ?? 0 : 0;
        out.push(paragraph([run({ text })], title ? 1 : 0, bulleted ? bulletFor(level) : null, level, style?.align ?? 'start'));
      }
    }
    return out;
  }
}

/** Le proprietà dei paragrafi (TextPFRun): quanti caratteri, livello, punto e allineamento. */
function paragraphStyles(data) {
  const out = [];
  let i = 0;
  while (has(data, i, 10) && out.length < 1000) {
    const count = i32(data, i);
    const level = clamp(u16(data, i + 4), 0, 8);
    const masks = i32(data, i + 6);
    i += 10;
    const on = (bit) => (masks & (1 << bit)) !== 0;
    let bullet = null;
    let align = null;
    if ((masks & 0xF) !== 0) {
      if (on(0)) bullet = (u16(data, i) & 1) !== 0;
      i += 2;
    }
    if (on(7)) i += 2;
    if (on(4)) i += 2;
    if (on(6)) i += 2;
    if (on(5)) i += 4;
    if (on(11)) {
      align = ({ 1: 'center', 2: 'end', 3: 'justify' })[u16(data, i)] ?? 'start';
      i += 2;
    }
    for (const bit of [12, 13, 14, 8, 10, 15]) if (on(bit)) i += 2;
    if (on(20)) i += 2 + (has(data, i, 2) ? u16(data, i) * 4 : 0);
    if (on(16)) i += 2;
    if ((masks & (7 << 17)) !== 0) i += 2;
    if (on(21)) i += 2;
    if (count <= 0) break;
    out.push({ chars: count, level, bullet, align });
  }
  return out;
}
