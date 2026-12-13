import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import * as p from '../src/protocol.js';

const fixture = file => JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'));
const decode = s => Uint8Array.from(Buffer.from(s, 'base64'));
const hex = s => Uint8Array.from(Buffer.from(s, 'hex'));
const digest = value => createHash('sha256').update(value).digest('hex');
const ml = p.ALGORITHM_ML_DSA_65, slh = p.ALGORITHM_SLH_DSA_SHA2_128S;

test('algorithm identity and lengths are explicit, with no length-based fallback', () => {
  for (const [id, name, chainName, sizes] of [
    [ml, 'ML-DSA-65', 'ALGORITHM_ML_DSA_65', [32, 1952, 4032, 3309]],
    [slh, 'SLH-DSA-SHA2-128s', 'ALGORITHM_SLH_DSA_SHA2_128S', [48, 32, 64, 7856]],
  ]) {
    const info = p.algorithmInfo(id);
    assert.deepEqual([info.seedBytes, info.publicKeyBytes, info.secretKeyBytes, info.signatureBytes], sizes);
    assert.equal(info.id, id);
    assert.equal(info.name, name);
    assert.equal(p.algorithmInfo(name), info);
    assert.equal(p.algorithmInfo(chainName), info);
    assert.throws(() => p.generateKeyPair(id, new Uint8Array(info.seedBytes - 1)), /seed/);
    assert.throws(() => p.signProtocol(id, new Uint8Array(info.secretKeyBytes + 1), '', new Uint8Array()), /secretKey/);
    assert.throws(() => p.verifyProtocol(id, new Uint8Array(info.publicKeyBytes - 1), '', new Uint8Array(), new Uint8Array()), /publicKey/);
    assert.throws(() => p.verifyProtocol(id, new Uint8Array(info.publicKeyBytes), '', new Uint8Array(), new Uint8Array()), /signature/);
  }
  for (const unknown of [undefined, null, false, 0, '1', 3, 'SLH-DSA-SHAKE-128s', {}, 'toString']) {
    assert.throws(() => p.algorithmInfo(unknown), /algorithm/);
    assert.throws(() => p.generateKeyPair(unknown), /algorithm/);
  }
});

test('SLH pure Go vector binds the exact canonical document, public key and protocol envelope', () => {
  const v = fixture('./slh-sign-doc.json');
  const doc = p.pqcSignDocV1({ ...v, networkId: decode(v.networkId), authInfo: decode(v.authInfo),
    bodyWithoutPqcAuth: decode(v.bodyWithoutPqcAuth) });
  assert.deepEqual(doc, decode(v.signDoc));
  const keys = p.generateKeyPair(slh, hex(v.seed));
  assert.deepEqual(keys.publicKey, hex(v.publicKey));
  assert.equal(digest(keys.secretKey), v.secretKeySha256);
  const corrupted = keys.secretKey.slice();
  corrupted[corrupted.length - 1] ^= 1;
  assert.throws(() => p.signProtocol(slh, corrupted, p.TX_CONTEXT, doc), /root/);
  const signature = decode(v.goSignature);
  assert.ok(p.verifyProtocol(slh, keys.publicKey, p.TX_CONTEXT, doc, signature));
  assert.equal(p.verifyProtocol(slh, keys.publicKey, p.RECOVERY_CONTEXT, doc, signature), false);
  assert.equal(p.verifyProtocol(slh, keys.publicKey, p.TX_CONTEXT, p.domainSeparated(p.TX_CONTEXT, doc), signature), false);
  const generated = p.signProtocol(slh, keys.secretKey, p.TX_CONTEXT, doc);
  assert.equal(generated.length, 7856);
  assert.ok(p.verifyProtocol(slh, keys.publicKey, p.TX_CONTEXT, doc, generated));
  generated[generated.length - 1] ^= 1;
  assert.equal(p.verifyProtocol(slh, keys.publicKey, p.TX_CONTEXT, doc, generated), false);
});

