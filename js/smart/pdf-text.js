// Il testo di un PDF, per cercare date e importi nelle circolari: solo le lettere e l'ordine delle righe, non la grafica.
// Legge ciò che scrivono Word, LibreOffice, Google Documenti e le segreterie digitali. Un PDF fatto di scansioni non ha
// testo e uno protetto non si legge: in quei casi il risultato è vuoto. Da `PdfText.kt` di BCW per Android.

import { inflate } from './inflate.js';

const MAX_PAGES = 15;
const MAX_TEXT = 60_000;
const MAX_STREAM = 20_000_000;

const ascii = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const OBJ = ascii('obj');
const STREAM = ascii('stream');
const END_STREAM = ascii('endstream');
const TRAILER = ascii('trailer');
/** I segni degli elenchi di Word e LibreOffice (caratteri Symbol e Wingdings). */
const symbolFonts = /[\ue000-\uf8ff]/g;
const bullet = /^(?:[•●▪◦·–-]|\d{1,2}[.)]|[a-z]\)) /;
const accents = { grave: '\u0300', acute: '\u0301', circumflex: '\u0302', tilde: '\u0303', dieresis: '\u0308' };
const glyphs = {
  space: ' ', nbspace: ' ', period: '.', comma: ',', colon: ':', semicolon: ';', hyphen: '-', endash: '–', emdash: '—', slash: '/',
  parenleft: '(', parenright: ')', quoteright: '’', quoteleft: '‘', quotesingle: "'", quotedblleft: '“', quotedblright: '”', quotedbl: '"',
  zero: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9',
  Euro: '€', euro: '€', degree: '°', ordmasculine: 'º', ordfeminine: 'ª', at: '@', percent: '%', bullet: '•', ellipsis: '…', underscore: '_',
  fi: 'fi', fl: 'fl', ff: 'ff', exclam: '!', question: '?', plus: '+', equal: '=', ampersand: '&', guillemotleft: '«', guillemotright: '»',
};

/** Il testo, o vuoto se il file non è un PDF, è protetto, è fatto di sole immagini o è rovinato. */
export function pdfText(data) {
  try {
    return new PdfText(data).read();
  } catch (e) {
    if (e instanceof RangeError || e instanceof TypeError) return '';
    throw e;
  }
}

// MARK: - Oggetti
// Numeri, `null` e `true`/`false` sono quelli di JavaScript, i testi `Uint8Array`, gli elenchi `Array`, i dizionari `Map`.

class Name { constructor(value) { this.value = value; } }
class Ref { constructor(id) { this.id = id; } }
class Operator { constructor(value) { this.value = value; } }
class Stream { constructor(dict, bytes) { this.dict = dict; this.bytes = bytes; } }
const END = Symbol('fine');

const isSpace = (c) => c === 0 || c === 9 || c === 10 || c === 12 || c === 13 || c === 32;
const delimiters = new Set(ascii('()<>[]{}/%'));
const code = (c) => c.charCodeAt(0);
const latin = (bytes, from, to) => String.fromCharCode(...bytes.subarray(from, to));
const nameOf = (v) => (v instanceof Name ? v.value : null);
const isRefSign = (v) => v instanceof Operator && v.value === 'R';

/** Legge numeri, testi, nomi, elenchi e dizionari da un pezzo di file. */
class Reader {
  constructor(bytes, at = 0, end = bytes.length) {
    this.b = bytes;
    this.at = at;
    this.end = end;
  }

  get peek() { return this.at < this.end ? this.b[this.at] : -1; }

  skipSpace() {
    while (this.at < this.end) {
      const c = this.peek;
      if (isSpace(c)) this.at += 1;
      else if (c === code('%')) while (this.at < this.end && this.peek !== 10 && this.peek !== 13) this.at += 1;
      else return;
    }
  }

  word() {
    const start = this.at;
    while (this.at < this.end && this.at - start < 10_000 && !isSpace(this.peek) && !delimiters.has(this.peek)) this.at += 1;
    return latin(this.b, start, this.at);
  }

