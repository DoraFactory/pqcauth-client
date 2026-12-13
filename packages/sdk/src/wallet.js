import { sha256 } from '@noble/hashes/sha2.js';
import { ripemd160 } from '@noble/hashes/legacy.js';
import { secp256k1 } from '@noble/curves/secp256k1.js';
import { bytesEqual } from '@dorafactory/pqcauth-core/bytes';

// Decode a DORA account address and verify its checksum; binding is checked below.
export function decodeAddress(address, prefix = 'dora') {
  if (!['dora', 'doravaloper'].includes(prefix)) throw new Error('Invalid address prefix');
  const alphabet = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
  if (typeof address !== 'string' || !new RegExp('^'+prefix+'1[0-9a-z]{38}$').test(address)) throw new Error('Invalid DORA address');
  const values = [...address.slice(prefix.length + 1)].map(c => alphabet.indexOf(c));
  if (values.some(v => v < 0)) throw new Error('Invalid address characters');
  const hrp = [...prefix].map(c => c.charCodeAt(0));
  let chk = 1;
  for (const v of [...hrp.map(x => x >> 5), 0, ...hrp.map(x => x & 31), ...values]) {
    const top = chk >>> 25; chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) if ((top >>> i) & 1) chk ^= [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3][i];
  }
  if (chk !== 1) throw new Error('Invalid address checksum');
  let acc = 0, bits = 0; const bytes = [];
  for (const v of values.slice(0, -6)) { acc = ((acc << 5) | v) & 0xffff; bits += 5; while (bits >= 8) { bits -= 8; bytes.push((acc >> bits) & 255); } }
  if (bits >= 5 || ((acc << (8 - bits)) & 255) || bytes.length !== 20) throw new Error('Invalid address length');
  return Uint8Array.from(bytes);
}

// This is account/public-key binding, not transaction signature verification.
export function assertWalletBinding(address, publicKey) {
  if (!(publicKey instanceof Uint8Array) || publicKey.length !== 33 || ![2, 3].includes(publicKey[0])) {
    throw new Error('Invalid Keplr public key format');
  }
  secp256k1.Point.fromBytes(publicKey);
  if (!bytesEqual(decodeAddress(address), ripemd160(sha256(publicKey)))) {
    throw new Error('Keplr address and public key mismatch');
  }
}
