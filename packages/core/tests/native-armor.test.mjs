import test from 'node:test';
import assert from 'node:assert/strict';
import { createCipheriv, createHash, randomBytes } from 'node:crypto';
import { argon2idAsync } from '@noble/hashes/argon2.js';
import { decryptNativeArmor } from '@dorafactory/pqcauth-core/native-armor';

// Generated with Cosmos SDK v0.55.2 mldsa65.GenPrivKey() and
// crypto.EncryptArmorPrivKey(&key, password, key.Type()). The digest is SHA-256(key.Bytes()).
const password = '  fixture-e\u0301-\u5bc6\u78bc  ';
const keyDigest = '08d669610ab426defd11054a7d9252816b82f9ae06eca601263776686aae6dbc';
const armor = `-----BEGIN TENDERMINT PRIVATE KEY-----
type: ml_dsa_65
kdf: argon2
salt: 7313C6CD556E4F5E9E6ADCD8A8E3333D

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
mVh7i8zfQ1Dwbv6PX/x2BMnfzupIfA==
=coBf
-----END TENDERMINT PRIVATE KEY-----`;

const [preamble, packet] = armor.split('\n\n');
const [begin, ...headers] = preamble.split('\n');
const packetLines = packet.split('\n');
const end = packetLines.at(-1), checksum = packetLines.at(-2);
const encoded = packetLines.slice(0, -2).join('');
const sealed = Buffer.from(encoded, 'base64');
const saltLine = headers.find(line => line.startsWith('salt: '));
const malformed = /Invalid SDK ML-DSA-65 private key armor/;
const authFailure = /Incorrect password or damaged native armor/;

function armorWithHeaders(lines) {
  return [begin, ...lines, '', packet].join('\n');
}

// Use the RFC 4880 bit recurrence to give modified ciphertexts a valid transport CRC.
function wrap(bytes, salt = saltLine.slice(6)) {
  let remainder = 0xb704ce;
  for (const byte of bytes) {
    for (let bit = 7; bit >= 0; bit--) {
      const feedback = ((remainder >> 23) ^ (byte >> bit)) & 1;
      remainder = ((remainder * 2) & 0xffffff) ^ (feedback ? 0x864cfb : 0);
    }
  }
  const crc = Buffer.alloc(3);
  crc.writeUIntBE(remainder, 0, 3);
  const lines = bytes.toString('base64').match(/.{1,64}/g) ?? [];
  return [begin, 'type: ml_dsa_65', 'kdf: argon2', 'salt: ' + salt, '', ...lines,
    '=' + crc.toString('base64'), end].join('\n');
}

test('decrypt SDK v0.55.2 export and CLI text to the original packed ML-DSA-65 key', async () => {
  const reordered = armorWithHeaders([...headers].reverse());
  for (const text of [armor, (reordered + '\n').replaceAll('\n', '\r\n')]) {
    const key = await decryptNativeArmor(text, password);
    try {
      assert.ok(key instanceof Uint8Array);
      assert.equal(key.byteLength, 4032);
      assert.equal(key.buffer.byteLength, key.byteLength);
      assert.equal(createHash('sha256').update(key).digest('hex'), keyDigest);
    } finally {
      key.fill(0);
    }
  }
});

