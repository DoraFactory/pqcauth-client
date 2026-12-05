import test from 'node:test';
import assert from 'node:assert/strict';
import * as core from '../client-core.js';
import * as pqc from '@dorafactory/pqcauth-core/protocol';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import { secp256k1 } from '@noble/curves/secp256k1.js';

const hash = 'AB'.repeat(32), owner = 'test-owner';
const storage = () => { const data = new Map(); return { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, v), removeItem: k => data.delete(k) }; };
const bind = { chain_id: 'vota-testnet', network_id: 'test-network', owner, role: 'signing', public_key_sha256: 'ab'.repeat(32) };

test('encrypting for account A cannot overwrite account B after an account switch', async () => {
  const session = new core.Session(), store = storage(); session.change(owner);
  const destinationB = core.storageKey('vota-testnet', 'other-owner'); store.setItem(destinationB, 'preserved');
  const saving = core.saveNewSeed({ session, storage: store, chain: 'vota-testnet', seed: new Uint8Array(32).fill(7),
    password: 'synthetic-password-R8mQ2vK9xT4pN7zF6bW3jH5c', binding: bind });
  session.change('other-owner');
  await assert.rejects(saving, /state changed/);
  assert.equal(store.getItem(destinationB), 'preserved');
  assert.equal(store.getItem(core.storageKey('vota-testnet', owner)), null);
});

test('encrypted backup round-trip, wrong password, binding and tamper rejection', async () => {
  const seed = new Uint8Array(32).fill(31);
  const record = await core.sealSeed(seed, 'synthetic-password-R8mQ2vK9xT4pN7zF6bW3jH5c', bind);
  assert.deepEqual(await core.openSeed(record, 'synthetic-password-R8mQ2vK9xT4pN7zF6bW3jH5c', bind), seed);
  await assert.rejects(core.openSeed(record, 'wrong-password', bind), /Wrong backup password/);
  await assert.rejects(core.openSeed(record, 'synthetic-password-R8mQ2vK9xT4pN7zF6bW3jH5c', { ...bind, owner: 'other' }), /mismatch/);
  const changed = { ...record, owner: 'other' };
  await assert.rejects(core.openSeed(changed, 'synthetic-password-R8mQ2vK9xT4pN7zF6bW3jH5c', { ...bind, owner: 'other' }), /corrupted/);
  await assert.rejects(core.openSeed({ ...record, role: 'recovery' }, 'synthetic-password-R8mQ2vK9xT4pN7zF6bW3jH5c', { ...bind, role: 'recovery' }), /corrupted/);
});

test('existing seed is never silently overwritten', async () => {
  const session = new core.Session(), store = storage(); session.change(owner);
  store.setItem(core.storageKey(bind.chain_id, owner), 'original');
  await assert.rejects(core.saveNewSeed({ session, storage: store, chain: bind.chain_id, seed: new Uint8Array(32), password: 'synthetic-password-R8mQ2vK9xT4pN7zF6bW3jH5c', binding: bind }), /overwrite refused/);
});

test('reject every Keplr sign-document mutation and a different public key', () => {
  const pub = new Uint8Array(33).fill(3), signature = { pub_key: { type: 'tendermint/PubKeySecp256k1', value: core.b64(pub) }, signature: core.b64(new Uint8Array(64)) };
  const expected = { chainId: 'vota-testnet', accountNumber: '42', bodyBytes: new Uint8Array([1]), authInfoBytes: new Uint8Array([2]) };
  core.assertSigned(expected, { signed: { ...expected }, signature }, pub);
  for (const change of [{ chainId: 'mainnet' }, { accountNumber: '43' }, { bodyBytes: new Uint8Array([3]) }, { authInfoBytes: new Uint8Array([4]) }]) {
    assert.throws(() => core.assertSigned(expected, { signed: { ...expected, ...change }, signature }, pub), /broadcast stopped/);
  }
  assert.throws(() => core.assertSigned(expected, { signed: expected, signature }, new Uint8Array(33).fill(4)), /mismatch/);
});

