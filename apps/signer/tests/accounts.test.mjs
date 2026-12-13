import test from 'node:test';
import assert from 'node:assert/strict';
import { savedAccounts, selectedAccount, accountGrants, nameKey, accountName, selectionKey } from '../src/accounts.js';
import { vaultKey, generateVault } from '../src/vault.js';
import { wallet } from './fixtures.mjs';
const a = 'dora1synthetic-a', b = 'dora1synthetic-b';
const stub = owner => ({owner, records:{signing:{ct:'encrypted fixture'}}});
test('account inventory is network-scoped and preferences cannot become signing authority', () => {
  const entries = {[vaultKey(a)]:stub(a), [vaultKey(b)]:stub(b), ['vault:another-network:'+a]:stub(a)};
  entries[nameKey(a)]='Personal'; entries[nameKey(b)]='<img src=x onerror=alert(1)>';
  entries['vault:wrong-owner'] = stub(a);
  const accounts=savedAccounts(entries);
  assert.deepEqual(accounts.map(v=>v.owner),[a,b]);
  assert.equal(accounts[0].name,'Personal');
  assert.equal(selectedAccount(accounts,vaultKey(b)).owner,b);
  assert.equal(selectedAccount(accounts,'removed-account').owner,a);
  assert.equal(selectedAccount([],vaultKey(a)),null);
  assert.equal(entries[vaultKey(a)].records.signing.ct,'encrypted fixture');
});
test('website connections are scoped to the exact owner, including origin ports', () => {
  const entries={['grant:http://127.0.0.1:5173:'+a]:'wallet A',['grant:http://127.0.0.1:5173:'+b]:'wallet B',['grant:https://example.org:'+a]:'wallet A',['grant:bad:'+a]:'bad',['grant:https://example.org:'+a+'extra']:'other'};
  assert.deepEqual(accountGrants(entries,a).map(x=>x.origin),['http://127.0.0.1:5173','https://example.org']);
  delete entries[accountGrants(entries,a)[0].key];
  assert.equal(accountGrants(entries,b).length,1);
});
test('names accept Unicode and reject control characters/overlong input', () => {
  assert.equal(accountName('  Personal  '),'Personal');
  assert.equal(accountName(''),'');
  assert.equal(accountName('🟠'.repeat(32)).length,64);
  for(const name of ['a\nb','x\u202ey','a'.repeat(33),null])assert.throws(()=>accountName(name));
});