  next(depth = 0) {
    this.skipSpace();
    if (this.at >= this.end || depth > 40) return END;
    const c = String.fromCharCode(this.peek);
    if (c === '/') {
      this.at += 1;
      return new Name(this.word().replace(/#([0-9A-Fa-f]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16))));
    }
    if (c === '(') return this.text();
    if (c === '[') {
      this.at += 1;
      const list = [];
      for (;;) {
        this.skipSpace();
        if (this.at >= this.end) return list;
        if (this.peek === code(']')) {
          this.at += 1;
          return list;
        }
        const v = this.next(depth + 1);
        if (v === END) return list;
        if (isRefSign(v) && list.length >= 2) {
          list.pop();
          list.push(new Ref(list.pop()));
        } else list.push(v);
      }
    }
    if (c === '<') {
      this.at += 1;
      if (this.peek === code('<')) {
        this.at += 1;
        return this.dictionary(depth);
      }
      let digits = '';
      while (this.at < this.end && this.peek !== code('>')) {
        const d = String.fromCharCode(this.peek);
        if (/[0-9A-Fa-f]/.test(d)) digits += d;
        this.at += 1;
      }
      this.at += 1;
      if (digits.length % 2) digits += '0';
      return Uint8Array.from({ length: digits.length / 2 }, (_, i) => parseInt(digits.slice(i * 2, i * 2 + 2), 16));
    }
    if (')]>{}'.includes(c)) {
      this.at += 1;
      return new Operator(c);
    }
    const w = this.word();
    if (!w) {
      this.at += 1;
      return new Operator('');
    }
    if (/^[-+]?(?:\d+\.?\d*|\.\d+)$/.test(w)) return Number(w);
    return w === 'true' ? true : w === 'false' ? false : w === 'null' ? null : new Operator(w);
  }

  dictionary(depth) {
    const map = new Map();
    let pending = [];
    let key = null;
    const close = () => {
      if (key != null) map.set(key, pending.length >= 3 && isRefSign(pending[pending.length - 1]) ? new Ref(pending[pending.length - 3]) : pending[0] ?? null);
      pending = [];
    };
    for (;;) {
      this.skipSpace();
      if (this.at >= this.end) break;
      if (this.peek === code('>')) {
        this.at = Math.min(this.at + 2, this.end);
        break;
      }
      const v = this.next(depth + 1);
      if (v === END) break;
      // Un nome è una chiave, a meno che non sia il valore di quella prima.
      if (v instanceof Name && (key == null || pending.length)) {
        close();
        key = v.value;
      } else pending.push(v);
    }
    close();
    return map;
  }

  text() {
    this.at += 1;
    const out = [];
    let open = 1;
    const escapes = { n: 10, r: 13, t: 9, b: 8, f: 12 };
    const isOctal = (c) => c >= 48 && c <= 55;
    while (this.at < this.end) {
      let c = this.b[this.at++];
      if (c === code('(')) open += 1;
      else if (c === code(')')) {
        open -= 1;
        if (!open) break;
      } else if (c === code('\\')) {
        c = this.peek;
        this.at += 1;
        const letter = String.fromCharCode(c);
        if (c === 13) {
          if (this.peek === 10) this.at += 1;
          continue;
        }
        if (c === 10) continue;
        if (letter in escapes) c = escapes[letter];
        else if (isOctal(c)) {
          c -= 48;
          for (let i = 0; i < 2 && isOctal(this.peek); i += 1) c = c * 8 + this.b[this.at++] - 48;
        }
      }
      out.push(c & 0xFF);
    }
    return Uint8Array.from(out);
  }
}

/** Prima `a`, poi `b`. */
const then = (a, b) => [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3], a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5]];
const identity = [1, 0, 0, 1, 0, 0];
const shift = (x, y) => [1, 0, 0, 1, x, y];