test('CheckTx success with no inclusion stays pending; no second broadcast', async () => {
  let saved, broadcasts = 0, queries = 0;
  const result = await core.submitOnce({ hash, raw: new Uint8Array([1]), meta: { kind: 'register' },
    guard() {}, persist: r => { saved = r; }, broadcast: async () => { broadcasts++; assert.equal(saved.txhash, hash); return { code: 0, txhash: hash }; },
    query: async () => { queries++; return null; }, attempts: 3, wait: async () => {} });
  assert.equal(result.state, 'pending'); assert.equal(saved.state, 'pending');
  assert.equal(broadcasts, 1); assert.equal(queries, 3); assert.equal(result.code, undefined);
});

test('transport errors and malformed responses never pass the negative test', async () => {
  let saved;
  const result = await core.submitOnce({ hash, raw: new Uint8Array(), meta: { kind: 'classic' },
    guard() {}, persist: r => { saved = r; }, broadcast: async () => { throw new Error('HTTP 500'); },
    query: async () => null, attempts: 1, wait: async () => {} });
  assert.equal(result.state, 'pending'); assert.equal(saved.txhash, hash); assert.equal(core.isExpectedRejection(result), false);
  assert.throws(() => core.txResult({ txhash: hash }));
  assert.throws(() => core.txResult({ code: 0, txhash: hash, height: '0' }, true));
  assert.equal(core.isExpectedRejection({ state: 'rejected', codespace: 'sdk', code: 11 }), false);
  assert.equal(core.isExpectedRejection({ state: 'rejected', codespace: 'pqcauth', code: 11 }), true);
});

test('transaction results reject invalid code and inclusion-height ranges', () => {
  for (const code of [-1, 1.5, '0', 4294967296]) {
    assert.throws(() => core.txResult({ code, txhash: hash }));
  }
  for (const height of ['0', '01', '-1', '9223372036854775808', 9007199254740992, null, {}]) {
    assert.throws(() => core.txResult({ code: 0, txhash: hash, height }, true));
  }
  assert.equal(core.txResult({ code: 0, txhash: hash, height: '9223372036854775807' }, true).state, 'confirmed');
  assert.equal(core.txResult({ code: 1, txhash: hash, height: 1 }, true).state, 'failed');
});

test('invalid inclusion replies cannot clear a submitted pending transaction', async () => {
  for (const reply of [{ code: 0, txhash: 'CD'.repeat(32), height: '1' },
    { code: 0, txhash: hash, height: '0' }, { code: 0, txhash: hash, height: 9007199254740992 }]) {
    let saved, broadcasts = 0;
    await assert.rejects(core.submitOnce({ hash, raw: new Uint8Array(), meta: {}, guard() {},
      persist: r => { saved = r; }, broadcast: async () => { broadcasts++; return { code: 0, txhash: hash }; },
      query: async () => reply, wait: async () => {} }));
    assert.equal(saved.txhash, hash); assert.equal(saved.state, 'pending'); assert.equal(broadcasts, 1);
  }
});

test('confirmed execution failure and specific CheckTx rejection remain distinct', async () => {
  for (const included of [false, true]) {
    let saved = 'unset';
    const result = await core.submitOnce({ hash, raw: new Uint8Array(), meta: {}, guard() {}, persist: r => { saved = r; },
      broadcast: async () => ({ txhash: hash, code: included ? 0 : 11, codespace: 'pqcauth' }),
      query: async () => ({ txhash: hash, code: 11, codespace: 'pqcauth', height: '123' }), wait: async () => {} });
    assert.equal(result.state, included ? 'failed' : 'rejected'); assert.equal(saved, null);
  }
});

test('account switch before broadcast sends nothing; after broadcast retains pending record', async () => {
  const session = new core.Session(); session.change(owner); const s = session.capture();
  let broadcastCount = 0, saved;
  session.change('other');
  await assert.rejects(core.submitOnce({ hash, raw: new Uint8Array(), guard: s.assert, meta: {}, persist: () => {},
    broadcast: async () => { broadcastCount++; }, query: async () => null }), /cancelled/);
  assert.equal(broadcastCount, 0);
  session.change(owner); const s2 = session.capture();
  await assert.rejects(core.submitOnce({ hash, raw: new Uint8Array(), guard: s2.assert, meta: {}, persist: value => { saved = value; },
    broadcast: async () => { session.change('other'); return { code: 0, txhash: hash }; }, query: async () => null }), /cancelled/);
  assert.equal(saved.txhash, hash);
});