test('omitted ML and explicit ML produce identical proof, transaction and extension bytes', () => {
  const keys = p.generateKeyPair(ml, new Uint8Array(32).fill(5));
  const d = { ...keys, networkId: Uint8Array.of(1), chainId: 'vota-test', owner: 'owner', signer: 'owner',
    accountNumber: 8, sequence: 9, keyId: 1, policyVersion: 4, role: 1, purpose: 'rotate-signing',
    messages: [p.msgSetProtection('owner', true)], auth: Uint8Array.of(1), timeoutHeight: 55 };
  const doc = p.keyProofDocV1({ ...d, proposedKeyId: 1, currentPolicyVersion: 4 });
  const expected = ml_dsa65.sign(p.domainSeparated(p.ROTATE_CONTEXT, doc), keys.secretKey, { extraEntropy: false });
  assert.deepEqual(p.makeKeyProof(ml_dsa65, d), expected);
  assert.deepEqual(p.makeKeyProof({ ...d, algorithm: ml }), expected);
  assert.deepEqual(p.attachPqcSignature(ml_dsa65, d), p.attachPqcSignature({ ...d, algorithm: ml }));
  assert.throws(() => p.makeKeyProof({ ...d, role: 2 }), /role or purpose/);
  assert.throws(() => p.attachPqcSignature({ ...d, algorithm: 0 }), /algorithm/);
});

test('mixed registration, rotations and ordered extensions use the algorithm of each key', () => {
  const m = { owner: 'owner', expectedSigningKeyId: 1, signingAlgorithm: slh, recoveryAlgorithm: ml,
    signingPublicKey: new Uint8Array(32), recoveryPublicKey: new Uint8Array(1952),
    signingKeyProof: new Uint8Array(7856), recoveryKeyProof: new Uint8Array(3309) };
  assert.ok(p.msgRegisterKey(m).length > 10000);
  assert.throws(() => p.msgRegisterKey({ ...m, signingAlgorithm: ml }), /signingPublicKey/);
  assert.throws(() => p.msgRegisterKey({ ...m, recoveryKeyProof: m.signingKeyProof }), /recoveryKeyProof/);
  for (const rotate of [p.msgRotateKey, p.msgRotateRecoveryKey]) {
    assert.ok(rotate('owner', 3, m.signingPublicKey, m.signingKeyProof, slh).length > 7856);
    assert.throws(() => rotate('owner', 3, m.signingPublicKey, m.signingKeyProof, ml), /newPublicKey/);
  }
  const first = { signer: 'owner', signerIndex: 0, keyId: 1, policyVersion: 4, algorithm: slh, signature: m.signingKeyProof };
  const second = { ...first, signer: 'payer', signerIndex: 1, algorithm: ml, signature: m.recoveryKeyProof };
  assert.ok(p.pqcExtension([first, second]).length > 11000);
  assert.throws(() => p.pqcExtension([second, first]), /strictly increasing/);
  assert.throws(() => p.pqcExtension([first, first]), /strictly increasing/);
  assert.throws(() => p.pqcExtension({ ...first, signature: second.signature }), /signature/);
  assert.throws(() => p.pqcExtension({ ...first, algorithm: null }), /algorithm/);
});