class PdfText {
  constructor(data) {
    this.data = data;
    this.objects = new Map();
    this.root = null;
    this.isEncrypted = false;
    this.fonts = new Map();
  }

  resolve(v) {
    let x = v;
    for (let i = 0; i < 8 && x instanceof Ref; i += 1) x = this.objects.get(x.id) ?? null;
    return x instanceof Ref ? null : x;
  }

  dict(v) {
    const x = this.resolve(v);
    return x instanceof Stream ? x.dict : x instanceof Map ? x : null;
  }

  list(v) {
    const x = this.resolve(v);
    return Array.isArray(x) ? x : [];
  }

  number(v) {
    const x = this.resolve(v);
    return typeof x === 'number' ? x : null;
  }

  name(v) { return nameOf(this.resolve(v)); }

  find(what, from, to = this.data.length) {
    for (let i = this.data.indexOf(what[0], from); i >= 0 && i <= to - what.length; i = this.data.indexOf(what[0], i + 1)) {
      if (what.every((b, k) => this.data[i + k] === b)) return i;
    }
    return -1;
  }

  /**
   * Gli oggetti si trovano scorrendo il file e non dall'indice in fondo: così si leggono anche i PDF firmati (dentro a
   * un `.p7m`), quelli con l'indice rovinato e quelli aggiornati più volte (vale l'ultima versione).
   */
  load() {
    const { data } = this;
    const packed = [];
    const noteTrailer = (d) => {
      if (d.get('Root')) this.root = d.get('Root');
      if (d.get('Encrypt') != null) this.isEncrypted = true;
    };
    let at = 0;
    for (let i = this.find(OBJ, at); i >= 0; i = this.find(OBJ, at)) {
      at = i + 3;
      // "12 0 obj": prima il numero dell'oggetto, poi la revisione.
      const m = /(\d{1,10})[ \n\r\t]+\d{1,10}[ \n\r\t]*$/.exec(latin(data, Math.max(0, i - 40), i));
      if (!m) continue;
      const id = Number(m[1]);
      const reader = new Reader(data, i + 3);
      const value = reader.next();
      reader.skipSpace();
      if (value instanceof Map && this.find(STREAM, reader.at, reader.at + 6) === reader.at) {
        let from = reader.at + 6;
        if (data[from] === 13) from += 1;
        if (data[from] === 10) from += 1;
        const length = value.get('Length');
        let to = typeof length === 'number' && from + length <= data.length && this.find(END_STREAM, from + length, Math.min(from + length + 20, data.length)) >= 0
          ? from + length : this.find(END_STREAM, from);
        if (to < 0) to = data.length;
        const stream = new Stream(value, data.subarray(from, to));
        this.objects.set(id, stream);
        const type = nameOf(value.get('Type'));
        if (type === 'ObjStm') packed.push(stream);
        else if (type === 'XRef') noteTrailer(value);
        at = to;
      } else {
        this.objects.set(id, value);
        at = Math.max(at, reader.at);
      }
    }
    at = 0;
    for (let i = this.find(TRAILER, at); i >= 0; i = this.find(TRAILER, at)) {
      at = i + 7;
      const d = new Reader(data, at).next();
      if (d instanceof Map) noteTrailer(d);
    }
    if (this.isEncrypted) return;
    for (const s of packed) {
      const bytes = this.decode(s);
      const n = this.number(s.dict.get('N'));
      const first = this.number(s.dict.get('First'));
      if (!bytes || n == null || first == null) continue;
      const header = new Reader(bytes, 0, Math.min(first, bytes.length));
      for (let i = 0; i < n; i += 1) {
        const id = header.next();
        const offset = header.next();
        if (id === END || offset === END) break;
        if (typeof id === 'number' && typeof offset === 'number' && first + offset < bytes.length) this.objects.set(id, new Reader(bytes, first + offset).next());
      }
    }
  }

