// Minimal browser-side PQCAuth v1 client: canonical protobuf for the docs and
// transactions x/pqcauth verifies. Mirrors v1.1.0 (commit 7cd976b):
//   x/pqcauth/types/signing.go, canonical_tx.go, crypto/mldsa65.go.
// The ML-DSA implementation is injected (noble ml_dsa65) so this file has no deps.

export const ALGORITHM_ML_DSA_65 = 1;
export const KEY_ROLE_SIGNING = 1;
export const KEY_ROLE_RECOVERY = 2;
export const FORMAT_VERSION_V1 = 1;
export const TX_CONTEXT = "doravota/pqcauth/tx/v1";
export const REGISTER_CONTEXT = "doravota/pqcauth/register/v1";
export const EXTENSION_TYPE_URL = "/doravota.pqcauth.v1.ExtensionPQCAuth";

const te = new TextEncoder();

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

// ---------- domain separation (crypto/mldsa65.go domainSeparatedMessage) ----------
// The chain verifies ML-DSA over 0x00 || len(ctx) || ctx || message with an EMPTY
// FIPS 204 context, so sign this exact byte string with context left empty.
export function domainSeparated(context, message) {
  const c = te.encode(context);
  if (c.length > 255) throw new Error("context too large");
  return concat(Uint8Array.of(0, c.length), c, message);
}

// ---------- signing documents ----------

export function keyProofDocV1(d) {
  return concat(
    vi(1, FORMAT_VERSION_V1), ld(2, d.networkId), ld(3, d.chainId), ld(4, d.owner),
    vi(5, d.proposedKeyId), vi(6, ALGORITHM_ML_DSA_65), ld(7, d.publicKey), vi(8, d.role),
    ld(9, d.purpose), vi(10, d.currentPolicyVersion ?? 0),
  );
}

export function pqcSignDocV1(d) {
  return concat(
    vi(1, FORMAT_VERSION_V1), ld(2, d.networkId), ld(3, d.chainId), vi(4, d.accountNumber),
    vi(5, d.sequence), vi(6, uint32(d.signerIndex ?? 0)), ld(7, d.signer), vi(8, d.keyId),
    vi(9, ALGORITHM_ML_DSA_65), vi(10, d.policyVersion), ld(11, d.bodyWithoutPqcAuth), ld(12, d.authInfo),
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

export function msgRotateKey(owner, newKeyId, newPublicKey, proof) {
  return any('/doravota.pqcauth.v1.MsgRotateKey', concat(ld(1, owner), vi(2, newKeyId),
    vi(3, ALGORITHM_ML_DSA_65), ld(4, newPublicKey), ld(5, proof)));
}

export function msgRegisterKey(m) {
  return any("/doravota.pqcauth.v1.MsgRegisterKey", concat(
    ld(1, m.owner), vi(2, m.expectedSigningKeyId), vi(3, ALGORITHM_ML_DSA_65), ld(4, m.signingPublicKey),
    ld(5, m.signingKeyProof), vi(6, 1 /* self_enforce must be true in v1 */), vi(7, ALGORITHM_ML_DSA_65),
    ld(8, m.recoveryPublicKey), ld(9, m.recoveryKeyProof),
  ));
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

export function pqcExtension(s) {
  const entry = concat(ld(1, s.signer), vi(2, uint32(s.signerIndex ?? 0)), vi(3, s.keyId),
    vi(4, ALGORITHM_ML_DSA_65), vi(5, s.policyVersion), ld(6, s.signature));
  return any(EXTENSION_TYPE_URL, concat(vi(1, FORMAT_VERSION_V1), ld(2, entry)));
}

export const txRaw = (body, auth, sig) => concat(ld(1, body), ld(2, auth), ld(3, sig));
// Cosmos SIGN_MODE_DIRECT sign bytes, used to verify Keplr's returned signature.
export const directSignDoc = (body, auth, chainId, accountNumber) =>
  concat(ld(1, body), ld(2, auth), ld(3, chainId), vi(4, accountNumber));

// ---------- high-level helpers ----------

// Proof that the browser holds a new key, bound to owner/key id/role/purpose/network.
export function makeKeyProof(mldsa, { secretKey, publicKey, networkId, chainId, owner, keyId, role, purpose, policyVersion }) {
  const doc = keyProofDocV1({ networkId, chainId, owner, proposedKeyId: keyId, publicKey, role, purpose,
    currentPolicyVersion: policyVersion });
  return mldsa.sign(domainSeparated(REGISTER_CONTEXT, doc), secretKey, { extraEntropy: false });
}

// Sign the transaction intent and return the body that carries the extension.
export function attachPqcSignature(mldsa, { secretKey, networkId, chainId, accountNumber, sequence, signer,
  keyId, policyVersion, messages, memo, auth, timeoutHeight = 0 }) {
  const bodyWithoutPqcAuth = txBody(messages, memo, [], timeoutHeight);
  const doc = pqcSignDocV1({ networkId, chainId, accountNumber, sequence, signer, keyId, policyVersion,
    bodyWithoutPqcAuth, authInfo: auth });
  const signature = mldsa.sign(domainSeparated(TX_CONTEXT, doc), secretKey, { extraEntropy: false });
  const ext = pqcExtension({ signer, keyId, policyVersion, signature });
  return { body: txBody(messages, memo, [ext], timeoutHeight), bodyWithoutPqcAuth, signDoc: doc, signature };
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
