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

// SignDoc.account_number is uint64 on the wire. Keplr can return a signed
// protobuf Long container for the same 64 bits, even when the request uses
// unsigned Long. Compare the wire value, not that container's signed decimal
// rendering. Negative primitive numbers/strings remain invalid.
function signDocAccountNumber(value) {
  if (value && typeof value === 'object' && value.__isLong__ === true) {
    if (typeof value.unsigned !== 'boolean' ||
        !Number.isInteger(value.low) || value.low < -2147483648 || value.low > 2147483647 ||
        !Number.isInteger(value.high) || value.high < -2147483648 || value.high > 2147483647) {
      throw new Error('Invalid protobuf account number');
    }
    return ((BigInt(value.high >>> 0) << 32n) | BigInt(value.low >>> 0)).toString();
  }
  return uint64(value, 'account number').toString();
}

export function assertSigned(expected, response, publicKey) {
  const got = response?.signed;
  let sameAccount = false;
  try { sameAccount = !!got && signDocAccountNumber(got.accountNumber) === signDocAccountNumber(expected.accountNumber); }
  catch { /* Invalid representations fail closed with the transaction mismatch. */ }
  if (!got || got.chainId !== expected.chainId || !sameAccount ||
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
  if(!included && response.code===0)return {txhash:response.txhash,state:'pending'};
  return { ...response, state: included ? (response.code === 0 ? 'confirmed' : 'failed') :
    'rejected' };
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

// The SDK accepts the timeout height itself; expiry begins at timeoutHeight + 1.
export function transactionTimeout(height, blocks = 120n) {
  const current = uint64(height, 'block height'), lifetime = uint64(blocks, 'validity blocks');
  if (current === 0n || lifetime === 0n) throw new Error('Transaction validity requires positive heights');
  const timeout = current + lifetime;
  if (timeout > 0x7fffffffffffffffn) throw new Error('Timeout height exceeds the supported block range');
  return timeout.toString();
}

// Only an unchanged sequence at a committed state AFTER expiry proves this
// ordered transaction did not consume the account sequence. An advanced sequence
// is ambiguous without a receipt and must not authorize another payment.
export function assessExpiredTransaction(pending, { height, accountNumber, sequence }) {
  if (pending.timeoutHeight == null || pending.accountNumber == null || pending.sequence == null) return 'legacy';
  const timeout = uint64(pending.timeoutHeight, 'timeout height');
  if (timeout === 0n) return 'legacy';
  const observed = uint64(height, 'state height');
  if (observed === 0n || observed > 0x7fffffffffffffffn) throw new Error('Invalid committed state height');
  if (observed <= timeout) return 'waiting';
  if (uint64(accountNumber, 'account number') !== uint64(pending.accountNumber, 'stored account number')) {
    throw new Error('Account number changed; pending transaction requires manual review');
  }
  const current = uint64(sequence, 'sequence'), original = uint64(pending.sequence, 'stored sequence');
  if (current < original) throw new Error('Account sequence moved backwards; pending transaction retained');
  return current === original ? 'expired-unused' : 'review';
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
