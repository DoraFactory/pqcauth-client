import test from 'node:test';
import assert from 'node:assert/strict';
import {Keyring,KEYRING_KEY,IDLE_MS} from '../src/keyring.js';
import {generateVault,vaultKey,binding,erase} from '../src/vault.js';
import {openSeed} from '@dorafactory/pqcauth-core/backup';
import {b64} from '@dorafactory/pqcauth-core/bytes';
import {ml_dsa65} from '@noble/post-quantum/ml-dsa.js';
import {prepare,approve} from '../src/engine.js';
import {wallet,fakeChain,address,oldPasswordVault} from './fixtures.mjs';
const password='fixture-master-R8mQ2vK9xT4pN7zF6bW3jH5c', nextPassword='fixture-new-master-A7fH3jK9pW2mV8rQ4xZ6nT5b';
export function memoryStorage(initial={}){const saved=structuredClone(initial);return {saved,async get(k){return structuredClone(k===null?saved:Object.fromEntries((Array.isArray(k)?k:[k]).filter(k=>k in saved).map(k=>[k,saved[k]])));},async set(v){Object.assign(saved,structuredClone(v));},async remove(k){delete saved[k];}};}
async function fixture(){const storage=memoryStorage();let now=100;const keyring=new Keyring(storage,()=>now);await keyring.create(password,password);return {storage,keyring,advance:ms=>now+=ms};}
test('one signer password unlocks two independent accounts; private data is only stored encrypted',async()=>{
  const {storage,keyring}=await fixture(),a=await keyring.createAccount(wallet.owner),b=await keyring.createAccount(address(new Uint8Array(20).fill(9)));
  assert.notEqual(a.signingPublicKey,b.signingPublicKey);assert.equal(a.records.signing.v,3);
  const seed=await keyring.seed(a.records.signing,wallet.owner,'signing');
  const persisted=JSON.stringify(storage.saved);assert.ok(!persisted.includes(password));assert.ok(!persisted.includes(b64(seed)));seed.fill(0);
  const restarted=new Keyring(storage);assert.equal((await restarted.status()).unlocked,false);
  await assert.rejects(restarted.unlock('wrong'),/Wrong signer password/);
  await restarted.unlock(password);
  for(const v of [a,b]){const pair=await restarted.keys(v.records.signing,null,v.owner,'signing');assert.equal(b64(pair.publicKey),v.signingPublicKey);erase(pair);}
  assert.equal(restarted.session.key.extractable,false);assert.equal(restarted.session.exportKey.extractable,false);
  await assert.rejects(restarted.createAccount(wallet.owner),/overwrite refused/);
});
test('expiry, manual lock and worker restart invalidate operations; polling does not extend the session',async()=>{
  const {storage,keyring,advance}=await fixture();const guard=keyring.capture();advance(IDLE_MS-1);assert.equal((await keyring.status()).unlocked,true);
  advance(1);assert.equal((await keyring.status()).unlocked,false);assert.throws(guard,/locked/);
  const pending=keyring.unlock(password);await new Promise(r=>setTimeout(r,10));keyring.lock();await assert.rejects(pending,/locked/);
  assert.equal((await new Keyring(storage).status()).unlocked,false);
});
test('authenticated encryption rejects cross-account, role, network, keyring and ciphertext substitutions',async()=>{
  const {keyring}=await fixture(),v=await keyring.createAccount(wallet.owner),r=v.records.signing;
  for(const changed of [{owner:'other'},{role:'recovery'},{network_id:'other'},{keyring:crypto.randomUUID()},{public_key_sha256:'a'.repeat(64)},{ct:b64(new Uint8Array(48))}])await assert.rejects(keyring.seed({...r,...changed},wallet.owner,'signing'));
  await assert.rejects(keyring.seed(r,'other','signing'));await assert.rejects(keyring.seed(r,wallet.owner,'recovery'));
});
test('portable backups use signer password; password change preserves keys and old backup passwords',async()=>{
  const {keyring,storage}=await fixture(),v=await keyring.createAccount(wallet.owner);
  const old=await keyring.exportBackup(wallet.owner,'signing'),again=await keyring.exportBackup(wallet.owner,'signing');assert.notEqual(old.iv,again.iv);
  const seed=await openSeed(old,password,binding(wallet.owner,'signing'));assert.equal(b64(ml_dsa65.keygen(seed).publicKey),v.signingPublicKey);seed.fill(0);
  const accountBefore=JSON.stringify(storage.saved[vaultKey(wallet.owner)]),headerBefore=JSON.stringify(storage.saved[KEYRING_KEY]);
  await assert.rejects(keyring.changePassword('wrong',nextPassword,nextPassword));assert.equal(JSON.stringify(storage.saved[KEYRING_KEY]),headerBefore);
  await keyring.changePassword(password,nextPassword,nextPassword);assert.equal(JSON.stringify(storage.saved[vaultKey(wallet.owner)]),accountBefore);
  const fresh=await keyring.exportBackup(wallet.owner,'signing');assert.notEqual(fresh.salt,old.salt);
  (await openSeed(fresh,nextPassword,binding(wallet.owner,'signing'))).fill(0);(await openSeed(old,password,binding(wallet.owner,'signing'))).fill(0);
  await assert.rejects(openSeed(old,nextPassword,binding(wallet.owner,'signing')));
  keyring.lock();await assert.rejects(keyring.unlock(password));await keyring.unlock(nextPassword);
});
test('legacy conversion is explicit, preserves keys, and wrong password or failed stage never overwrites old data',async()=>{
  const {keyring,storage}=await fixture(),legacy=await generateVault(wallet.owner,nextPassword);await storage.set({[vaultKey(wallet.owner)]:legacy});
  await assert.rejects(keyring.migrate(wallet.owner,'wrong'));assert.deepEqual(await keyring.account(wallet.owner),legacy);
  const original=storage.set;storage.set=async v=>{if(Object.keys(v).some(k=>k.startsWith('keyring:staged:')))throw Error('disk full');return original(v);};
  await assert.rejects(keyring.migrate(wallet.owner,nextPassword),/disk full/);assert.deepEqual(await keyring.account(wallet.owner),legacy);storage.set=original;
  const converted=await keyring.migrate(wallet.owner,nextPassword);assert.equal(converted.signingPublicKey,legacy.signingPublicKey);assert.equal(converted.recoveryPublicKey,legacy.recoveryPublicKey);assert.equal(converted.records.signing.v,3);
  assert.ok(!Object.keys(storage.saved).some(k=>k.startsWith('keyring:staged:')));
  keyring.lock();await keyring.unlock(password);const pair=await keyring.keys(converted.records.signing,null,wallet.owner,'signing');assert.equal(b64(pair.publicKey),legacy.signingPublicKey);erase(pair);
});
test('backup import uses old password once and rejects mismatched registered keys or cancelled requests',async()=>{
  const {keyring}=await fixture(),legacy=await generateVault(wallet.owner,nextPassword);
  await assert.rejects(keyring.importBackup(wallet.owner,legacy.records.signing,nextPassword,{signingPublicKey:'other'}),/registered key/);
  await assert.rejects(keyring.importBackup(wallet.owner,legacy.records.signing,nextPassword,null,async()=>{throw Error('request closed');}),/request closed/);assert.equal(await keyring.account(wallet.owner),null);
  const v=await keyring.importBackup(wallet.owner,legacy.records.signing,nextPassword,{signingPublicKey:legacy.signingPublicKey,recoveryPublicKey:legacy.recoveryPublicKey});
  assert.equal(v.records.signing.v,3);assert.equal(v.verified.signing,true);assert.equal(v.records.recovery,undefined);
  keyring.lock();await keyring.unlock(password);const pair=await keyring.keys(v.records.signing,null,wallet.owner,'signing');assert.equal(b64(pair.publicKey),legacy.signingPublicKey);erase(pair);
});
test('real engine prepares and verifies ML-DSA signatures with managed keys, and lock invalidates approval',async()=>{
  const {keyring}=await fixture(),v=await keyring.createAccount(wallet.owner),chain=fakeChain(v,true),intent={...wallet,kind:'delegate',validator:'doravaloper16yazemxnx6kk9gcv9wpujk6e27v78ttsjraq0z',amount:'1000000000000000000',memo:'Fixture stake'};
  const guard=keyring.capture(),ready=await prepare(chain,intent,v,null,()=>{},guard,keyring.keys.bind(keyring));
  const result=await approve(chain,ready,guard);assert.equal(result.plan.amount,intent.amount);assert.ok(result.proofs.transaction);assert.ok(ready.signing.secretKey.every(x=>x===0));
  const again=await prepare(chain,intent,v,null,()=>{},keyring.capture(),keyring.keys.bind(keyring));const check=keyring.capture();keyring.lock();await assert.rejects(approve(chain,again,check),/locked/);assert.ok(again.signing.secretKey.every(x=>x===0));
});
test('missing root never initializes over managed accounts; authenticated root tampering cannot unlock',async()=>{
  const {keyring,storage}=await fixture();await keyring.createAccount(wallet.owner);const header=storage.saved[KEYRING_KEY];
  storage.saved[KEYRING_KEY]={...header,exportSalt:b64(new Uint8Array(16))};await assert.rejects(new Keyring(storage).unlock(password));
  delete storage.saved[KEYRING_KEY];const missing=await keyring.status();assert.equal(missing.recoveryRequired,true);assert.equal(missing.unlocked,false);await assert.rejects(new Keyring(storage).create(nextPassword,nextPassword),/keyring is missing/);assert.ok(storage.saved[vaultKey(wallet.owner)].records.signing.ct);
});
test('legacy conversion handles distinct role passwords and does not commit a damaged staging write',async()=>{
  const {keyring,storage}=await fixture(),legacy=await generateVault(wallet.owner,password),other=await generateVault(wallet.owner,nextPassword);
  legacy.records.recovery=other.records.recovery;legacy.recoveryPublicKey=other.recoveryPublicKey;await storage.set({[vaultKey(wallet.owner)]:legacy});
  await assert.rejects(keyring.migrate(wallet.owner,password));assert.deepEqual(await keyring.account(wallet.owner),legacy);
  const set=storage.set;storage.set=async values=>{const copy=structuredClone(values);for(const [k,v]of Object.entries(copy))if(k.startsWith('keyring:staged:'))v.records.signing.ct=b64(new Uint8Array(48));return set(copy);};
  await assert.rejects(keyring.migrate(wallet.owner,password,nextPassword));assert.deepEqual(await keyring.account(wallet.owner),legacy);storage.set=set;
  const converted=await keyring.migrate(wallet.owner,password,nextPassword);assert.equal(converted.recoveryPublicKey,legacy.recoveryPublicKey);assert.deepEqual(converted.records.recovery,legacy.records.recovery);
});
test('signer setup and password rotation accept the new 15-character rule without changing account keys',async()=>{
  const storage=memoryStorage(),keyring=new Keyring(storage),first='q7!Rm2@Vx9#Lp4z',second='v8#Qm3!Rx7@Tp5k';
  await keyring.create(first,first);const before=await keyring.createAccount(wallet.owner);
  await keyring.changePassword(first,second,second);keyring.lock();await keyring.unlock(second);
  const after=await keyring.account(wallet.owner);assert.deepEqual(after,before);
  const pair=await keyring.keys(after.records.signing,null,wallet.owner,'signing');assert.equal(b64(pair.publicKey),before.signingPublicKey);erase(pair);
});


