// L'impronta di un testo, per ritrovare ciò che un modello ne ha già detto anche su un altro dispositivo: FNV-1a a
// 64 bit dell'UTF-8, in esadecimale senza zeri davanti, uguale su iPhone e Android. Il file non si chiama
// `fingerprint.js` perché le liste anti-tracciamento fermano quel nome, e BCW non partiva.

const PRIME = 0x100000001b3n;

export function fingerprint(text) {
  let hash = 0xcbf29ce484222325n;
  for (const byte of new TextEncoder().encode(text)) hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * PRIME);
  return hash.toString(16);
}