test('accept only the single SDK block and its complete unambiguous ML headers', async () => {
  for (const text of [
    null, {}, new Uint8Array(8), '', ' '.repeat(6145),
    'prefix\n' + armor, armor + '\nsuffix', armor + '\n' + armor, armor + '\n\n',
    armor.replace(begin, '-----BEGIN PGP PRIVATE KEY BLOCK-----'), armor.slice(0, -end.length),
    armor.replace(end, '-----END TENDERMINT PUBLIC KEY-----'), armor.replace('\n\n', '\n'),
    armor.replace('kdf: argon2', 'kdf: bcrypt'), armor.replace('kdf: argon2', 'kdf: argon2id'),
    armor.replace('type: ml_dsa_65', 'type: secp256k1'), armor.replace('type: ml_dsa_65', 'type: slh_dsa_sha2_128s'),
    armorWithHeaders(headers.filter(h => !h.startsWith('type:'))), armorWithHeaders([...headers, 'type: ml_dsa_65']),
    armorWithHeaders(['type: ml_dsa_65', 'kdf: argon2', 'kdf: argon2']), armorWithHeaders([...headers, 'memory: 1']),
    armor.replace(saltLine, saltLine.slice(0, -2)), armor.replace(saltLine, saltLine + '00'),
    armor.replace(saltLine, 'salt: ' + 'zz'.repeat(16)), armor.replace(saltLine, 'salt: ' + 'ab'.repeat(16)),
  ]) {
    await assert.rejects(decryptNativeArmor(text, password), malformed);
  }
});

test('enforce canonical base64, SDK line width, exact ciphertext length and OpenPGP CRC24', async () => {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  // This ciphertext ends in one data byte and "==". Change an unused padding bit.
  assert.ok(encoded.endsWith('=='));
  const last = encoded.at(-3);
  const badPadding = alphabet[alphabet.indexOf(last) ^ 1] + '==';
  const corrupt = Buffer.from(sealed);
  corrupt[0] ^= 1;
  for (const text of [
    armor.replace(checksum + '\n', ''), armor.replace(checksum, checksum + '='),
    armor.replace(checksum, checksum.slice(0, -1) + (checksum.endsWith('A') ? 'B' : 'A')),
    armor.replace(packetLines[0], packetLines[0].slice(0, 32) + '\n' + packetLines[0].slice(32)),
    armor.replace(packetLines[0], '!' + packetLines[0].slice(1)), armor.replace(last + '==\n', badPadding + '\n'),
    armor.replace(packetLines[0], Buffer.from(corrupt.subarray(0, 48)).toString('base64')),
    wrap(sealed.subarray(1)), wrap(Buffer.concat([sealed, Buffer.alloc(1)])),
  ]) {
    await assert.rejects(decryptNativeArmor(text, password), malformed);
  }
});

test('authenticate the ciphertext and tag and use the exact UTF-8 password and salt', async () => {
  for (const pass of [password.trim(), password.normalize('NFC')]) {
    await assert.rejects(decryptNativeArmor(armor, pass), authFailure);
  }
  const salt = Buffer.from(saltLine.slice(6), 'hex');
  salt[0] ^= 1;
  await assert.rejects(decryptNativeArmor(wrap(sealed, salt.toString('hex').toUpperCase()), password), authFailure);
  for (const offset of [0, sealed.length - 1]) {
    const damaged = Buffer.from(sealed);
    damaged[offset] ^= 1;
    await assert.rejects(decryptNativeArmor(wrap(damaged), password), authFailure);
  }
  for (const pass of [null, {}, 'p'.repeat(4097), 'é'.repeat(2049), '\ud800']) {
    await assert.rejects(decryptNativeArmor(armor, pass), /Invalid native armor password/);
  }
});

test('reject authenticated, equal-size plaintext with the wrong Amino type or key length', async () => {
  // A correct AEAD tag and an ML armor header alone cannot establish the key type.
  for (const prefix of ['00000000c01f', '8ca3d13dc11f', '8ca3d13dc09f']) {
    const salt = randomBytes(16);
    const derived = await argon2idAsync('test', salt, { t: 1, m: 65536, p: 4, dkLen: 32 });
    try {
      const cipher = createCipheriv('chacha20-poly1305', derived, Buffer.alloc(12), { authTagLength: 16 });
      const plain = Buffer.concat([Buffer.from(prefix, 'hex'), Buffer.alloc(4032)]);
      const bytes = Buffer.concat([cipher.update(plain), cipher.final(), cipher.getAuthTag()]);
      await assert.rejects(decryptNativeArmor(wrap(bytes, salt.toString('hex').toUpperCase()), 'test'), malformed);
    } finally {
      derived.fill(0);
    }
  }
});
