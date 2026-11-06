import { sha256 } from '@noble/hashes/sha2.js';
import { ripemd160 } from '@noble/hashes/legacy.js';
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

// Only decoding addresses returned by a wallet; checksum and public-key binding are both verified.
export function decodeAddress(address) {
  const alphabet = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
  if (!/^dora1[0-9a-z]{38}$/.test(address)) throw new Error('Invalid DORA address');
  const values = [...address.slice(5)].map(c => alphabet.indexOf(c));
  if (values.some(v => v < 0)) throw new Error('Invalid address characters');
  const hrp = [...'dora'].map(c => c.charCodeAt(0));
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
export function validateWallet(k) {
  if (k?.algo !== 'secp256k1' || typeof k.pubKey !== 'string') throw new Error('This version supports only classical secp256k1 accounts');
  const pub = unb64(k.pubKey);
  if (pub.length !== 33 || ![2, 3].includes(pub[0])) throw new Error('Invalid Keplr public key format');
  secp256k1.Point.fromBytes(pub);
  if (!equal(decodeAddress(k.bech32Address), ripemd160(sha256(pub)))) throw new Error('Keplr address and public key mismatch');
  return k;
}
export function formatDora(value) {
  const n = BigInt(value), frac = (n % 10n ** 18n).toString().padStart(18, '0').replace(/0+$/, '');
  return `${n / 10n ** 18n}${frac ? '.' + frac : ''}`;
}
export const binding = owner => ({ chain_id: CONFIG.chainId, network_id: CONFIG.networkId, owner, role: 'signing' });
export async function unlockBackup(record, password, owner, expectedPublicKey) {
  if (record?.v !== 2 || record.kdf !== 'PBKDF2-SHA256-600000' || !/^[a-f0-9]{64}$/.test(record.public_key_sha256 || '') ||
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
  return Object.fromEntries(keys.map(k => [k, r[k]]));
}
export function makeProbe({ wallet, info, policy, secretKey, nonce }) {
  validateWallet(wallet);
  if (!/^[0-9]+$/.test(info.account_number) || !/^[0-9]+$/.test(info.sequence)) throw new Error('Invalid on-chain account number or sequence');
  const memo = `PQC Auth extension compatibility probe ${nonce}`;
  const auth = protocol.authInfo({ pubkey: unb64(wallet.pubKey), sequence: info.sequence, denom: 'peaka', feeAmount: 5000000000000000n, gasLimit: 500000n });
  const messages = [protocol.msgSend(wallet.bech32Address, wallet.bech32Address, 'peaka', '1000000000000000')];
  // Already expired on this long-running testnet. Even an extracted signature cannot be accepted there.
  const timeoutHeight = 1;
  let body = protocol.txBody(messages, memo, [], timeoutHeight), pqcVerified = false;
  if (secretKey) {
    if (!policy?.active_signing_key || !policy.policy.self_enforced) throw new Error('PQC protection is not active yet');
    const signed = protocol.attachPqcSignature(ml_dsa65, { secretKey, networkId: unb64(CONFIG.networkId), chainId: CONFIG.chainId,
      accountNumber: info.account_number, sequence: info.sequence, signer: wallet.bech32Address,
      keyId: policy.active_signing_key.key_id, policyVersion: policy.policy.policy_version, messages, memo, auth, timeoutHeight });
    pqcVerified = ml_dsa65.verify(signed.signature, protocol.domainSeparated(protocol.TX_CONTEXT, signed.signDoc), unb64(policy.active_signing_key.public_key));
    if (!pqcVerified) throw new Error('Local PQC signature verification failed');
    body = signed.body;
  }
  return { args: { owner: wallet.bech32Address, chainId: CONFIG.chainId, accountNumber: info.account_number, bodyBytes: b64(body), authInfoBytes: b64(auth) },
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
