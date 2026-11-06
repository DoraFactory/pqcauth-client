// Experimental transaction safety helpers; not a complete CosmJS signer adapter.
import { bytesEqual, unb64 } from '@dorafactory/pqcauth-core/bytes';

export class Session {
  revision = 0;
  owner = null;
  change(owner = null) { this.owner = owner; this.revision++; }
  capture() {
    const owner = this.owner, revision = this.revision;
    if (!owner) throw new Error('请先连接 Keplr');
    return { owner, assert: () => {
      if (this.owner !== owner || this.revision !== revision) throw new Error('账户或锁定状态已变化，本次操作已取消');
    } };
  }
}

export function assertSigned(expected, response, publicKey) {
  const got = response?.signed;
  if (!got || got.chainId !== expected.chainId || String(got.accountNumber) !== String(expected.accountNumber) ||
      !bytesEqual(got.bodyBytes, expected.bodyBytes) || !bytesEqual(got.authInfoBytes, expected.authInfoBytes)) {
    throw new Error('Keplr 修改了交易内容、费用或账户信息，已停止广播。请重新构造交易');
  }
  if (response.signature?.pub_key?.type !== 'tendermint/PubKeySecp256k1' ||
      !bytesEqual(unb64(response.signature.pub_key.value), publicKey) || unb64(response.signature.signature).length !== 64) {
    throw new Error('Keplr 返回了不匹配的签名公钥或签名格式');
  }
}

export function txResult(response, included = false) {
  if (!response || !Number.isSafeInteger(response.code) || response.code < 0 ||
      !/^[0-9a-f]{64}$/i.test(response.txhash || '')) throw new Error('节点未返回有效交易结果');
  if (included && !/^[1-9][0-9]*$/.test(String(response.height))) throw new Error('交易尚无有效入块高度');
  return { ...response, state: included ? (response.code === 0 ? 'confirmed' : 'failed') :
    (response.code === 0 ? 'pending' : 'rejected') };
}
export const isExpectedRejection = result => ['rejected', 'failed'].includes(result?.state) &&
  result.codespace === 'pqcauth' && result.code === 11;
export const isMissingPolicy = (status, json) => status === 500 && json?.code === 2 &&
  json.message === 'codespace pqcauth code 5: PQC account policy not found';

export function parseDora(input) {
  if (!/^(0|[1-9][0-9]*)(\.[0-9]{1,18})?$/.test(input)) throw new Error('金额须为正数，最多 18 位小数');
  const [whole, fraction = ''] = input.split('.');
  const amount = BigInt(whole) * 10n ** 18n + BigInt(fraction.padEnd(18, '0'));
  if (amount <= 0n) throw new Error('金额必须大于 0');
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
  catch (error) { onUpdate({ ...pending, note: `广播结果未知：${error.message}` }); }
  guard();
  if (check) {
    if (check.txhash.toUpperCase() !== hash.toUpperCase()) throw new Error('节点返回了不同交易哈希；保留待确认记录');
    if (check.state === 'rejected') { persist(null); return { ...meta, ...check }; }
  }
  for (let i = 0; i < attempts; i++) {
    await wait(); guard();
    let result;
    try { result = await query(hash); } catch (error) { onUpdate({ ...pending, note: error.message }); }
    guard();
    if (result) {
      const final = txResult(result, true);
      if (final.txhash.toUpperCase() !== hash.toUpperCase()) throw new Error('查询交易哈希不一致');
      persist(null); return { ...meta, ...final };
    }
  }
  return pending;
}