test('only the exact missing-policy response allows registration', () => {
  assert(core.isMissingPolicy(500, { code: 2, message: 'codespace pqcauth code 5: PQC account policy not found' }));
  assert(!core.isMissingPolicy(500, { code: 2, message: 'service unavailable' }));
  assert(!core.isMissingPolicy(404, {}));
});

test('DORA values retain 18 decimal integer precision', () => {
  assert.equal(core.parseDora('0.000000000000000001'), '1');
  assert.equal(core.parseDora('123456789.123456789123456789'), '123456789123456789123456789');
  assert.equal(core.formatDora('123456789123456789123456789'), '123456789.123456789123456789');
  for (const bad of ['0', '-1', '1e5', '0.0000000000000000001']) assert.throws(() => core.parseDora(bad));
});

test('full PQC simulation placeholder has the same encoded size as the signed body', () => {
  const keys = ml_dsa65.keygen(new Uint8Array(32).fill(5));
  const messages = [pqc.msgSend('owner', 'owner', 'peaka', '1000000000000000')], auth = new Uint8Array([1]);
  const signed = pqc.attachPqcSignature(ml_dsa65, { ...keys, networkId: new Uint8Array(32), chainId: 'test',
    accountNumber: 7, sequence: 1, signer: 'owner', keyId: 1, policyVersion: 1, messages, memo: '', auth });
  const simulated = pqc.txBody(messages, '', [pqc.pqcExtension({ signer: 'owner', keyId: 1, policyVersion: 1, signature: new Uint8Array(3309) })]);
  assert.equal(simulated.length, signed.body.length);
  assert(simulated.length - pqc.txBody(messages).length > 3309);
});

test('local Cosmos DIRECT signature verification detects modified fees', () => {
  const secret = new Uint8Array(32).fill(9), publicKey = secp256k1.getPublicKey(secret);
  const doc = pqc.directSignDoc(new Uint8Array([1]), new Uint8Array([2]), 'vota-testnet', '123');
  const signature = secp256k1.sign(doc, secret);
  assert(secp256k1.verify(signature, doc, publicKey));
  assert(!secp256k1.verify(signature, pqc.directSignDoc(new Uint8Array([1]), new Uint8Array([3]), 'vota-testnet', '123'), publicKey));
});

test('transaction validity and expiry respect exact block and sequence boundaries', () => {
  assert.equal(core.transactionTimeout('100'), '220');
  assert.equal(core.transactionTimeout('9007199254740993'), '9007199254741113');
  for (const args of [[0], ['01'], [9007199254740992], ['9223372036854775807'], ['100', 0]]) {
    assert.throws(() => core.transactionTimeout(...args));
  }
  const pending = { timeoutHeight: '220', accountNumber: '42', sequence: '7' };
  const snapshot = { height: '220', accountNumber: '42', sequence: '7' };
  assert.equal(core.assessExpiredTransaction(pending, snapshot), 'waiting');
  assert.equal(core.assessExpiredTransaction(pending, { ...snapshot, height: '221' }), 'expired-unused');
  assert.equal(core.assessExpiredTransaction(pending, { ...snapshot, height: '221', sequence: '8' }), 'review');
  assert.equal(core.assessExpiredTransaction({}, snapshot), 'legacy');
  assert.equal(core.assessExpiredTransaction({ ...pending, timeoutHeight: '0' }, snapshot), 'legacy');
  for (const change of [{ sequence: '6' }, { accountNumber: '43' }, { height: 9007199254740992 }, { sequence: '01' }]) {
    assert.throws(() => core.assessExpiredTransaction(pending, { ...snapshot, height: '221', ...change }));
  }
});

test('the ML-only page rejects SLH before requesting key material',()=>{
  for(const v of [6,7])assert.throws(()=>core.openMlBackup({v,algorithm:2},undefined,bind),/Import SLH backups in PQC Signer/);
});
