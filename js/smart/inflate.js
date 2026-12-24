// Decompressione "deflate" con l'intestazione zlib, per i testi dentro ai PDF. Non usa `DecompressionStream`, che butta
// via tutto se il blocco è seguito da qualche byte in più o è rovinato in fondo: qui resta ciò che si è letto.

const lengthBase = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const lengthBits = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const distanceBase = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const distanceBits = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const codeOrder = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

/** Quanti codici ci sono di ogni lunghezza, e i simboli in ordine. */
function tree(lengths) {
  const counts = new Uint16Array(16);
  for (const l of lengths) counts[l] += 1;
  counts[0] = 0;
  const offsets = new Uint16Array(16);
  for (let i = 1; i < 16; i += 1) offsets[i] = offsets[i - 1] + counts[i - 1];
  const symbols = new Uint16Array(lengths.length);
  lengths.forEach((l, s) => { if (l) symbols[offsets[l]++] = s; });
  return { counts, symbols };
}

const fixedLengths = tree(Array.from({ length: 288 }, (_, i) => (i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8)));
const fixedDistances = tree(new Array(30).fill(5));

/** I byte decompressi di `input`, al massimo `limit`. */
export function inflate(input, limit = 20_000_000) {
  let out = new Uint8Array(Math.min(limit, Math.max(1024, input.length * 4)));
  let size = 0;
  let at = 2;
  let held = 0;
  let count = 0;
  const room = (n) => {
    if (size + n > limit) throw new RangeError('troppo grande');
    if (size + n <= out.length) return;
    const bigger = new Uint8Array(Math.min(limit, Math.max(out.length * 2, size + n)));
    bigger.set(out);
    out = bigger;
  };
  const bits = (n) => {
    while (count < n) {
      if (at >= input.length) throw new RangeError('finito');
      held |= input[at++] << count;
      count += 8;
    }
    const v = held & ((1 << n) - 1);
    held >>>= n;
    count -= n;
    return v;
  };
  const symbol = ({ counts, symbols }) => {
    let code = 0;
    let first = 0;
    let index = 0;
    for (let length = 1; length < 16; length += 1) {
      code |= bits(1);
      const n = counts[length];
      if (code - n < first) return symbols[index + code - first];
      index += n;
      first = (first + n) << 1;
      code <<= 1;
    }
    throw new RangeError('codice sconosciuto');
  };
  const block = (lengths, distances) => {
    for (;;) {
      const s = symbol(lengths);
      if (s === 256) return;
      if (s < 256) {
        room(1);
        out[size++] = s;
        continue;
      }
      const length = lengthBase[s - 257] + bits(lengthBits[s - 257]);
      const d = symbol(distances);
      const from = size - (distanceBase[d] + bits(distanceBits[d]));
      if (!(from >= 0)) throw new RangeError('distanza sbagliata');
      room(length);
      for (let i = 0; i < length; i += 1) out[size + i] = out[from + i];
      size += length;
    }
  };
  const dynamic = () => {
    const lengths = bits(5) + 257;
    const distances = bits(5) + 1;
    const codes = bits(4) + 4;
    const own = new Array(19).fill(0);
    for (let i = 0; i < codes; i += 1) own[codeOrder[i]] = bits(3);
    const codeTree = tree(own);
    const all = [];
    while (all.length < lengths + distances) {
      const s = symbol(codeTree);
      if (s < 16) all.push(s);
      else {
        const value = s === 16 ? all[all.length - 1] ?? 0 : 0;
        for (let n = s === 16 ? 3 + bits(2) : s === 17 ? 3 + bits(3) : 11 + bits(7); n > 0; n -= 1) all.push(value);
      }
    }
    block(tree(all.slice(0, lengths)), tree(all.slice(lengths, lengths + distances)));
  };
  try {
    for (let last = 0; !last;) {
      last = bits(1);
      const type = bits(2);
      if (type === 0) {
        held = 0;
        count = 0;
        const n = input[at] | (input[at + 1] << 8);
        at += 4;
        const piece = input.subarray(at, at + n);
        room(piece.length);
        out.set(piece, size);
        size += piece.length;
        at += n;
        if (at > input.length || Number.isNaN(n)) break;
      } else if (type === 1) block(fixedLengths, fixedDistances);
      else if (type === 2) dynamic();
      else break;
    }
  } catch (e) {
    // Un pezzo rovinato in fondo: vale quello che si è letto.
    if (!(e instanceof RangeError)) throw e;
  }
  return out.subarray(0, size);
}