test('first signer password setup preserves pre-existing legacy account bytes',async()=>{
  const legacy=await generateVault(wallet.owner,nextPassword),storage=memoryStorage({[vaultKey(wallet.owner)]:legacy}),keyring=new Keyring(storage);
  const before=JSON.stringify(storage.saved[vaultKey(wallet.owner)]);
  const status=await keyring.status();assert.equal(status.exists,false);assert.equal(status.hasSavedKeys,true);assert.equal(status.recoveryRequired,false);
  await keyring.create(password,password);assert.equal(JSON.stringify(storage.saved[vaultKey(wallet.owner)]),before);
  await assert.rejects(keyring.createAccount(wallet.owner),/overwrite refused/);
  const converted=await keyring.migrate(wallet.owner,nextPassword);
  for(const role of ['signing','recovery']){
    const original=await openSeed(legacy.records[role],nextPassword,binding(wallet.owner,role)),updated=role==='signing'?await keyring.seed(converted.records[role],wallet.owner,role):await openSeed(converted.records[role],nextPassword,binding(wallet.owner,role));
    try{assert.deepEqual(updated,original);}finally{original.fill(0);updated.fill(0);}
  }
});

test('legacy short-password conversion preserves both original seeds and rejects a wrong password',async()=>{
  const {keyring,storage}=await fixture(),old='old-password',legacy=await oldPasswordVault(old);
  await storage.set({[vaultKey(wallet.owner)]:legacy});
  await assert.rejects(keyring.migrate(wallet.owner,'wrong'));assert.deepEqual(await keyring.account(wallet.owner),legacy);
  const converted=await keyring.migrate(wallet.owner,old);
  for(const role of ['signing','recovery']){
    const before=await openSeed(legacy.records[role],old,binding(wallet.owner,role));
    try{if(role==='signing'){const after=await keyring.seed(converted.records.signing,wallet.owner,'signing');try{assert.deepEqual(after,before);}finally{after.fill(0);}}else{assert.equal(converted.records.recovery,undefined);assert.ok(converted.recoveryProof);assert.equal(converted.recoveryPublicKey,b64(ml_dsa65.keygen(before).publicKey));}}finally{before.fill(0);}
  }
});

