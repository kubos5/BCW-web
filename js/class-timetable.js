// Orario esportato da Class Timetable (https://apps.apple.com/app/id425121147), un'altra app per
// l'orario (4.1, come `ClassTimetableImport.swift` dell'app, richiesta dell'utente). Il file
// `.timetable` è uno ZIP con dentro `Events.xml`, una property list; le versioni più vecchie (e altri
// programmi che li scrivono, come classcharts-to-classtimetable) salvano direttamente la property
// list, senza ZIP, in XML o binaria. Dentro:
// - `WeekEvents`: le lezioni, con `dayNum` (0 = lunedì), `weekNum` (settimana della rotazione, da 0),
//   `time` ed `endTime` (secondi dalla mezzanotte), `title` e, facoltativo, `info` (testo libero, di
//   solito aula o docente: in BCW diventa la nota che vale ogni settimana);
// - `Settings`: `NumberOfWeeks` (settimane della rotazione), `WeekendDaysAreActive`, `ColorSettings`
//   (per ogni titolo il colore come `[rosso, verde, blu]` da 0 a 1), `SelectedWeek` e
//   `SelectedWeekUpdateDate` (la settimana in corso e da quando);
// - `TaskEvents`, `TaskCategories` e `Attachments` (compiti e allegati di Class Timetable): non
//   servono, i compiti arrivano da Classeviva.

import { makeEntry, normalized, roundHalfAway } from './timetable.js';
import { daysBetween, startOfDay, startOfWeek } from './util.js';

export const ClassTimetableError = {
  notATimetable: 'Il file scelto non è un orario di Class Timetable.',
  empty: "L'orario di Class Timetable è vuoto.",
};

/**
 * Legge un file `.timetable` (ZIP con `Events.xml`, oppure la property list da sola, XML o binaria).
 * Restituisce `{ events, weeks, colors, currentWeek }`; con un file che non è un orario lancia un
 * errore con il messaggio da mostrare.
 */
export async function readClassTimetable(input, now = new Date()) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  let plist = bytes;
  if (startsWith(bytes, [0x50, 0x4B, 0x03, 0x04])) {
    plist = await zipFile(bytes, (name) => {
      const file = name.split('/').pop().toLowerCase();
      return !name.startsWith('__MACOSX') && (file === 'events.xml' || file.endsWith('.plist'));
    });
    if (!plist) throw new Error(ClassTimetableError.notATimetable);
  }
  let root = null;
  try {
    root = parsePropertyList(plist);
  } catch {
    root = null;
  }
  const list = root?.WeekEvents;
  if (!isObject(root) || !Array.isArray(list)) throw new Error(ClassTimetableError.notATimetable);
  const settings = isObject(root.Settings) ? root.Settings : {};

  const events = [];
  for (const item of list) {
    if (!isObject(item)) continue;
    const day = number(item.dayNum);
    const start = number(item.time);
    if (day == null || start == null) continue;
    const weekday = Math.trunc(day) + 1;
    const startMinute = roundHalfAway(start / 60);
    // Senza fine: un'ora, come in Class Timetable.
    const endValue = number(item.endTime);
    const endMinute = endValue != null ? roundHalfAway(endValue / 60) : startMinute + 60;
    if (weekday < 1 || weekday > 7 || startMinute < 0 || startMinute >= 24 * 60) continue;
    events.push({
      week: Math.max(0, Math.trunc(number(item.weekNum) ?? 0)),
      weekday,
      start: startMinute,
      end: Math.min(24 * 60, Math.max(startMinute + 5, endMinute)),
      title: typeof item.title === 'string' ? item.title.trim() : '',
      info: typeof item.info === 'string' ? item.info.trim() : '',
    });
  }
  if (!events.length) throw new Error(ClassTimetableError.empty);

  const colors = new Map();
  const colorSettings = isObject(settings.ColorSettings) ? settings.ColorSettings : {};
  for (const [title, value] of Object.entries(colorSettings)) {
    if (!Array.isArray(value) || value.length < 3) continue;
    const rgb = value.slice(0, 3).map(number);
    if (rgb.some((c) => c == null)) continue;
    const [r, g, b] = rgb.map((c) => roundHalfAway(Math.min(Math.max(c, 0), 1) * 255));
    colors.set(title, (r << 16) | (g << 8) | b);
  }

  const weeks = Math.max(1, Math.trunc(number(settings.NumberOfWeeks) ?? 1), Math.max(...events.map((e) => e.week)) + 1);
  // La settimana in corso: quella scelta in Class Timetable, più le settimane passate da allora.
  let current = Math.trunc(number(settings.SelectedWeek) ?? 0);
  const since = date(settings.SelectedWeekUpdateDate);
  if (weeks > 1 && since) {
    const elapsed = Math.floor(daysBetween(startOfWeek(since), startOfDay(now)) / 7);
    current += Math.max(0, elapsed);
  }
  return { events, weeks, colors, currentWeek: ((current % weeks) + weeks) % weeks };
}