for (const v of fixture('./recovery-transactions.json').cases) {
  test(`rebuild committed Go recovery ${v.txhash.slice(0, 12)} (${v.recoveryAlgorithm})`, () => {
    const m = v.message;
    const message = { owner: m.owner, recoveryKeyId: m.recovery_key_id, recoveryAlgorithm: v.recoveryAlgorithm,
      expectedNewSigningKeyId: m.expected_new_signing_key_id, newSigningAlgorithm: m.new_signing_algorithm,
      newSigningPublicKey: decode(m.new_signing_public_key), newSigningKeyProof: decode(m.new_signing_key_proof),
      expectedRecoveryDelayBlocks: m.expected_recovery_delay_blocks, recoverySignature: decode(m.recovery_signature) };
    const auth = p.authInfo({ pubkey: decode(v.signerInfo.public_key.key), sequence: v.signerInfo.sequence,
      denom: v.fee.amount[0].denom, feeAmount: v.fee.amount[0].amount, gasLimit: v.fee.gas_limit });
    const body = p.txBody([p.msgRecoverKey(message)], v.memo, [], v.timeoutHeight);
    assert.equal(digest(p.txRaw(body, auth, decode(v.classicSignature))).toUpperCase(), v.txhash);
    const d = { message, networkId: decode(v.networkId), chainId: v.chainId, accountNumber: v.accountNumber,
      sequence: v.signerInfo.sequence, signer: m.owner, policyVersion: v.policyVersion, memo: v.memo,
      timeoutHeight: v.timeoutHeight, auth };
    const pub = decode(v.recoveryPublicKey);
    assert.throws(() => p.prepareRecoveryAuthorization({ ...d, message: { ...message, recoveryAlgorithm: undefined } }), /algorithm/);
    const { signDoc } = p.prepareRecoveryAuthorization(d);
    assert.ok(p.verifyProtocol(message.recoveryAlgorithm, pub, p.RECOVERY_CONTEXT, signDoc, message.recoverySignature));
    const proofDoc = p.keyProofDocV1({ ...d, owner: m.owner, proposedKeyId: message.expectedNewSigningKeyId,
      algorithm: message.newSigningAlgorithm, publicKey: message.newSigningPublicKey, role: 1,
      purpose: 'recover-signing', currentPolicyVersion: v.policyVersion });
    assert.ok(p.verifyProtocol(message.newSigningAlgorithm, message.newSigningPublicKey,
      p.RECOVERY_KEY_PROOF_CONTEXT, proofDoc, message.newSigningKeyProof));
    for (const changed of [{ memo: 'changed' }, { auth: Uint8Array.of(0) }, { signerIndex: 1 },
      { message: { ...message, expectedRecoveryDelayBlocks: 91 } }]) {
      const altered = p.prepareRecoveryAuthorization({ ...d, ...changed });
      assert.equal(p.verifyProtocol(message.recoveryAlgorithm, pub, p.RECOVERY_CONTEXT, altered.signDoc, message.recoverySignature), false);
    }
    const keys = p.generateKeyPair(message.recoveryAlgorithm, new Uint8Array(p.algorithmInfo(message.recoveryAlgorithm).seedBytes));
    const signed = p.makeRecoveryAuthorization({ ...d, secretKey: keys.secretKey });
    assert.deepEqual(signed.signDoc, signDoc);
    assert.ok(p.verifyProtocol(message.recoveryAlgorithm, keys.publicKey, p.RECOVERY_CONTEXT, signDoc, signed.signature));
    assert.deepEqual(signed.message, p.msgRecoverKey({ ...message, recoverySignature: signed.signature }));
    assert.throws(() => p.msgRecoverKey({ ...message, recoveryAlgorithm: message.newSigningAlgorithm }), /recoverySignature/);
  });
}