  decode(s) {
    let { bytes } = s;
    const filter = this.resolve(s.dict.get('Filter'));
    const filters = Array.isArray(filter) ? filter.map((f) => this.name(f)) : filter instanceof Name ? [filter.value] : [];
    const parms = this.resolve(s.dict.get('DecodeParms'));
    const params = Array.isArray(parms) ? parms.map((p) => this.dict(p)) : [this.dict(parms)];
    for (const [i, f] of filters.entries()) {
      if (f === 'FlateDecode' || f === 'Fl') bytes = this.unpredict(inflate(bytes, MAX_STREAM), params[i]);
      else if (f === 'ASCIIHexDecode' || f === 'AHx') bytes = new Reader(Uint8Array.from([code('<'), ...bytes])).next();
      else if (f === 'ASCII85Decode' || f === 'A85') bytes = ascii85(bytes);
      // Immagini e compressioni che non servono per il testo.
      else return null;
    }
    return bytes;
  }

  unpredict(bytes, params) {
    const param = (key, normal) => this.number(params?.get(key)) ?? normal;
    if (param('Predictor', 1) < 10) return bytes;
    const pixel = Math.max(1, Math.floor(param('Colors', 1) * param('BitsPerComponent', 8) / 8));
    const row = param('Columns', 1) * pixel;
    if (!(row >= 1 && row <= 100_000)) return bytes;
    const rows = Math.floor(bytes.length / (row + 1));
    const out = new Uint8Array(rows * row);
    for (let r = 0; r < rows; r += 1) {
      const type = bytes[r * (row + 1)];
      for (let c = 0; c < row; c += 1) {
        const a = c >= pixel ? out[r * row + c - pixel] : 0;
        const b = r > 0 ? out[(r - 1) * row + c] : 0;
        const d = r > 0 && c >= pixel ? out[(r - 1) * row + c - pixel] : 0;
        let guess = 0;
        if (type === 1) guess = a;
        else if (type === 2) guess = b;
        else if (type === 3) guess = (a + b) >> 1;
        else if (type === 4) {
          const p = a + b - d;
          const [pa, pb, pd] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - d)];
          guess = pa <= pb && pa <= pd ? a : pb <= pd ? b : d;
        }
        out[r * row + c] = bytes[r * (row + 1) + 1 + c] + guess;
      }
    }
    return out;
  }

  // MARK: Pagine

  pages() {
    const out = [];
    const seen = new Set();
    const walk = (node, inherited, depth) => {
      const d = this.dict(node);
      if (!d || depth > 30 || out.length >= MAX_PAGES || seen.has(d)) return;
      seen.add(d);
      const resources = this.dict(d.get('Resources')) ?? inherited;
      const kids = this.list(d.get('Kids'));
      if (kids.length) for (const k of kids) walk(k, resources, depth + 1);
      else if (d.get('Contents') != null) out.push([d, resources]);
    };
    walk(this.dict(this.root)?.get('Pages'), null, 0);
    if (!out.length) {
      for (const id of [...this.objects.keys()].sort((a, b) => a - b)) {
        const d = this.dict(this.objects.get(id));
        if (d && this.name(d.get('Type')) === 'Page') out.push([d, this.dict(d.get('Resources'))]);
      }
    }
    return out.slice(0, MAX_PAGES);
  }

  fontOf(d) {
    if (!this.fonts.has(d)) this.fonts.set(d, new Font(this, d));
    return this.fonts.get(d);
  }

  run(content, resources, start, lines, depth) {
    const fontList = this.dict(resources?.get('Font'));
    const r = new Reader(content);
    let args = [];
    let ctm = start;
    const saved = [];
    let text = identity;
    let line = identity;
    let font = null;
    let size = 0;
    let leading = 0;
    let charSpace = 0;
    let wordSpace = 0;
    let scale = 1;
    const n = (i) => (typeof args[i] === 'number' ? args[i] : 0);
    const move = (x, y) => { line = then(shift(x, y), line); text = line; };
    const show = (bytes) => {
      if (!font || !(bytes instanceof Uint8Array)) return;
      const read = font.read(bytes);
      const out = read.map((c) => c.text).join('');
      const advance = read.reduce((s, c) => s + (c.width / 1000 * size + charSpace + (c.isSpace ? wordSpace : 0)) * scale, 0);
      const from = then(text, ctm);
      const height = Math.abs(size * from[3]) > 0.1 ? Math.abs(size * from[3]) : Math.abs(size * from[1]);
      text = then(shift(advance, 0), text);
      const to = then(text, ctm);
      const last = lines[lines.length - 1];
      if (last && Math.abs(last.y - from[5]) < Math.max(last.size, height) * 0.45 && from[4] >= last.endX - height * 1.5) {
        if (from[4] - last.endX > height * 0.18 && !last.text.endsWith(' ') && !out.startsWith(' ')) last.text += ' ';
        last.text += out;
        last.endX = to[4];
      } else if (out.trim()) lines.push({ y: from[5], size: height, endX: to[4], text: out });
    };
    const last = () => args[args.length - 1];
    const commands = {
      q: () => saved.push(ctm),
      Q: () => { if (saved.length) ctm = saved.pop(); },
      cm: () => { ctm = then([n(0), n(1), n(2), n(3), n(4), n(5)], ctm); },
      BT: () => { text = identity; line = identity; },
      Tf: () => {
        size = n(1);
        const d = this.dict(fontList?.get(nameOf(args[0])));
        font = d ? this.fontOf(d) : null;
      },
      Td: () => move(n(0), n(1)),
      TD: () => { leading = -n(1); move(n(0), n(1)); },
      Tm: () => { line = [n(0), n(1), n(2), n(3), n(4), n(5)]; text = line; },
      'T*': () => move(0, -leading),
      TL: () => { leading = n(0); },
      Tc: () => { charSpace = n(0); },
      Tw: () => { wordSpace = n(0); },
      Tz: () => { scale = n(0) / 100; },
      Tj: () => show(last()),
      "'": () => { move(0, -leading); show(last()); },
      '"': () => { wordSpace = n(0); charSpace = n(1); move(0, -leading); show(last()); },
      TJ: () => {
        for (const x of Array.isArray(last()) ? last() : []) {
          if (typeof x === 'number') text = then(shift(-x / 1000 * size * scale, 0), text);
          else show(x);
        }
      },
      Do: () => {
        const form = depth < 5 ? this.resolve(this.dict(resources?.get('XObject'))?.get(nameOf(last()))) : null;
        if (!(form instanceof Stream) || this.name(form.dict.get('Subtype')) !== 'Form') return;
        const bytes = this.decode(form);
        const m = this.list(form.dict.get('Matrix')).map((v) => this.number(v)).filter((v) => v != null);
        if (bytes) this.run(bytes, this.dict(form.dict.get('Resources')) ?? resources, m.length === 6 ? then(m, ctm) : ctm, lines, depth + 1);
      },
      // Un'immagine scritta dentro alla pagina: i suoi byte non sono comandi.
      ID: () => {
        let p = r.at;
        while (p + 2 < content.length && !(content[p] === 69 && content[p + 1] === 73 && content[p + 2] <= 32 && p > 0 && content[p - 1] <= 32)) p += 1;
        r.at = Math.min(p + 2, content.length);
      },
    };
    for (let v = r.next(); v !== END; v = r.next()) {
      if (v instanceof Operator) {
        if (Object.hasOwn(commands, v.value)) commands[v.value]();
        args = [];
      } else {
        args.push(v);
        if (args.length > 4000) args = [];
      }
    }
  }

  read() {
    this.load();
    if (this.isEncrypted) return '';
    let out = '';
    for (const [page, resources] of this.pages()) {
      const contents = this.resolve(page.get('Contents'));
      const lines = [];
      const bytes = (Array.isArray(contents) ? contents.map((c) => this.resolve(c)) : [contents]).filter((s) => s instanceof Stream).map((s) => this.decode(s)).filter(Boolean);
      const all = new Uint8Array(bytes.reduce((s, b) => s + b.length + 1, 0));
      let at = 0;
      for (const b of bytes) {
        all.set(b, at);
        at += b.length + 1;
      }
      this.run(all, resources, identity, lines, 0);
      // Chi scrive le righe fuori ordine (tabelle, intestazioni) le ritrova dall'alto in basso.
      const jumps = lines.filter((l, i) => i > 0 && l.y > lines[i - 1].y + 1).length;
      const text = paragraphs(jumps > Math.floor(lines.length / 5) ? [...lines].sort((a, b) => b.y - a.y) : lines);
      if (text.trim()) out += `${text}\n`;
      if (out.length > MAX_TEXT) break;
    }
    return out.trim();
  }
}

