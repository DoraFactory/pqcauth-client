// Experimental transaction safety helpers; not a complete CosmJS signer adapter.
import { bytesEqual, unb64 } from '@dorafactory/pqcauth-core/bytes';
import { uint64 } from '@dorafactory/pqcauth-core/protocol';
export { decodeAddress, assertWalletBinding } from './wallet.js';

export class Session {
  revision = 0;
  owner = null;
  change(owner = null) { this.owner = owner; this.revision++; }
  capture() {
    const owner = this.owner, revision = this.revision;
    if (!owner) throw new Error('Connect Keplr first');
    return { owner, assert: () => {
      if (this.owner !== owner || this.revision !== revision) throw new Error('Account or lock state changed; operation cancelled');
    } };
  }
}

export function assertSigned(expected, response, publicKey) {
  const got = response?.signed;
  if (!got || got.chainId !== expected.chainId || String(got.accountNumber) !== String(expected.accountNumber) ||
      !bytesEqual(got.bodyBytes, expected.bodyBytes) || !bytesEqual(got.authInfoBytes, expected.authInfoBytes)) {
    throw new Error('Keplr changed the transaction, fees, or account details; broadcast stopped. Rebuild the transaction');
  }
  if (response.signature?.pub_key?.type !== 'tendermint/PubKeySecp256k1' ||
      !bytesEqual(unb64(response.signature.pub_key.value), publicKey) || unb64(response.signature.signature).length !== 64) {
    throw new Error('Keplr returned a mismatched signing public key or signature format');
  }
}

export function txResult(response, included = false) {
  if (!response || !Number.isSafeInteger(response.code) || response.code < 0 || response.code > 0xffffffff ||
      typeof response.txhash !== 'string' || !/^[0-9a-f]{64}$/i.test(response.txhash)) throw new Error('The node did not return a valid transaction result');
  if (included) {
    const height = uint64(response.height, 'inclusion height');
    if (height === 0n || height > 0x7fffffffffffffffn) throw new Error('The transaction has no valid inclusion height yet');
  }
  return { ...response, state: included ? (response.code === 0 ? 'confirmed' : 'failed') :
    (response.code === 0 ? 'pending' : 'rejected') };
}
export const isExpectedRejection = result => ['rejected', 'failed'].includes(result?.state) &&
  result.codespace === 'pqcauth' && result.code === 11;
export const isMissingPolicy = (status, json) => status === 500 && json?.code === 2 &&
  json.message === 'codespace pqcauth code 5: PQC account policy not found';

export function parseDora(input) {
  if (!/^(0|[1-9][0-9]*)(\.[0-9]{1,18})?$/.test(input)) throw new Error('Amount must be positive with at most 18 decimal places');
  const [whole, fraction = ''] = input.split('.');
  const amount = BigInt(whole) * 10n ** 18n + BigInt(fraction.padEnd(18, '0'));
  if (amount <= 0n) throw new Error('Amount must be greater than zero');
  return amount.toString();
}
export function formatDora(value) {
  const n = BigInt(value), fraction = (n % 10n ** 18n).toString().padStart(18, '0').replace(/0+$/, '');
  return `${n / 10n ** 18n}${fraction ? '.' + fraction : ''}`;
}

// Persist the hash BEFORE the one allowed broadcast; timeout/transport failure remains pending.
export async function submitOnce({ hash, raw, meta, persist, broadcast, query, guard, onUpdate = () => {},
  wait = () => new Promise(resolve => setTimeout(resolve, 1500)), attempts = 20 }) {
  const pending = { ...meta, txhash: hash, state: 'pending' };
  guard(); persist(pending); guard();
  let check;
  try { check = txResult(await broadcast(raw)); }
  catch (error) { onUpdate({ ...pending, note: `Broadcast outcome unknown: ${error.message}` }); }
  guard();
  if (check) {
    if (check.txhash.toUpperCase() !== hash.toUpperCase()) throw new Error('The node returned a different transaction hash; pending record retained');
    if (check.state === 'rejected') { persist(null); return { ...meta, ...check }; }
  }
  for (let i = 0; i < attempts; i++) {
    await wait(); guard();
    let result;
    try { result = await query(hash); } catch (error) { onUpdate({ ...pending, note: error.message }); }
    guard();
    if (result) {
      const final = txResult(result, true);
      if (final.txhash.toUpperCase() !== hash.toUpperCase()) throw new Error('Queried transaction hash does not match');
      persist(null); return { ...meta, ...final };
    }
  }
  return pending;
}