test('keyring setup and password change accept composition-compliant passwords without score gating',async()=>{
  const storage=memoryStorage(),keyring=new Keyring(storage);
  const first='Password123456!',next='k9!Rx2@Vk9!Rx2@V';
  await keyring.create(first,first);keyring.lock();await keyring.unlock(first);
  await assert.rejects(keyring.changePassword(first,'MissingSymbol123456','MissingSymbol123456'),/symbol/);
  await keyring.changePassword(first,next,next);keyring.lock();await keyring.unlock(next);
  assert.equal((await keyring.status()).unlocked,true);keyring.lock();
});


test('new recovery ciphertext never reaches storage, and verified backups survive worker restart for registration',async()=>{
  const {keyring,storage}=await fixture(),writes=[],set=storage.set;
  storage.set=async values=>{writes.push(structuredClone(values));return set(values);};
  const v=await keyring.createAccount(wallet.owner);
  assert.equal(v.records.recovery,undefined);assert.ok(v.recoveryProof);
  assert.equal((await keyring.accountView(wallet.owner)).recoveryAvailable,true);
  const recovery=await keyring.exportBackup(wallet.owner,'recovery'),signing=await keyring.exportBackup(wallet.owner,'signing');
  await keyring.importBackup(wallet.owner,signing,password,null);
  await keyring.importBackup(wallet.owner,recovery,password,null);
  assert.equal(keyring.recoveryDrafts.size,0);
  for(const write of writes)for(const value of Object.values(write)){assert.equal(value.records?.recovery,undefined);assert.ok(!JSON.stringify(value).includes(recovery.ct));}
  await assert.rejects(keyring.exportBackup(wallet.owner,'recovery'),/not stored/);
  const restarted=new Keyring(storage);await restarted.unlock(password);const saved=await restarted.account(wallet.owner);
  const intent={...wallet,kind:'register'},plan=await prepare(fakeChain(saved),intent,saved,null,()=>{},restarted.capture(),restarted.keys.bind(restarted));
  const result=await approve(fakeChain(saved),plan,restarted.capture());assert.equal(result.proofs.recovery,saved.recoveryProof);
  for(const mutate of [x=>x.recoveryProof=b64(new Uint8Array(3309)),x=>x.recoveryPublicKey=v.signingPublicKey,x=>delete x.recoveryProof]){
    const bad=structuredClone(saved);mutate(bad);
    await assert.rejects(prepare(fakeChain(bad),intent,bad,null,()=>{},restarted.capture(),restarted.keys.bind(restarted)),/proof|backup/);
  }
});
test('recovery proof is bound to network, chain, owner and role; no recovery signing secret is needed by prepare',async()=>{
  const {keyring}=await fixture(),v=await keyring.createAccount(wallet.owner);
  const {proofDocument}=await import('@dorafactory/pqcauth-sdk/signer-protocol');
  const {unb64}=await import('@dorafactory/pqcauth-core/bytes');
  const proof=unb64(v.recoveryProof),pub=unb64(v.recoveryPublicKey);
  assert.equal(ml_dsa65.verify(proof,proofDocument(v,'recovery'),pub),true);
  assert.equal(ml_dsa65.verify(proof,proofDocument({...v,owner:address(new Uint8Array(20).fill(8))},'recovery'),pub),false);
  assert.equal(ml_dsa65.verify(proof,proofDocument(v,'signing'),pub),false);
  const p=await import('@dorafactory/pqcauth-core/protocol');
  const {SIGNER_NETWORK:N}=await import('@dorafactory/pqcauth-sdk/signer-config');
  const doc={networkId:unb64(N.networkId),chainId:N.chainId,owner:v.owner,proposedKeyId:2,publicKey:pub,role:2,purpose:'register-recovery',currentPolicyVersion:0};
  for(const change of [{networkId:new Uint8Array(32).fill(9)},{chainId:N.chainId+'-other'},{purpose:'rotate-recovery'},{currentPolicyVersion:1}]){
    assert.equal(ml_dsa65.verify(proof,p.domainSeparated(p.REGISTER_CONTEXT,p.keyProofDocV1({...doc,...change})),pub),false);
  }

});
test('lock discards temporary recovery; saved file restores verification without persisting the recovery seed',async()=>{
  const {keyring,storage}=await fixture(),v=await keyring.createAccount(wallet.owner),file=await keyring.exportBackup(wallet.owner,'recovery');
  keyring.lock();assert.equal(keyring.recoveryDrafts.size,0);await keyring.unlock(password);
  await assert.rejects(keyring.exportBackup(wallet.owner,'recovery'),/not stored/);
  await assert.rejects(keyring.importBackup(wallet.owner,file,'wrong',null),/password/);
  assert.equal(storage.saved[vaultKey(wallet.owner)].verified.recovery,false);
  await keyring.importBackup(wallet.owner,file,password,null);
  const after=await keyring.account(wallet.owner);assert.equal(after.recoveryPublicKey,v.recoveryPublicKey);assert.equal(after.records.recovery,undefined);assert.equal(after.verified.recovery,true);
});
test('legacy recovery cleanup requires a matching backup and leaves no recovery record in staging',async()=>{
  const {keyring,storage}=await fixture(),legacy=await generateVault(wallet.owner,nextPassword);await storage.set({[vaultKey(wallet.owner)]:legacy});
  const writes=[],set=storage.set;storage.set=async value=>{writes.push(structuredClone(value));return set(value);};
  await keyring.migrate(wallet.owner,nextPassword);
  assert.deepEqual((await keyring.account(wallet.owner)).records.recovery,legacy.records.recovery);
  for(const w of writes)for(const [k,v] of Object.entries(w))if(k.startsWith('keyring:staged:'))assert.equal(v.records.recovery,undefined);
  await assert.rejects(keyring.importBackup(wallet.owner,legacy.records.recovery,'wrong',null));
  assert.ok((await keyring.account(wallet.owner)).records.recovery);
  await keyring.importBackup(wallet.owner,legacy.records.recovery,nextPassword,null);
  assert.equal((await keyring.account(wallet.owner)).records.recovery,undefined);
  assert.equal(keyring.recoveryDrafts.size,0);assert.ok(!Object.keys(storage.saved).some(k=>k.startsWith('keyring:staged:')));
});
test('restarting a lost unfinished draft requires matching identity, no connection, no verified recovery and a fresh guard',async()=>{
  const {keyring,storage}=await fixture(),v=await keyring.createAccount(wallet.owner);
  await assert.rejects(keyring.restartDraft(wallet.owner,v.signingPublicKey,async()=>{}),/cannot be restarted/);
  keyring.clearRecovery(wallet.owner);
  await assert.rejects(keyring.restartDraft(wallet.owner,'other',async()=>{}));
  await assert.rejects(keyring.restartDraft(wallet.owner,v.signingPublicKey,async()=>{throw Error('already registered');}),/registered/);
  assert.equal((await keyring.account(wallet.owner)).signingPublicKey,v.signingPublicKey);
  storage.saved['grant:example:'+wallet.owner]='public';await assert.rejects(keyring.restartDraft(wallet.owner,v.signingPublicKey,async()=>{}),/Connected/);delete storage.saved['grant:example:'+wallet.owner];
  const replaced=await keyring.restartDraft(wallet.owner,v.signingPublicKey,async()=>{});assert.notEqual(replaced.signingPublicKey,v.signingPublicKey);assert.equal(replaced.records.recovery,undefined);
  keyring.clearRecovery(wallet.owner);storage.saved[vaultKey(wallet.owner)].verified.recovery=true;
  await assert.rejects(keyring.restartDraft(wallet.owner,replaced.signingPublicKey,async()=>{}));
});