/** Da codici a lettere, con la larghezza di ognuno (in millesimi del corpo). */
class Font {
  constructor(pdf, d) {
    this.composite = pdf.name(d.get('Subtype')) === 'Type0';
    this.unicode = new Map();
    this.codeBytes = this.composite ? 2 : 1;
    this.widths = new Map();
    this.defaultWidth = this.composite ? 1000 : 500;
    const decoded = (charset) => [...new TextDecoder(charset).decode(Uint8Array.from({ length: 256 }, (_, i) => i))];
    this.simple = decoded('windows-1252');
    const map = pdf.resolve(d.get('ToUnicode'));
    const bytes = map instanceof Stream ? pdf.decode(map) : null;
    if (bytes) this.readMap(bytes);
    if (this.composite) {
      const child = pdf.dict(pdf.list(d.get('DescendantFonts'))[0]);
      this.defaultWidth = pdf.number(child?.get('DW')) ?? 1000;
      const w = pdf.list(child?.get('W')).map((v) => pdf.resolve(v));
      for (let i = 0; i + 1 < w.length;) {
        if (typeof w[i] !== 'number') break;
        if (Array.isArray(w[i + 1])) {
          w[i + 1].forEach((v, k) => { if (pdf.number(v) != null) this.widths.set(w[i] + k, pdf.number(v)); });
          i += 2;
        } else {
          if (typeof w[i + 1] !== 'number' || typeof w[i + 2] !== 'number') break;
          for (let k = w[i]; k <= Math.min(w[i + 1], w[i] + 5000); k += 1) this.widths.set(k, w[i + 2]);
          i += 3;
        }
      }
      return;
    }
    const first = pdf.number(d.get('FirstChar')) ?? 0;
    pdf.list(d.get('Widths')).forEach((v, k) => { if (pdf.number(v) != null) this.widths.set(first + k, pdf.number(v)); });
    const encoding = pdf.resolve(d.get('Encoding'));
    const details = encoding instanceof Map ? encoding : null;
    if ((nameOf(encoding) ?? pdf.name(details?.get('BaseEncoding'))) === 'MacRomanEncoding') this.simple = decoded('macintosh');
    let at = 0;
    for (const v of pdf.list(details?.get('Differences'))) {
      const x = pdf.resolve(v);
      if (typeof x === 'number') at = x;
      else if (x instanceof Name) {
        const letter = at >= 0 && at <= 255 ? glyph(x.value) : null;
        if (letter) this.simple[at] = letter;
        at += 1;
      }
    }
  }