/**
 * Le lezioni di una settimana della rotazione come eventi di BCW, con o senza i colori di Class
 * Timetable. L'informazione aggiuntiva diventa la nota che vale ogni settimana.
 */
export function classTimetableEntries(file, week, includingColors) {
  return file.events.filter((e) => e.week === week)
    .sort((a, b) => (a.weekday - b.weekday) || (a.start - b.start))
    .map((e) => {
      const color = includingColors ? classTimetableColor(file, e.title) : null;
      return makeEntry({
        weekday: e.weekday, start: e.start, end: e.end, title: e.title, note: e.info,
        color: color != null ? { type: 'custom', hex: color } : null,
      });
    });
}

/** Colore di un titolo: quello esatto, altrimenti uno con lo stesso nome a meno di maiuscole e accenti. */
export function classTimetableColor(file, title) {
  if (file.colors.has(title)) return file.colors.get(title);
  const key = normalized(title);
  for (const [name, color] of file.colors) if (normalized(name) === key) return color;
  return null;
}

// MARK: - Valori

const isObject = (v) => v != null && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date) && !(v instanceof Uint8Array);

function number(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'string' && value.trim()) {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function date(value) {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value !== 'string') return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

function startsWith(bytes, prefix) {
  return bytes.length >= prefix.length && prefix.every((b, i) => bytes[i] === b);
}

// MARK: - Property list

/** Property list XML o binaria (`bplist00`). */
export function parsePropertyList(bytes) {
  if (startsWith(bytes, [0x62, 0x70, 0x6C, 0x69, 0x73, 0x74, 0x30, 0x30])) return parseBinaryPlist(bytes);
  const text = new TextDecoder('utf-8').decode(bytes);
  if (!/<plist[\s>]/.test(text)) return null;
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) return null;
  const first = doc.documentElement?.firstElementChild;
  return first ? xmlValue(first, 0) : null;
}

function xmlValue(el, depth) {
  if (depth > 64) return null;
  switch (el.tagName) {
    case 'dict': {
      const out = {};
      const children = [...el.children];
      for (let i = 0; i < children.length; i++) {
        if (children[i].tagName !== 'key' || !children[i + 1]) continue;
        out[children[i].textContent] = xmlValue(children[i + 1], depth + 1);
        i += 1;
      }
      return out;
    }
    case 'array': return [...el.children].map((child) => xmlValue(child, depth + 1));
    case 'string': return el.textContent;
    case 'integer': return Number.parseInt(el.textContent.trim(), 10);
    case 'real': return Number.parseFloat(el.textContent.trim());
    case 'true': return true;
    case 'false': return false;
    case 'date': return date(el.textContent.trim());
    default: return null;
  }
}

