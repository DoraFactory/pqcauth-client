import { ALGORITHM_ML_DSA_65, algorithmInfo, bytes, domainSeparated, signProtocol } from './algorithms.js';
import { bytesEqual } from './bytes.js';
export { ALGORITHM_ML_DSA_65, ALGORITHM_SLH_DSA_SHA2_128S, algorithmInfo,
  domainSeparated, checkExpandedSigningKey, expandedMLKeyPair, generateKeyPair, signProtocol, verifyProtocol } from './algorithms.js';

export const KEY_ROLE_SIGNING = 1;
export const KEY_ROLE_RECOVERY = 2;
export const FORMAT_VERSION_V1 = 1;
export const TX_CONTEXT = "doravota/pqcauth/tx/v1";
export const REGISTER_CONTEXT = "doravota/pqcauth/register/v1";
export const ROTATE_CONTEXT = "doravota/pqcauth/rotate/v1";
export const ROTATE_RECOVERY_CONTEXT = "doravota/pqcauth/rotate-recovery/v1";
export const RECOVERY_KEY_PROOF_CONTEXT = "doravota/pqcauth/recover-key-proof/v1";
export const RECOVERY_CONTEXT = "doravota/pqcauth/recovery/v1";
export const EXTENSION_TYPE_URL = "/doravota.pqcauth.v1.ExtensionPQCAuth";

const te = new TextEncoder();

// ProtoJSON may omit zero-valued uint64 fields. Keep rejecting malformed
// values, including explicit null, unsafe numbers and missing account data.
export function accountNumberOf(info) {
  if (!info || typeof info !== 'object' || Array.isArray(info)) throw Error('Missing account info');
  const { account_number = '0' } = info;
  return uint64(account_number, 'account_number').toString();
}

// Reject precision loss and implicit coercion before constructing signing bytes.
export function uint64(value, name = 'uint64') {
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value) || value < 0) throw new Error(`${name} must be a safe unsigned integer`);
  } else if (typeof value === 'string') {
    if (value.length > 20 || !/^(0|[1-9][0-9]*)$/.test(value)) throw new Error(`${name} must be a canonical unsigned decimal string`);
  } else if (typeof value !== 'bigint') {
    throw new Error(`${name} must be a bigint, decimal string, or safe integer`);
  }
  const n = BigInt(value);
  if (n < 0n || n > 0xffffffffffffffffn) throw new Error(`${name} is outside uint64 range`);
  return n;
}

function uint32(value) {
  const n = uint64(value, 'uint32');
  if (n > 0xffffffffn) throw new Error('Value is outside uint32 range');
  return n;
}

// ---------- canonical protobuf writer (proto3: zero values omitted, ascending fields) ----------

function uvarint(value) {
  let n = uint64(value);
  const out = [];
  do {
    let b = Number(n & 0x7fn);
    n >>= 7n;
    if (n) b |= 0x80;
    out.push(b);
  } while (n);
  return Uint8Array.from(out);
}

