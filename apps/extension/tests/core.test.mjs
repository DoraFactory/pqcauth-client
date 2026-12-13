import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { secp256k1 } from '@noble/curves/secp256k1.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { ripemd160 } from '@noble/hashes/legacy.js';
import { CONFIG, isBridgeUrl, isUiSender, validateRequest } from '../src/config.js';
import * as core from '../src/core.js';
import * as p from '@dorafactory/pqcauth-core/protocol';
import { handler } from '../bridge/server.mjs';

function address(bytes) {
  const alphabet = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l'; let bits = 0, acc = 0; const data = [];
  for (const x of bytes) { acc = ((acc << 8) | x) & 0xffff; bits += 8; while (bits >= 5) { bits -= 5; data.push((acc >> bits) & 31); } }
  if (bits) data.push((acc << (5 - bits)) & 31);
  const hrp = [...'dora'].map(c => c.charCodeAt(0)); let chk = 1;
  for (const v of [...hrp.map(x => x >> 5), 0, ...hrp.map(x => x & 31), ...data, 0, 0, 0, 0, 0, 0]) {
    const top = chk >>> 25; chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) if ((top >>> i) & 1) chk ^= [0x3b6a57b2,0x26508e6d,0x1ea119fa,0x3d4233dd,0x2a1462b3][i];
  }
  chk ^= 1; return 'dora1' + [...data, ...Array.from({ length: 6 }, (_, i) => (chk >>> (5 * (5 - i))) & 31)].map(x => alphabet[x]).join('');
}
const classic = new Uint8Array(32).fill(9), pub = secp256k1.getPublicKey(classic);
const owner = address(ripemd160(sha256(pub)));
const wallet = { algo: 'secp256k1', pubKey: core.b64(pub), bech32Address: owner };
const info = { account_number: '9007199254740993', sequence: '9007199254740994' };

function fields(buf) {
  let pos = 0; const out = {};
  function varint() { let n = 0n, shift = 0n; for (;;) { const b = buf[pos++]; n |= BigInt(b & 127) << shift; shift += 7n; if (b < 128) return n; } }
  while (pos < buf.length) {
    const tag = varint(), number = Number(tag >> 3n), type = Number(tag & 7n); let v;
    if (type === 0) v = varint();
    else if (type === 2) { const size = Number(varint()); v = buf.slice(pos, pos + size); pos += size; }
    else throw new Error('unexpected wire type');
    (out[number] ||= []).push(v);
  }
  return out;
}
test('wallet address is bound to the actual compressed secp256k1 public key', () => {
  assert.equal(core.validateWallet(wallet), wallet);
  assert.throws(() => core.validateWallet({ ...wallet, pubKey: core.b64(secp256k1.getPublicKey(new Uint8Array(32).fill(8))) }), /mismatch/);
  assert.throws(() => core.decodeAddress(owner.slice(0, -1) + (owner.endsWith('q') ? 'p' : 'q')), /checksum/);
  assert.equal(core.decodeAddress('dora1urh32mwj85y4xx6urqknps9zzcjhd8kvrm4254').length, 20);
});
test('probe rejects unsafe integers before handing a document to the wallet', () => {
  for (const field of ['account_number', 'sequence']) {
    for (const value of [9007199254740992, '18446744073709551616', '01', null]) {
      assert.throws(() => core.makeProbe({ wallet, info: { ...info, [field]: value }, nonce: 'test' }));
    }
  }
  const result = core.makeProbe({ wallet, info: { account_number: 42, sequence: 7 }, nonce: 'test' });
  assert.equal(result.args.accountNumber, '42');
});