  readMap(bytes) {
    const r = new Reader(bytes);
    let stack = [];
    const number = (v) => (v instanceof Uint8Array ? v.reduce((n, x) => n * 256 + x, 0) : null);
    const string = (v) => (v instanceof Uint8Array ? new TextDecoder('utf-16be').decode(v) : null);
    for (let v = r.next(); v !== END; v = r.next()) {
      if (!(v instanceof Operator)) {
        stack.push(v);
        continue;
      }
      if (v.value === 'endcodespacerange') {
        const last = stack[stack.length - 1];
        if (last instanceof Uint8Array) this.codeBytes = Math.min(4, Math.max(1, last.length));
      } else if (v.value === 'endbfchar') {
        for (let i = 0; i + 1 < stack.length; i += 2) {
          const c = number(stack[i]);
          const s = string(stack[i + 1]);
          if (c != null && s != null) this.unicode.set(c, s);
        }
      } else if (v.value === 'endbfrange') {
        for (let i = 0; i + 2 < stack.length; i += 3) {
          const from = number(stack[i]);
          const to = number(stack[i + 1]);
          const target = stack[i + 2];
          if (from == null || to == null) continue;
          if (Array.isArray(target)) target.forEach((t, k) => { if (string(t) != null) this.unicode.set(from + k, string(t)); });
          else {
            const s = string(target);
            if (s) for (let k = from; k <= Math.min(to, from + 65535); k += 1) this.unicode.set(k, s.slice(0, -1) + String.fromCharCode(s.charCodeAt(s.length - 1) + k - from));
          }
        }
      }
      // "begin…" ha davanti quante righe seguono: non è un dato.
      stack = [];
    }
  }

