import { genCrystals, XOF128 } from '@noble/post-quantum/_crystals.js';
import { shake256 } from '@noble/hashes/sha3.js';

// FIPS 204, ML-DSA-65 only. Reuse the same NTT and bit packing as noble.
const N = 256, Q = 8380417, rows = 6, columns = 5;
const { NTT, mod, smod, bitsCoder } = genCrystals({
  N, Q, F: 8347681, ROOT_OF_UNITY: 1753, brvBits: 8, isKyber: false,
  newPoly: n => new Int32Array(n),
});
const eta = bitsCoder(4, { encode: x => 4 - x, decode: x => 4 - x });
const lowBits = bitsCoder(13, { encode: x => 4096 - x, decode: x => 4096 - x });

// RejNTTPoly streams 23-bit candidates from SHAKE128(rho || column || row).
// A coefficient product and the accumulator fit in an exact JS integer.
function addProduct(sum, next, s1Hat) {
  let k = 0;
  while (k < N) {
    const block = next();
    for (let i = 0; i < block.length && k < N; i += 3) {
      const a = block[i] | (block[i + 1] << 8) | ((block[i + 2] & 127) << 16);
      if (a >= Q) continue;
      sum[k] = mod(sum[k] + a * s1Hat[k]);
      k++;
    }
  }
}

// getPublicKey checks the short secrets and derives t1. Check tr and every
// coefficient of t0 as well. The independent randomizer K has no redundancy.
export function validateExpandedML(secret, publicKey) {
  const tr = shake256(publicKey, { dkLen: 64 });
  let mismatch = 0;
  for (let i = 0; i < tr.length; i++) mismatch |= tr[i] ^ secret[64 + i];
  const short = i => eta.decode(secret.subarray(128 + i * eta.bytesLen, 128 + (i + 1) * eta.bytesLen));
  const offset = 128 + (rows + columns) * eta.bytesLen;
  const xof = XOF128(secret.subarray(0, 32));
  const sum = new Int32Array(N), s1Hat = [];
  try {
    for (let j = 0; j < columns; j++) s1Hat.push(NTT.encode(short(j)));
    for (let i = 0; i < rows; i++) {
      sum.fill(0);
      for (let j = 0; j < columns; j++) addProduct(sum, xof.get(j, i), s1Hat[j]);
      NTT.decode(sum);
      const start = offset + i * lowBits.bytesLen;
      const t0 = lowBits.decode(secret.subarray(start, start + lowBits.bytesLen));
      const s2 = short(columns + i);
      for (let k = 0; k < N; k++) {
        // Low part of Power2Round(A*s1 + s2), in (-4096, 4096].
        mismatch |= t0[k] ^ smod(mod(sum[k] + s2[k]), 8192);
      }
      t0.fill(0);
      s2.fill(0);
    }
    if (mismatch) throw Error('Invalid expanded signing key');
  } finally {
    xof.clean();
    sum.fill(0);
    for (const poly of s1Hat) poly.fill(0);
  }
}