test('committed SLH recovery rotation binds a recovery PoP and a separate active signing extension', () => {
  const v = fixture('./rotate-recovery-transaction.json');
  const { body, auth_info: authInfo, signatures } = v.tx;
  const [m] = body.messages;
  const [signerInfo] = authInfo.signer_infos;
  const [entry] = body.extension_options[0].signatures;
  const key = decode(m.new_public_key), proof = decode(m.new_key_proof);
  const activeKey = decode(v.activeSigningPublicKey), signature = decode(entry.signature);
  assert.equal(p.algorithmInfo(m.new_algorithm).id, slh);
  assert.equal(p.algorithmInfo(entry.algorithm).id, slh);
  assert.equal(entry.signer, m.owner);
  assert.notDeepEqual(activeKey, key);
  const wrongNetworkId = decode(v.wrongNetworkId);
  const auth = p.authInfo({ pubkey: decode(signerInfo.public_key.key), sequence: signerInfo.sequence,
    denom: authInfo.fee.amount[0].denom, feeAmount: authInfo.fee.amount[0].amount, gasLimit: authInfo.fee.gas_limit });
  const doc = { networkId: decode(v.networkId), chainId: v.chainId, owner: m.owner,
    proposedKeyId: m.expected_new_key_id, publicKey: key, role: p.KEY_ROLE_RECOVERY,
    purpose: 'rotate-recovery', algorithm: m.new_algorithm, currentPolicyVersion: entry.policy_version };
  const proofDoc = p.keyProofDocV1(doc);
  assert.ok(p.verifyProtocol(slh, key, p.ROTATE_RECOVERY_CONTEXT, proofDoc, proof));
  assert.equal(p.verifyProtocol(slh, activeKey, p.ROTATE_RECOVERY_CONTEXT, proofDoc, proof), false);
  assert.equal(p.verifyProtocol(slh, key, p.ROTATE_CONTEXT, proofDoc, proof), false);
  assert.equal(p.verifyProtocol(slh, key, p.ROTATE_RECOVERY_CONTEXT,
    p.keyProofDocV1({ ...doc, networkId: wrongNetworkId }), proof), false);
  const msg = p.msgRotateRecoveryKey(m.owner, m.expected_new_key_id, key, proof, m.new_algorithm);
  const txDoc = { networkId: doc.networkId, chainId: v.chainId, accountNumber: v.accountNumber,
    sequence: signerInfo.sequence, signerIndex: entry.signer_index, signer: entry.signer,
    keyId: entry.key_id, algorithm: entry.algorithm, policyVersion: entry.policy_version,
    bodyWithoutPqcAuth: p.txBody([msg], body.memo, [], body.timeout_height), authInfo: auth };
  const signedDoc = p.pqcSignDocV1(txDoc);
  assert.ok(p.verifyProtocol(entry.algorithm, activeKey, p.TX_CONTEXT, signedDoc, signature));
  assert.equal(p.verifyProtocol(entry.algorithm, key, p.TX_CONTEXT, signedDoc, signature), false);
  assert.equal(p.verifyProtocol(entry.algorithm, activeKey, p.ROTATE_RECOVERY_CONTEXT, signedDoc, signature), false);
  assert.equal(p.verifyProtocol(entry.algorithm, activeKey, p.TX_CONTEXT,
    p.pqcSignDocV1({ ...txDoc, networkId: wrongNetworkId }), signature), false);
  const ext = p.pqcExtension({ signer: entry.signer, signerIndex: entry.signer_index, keyId: entry.key_id,
    policyVersion: entry.policy_version, algorithm: entry.algorithm, signature });
  const finalBody = p.txBody([msg], body.memo, [ext], body.timeout_height);
  assert.equal(digest(p.txRaw(finalBody, auth, decode(signatures[0]))).toUpperCase(), v.txhash);
});

test('expanded ML checks tr and low bits in every row, independently of trial signatures', () => {
  const pair = ml_dsa65.keygen(new Uint8Array(32).fill(7));
  p.checkExpandedSigningKey(pair);
  const bytes = Buffer.from(pair.secretKey);
  const copy = p.expandedMLKeyPair(bytes);
  copy.secretKey.fill(0);
  assert.deepEqual(Uint8Array.from(bytes), pair.secretKey);
  for (const offset of [64, 127, 1536, 1952, 2368, 2784, 3200, 3616, 4031]) {
    const corrupted = pair.secretKey.slice();
    corrupted[offset] ^= 1;
    assert.deepEqual(ml_dsa65.getPublicKey(corrupted), pair.publicKey);
    assert.throws(() => p.expandedMLKeyPair(corrupted), /Invalid expanded signing key/);
  }
  assert.throws(() => p.checkExpandedSigningKey({ ...pair, publicKey: new Uint8Array(1952) }), /Invalid expanded/);
});
