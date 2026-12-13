import { SIGNER_NETWORK as N } from '@dorafactory/pqcauth-sdk/signer-config';
import { vaultKey } from './vault.js';

// Presentation preferences never select the key used by worker/approval requests.
export const selectionKey = 'ui:selected-account:' + N.chainId;
export const nameKey = owner => 'ui:account-name:' + N.chainId + ':' + owner;
export const shortAddress = owner => owner.length > 22 ? owner.slice(0, 12) + '…' + owner.slice(-8) : owner;
export function accountName(value) {
  if (typeof value !== 'string' || [...value].length > 32 || /[\p{Cc}\p{Cf}]/u.test(value)) throw Error('Use up to 32 characters without control characters.');
  return value.trim();
}
export function requiredAccountName(value) {
  const name = accountName(value ?? '');
  if (!name) throw Error('Enter an account name.');
  return name;
}
export function savedAccounts(entries) {
  return Object.entries(entries).filter(([key, v]) => v?.owner && key === vaultKey(v.owner) && v.records?.signing)
    .map(([key, vault]) => {
      let name = '';
      try { name = accountName(entries[nameKey(vault.owner)] || ''); } catch {}
      return { key, owner: vault.owner, vault, name };
    }).sort((a, b) => a.owner.localeCompare(b.owner));
}
export function accountGrants(entries, owner) {
  const suffix = ':' + owner;
  return Object.keys(entries).filter(key => entries[key] && key.startsWith('grant:') && key.endsWith(suffix)).flatMap(key => {
    const origin = key.slice(6, -suffix.length);
    try { if (new URL(origin).origin !== origin) return []; } catch { return []; }
    return [{ key, origin }];
  }).sort((a, b) => a.origin.localeCompare(b.origin));
}
export function selectedAccount(accounts, preference) {
  return accounts.find(a => a.key === preference) || accounts[0] || null;
}
