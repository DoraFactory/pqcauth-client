import { sha256 } from '@noble/hashes/sha2.js';
import { assertWalletBinding } from '@dorafactory/pqcauth-sdk';
export { decodeAddress } from '@dorafactory/pqcauth-sdk';
import { secp256k1 } from '@noble/curves/secp256k1.js';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import * as protocol from '@dorafactory/pqcauth-core/protocol';
import { openSeed } from '@dorafactory/pqcauth-core/backup';
import { CONFIG } from './config.js';
const te = new TextEncoder();
export { ml_dsa65 };
export const b64 = b => btoa(String.fromCharCode(...b));
export const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
export const hex = b => Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
export const fingerprint = b => hex(sha256(b));
export const equal = (a, b) => a?.length === b?.length && a.every((x, i) => x === b[i]);

export function validateWallet(k) {
  if (k?.algo !== 'secp256k1' || typeof k.pubKey !== 'string') throw new Error('This version supports only classical secp256k1 accounts');
  const pub = unb64(k.pubKey);
  assertWalletBinding(k.bech32Address, pub);
  return k;
}
export function formatDora(value) {
  const n = BigInt(value), frac = (n % 10n ** 18n).toString().padStart(18, '0').replace(/0+$/, '');
  return `${n / 10n ** 18n}${frac ? '.' + frac : ''}`;
}
export const binding = owner => ({ chain_id: CONFIG.chainId, network_id: CONFIG.networkId, owner, role: 'signing' });
export async function unlockBackup(record, password, owner, expectedPublicKey) {
  if (![2,4].includes(record?.v) || record.kdf !== 'PBKDF2-SHA256-600000' || !/^[a-f0-9]{64}$/.test(record.public_key_sha256 || '') ||
      Object.entries(binding(owner)).some(([k, v]) => record[k] !== v)) throw new Error('Backup format, account, network, or role mismatch; import a signing backup');
  let seed, pair;
  try {
    seed = await openSeed(record, password, binding(owner));
    pair = ml_dsa65.keygen(seed);
  } catch { throw new Error('Wrong backup password or corrupted file'); }
  finally { seed?.fill(0); }
  if (fingerprint(pair.publicKey) !== record.public_key_sha256 || b64(pair.publicKey) !== expectedPublicKey) {
    pair.secretKey.fill(0); throw new Error('PQC key does not match the active on-chain public key; cleared');
  }
  return pair;
}
export function safeRecord(r) {
  const keys = ['v', 'chain_id', 'network_id', 'owner', 'role', 'public_key_sha256', 'kdf', 'salt', 'iv', 'ct'];
  if (r.v === 4) keys.push('peer_sha256');
  return Object.fromEntries(keys.map(k => [k, r[k]]));
}
export function makeProbe({ wallet, info, policy, secretKey, nonce }) {
  validateWallet(wallet);
  const accountNumber = protocol.accountNumberOf(info);
  const sequence = protocol.uint64(info.sequence === undefined ? '0' : info.sequence, 'sequence').toString();
  const memo = `PQC Auth extension compatibility probe ${nonce}`;
  const auth = protocol.authInfo({ pubkey: unb64(wallet.pubKey), sequence, denom: 'peaka', feeAmount: 5000000000000000n, gasLimit: 500000n });
  const messages = [protocol.msgSend(wallet.bech32Address, wallet.bech32Address, 'peaka', '1000000000000000')];
  // Already expired on this long-running testnet. Even an extracted signature cannot be accepted there.
  const timeoutHeight = 1;
  let body = protocol.txBody(messages, memo, [], timeoutHeight), pqcVerified = false;
  if (secretKey) {
    if (!policy?.active_signing_key || !policy.policy.self_enforced) throw new Error('PQC protection is not active yet');
    const signed = protocol.attachPqcSignature(ml_dsa65, { secretKey, networkId: unb64(CONFIG.networkId), chainId: CONFIG.chainId,
      accountNumber, sequence, signer: wallet.bech32Address,
      keyId: policy.active_signing_key.key_id, policyVersion: policy.policy.policy_version, messages, memo, auth, timeoutHeight });
    pqcVerified = ml_dsa65.verify(signed.signature, protocol.domainSeparated(protocol.TX_CONTEXT, signed.signDoc), unb64(policy.active_signing_key.public_key));
    if (!pqcVerified) throw new Error('Local PQC signature verification failed');
    body = signed.body;
  }
  return { args: { owner: wallet.bech32Address, chainId: CONFIG.chainId, accountNumber, bodyBytes: b64(body), authInfoBytes: b64(auth) },
    pqcVerified, timeoutHeight, memo };
}
export function verifyReply(expected, response, wallet) {
  const s = response?.signed;
  if (!s || ['chainId', 'accountNumber', 'bodyBytes', 'authInfoBytes'].some(k => s[k] !== expected[k])) throw new Error('Keplr returned different transaction contents or fees; rejected');
  if (response.signature?.pub_key?.type !== 'tendermint/PubKeySecp256k1' || response.signature.pub_key.value !== wallet.pubKey) throw new Error('Returned signing public key mismatch');
  const sig = unb64(response.signature.signature);
  if (sig.length !== 64 || !secp256k1.verify(sig, protocol.directSignDoc(unb64(s.bodyBytes), unb64(s.authInfoBytes), s.chainId, s.accountNumber), unb64(wallet.pubKey))) throw new Error('Local classical signature verification failed');
  return { classicVerified: true, transactionHash: fingerprint(protocol.txRaw(unb64(s.bodyBytes), unb64(s.authInfoBytes), sig)).toUpperCase(), broadcast: false };
}
export function offlinePqcTest() {
  const seed = crypto.getRandomValues(new Uint8Array(32));
  const pair = ml_dsa65.keygen(seed); seed.fill(0);
  try {
    const message = te.encode(`Dora PQC extension offline self-test:${crypto.randomUUID()}`);
    const sig = ml_dsa65.sign(message, pair.secretKey);
    const good = ml_dsa65.verify(sig, message, pair.publicKey);
    message[0] ^= 1;
    const rejectsTamper = !ml_dsa65.verify(sig, message, pair.publicKey);
    if (!good || !rejectsTamper) throw new Error('ML-DSA self-test failed');
    return { algorithm: 'ML-DSA-65', signatureBytes: sig.length, verified: good, rejectsTamper, ephemeral: true };
  } finally { pair.secretKey.fill(0); }
}