  /** `[{ text, width, isSpace }]`. */
  read(bytes) {
    const out = [];
    for (let i = 0; i < bytes.length; i += this.codeBytes) {
      const own = bytes.subarray(i, i + this.codeBytes);
      const c = own.reduce((n, x) => n * 256 + x, 0);
      out.push({
        text: this.unicode.get(c) ?? (this.codeBytes === 1 && !this.composite ? this.simple[c] : ''),
        width: this.widths.get(c) ?? this.defaultWidth, isSpace: own.length === 1 && c === 32,
      });
    }
    return out;
  }
}

function glyph(name) {
  if (name.length === 1) return name;
  if (Object.hasOwn(glyphs, name)) return glyphs[name];
  const m = /^uni([0-9A-Fa-f]{4})/.exec(name);
  if (m) return String.fromCharCode(parseInt(m[1], 16));
  // "agrave", "Eacute": la lettera e il suo accento.
  return Object.hasOwn(accents, name.slice(1)) ? `${name[0]}${accents[name.slice(1)]}`.normalize('NFC') : null;
}

function ascii85(bytes) {
  const out = [];
  let value = 0;
  let n = 0;
  const write = (howMany) => { for (let k = 0; k < howMany; k += 1) out.push(Math.floor(value / 256 ** (3 - k)) & 0xFF); };
  for (const c of bytes) {
    if (c === code('~')) break;
    if (c === code('z') && !n) out.push(0, 0, 0, 0);
    else if (c >= 33 && c <= 117) {
      value = value * 85 + (c - 33);
      n += 1;
      if (n === 5) {
        write(4);
        value = 0;
        n = 0;
      }
    }
  }
  if (n > 1) {
    for (let i = n; i < 5; i += 1) value = value * 85 + 84;
    write(n - 1);
  }
  return Uint8Array.from(out);
}

/** Le righe di una pagina riunite in paragrafi: a capo solo dove finisce una frase o c'è più spazio. */
function paragraphs(lines) {
  const longest = Math.max(0, ...lines.map((l) => l.text.length));
  let out = '';
  let before = null;
  for (const l of lines) {
    const t = l.text.replace(/[ \t\u00a0]+/g, ' ').replace(symbolFonts, '•').trim();
    if (!t) continue;
    if (before) {
      const gap = before.y - l.y;
      const previous = before.text.trimEnd();
      const breaks = gap < -1 || gap > Math.max(before.size, l.size) * 2.1 || /[.:;]$/.test(previous) || previous.length < longest * 0.55 || bullet.test(t);
      if (breaks) out += '\n';
      // Una parola spezzata a fine riga.
      else if (previous.endsWith('-') && out.endsWith('-') && /^\p{Ll}/u.test(t)) out = out.slice(0, -1);
      else out += ' ';
    }
    out += t;
    before = l;
  }
  return out;
}