/** Property list binaria: tabella degli oggetti in fondo al file, riferimenti per indice. */
function parseBinaryPlist(bytes) {
  const size = bytes.length;
  if (size < 8 + 32) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const uint = (position, length) => {
    if (position < 0 || position + length > size) throw new RangeError('plist');
    let value = 0;
    for (let i = 0; i < length; i++) value = value * 256 + bytes[position + i];
    return value;
  };
  const trailer = size - 32;
  const offsetSize = bytes[trailer + 6];
  const refSize = bytes[trailer + 7];
  const count = uint(trailer + 8, 8);
  const top = uint(trailer + 16, 8);
  const table = uint(trailer + 24, 8);
  if (!offsetSize || !refSize || top >= count) return null;
  const utf16 = new TextDecoder('utf-16be');
  const latin = new TextDecoder('latin1');

  const parse = (index, depth) => {
    if (depth > 64 || index >= count) throw new RangeError('plist');
    const position = uint(table + index * offsetSize, offsetSize);
    if (position >= size) throw new RangeError('plist');
    const marker = bytes[position];
    const type = marker >> 4;
    const info = marker & 0x0F;
    // Lunghezza di stringhe, dati e raccolte: nel marcatore, o in un intero che segue (0xF).
    const length = () => {
      if (info !== 0x0F) return [info, position + 1];
      const bytesOfLength = 1 << (bytes[position + 1] & 0x0F);
      return [uint(position + 2, bytesOfLength), position + 2 + bytesOfLength];
    };
    switch (type) {
      case 0x0: return info === 0x8 ? false : info === 0x9 ? true : null;
      case 0x1: {
        const n = 1 << info;
        if (n === 8) return Number(view.getBigInt64(position + 1));
        return uint(position + 1, Math.min(n, 8));
      }
      case 0x2: return (1 << info) === 4 ? view.getFloat32(position + 1) : view.getFloat64(position + 1);
      // Secondi dal 1° gennaio 2001.
      case 0x3: return new Date(978_307_200_000 + view.getFloat64(position + 1) * 1000);
      case 0x4: {
        const [n, start] = length();
        return bytes.slice(start, start + n);
      }
      case 0x5: {
        const [n, start] = length();
        return latin.decode(bytes.subarray(start, start + n));
      }
      case 0x6: {
        const [n, start] = length();
        return utf16.decode(bytes.subarray(start, start + 2 * n));
      }
      case 0x8: return uint(position + 1, info + 1);
      case 0xA: case 0xC: {
        const [n, start] = length();
        return Array.from({ length: n }, (_, i) => parse(uint(start + i * refSize, refSize), depth + 1));
      }
      case 0xD: {
        const [n, start] = length();
        const out = {};
        for (let i = 0; i < n; i++) {
          const key = parse(uint(start + i * refSize, refSize), depth + 1);
          out[String(key)] = parse(uint(start + (n + i) * refSize, refSize), depth + 1);
        }
        return out;
      }
      default: return null;
    }
  };
  return parse(top, 0);
}

// MARK: - ZIP

/**
 * Lettore minimo di archivi ZIP (i file `.timetable`): trova un file dalla directory centrale e lo
 * estrae, se è salvato così com'è o compresso con DEFLATE (`DecompressionStream`). Niente
 * cifratura né ZIP64: non servono.
 */
async function zipFile(bytes, matches) {
  const u16 = (o) => bytes[o] | (bytes[o + 1] << 8);
  const u32 = (o) => (u16(o) | (u16(o + 2) << 16)) >>> 0;
  if (bytes.length < 22) return null;
  // Fine della directory centrale: in fondo, prima di un eventuale commento (al massimo 64 KB).
  let end = -1;
  for (let offset = bytes.length - 22; offset >= Math.max(0, bytes.length - 22 - 65_535); offset--) {
    if (u32(offset) === 0x06054B50) {
      end = offset;
      break;
    }
  }
  if (end < 0) return null;
  let position = u32(end + 16);
  const total = u16(end + 10);
  const decoder = new TextDecoder('utf-8');
  for (let i = 0; i < total; i++) {
    if (position + 46 > bytes.length || u32(position) !== 0x02014B50) return null;
    const flags = u16(position + 8);
    const method = u16(position + 10);
    const compressed = u32(position + 20);
    const uncompressed = u32(position + 24);
    const nameLength = u16(position + 28);
    const extraLength = u16(position + 30);
    const commentLength = u16(position + 32);
    const local = u32(position + 42);
    if (position + 46 + nameLength > bytes.length) return null;
    const name = decoder.decode(bytes.subarray(position + 46, position + 46 + nameLength));
    position += 46 + nameLength + extraLength + commentLength;
    if (!matches(name) || (flags & 1) !== 0) continue;
    if (local + 30 > bytes.length || u32(local) !== 0x04034B50) return null;
    const start = local + 30 + u16(local + 26) + u16(local + 28);
    if (start + compressed > bytes.length) return null;
    const raw = bytes.subarray(start, start + compressed);
    if (method === 0) return raw.slice();
    if (method === 8) return inflate(raw, uncompressed);
    return null;
  }
  return null;
}

async function inflate(raw, size) {
  if (!(size > 0) || size > 64 << 20 || !raw.length || typeof DecompressionStream === 'undefined') return null;
  try {
    const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    const output = new Uint8Array(await new Response(stream).arrayBuffer());
    return output.length === size ? output : null;
  } catch {
    return null;
  }
}