export function concat(...parts) {
  const len = parts.reduce((a, p) => a + p.length, 0);
  const out = new Uint8Array(len);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

const tag = (no, wt) => uvarint((BigInt(no) << 3n) | BigInt(wt));
// uint32/uint64/enum/bool; omitted when zero.
const vi = (no, v) => (uint64(v) === 0n ? new Uint8Array() : concat(tag(no, 0), uvarint(v)));
// bytes / string / embedded message; omitted when empty.
function ld(no, data) {
  const b = typeof data === "string" ? te.encode(data) : data;
  return b.length === 0 ? new Uint8Array() : concat(tag(no, 2), uvarint(b.length), b);
}

function wireAlgorithm(value = ALGORITHM_ML_DSA_65) {
  return algorithmInfo(value);
}

function positiveUint64(value) {
  const n = uint64(value);
  if (n === 0n) throw new RangeError('Expected positive uint64');
  return n;
}

function requiredText(value, label) {
  if (typeof value !== 'string' || !value.length) throw new Error(`${label} must be a nonempty string`);
  return value;
}

function nonemptyBytes(value, label) {
  bytes(value, label);
  if (!value.length) throw new Error(`${label} must not be empty`);
  return value;
}

export function proofContext(role, purpose) {
  switch (purpose) {
    case 'register-signing': if (role === KEY_ROLE_SIGNING) return REGISTER_CONTEXT; break;
    case 'register-recovery': if (role === KEY_ROLE_RECOVERY) return REGISTER_CONTEXT; break;
    case 'rotate-signing': if (role === KEY_ROLE_SIGNING) return ROTATE_CONTEXT; break;
    case 'rotate-recovery': if (role === KEY_ROLE_RECOVERY) return ROTATE_RECOVERY_CONTEXT; break;
    case 'recover-signing': if (role === KEY_ROLE_SIGNING) return RECOVERY_KEY_PROOF_CONTEXT; break;
  }
  throw new Error('Invalid key proof role or purpose');
}

export function keyProofDocV1(d) {
  const id = positiveUint64(d.proposedKeyId);
  const info = wireAlgorithm(d.algorithm);
  proofContext(d.role, d.purpose);
  return concat(
    vi(1, FORMAT_VERSION_V1), ld(2, nonemptyBytes(d.networkId, 'networkId')),
    ld(3, requiredText(d.chainId, 'chainId')), ld(4, requiredText(d.owner, 'owner')),
    vi(5, id), vi(6, info.id), ld(7, bytes(d.publicKey, 'publicKey', info.publicKeyBytes)), vi(8, d.role),
    ld(9, d.purpose), vi(10, d.currentPolicyVersion ?? 0),
  );
}

export function pqcSignDocV1(d) {
  return concat(
    vi(1, FORMAT_VERSION_V1), ld(2, nonemptyBytes(d.networkId, 'networkId')),
    ld(3, requiredText(d.chainId, 'chainId')), vi(4, d.accountNumber), vi(5, d.sequence),
    vi(6, uint32(d.signerIndex ?? 0)), ld(7, requiredText(d.signer, 'signer')), vi(8, positiveUint64(d.keyId)),
    vi(9, wireAlgorithm(d.algorithm).id), vi(10, d.policyVersion),
    ld(11, bytes(d.bodyWithoutPqcAuth, 'bodyWithoutPqcAuth')), ld(12, bytes(d.authInfo, 'authInfo')),
  );
}

export function recoverySignDocV1(d) {
  const proposed = algorithmInfo(d.proposedAlgorithm);
  return concat(
    vi(1, FORMAT_VERSION_V1), ld(2, nonemptyBytes(d.networkId, 'networkId')),
    ld(3, requiredText(d.chainId, 'chainId')), ld(4, requiredText(d.owner, 'owner')),
    vi(5, positiveUint64(d.recoveryKeyId)), vi(6, positiveUint64(d.proposedSigningKeyId)), vi(7, proposed.id),
    ld(8, bytes(d.proposedPublicKey, 'proposedPublicKey', proposed.publicKeyBytes)), vi(9, d.currentPolicyVersion),
    vi(10, d.accountNumber), vi(11, d.sequence), vi(12, uint32(d.signerIndex ?? 0)),
    ld(13, requiredText(d.signer, 'signer')),
    ld(14, nonemptyBytes(d.bodyWithoutRecoverySignature, 'bodyWithoutRecoverySignature')),
    ld(15, nonemptyBytes(d.authInfo, 'authInfo')),
  );
}

// ---------- messages ----------

const coin = (denom, amount) => concat(ld(1, denom), ld(2, String(amount)));
const any = (typeUrl, value) => concat(ld(1, typeUrl), ld(2, value));

export function msgSend(from, to, denom, amount) {
  return any("/cosmos.bank.v1beta1.MsgSend", concat(ld(1, from), ld(2, to), ld(3, coin(denom, amount))));
}

export function msgDelegate(owner, validator, denom, amount) {
  return any('/cosmos.staking.v1beta1.MsgDelegate', concat(ld(1, owner), ld(2, validator), ld(3, coin(denom, amount))));
}

// proto3 omits enabled=false; the owner remains part of the signed message.
export function msgSetProtection(owner, enabled) {
  if (typeof enabled !== 'boolean') throw new Error('enabled must be a boolean');
  return any('/doravota.pqcauth.v1.MsgSetProtection', concat(ld(1, owner), vi(2, enabled ? 1 : 0)));
}

function rotation(type, owner, newKeyId, publicKey, proof, algorithm) {
  const info = wireAlgorithm(algorithm);
  return any(type, concat(ld(1, requiredText(owner, 'owner')), vi(2, positiveUint64(newKeyId)), vi(3, info.id),
    ld(4, bytes(publicKey, 'newPublicKey', info.publicKeyBytes)), ld(5, bytes(proof, 'newKeyProof', info.signatureBytes))));
}

export function msgRotateKey(owner, newKeyId, newPublicKey, proof, algorithm) {
  return rotation('/doravota.pqcauth.v1.MsgRotateKey', owner, newKeyId, newPublicKey, proof, algorithm);
}

export function msgRotateRecoveryKey(owner, newKeyId, newPublicKey, proof, algorithm) {
  return rotation('/doravota.pqcauth.v1.MsgRotateRecoveryKey', owner, newKeyId, newPublicKey, proof, algorithm);
}

export function msgRegisterKey(m) {
  const id = positiveUint64(m.expectedSigningKeyId);
  const signing = wireAlgorithm(m.signingAlgorithm), recovery = wireAlgorithm(m.recoveryAlgorithm);
  bytes(m.signingPublicKey, 'signingPublicKey', signing.publicKeyBytes);
  bytes(m.recoveryPublicKey, 'recoveryPublicKey', recovery.publicKeyBytes);
  if (signing === recovery && bytesEqual(m.signingPublicKey, m.recoveryPublicKey)) throw new Error('Signing and recovery keys must differ');
  return any('/doravota.pqcauth.v1.MsgRegisterKey', concat(
    ld(1, requiredText(m.owner, 'owner')), vi(2, id), vi(3, signing.id), ld(4, m.signingPublicKey),
    ld(5, bytes(m.signingKeyProof, 'signingKeyProof', signing.signatureBytes)), vi(6, 1),
    vi(7, recovery.id), ld(8, m.recoveryPublicKey), ld(9, bytes(m.recoveryKeyProof, 'recoveryKeyProof', recovery.signatureBytes)),
  ));
}

function encodeRecoverKey(m, signature) {
  const proposed = algorithmInfo(m.newSigningAlgorithm);
  const delay = uint64(m.expectedRecoveryDelayBlocks);
  if (delay < 2n || delay > 2000000n) throw new RangeError('Invalid recovery delay');
  return any('/doravota.pqcauth.v1.MsgRecoverKey', concat(
    ld(1, requiredText(m.owner, 'owner')), vi(2, positiveUint64(m.recoveryKeyId)), ld(3, signature),
    vi(4, positiveUint64(m.expectedNewSigningKeyId)), vi(5, proposed.id),
    ld(6, bytes(m.newSigningPublicKey, 'newSigningPublicKey', proposed.publicKeyBytes)),
    ld(7, bytes(m.newSigningKeyProof, 'newSigningKeyProof', proposed.signatureBytes)), vi(8, delay),
  ));
}

export function msgRecoverKey(m) {
  const recovery = algorithmInfo(m.recoveryAlgorithm);
  return encodeRecoverKey(m, bytes(m.recoverySignature, 'recoverySignature', recovery.signatureBytes));
}

export function msgCancelRecovery(owner, pendingSigningKeyId, pendingPolicyVersion) {
  return any('/doravota.pqcauth.v1.MsgCancelRecovery', concat(
    ld(1, requiredText(owner, 'owner')), vi(2, positiveUint64(pendingSigningKeyId)), vi(3, positiveUint64(pendingPolicyVersion))));
}

// ---------- transaction parts ----------

// TxBody: messages=1, memo=2, ..., extension_options=1023.
export function txBody(messages, memo = "", extensionOptions = [], timeoutHeight = 0) {
  return concat(...messages.map((m) => ld(1, m)), ld(2, memo), vi(3, timeoutHeight), ...extensionOptions.map((e) => ld(1023, e)));
}

// AuthInfo with one secp256k1 DIRECT signer: signer_infos=1, fee=2.
export function authInfo({ pubkey, sequence, denom, feeAmount, gasLimit }) {
  const pk = any("/cosmos.crypto.secp256k1.PubKey", ld(1, pubkey));
  const modeInfo = ld(1, vi(1, 1)); // ModeInfo.single{mode: SIGN_MODE_DIRECT}
  const signerInfo = concat(ld(1, pk), ld(2, modeInfo), vi(3, sequence));
  const fee = concat(ld(1, coin(denom, feeAmount)), vi(2, gasLimit));
  return concat(ld(1, signerInfo), ld(2, fee));
}

export function pqcExtension(signers) {
  const entries = Array.isArray(signers) ? signers : [signers];
  if (!entries.length || entries.length > 8) throw new RangeError('Expected 1 to 8 PQC signers');
  let previous = -1n;
  const encoded = entries.map(s => {
    const index = uint32(s.signerIndex ?? 0);
    if (index <= previous) throw new Error('PQC signer indices must be strictly increasing');
    previous = index;
    const info = wireAlgorithm(s.algorithm);
    const entry = concat(ld(1, requiredText(s.signer, 'signer')), vi(2, index), vi(3, positiveUint64(s.keyId)),
      vi(4, info.id), vi(5, positiveUint64(s.policyVersion)), ld(6, bytes(s.signature, 'signature', info.signatureBytes)));
    return ld(2, entry);
  });
  const extension = concat(vi(1, FORMAT_VERSION_V1), ...encoded);
  if (extension.length > 65536) throw new RangeError('PQC extension exceeds 64 KiB');
  return any(EXTENSION_TYPE_URL, extension);
}

export const txRaw = (body, auth, sig) => concat(ld(1, body), ld(2, auth), ld(3, sig));
// Cosmos SIGN_MODE_DIRECT sign bytes, used to verify Keplr's returned signature.
export const directSignDoc = (body, auth, chainId, accountNumber) =>
  concat(ld(1, body), ld(2, auth), ld(3, chainId), vi(4, accountNumber));

// ---------- high-level helpers ----------

// Keep the original (ml_dsa65, options) form for ML-only callers.
function signWith(options, legacy, context, doc) {
  const info = wireAlgorithm(options.algorithm);
  if (legacy === undefined) return signProtocol(info.id, options.secretKey, context, doc);
  if (info.id !== ALGORITHM_ML_DSA_65) throw new Error('Injected signer is supported only for ML-DSA-65');
  const key = bytes(options.secretKey, 'secretKey', info.secretKeyBytes);
  return bytes(legacy.sign(domainSeparated(context, doc), key, { extraEntropy: false }), 'signature', info.signatureBytes);
}

export function makeKeyProof(first, second) {
  const d = second === undefined ? first : second;
  const doc = keyProofDocV1({ ...d, proposedKeyId: d.keyId, currentPolicyVersion: d.policyVersion });
  return signWith(d, second === undefined ? undefined : first, proofContext(d.role, d.purpose), doc);
}

export function attachPqcSignature(first, second) {
  const d = second === undefined ? first : second;
  const bodyWithoutPqcAuth = txBody(d.messages, d.memo, [], d.timeoutHeight);
  const doc = pqcSignDocV1({ ...d, bodyWithoutPqcAuth, authInfo: d.auth });
  const signature = signWith(d, second === undefined ? undefined : first, TX_CONTEXT, doc);
  const ext = pqcExtension({ ...d, signature });
  return { body: txBody(d.messages, d.memo, [ext], d.timeoutHeight), bodyWithoutPqcAuth, signDoc: doc, signature };
}

export function prepareRecoveryAuthorization(d) {
  const m = d.message;
  algorithmInfo(m.recoveryAlgorithm);
  if (d.signer !== m.owner) throw new Error('Recovery signer must be the owner');
  const bodyWithoutRecoverySignature = txBody([encodeRecoverKey(m, new Uint8Array())], d.memo, [], d.timeoutHeight);
  const signDoc = recoverySignDocV1({ ...d, owner: m.owner, recoveryKeyId: m.recoveryKeyId,
    proposedSigningKeyId: m.expectedNewSigningKeyId, proposedAlgorithm: m.newSigningAlgorithm,
    proposedPublicKey: m.newSigningPublicKey, currentPolicyVersion: d.policyVersion,
    bodyWithoutRecoverySignature, authInfo: d.auth });
  return { signDoc, bodyWithoutRecoverySignature };
}

export function makeRecoveryAuthorization(d) {
  const intent = prepareRecoveryAuthorization(d);
  const recovery = algorithmInfo(d.message.recoveryAlgorithm);
  const signature = signProtocol(recovery.id, d.secretKey, RECOVERY_CONTEXT, intent.signDoc);
  return { ...intent, signature, message: msgRecoverKey({ ...d.message, recoverySignature: signature }) };
}

// Canonical messages reviewed by the explicit Explorer allowlist in the SDK.
export function encodeExplorerMessage({typeUrl,value:v}) {
  let data;
  switch(typeUrl){
    case '/cosmos.bank.v1beta1.MsgSend':data=concat(ld(1,v.fromAddress),ld(2,v.toAddress),...v.amount.map(c=>ld(3,coin(c.denom,c.amount))));break;
    case '/cosmos.staking.v1beta1.MsgDelegate':case '/cosmos.staking.v1beta1.MsgUndelegate':data=concat(ld(1,v.delegatorAddress),ld(2,v.validatorAddress),ld(3,coin(v.amount.denom,v.amount.amount)));break;
    case '/cosmos.staking.v1beta1.MsgBeginRedelegate':data=concat(ld(1,v.delegatorAddress),ld(2,v.validatorSrcAddress),ld(3,v.validatorDstAddress),ld(4,coin(v.amount.denom,v.amount.amount)));break;
    case '/cosmos.distribution.v1beta1.MsgWithdrawDelegatorReward':data=concat(ld(1,v.delegatorAddress),ld(2,v.validatorAddress));break;
    case '/cosmos.distribution.v1beta1.MsgWithdrawValidatorCommission':data=ld(1,v.validatorAddress);break;
    case '/cosmos.gov.v1.MsgVote':data=concat(vi(1,v.proposalId),ld(2,v.voter),vi(3,v.option),ld(4,v.metadata));break;
    case '/cosmos.gov.v1.MsgDeposit':data=concat(vi(1,v.proposalId),ld(2,v.depositor),...v.amount.map(c=>ld(3,coin(c.denom,c.amount))));break;
    case '/ibc.applications.transfer.v1.MsgTransfer':{
      const h=concat(vi(1,v.timeoutHeight.revisionNumber),vi(2,v.timeoutHeight.revisionHeight));
      data=concat(ld(1,v.sourcePort),ld(2,v.sourceChannel),ld(3,coin(v.token.denom,v.token.amount)),ld(4,v.sender),ld(5,v.receiver),h.length?ld(6,h):Uint8Array.of(50,0),vi(7,v.timeoutTimestamp),ld(8,v.memo));break;
    }
    default:throw Error('Unsupported Explorer message');
  }
  return any(typeUrl,data);
}
