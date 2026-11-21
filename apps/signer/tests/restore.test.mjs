import test from 'node:test';
import assert from 'node:assert/strict';
import {RestoreSession} from '../src/restore.js';
import {Keyring,KEYRING_KEY} from '../src/keyring.js';
import {oldPasswordVault,wallet} from './fixtures.mjs';
import {vaultKey} from '../src/vault.js';
const password='q7!Rm2@Vx9#Lp4z';
async function fixture(){
  const saved={},storage={get:async k=>structuredClone(k===null?saved:{[k]:saved[k]}),set:async v=>Object.assign(saved,structuredClone(v))};
  let now=1;const restore=new RestoreSession(()=>now),keyring=new Keyring(storage,()=>now,()=>restore.clear()),v=await oldPasswordVault();
  const keys={signingPublicKey:v.signingPublicKey,recoveryPublicKey:v.recoveryPublicKey};
  const args={id:'request',owner:wallet.owner,record:v.records.signing,password:'old-password',keys,expires:100,guard:async()=>{}};
  return {saved,keyring,restore,args,keys,advance:()=>now=101};
}
test('pre-unlock verification accepts old password; only local encrypted key is saved after setup',async()=>{
  const f=await fixture();assert.equal(await f.restore.verify(f.args),true);
  assert.equal(f.saved[KEYRING_KEY],undefined);assert.equal(f.saved[vaultKey(wallet.owner)],undefined);
  const seed=f.restore.pending.seed;
  await assert.rejects(f.restore.save('other',wallet.owner,f.keyring,f.keys,async()=>{}),/Verify/);
  await f.keyring.create(password,password);
  await assert.rejects(f.restore.save('request',wallet.owner,f.keyring,f.keys,async()=>{}),/account name/);
  const v=await f.restore.save('request',wallet.owner,f.keyring,f.keys,async()=>{},false,'Imported');
  assert.equal(v.signingPublicKey,f.keys.signingPublicKey);assert.equal(v.records.signing.v,3);assert.equal(v.records.recovery,undefined);
  assert.ok(seed.every(x=>x===0));assert.equal(f.restore.pending,null);
  assert.equal(JSON.stringify(f.saved).includes('old-password'),false);
  await assert.rejects(f.restore.save('request',wallet.owner,f.keyring,f.keys,async()=>{}),/Verify/);
});
test('wrong password and wrong registered key never stage or persist a seed',async()=>{
  const f=await fixture();
  for(const args of [{...f.args,password:'wrong'},{...f.args,keys:{...f.keys,signingPublicKey:'wrong'}},{...f.args,record:{...f.args.record,owner:'other'}}]){
    await assert.rejects(f.restore.verify(args));assert.equal(f.restore.pending,null);assert.deepEqual(f.saved,{});
  }
});
test('cancellation during decryption cannot restore an expired request',async()=>{
  const f=await fixture(),pending=f.restore.verify(f.args);f.restore.clear();
  await assert.rejects(pending,/expired/);assert.equal(f.restore.pending,null);assert.deepEqual(f.saved,{});
});
test('lock, expiry, changed chain keys and interrupted save clear staged secrets without saving account',async()=>{
  for(const reason of ['lock','expiry','chain','cancel']){
    const f=await fixture();await f.restore.verify(f.args);const seed=f.restore.pending.seed;
    await f.keyring.create(password,password);
    if(reason==='lock')f.keyring.lock();if(reason==='expiry')f.advance();
    await assert.rejects(f.restore.save('request',wallet.owner,f.keyring,reason==='chain'?{...f.keys,recoveryPublicKey:'changed'}:f.keys,async()=>{if(reason==='cancel')throw Error('cancelled');},false,'Imported'));
    assert.ok(seed.every(x=>x===0));assert.equal(f.restore.pending,null);assert.equal(f.saved[vaultKey(wallet.owner)],undefined);
  }
});
