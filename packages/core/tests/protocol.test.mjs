import test from 'node:test';
import assert from 'node:assert/strict';
import * as p from '../src/protocol.js';

const max = (1n << 64n) - 1n;
const empty = new Uint8Array();
const doc = { networkId: new Uint8Array(32), chainId: 'test', accountNumber: '42', sequence: '7', signer: 'owner',
  keyId: '1', policyVersion: '1', bodyWithoutPqcAuth: empty, authInfo: empty };

test('uint64 preserves exact decimal/bigint values and canonical protobuf boundaries', () => {
  for (const n of [0n, 1n, 127n, 128n, 9007199254740993n, max]) {
    assert.equal(p.uint64(String(n)), n);
    assert.deepEqual(p.directSignDoc(empty, empty, '', n), p.directSignDoc(empty, empty, '', String(n)));
  }
  assert.equal(p.uint64(Number.MAX_SAFE_INTEGER), BigInt(Number.MAX_SAFE_INTEGER));
  assert.deepEqual(p.directSignDoc(empty, empty, '', 0), empty);
  assert.deepEqual([...p.directSignDoc(empty, empty, '', max)], [32, ...Array(9).fill(255), 1]);
});

test('integer input rejects overflow, precision loss, coercion and noncanonical strings', () => {
  for (const bad of [-1, -1n, max + 1n, String(max + 1n), Number.MAX_SAFE_INTEGER + 1,
    Infinity, NaN, 1.5, '', ' ', '01', '+1', '-0', '1.0', '1e3', '0xff', '1'.repeat(10000),
    true, false, null, undefined, {}, { toString: () => '1' }]) {
    assert.throws(() => p.uint64(bad));
    assert.throws(() => p.directSignDoc(empty, empty, 'test', bad));
  }
});

test('all public uint64 encoding paths enforce the same range', () => {
  const invalid = max + 1n;
  for (const field of ['accountNumber', 'sequence', 'keyId', 'policyVersion']) {
    assert.throws(() => p.pqcSignDocV1({ ...doc, [field]: invalid }), /uint64/);
  }
  assert.throws(() => p.txBody([], '', [], invalid), /uint64/);
  const auth = { pubkey: empty, sequence: 0, denom: 'peaka', feeAmount: '1', gasLimit: 1 };
  for (const field of ['sequence', 'gasLimit']) assert.throws(() => p.authInfo({ ...auth, [field]: invalid }), /uint64/);
  const proof = { networkId: new Uint8Array(32), chainId: 'test', owner: 'owner', proposedKeyId: 1,
    publicKey: new Uint8Array(1952), role: 1, purpose: 'register-signing', currentPolicyVersion: 0 };
  for (const field of ['proposedKeyId', 'currentPolicyVersion']) {
    assert.throws(() => p.keyProofDocV1({ ...proof, [field]: invalid }), /uint64/);
  }
  assert.throws(() => p.msgRegisterKey({ owner: 'owner', expectedSigningKeyId: invalid }), /uint64/);
  for (const field of ['keyId', 'policyVersion']) {
    assert.throws(() => p.pqcExtension({ signer: 'owner', keyId: 1, policyVersion: 1, signature: new Uint8Array(3309), [field]: invalid }), /uint64/);
  }
});

test('signer indices use uint32 rather than the wider uint64 range', () => {
  for (const signerIndex of [0, '4294967295']) {
    assert.doesNotThrow(() => p.pqcSignDocV1({ ...doc, signerIndex }));
    assert.doesNotThrow(() => p.pqcExtension({ ...doc, signerIndex, signature: new Uint8Array(3309) }));
  }
  for (const signerIndex of [4294967296n, -1, 1.5]) {
    assert.throws(() => p.pqcSignDocV1({ ...doc, signerIndex }));
    assert.throws(() => p.pqcExtension({ ...doc, signerIndex, signature: new Uint8Array(3309) }));
  }
});

test('invalid signing input is rejected before invoking the PQC signer', () => {
  let calls = 0;
  const signer = { sign() { calls++; throw new Error('must not sign'); } };
  assert.throws(() => p.attachPqcSignature(signer, { ...doc, accountNumber: max + 1n,
    messages: [], memo: '', auth: empty }), /uint64/);
  assert.throws(() => p.makeKeyProof(signer, { networkId: new Uint8Array(32), chainId: 'test', owner: 'owner',
    keyId: max + 1n, publicKey: new Uint8Array(1952), role: 1, purpose: 'register-signing' }), /uint64/);
  assert.equal(calls, 0);
});

test('MsgDelegate bytes match the independent Cosmos protobuf encoder vector',async()=>{
  const {readFile}=await import('node:fs/promises');
  const vector=JSON.parse(await readFile(new URL('./delegate-vector.json',import.meta.url),'utf8'));
  const v=vector.value;
  assert.equal(Buffer.from(p.msgDelegate(v.delegatorAddress,v.validatorAddress,v.amount.denom,v.amount.amount)).toString('hex'),vector.hex);
});
