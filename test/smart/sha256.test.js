import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { Sha256 } from '../../js/smart/engine/sha256.js';

test('a pezzi dà la stessa impronta di quella intera', () => {
  const bytes = Uint8Array.from({ length: 5000 }, (_, i) => (i * 31 + (i >> 3)) & 255);
  for (const length of [0, 1, 55, 56, 63, 64, 65, 119, 128, 5000]) for (const step of [1, 7, 64, 1000]) {
    const hash = new Sha256();
    for (let at = 0; at < length; at += step) hash.update(bytes.subarray(at, Math.min(length, at + step)));
    assert.equal(hash.hex(), createHash('sha256').update(bytes.subarray(0, length)).digest('hex'), `${length} byte a pezzi di ${step}`);
  }
});
