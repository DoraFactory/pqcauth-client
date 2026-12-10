import { chacha20poly1305 } from '@noble/ciphers/chacha.js';
import { argon2idAsync } from '@noble/hashes/argon2.js';
import { hexToBytes } from '@noble/hashes/utils.js';
import { b64, bytesEqual, unb64 } from './bytes.js';

const begin = '-----BEGIN TENDERMINT PRIVATE KEY-----';
const end = '-----END TENDERMINT PRIVATE KEY-----';
const keyBytes = 4032;
// Amino concrete prefix for "cometbft/PrivKeyMlDsa65", then uvarint(4032).
const aminoHeader = Uint8Array.of(0x8c, 0xa3, 0xd1, 0x3d, 0xc0, 0x1f);
const sealedBytes = aminoHeader.length + keyBytes + 16;
const base64Length = 4 * Math.ceil(sealedBytes / 3);
const invalidArmor = () => new Error('Invalid SDK ML-DSA-65 private key armor');

function crc24(bytes) {
  let crc = 0xb704ce;
  for (const byte of bytes) {
    crc ^= byte << 16;
    for (let bit = 0; bit < 8; bit++) {
      crc = ((crc << 1) ^ ((crc & 0x800000) ? 0x1864cfb : 0)) & 0xffffff;
    }
  }
  return Uint8Array.of(crc >>> 16, crc >>> 8, crc);
}

function parseArmor(text) {
  // The SDK's 64-column armor fits in 6 KiB even with CRLF.
  if (typeof text !== 'string' || text.length > 6144) throw invalidArmor();
  const lines = text.replaceAll('\r\n', '\n').split('\n');
  if (lines.at(-1) === '') lines.pop(); // keys export prints a final newline.
  const bodyLines = Math.ceil(base64Length / 64);
  if (lines.length !== 5 + bodyLines + 2 || lines[0] !== begin || lines[4] !== '' || lines.at(-1) !== end) {
    throw invalidArmor();
  }
  // The Go encoder iterates a map, so all three headers may appear in any order.
  const headers = lines.slice(1, 4);
  const saltHeader = headers.find(line => /^salt: [0-9A-F]{32}$/.test(line));
  if (!saltHeader || !headers.includes('kdf: argon2') || !headers.includes('type: ml_dsa_65')) throw invalidArmor();

  const body = lines.slice(5, -2);
  if (body.some((line, i) => line.length !== Math.min(64, base64Length - 64 * i))) throw invalidArmor();
  const encoded = body.join('');
  let sealed;
  try {
    sealed = unb64(encoded);
  } catch {
    throw invalidArmor();
  }
  if (sealed.length !== sealedBytes || b64(sealed) !== encoded || lines.at(-2) !== '=' + b64(crc24(sealed))) {
    throw invalidArmor();
  }
  return { sealed, salt: hexToBytes(saltHeader.slice(6)) };
}

// Returns an owned packed private key. The caller should erase it after import.
export async function decryptNativeArmor(text, password) {
  const { sealed, salt } = parseArmor(text);
  // Import passwords are used verbatim. Bound encoding work and reject lossy UTF-16.
  if (typeof password !== 'string' || password.length > 4096 || !password.isWellFormed()) {
    throw new Error('Invalid native armor password');
  }
  const passBytes = new TextEncoder().encode(password);
  let derived, plain;
  try {
    if (passBytes.length > 4096) throw new Error('Invalid native armor password');
    derived = await argon2idAsync(passBytes, salt, { t: 1, m: 65536, p: 4, dkLen: 32, version: 0x13 });
    try {
      // SDK v0.55.2 derives a fresh key per salt and uses an implicit zero IETF nonce.
      plain = chacha20poly1305(derived, new Uint8Array(12)).decrypt(sealed);
    } catch {
      throw new Error('Incorrect password or damaged native armor');
    }
    if (plain.length !== aminoHeader.length + keyBytes || !bytesEqual(plain.subarray(0, aminoHeader.length), aminoHeader)) {
      throw invalidArmor();
    }
    return plain.slice(aminoHeader.length);
  } finally {
    passBytes.fill(0);
    derived?.fill(0);
    plain?.fill(0);
  }
}