test('bridge rejects unexpected origin, port, path, method, chain and oversized payloads', () => {
  assert(isBridgeUrl(CONFIG.bridge));
  for (const u of ['http://localhost:8790/pqc-keplr-bridge', 'http://127.0.0.1:8787/pqc-keplr-bridge', CONFIG.bridge + '/evil', 'https://evil.test/pqc-keplr-bridge']) assert(!isBridgeUrl(u));
  assert(isUiSender({ id: 'abc', url: 'chrome-extension://abc/app.html' }, 'abc'));
  assert(!isUiSender({ id: 'abc', url: CONFIG.bridge }, 'abc'));
  assert.throws(() => validateRequest({ op: 'sendTx' }));
  const probe = core.makeProbe({ wallet, info, nonce: 'test' });
  validateRequest({ op: 'signDirect', args: probe.args });
  assert.throws(() => validateRequest({ op: 'signDirect', args: { ...probe.args, chainId: 'mainnet' } }));
  assert.throws(() => validateRequest({ op: 'signDirect', args: { ...probe.args, bodyBytes: 'A'.repeat(25000) } }));
});
test('probe has expired timeout height, self recipient and exact large integers', () => {
  const probe = core.makeProbe({ wallet, info, nonce: 'test' });
  const body = fields(core.unb64(probe.args.bodyBytes));
  assert.equal(body[3][0], 1n);
  const msg = fields(fields(body[1][0])[2][0]);
  assert.equal(new TextDecoder().decode(msg[1][0]), owner);
  assert.equal(new TextDecoder().decode(msg[2][0]), owner);
  const si = fields(fields(core.unb64(probe.args.authInfoBytes))[1][0]);
  assert.equal(si[3][0], BigInt(info.sequence));
  assert.equal(probe.args.accountNumber, info.account_number);
});
test('classic reply cryptographic verification rejects altered document and signature', () => {
  const { args } = core.makeProbe({ wallet, info, nonce: 'test' });
  const signature = secp256k1.sign(p.directSignDoc(core.unb64(args.bodyBytes), core.unb64(args.authInfoBytes), args.chainId, args.accountNumber), classic);
  const result = { signed: { ...args }, signature: { pub_key: { type: 'tendermint/PubKeySecp256k1', value: wallet.pubKey }, signature: core.b64(signature) } };
  assert(core.verifyReply(args, result, wallet).classicVerified);
  for (const k of ['chainId','accountNumber','bodyBytes','authInfoBytes']) assert.throws(() => core.verifyReply(args, { ...result, signed: { ...result.signed, [k]: 'changed' } }, wallet), /different/);
  signature[3] ^= 1;
  assert.throws(() => core.verifyReply(args, { ...result, signature: { ...result.signature, signature: core.b64(signature) } }, wallet), /verification failed/);
});
test('hybrid signature binds expired height and rejects a different on-chain PQC key', () => {
  const pair = core.ml_dsa65.keygen(new Uint8Array(32).fill(5));
  const policy = { policy: { self_enforced: true, policy_version: '1' }, active_signing_key: { key_id: '1', public_key: core.b64(pair.publicKey) } };
  try {
    const result = core.makeProbe({ wallet, info, policy, secretKey: pair.secretKey, nonce: 'test' });
    assert(result.pqcVerified); const body = fields(core.unb64(result.args.bodyBytes)); assert.equal(body[3][0], 1n); assert(body[1023]);
    const wrong = core.ml_dsa65.keygen(new Uint8Array(32).fill(6));
    try { assert.throws(() => core.makeProbe({ wallet, info, policy, secretKey: wrong.secretKey, nonce: 'test' }), /verification failed/); }
    finally { wrong.secretKey.fill(0); }
  } finally { pair.secretKey.fill(0); }
});
async function syntheticBackup(seed) {
  const kp = core.ml_dsa65.keygen(seed); const r = { v: 2, ...core.binding(owner), public_key_sha256: core.fingerprint(kp.publicKey), kdf: 'PBKDF2-SHA256-600000' };
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12)), te = new TextEncoder();
  const material = await crypto.subtle.importKey('raw', te.encode('synthetic-test-password-R8mQ2vK9xT4pN7zF6bW3jH5c'), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 600000, hash: 'SHA-256' }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
  const aad = te.encode(JSON.stringify([r.v,r.chain_id,r.network_id,r.owner,r.role,r.public_key_sha256,r.kdf]));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad }, key, seed);
  kp.secretKey.fill(0); return { record: { ...r, salt: core.b64(salt), iv: core.b64(iv), ct: core.b64(new Uint8Array(ct)) }, pub: core.b64(kp.publicKey) };
}
test('encrypted backup import verifies account, role, password and live public key', async () => {
  const { record, pub } = await syntheticBackup(new Uint8Array(32).fill(7));
  const pair = await core.unlockBackup(record, 'synthetic-test-password-R8mQ2vK9xT4pN7zF6bW3jH5c', owner, pub); pair.secretKey.fill(0);
  await assert.rejects(core.unlockBackup(record, 'wrong', owner, pub), /password/);
  await assert.rejects(core.unlockBackup(record, 'synthetic-test-password-R8mQ2vK9xT4pN7zF6bW3jH5c', 'other', pub), /mismatch/);
  await assert.rejects(core.unlockBackup({ ...record, role: 'recovery' }, 'synthetic-test-password-R8mQ2vK9xT4pN7zF6bW3jH5c', owner, pub), /role/);
  await assert.rejects(core.unlockBackup(record, 'synthetic-test-password-R8mQ2vK9xT4pN7zF6bW3jH5c', owner, 'another-key'), /on-chain/);
  assert.equal(core.safeRecord({ ...record, secretKey: 'must not persist' }).secretKey, undefined);
});
test('Go-produced PQC sign doc and signature remain interoperable', () => {
  const fixture = JSON.parse(readFileSync(new URL('../../../fixtures/go-v1.1.0/hybrid-signed-bundle.json', import.meta.url)));
  const bytes = core.unb64(fixture.sign_doc_base64), d = fields(bytes), raw = fields(core.unb64(fixture.unsigned_tx_base64)), td = new TextDecoder();
  const doc = p.pqcSignDocV1({ networkId: d[2][0], chainId: td.decode(d[3][0]), accountNumber: d[4]?.[0] ?? 0n, sequence: d[5]?.[0] ?? 0n,
    signer: td.decode(d[7][0]), keyId: d[8][0], policyVersion: d[10]?.[0] ?? 0n, bodyWithoutPqcAuth: raw[1][0], authInfo: raw[2][0] });
  assert.deepEqual(doc, bytes);
  assert(core.ml_dsa65.verify(core.unb64(fixture.signature_base64), p.domainSeparated(p.TX_CONTEXT, doc), core.unb64(fixture.on_chain_public_key_base64)));
});
test('bridge server exposes only a static GET and no signing or broadcast endpoint', () => {
  for (const [method,url,host,expected] of [['GET','/pqc-keplr-bridge','127.0.0.1:8790',200],['POST','/pqc-keplr-bridge','127.0.0.1:8790',404],['GET','/private.json','127.0.0.1:8790',404],['GET','/pqc-keplr-bridge','evil.test',404]]) {
    let status, body;
    handler({ method,url,headers:{host} },{writeHead:s=>{status=s;},end:b=>{body=b;}});
    assert.equal(status,expected); if(status===200) assert(!body.includes('<script'));
  }
});
test('offline ML-DSA smoke verifies signatures and rejects tampering', () => {
  assert(core.offlinePqcTest().rejectsTamper);
});

test('probe accepts ProtoJSON omission of account zero',()=>{
  const result=core.makeProbe({wallet, info:{},nonce:'test'});
  assert.equal(result.args.accountNumber,'0');
});
