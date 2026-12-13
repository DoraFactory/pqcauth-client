import test from 'node:test';
import assert from 'node:assert/strict';
import {RestoreSession} from '../src/restore.js';
import {Keyring,KEYRING_KEY,IDLE_MS} from '../src/keyring.js';
import {generateVault,vaultKey,binding,erase} from '../src/vault.js';
import {openSeed,sealSeed,backupAlgorithm,backupAAD} from '@dorafactory/pqcauth-core/backup';
import {b64,unb64} from '@dorafactory/pqcauth-core/bytes';
import {ml_dsa65} from '@noble/post-quantum/ml-dsa.js';
import {verifySignerResult} from '@dorafactory/pqcauth-sdk/signer-protocol';
import {prepare,approve} from '../src/engine.js';
import { ExplorerCoordinator } from '@dorafactory/pqcauth-sdk/explorer';
import { secp256k1 } from '@noble/curves/secp256k1.js';
import { directSignDoc, algorithmInfo, generateKeyPair } from '@dorafactory/pqcauth-core/protocol';
import { sha256 } from '@dorafactory/pqcauth-core/bytes';
import {wallet,fakeChain,address,oldPasswordVault,classicSeed,pub} from './fixtures.mjs';
const password='fixture-master-R8mQ2vK9xT4pN7zF6bW3jH5c', nextPassword='fixture-new-master-A7fH3jK9pW2mV8rQ4xZ6nT5b';
const plainExport={plaintext:true,confirmPlaintext:true,backupPassword:password};
export function memoryStorage(initial={}){const saved=structuredClone(initial);return {saved,async get(k){return structuredClone(k===null?saved:Object.fromEntries((Array.isArray(k)?k:[k]).filter(k=>k in saved).map(k=>[k,saved[k]])));},async set(v){Object.assign(saved,structuredClone(v));},async remove(keys){for(const key of [].concat(keys))delete saved[key];}};}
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
  assert.equal(restarted.session.key.extractable,false);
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
test('the queue only retains completion and a manual lock invalidates waiting setup or unlock',async()=>{
  const storage=memoryStorage(),keyring=new Keyring(storage);
  const publicResult={label:'returned to caller only'};
  assert.equal(await keyring.serial(()=>publicResult),publicResult);
  assert.equal(await keyring.queue,undefined);
  const setup=keyring.create(password,password);
  keyring.lock();
  await assert.rejects(setup,/locked/);
  assert.equal(storage.saved[KEYRING_KEY],undefined);
  await keyring.create(password,password);
  keyring.lock();
  const unlock=keyring.unlock(password);
  keyring.lock();
  await assert.rejects(unlock,/locked/);
  assert.equal((await keyring.status()).unlocked,false);
  await keyring.unlock(password);
  assert.equal((await keyring.status()).unlocked,true);
});
test('orphaned managed ciphertext requires recovery before setting a new password',async()=>{
  const staged='keyring:staged:'+vaultKey(wallet.owner);
  for(const initial of [{[staged]:{records:{signing:{v:3}}}},{[vaultKey(wallet.owner)]:{rotation:{record:{v:3}}}}]){
    const storage=memoryStorage(initial),keyring=new Keyring(storage);
    assert.equal((await keyring.status()).recoveryRequired,true);
    await assert.rejects(keyring.create(password,password),/keyring is missing/);
    assert.deepEqual(storage.saved,initial);
  }
});
test('pairing an unregistered backup requires independent signing and recovery keys before saving',async()=>{
  const {keyring}=await fixture(),other=await fixture(),owner=wallet.owner;
  await keyring.createAccount(owner);
  const signing=await keyring.exportBackup(owner,'signing',undefined,undefined,plainExport);
  await other.keyring.importBackup(owner,{...signing,peer_sha256:null});
  const before=await other.keyring.account(owner);
  const recovery={...signing,role:'recovery',peer_sha256:signing.public_key_sha256};
  await assert.rejects(other.keyring.importBackup(owner,recovery),/Backup format/);
  await assert.rejects(other.keyring.importBackup(owner,{...recovery,peer_sha256:null}),/keys must differ/);
  assert.deepEqual(await other.keyring.account(owner),before);
});
test('plaintext exports survive a password change and a fresh signer can import the pair',async()=>{
  const {keyring,storage}=await fixture(),v=await keyring.createAccount(wallet.owner);
  const signing=await keyring.exportBackup(wallet.owner,'signing',undefined,undefined,plainExport),recovery=await keyring.exportBackup(wallet.owner,'recovery',undefined,undefined,plainExport);
  assert.equal(signing.v,5);assert.equal(recovery.v,5);assert.notEqual(signing.seed,recovery.seed);
  assert.equal(signing.peer_sha256,recovery.public_key_sha256);assert.equal(recovery.peer_sha256,signing.public_key_sha256);
  const accountBefore=structuredClone(await keyring.account(wallet.owner)),headerBefore=structuredClone(storage.saved[KEYRING_KEY]);
  await assert.rejects(keyring.changePassword('wrong',nextPassword,nextPassword));assert.deepEqual(storage.saved[KEYRING_KEY],headerBefore);
  await keyring.changePassword(password,nextPassword,nextPassword);keyring.lock();
  await assert.rejects(keyring.exportBackup(wallet.owner,'signing',undefined,undefined,plainExport),/locked/);
  await assert.rejects(keyring.unlock(password));await keyring.unlock(nextPassword);
  assert.deepEqual(await keyring.account(wallet.owner),accountBefore);
  await assert.rejects(keyring.exportBackup(wallet.owner,'signing',undefined,undefined,plainExport),/Wrong signer/);
  assert.deepEqual(await keyring.exportBackup(wallet.owner,'signing',undefined,undefined,{...plainExport,backupPassword:nextPassword}),signing);
  const dst=new Keyring(memoryStorage());await dst.create(nextPassword,nextPassword);
  await dst.importBackup(wallet.owner,signing,'',null);
  await assert.rejects(dst.importBackup(wallet.owner,{...recovery,peer_sha256:'a'.repeat(64)},'',null),/different key pairs/);
  const restored=await dst.importBackup(wallet.owner,recovery,'',null);
  assert.equal(restored.signingPublicKey,v.signingPublicKey);assert.equal(restored.recoveryPublicKey,v.recoveryPublicKey);
  assert.equal(restored.records.signing.v,3);assert.equal(restored.records.recovery,undefined);
  for(const k of [signing,recovery])assert.ok(!JSON.stringify(dst.storage.saved).includes(k.seed));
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
test('legacy conversion accepts storage property reordering but rejects changed staged metadata',async()=>{
  const sorted=value=>Array.isArray(value)?value.map(sorted):value&&typeof value==='object'
    ?Object.fromEntries(Object.keys(value).sort().map(key=>[key,sorted(value[key])])):value;
  const {keyring,storage}=await fixture(),legacy=await oldPasswordVault('old-password');
  legacy.verified.recovery=false;
  await storage.set({[vaultKey(wallet.owner)]:legacy});
  const set=storage.set;
  storage.set=async values=>{
    const reordered=sorted(values);
    for(const [key,value]of Object.entries(reordered))if(key.startsWith('keyring:staged:'))value.verified.signing=false;
    return set(reordered);
  };
  await assert.rejects(keyring.migrate(wallet.owner,'old-password'),/Converted account verification failed/);
  assert.deepEqual(await keyring.account(wallet.owner),legacy);
  storage.set=values=>set(sorted(values));
  const converted=await keyring.migrate(wallet.owner,'old-password');
  assert.equal(converted.signingPublicKey,legacy.signingPublicKey);
  assert.equal(converted.recoveryPublicKey,legacy.recoveryPublicKey);
  assert.deepEqual(converted.records.recovery,legacy.records.recovery);
  const before=await openSeed(legacy.records.signing,'old-password',binding(wallet.owner,'signing'));
  const after=await keyring.seed(converted.records.signing,wallet.owner,'signing');
  try{assert.deepEqual(after,before);}finally{before.fill(0);after.fill(0);}
  assert.ok(!Object.keys(storage.saved).some(key=>key.startsWith('keyring:staged:')));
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
  const first='Maple-pine-7456!',next='k9!Rx2@Vk9!Rx2@V';
  const common='Password123456!';
  await assert.rejects(keyring.create(common,common),/too common/);
  await keyring.create(first,first);keyring.lock();await keyring.unlock(first);
  await assert.rejects(keyring.changePassword(first,common,common),/too common/);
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
  const recovery=await keyring.exportBackup(wallet.owner,'recovery',undefined,undefined,plainExport),signing=await keyring.exportBackup(wallet.owner,'signing',undefined,undefined,plainExport);
  await keyring.importBackup(wallet.owner,signing,password,null);
  await keyring.importBackup(wallet.owner,recovery,password,null);
  assert.equal(keyring.recoveryDrafts.size,0);
  for(const write of writes)for(const value of Object.values(write)){assert.equal(value.records?.recovery,undefined);assert.ok(!JSON.stringify(value).includes(recovery.seed));}
  await assert.rejects(keyring.exportBackup(wallet.owner,'recovery',undefined,undefined,plainExport),/not stored/);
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
  const {keyring,storage}=await fixture(),v=await keyring.createAccount(wallet.owner),file=await keyring.exportBackup(wallet.owner,'recovery',undefined,undefined,plainExport);
  keyring.lock();assert.equal(keyring.recoveryDrafts.size,0);await keyring.unlock(password);
  await assert.rejects(keyring.exportBackup(wallet.owner,'recovery',undefined,undefined,plainExport),/not stored/);
  await assert.rejects(keyring.importBackup(wallet.owner,{...file,seed:b64(new Uint8Array(32))},'',null),/fingerprint/);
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

test('v4 encrypted export from an older signer needs its original password and keeps its pair binding',async()=>{
  const {keyring}=await fixture(),v=await keyring.createAccount(wallet.owner);
  const file=await keyring.exportBackup(wallet.owner,'signing',undefined,undefined,plainExport);
  const {backupAAD}=await import('@dorafactory/pqcauth-core/backup');
  const {unb64}=await import('@dorafactory/pqcauth-core/bytes');
  const iv=crypto.getRandomValues(new Uint8Array(12)),salt=crypto.getRandomValues(new Uint8Array(16));
  const legacy={v:4,...binding(wallet.owner,'signing'),kdf:'PBKDF2-SHA256-600000',public_key_sha256:file.public_key_sha256,
    peer_sha256:file.peer_sha256,salt:b64(salt),iv:b64(iv)};
  const raw=await crypto.subtle.importKey('raw',new TextEncoder().encode('old'), 'PBKDF2',false,['deriveKey']);
  const k=await crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',iterations:600000,salt},raw,{name:'AES-GCM',length:256},false,['encrypt']);
  legacy.ct=b64(new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:backupAAD(legacy)},k,unb64(file.seed))));
  const target=new Keyring(memoryStorage());await target.create(nextPassword,nextPassword);
  await assert.rejects(target.importBackup(wallet.owner,legacy,'',null),/original password/);
  await assert.rejects(target.importBackup(wallet.owner,legacy,'wrong',null),/Wrong backup password/);
  const restored=await target.importBackup(wallet.owner,legacy,'old',null);
  assert.equal(restored.signingPublicKey,v.signingPublicKey);assert.equal(restored.expectedRecoveryHash,file.peer_sha256);
});

test('rotation survives restart and switches only after the active signing and recovery keys match',async()=>{
  const {keyring,storage}=await fixture(),owner=wallet.owner,guard=async()=>{};
  const old=await keyring.createAccount(owner);
  const backup=await keyring.rotationBackup(owner,old,guard,undefined,plainExport);
  assert.equal(JSON.stringify(storage.saved).includes(backup.seed),false);
  const offlineBackup=await keyring.exportBackup(owner,'signing',undefined,()=>assert.fail('Unverified draft should not require a node'),plainExport);
  assert.equal(offlineBackup.public_key_sha256,old.records.signing.public_key_sha256);
  const candidate=(await keyring.account(owner)).rotation.publicKey;
  const chain=fakeChain(old,true),intent={...wallet,kind:'rotate'};
  chain.state.policy.policy.self_enforced=false;
  const build=async()=>prepare(chain,intent,await keyring.account(owner),null,undefined,guard,keyring.keys.bind(keyring));
  await assert.rejects(build(),/Verify the replacement/);
  await assert.rejects(keyring.verifyRotationBackup(owner,{...backup,seed:backup.seed.replace(/^./,backup.seed[0]==='A'?'B':'A')},guard));
  keyring.lock();
  await keyring.unlock(password);
  assert.deepEqual(await keyring.rotationBackup(owner,old,guard,undefined,plainExport),backup);
  await keyring.verifyRotationBackup(owner,backup,guard);
  chain.state.policy.key_histories=[{last_compacted_key_id:'9'}];
  chain.state.policy.next_key_id='13';
  const outdated=await build();
  chain.state.policy.next_key_id='14';
  await assert.rejects(approve(chain,outdated),/Replacement key ID changed/);
  const result=await approve(chain,await build());
  assert.equal(result.plan.newKeyId,'14');
  assert.equal(result.plan.newSigningPublicKey,candidate);
  verifySignerResult(intent,old,result,ml_dsa65);
  verifySignerResult(intent,{...old,replacementPublicKey:candidate},result,ml_dsa65);
  assert.throws(()=>verifySignerResult(intent,{...old,replacementPublicKey:old.recoveryPublicKey},result,ml_dsa65),/Replacement signing key changed/);
  for(const field of ['transaction','replacement']){
    const other=structuredClone(result);
    other.proofs[field]=result.proofs[field==='replacement'?'transaction':'replacement'];
    assert.throws(()=>verifySignerResult(intent,old,other,ml_dsa65));
  }
  const restarted=new Keyring(storage);
  for(const keys of [old,null,{signingPublicKey:candidate,recoveryPublicKey:candidate}]){
    assert.equal((await restarted.activateRotation(owner,keys)).signingPublicKey,old.signingPublicKey);
  }
  const active={signingPublicKey:candidate,recoveryPublicKey:old.recoveryPublicKey};
  const exportOnly=new Keyring(memoryStorage(storage.saved));
  await exportOnly.unlock(password);
  await assert.rejects(exportOnly.exportBackup(owner,'signing',undefined,undefined,plainExport),/Check signing key activation/);
  await assert.rejects(exportOnly.exportBackup(owner,'signing',undefined,async()=>null),/differ from the chain/);
  await assert.rejects(exportOnly.exportBackup(owner,'signing',undefined,async()=>old),/Finish or discard/);
  assert.deepEqual(await exportOnly.exportBackup(owner,'signing',undefined,async()=>active,plainExport),backup);
  assert.equal((await exportOnly.account(owner)).rotation,undefined);

  await restarted.unlock(password);
  chain.state.height='101';
  chain.state.info.sequence='1';
  Object.assign(chain.state.policy.active_signing_key,{key_id:'14',public_key:candidate});
  Object.assign(chain.state.policy.policy,{current_signing_key_id:'14',policy_version:'2',self_enforced:true});
  chain.state.policy.next_key_id='15';
  let txhash;
  const query=chain.query;
  chain.query=async(path,body,...options)=>{
    if(path==='/cosmos/tx/v1beta1/txs'){
      txhash=(await sha256(Buffer.from(body.tx_bytes,'base64'))).toUpperCase();
      return {tx_response:{code:0,txhash}};
    }
    if(path==='/cosmos/tx/v1beta1/txs/'+txhash)return {tx_response:{code:0,height:'102',txhash}};
    return query(path,body,...options);
  };
  const signer={
    request:async()=>({version:1,actions:['send']}),
    getAccount:async()=>({...old,replacementPublicKey:candidate}),
    sign:async intent=>{
      const current=await restarted.activateRotation(owner,active);
      const result=await approve(chain,await prepare(chain,intent,current,null,undefined,guard,restarted.keys.bind(restarted)));
      assert.equal(result.plan.keyId,'14');
      assert.equal(result.plan.signingPublicKey,candidate);
      return result;
    },
  };
  const keplr=()=>({
    getKey:async()=>({bech32Address:owner,algo:'secp256k1',pubKey:pub}),
    signDirect:async(chainId,_owner,signed)=>({signed,signature:{
      pub_key:{type:'tendermint/PubKeySecp256k1',value:b64(pub)},
      signature:b64(secp256k1.sign(directSignDoc(signed.bodyBytes,signed.authInfoBytes,chainId,String(signed.accountNumber)),classicSeed)),
    }}),
  });
  const explorer=new ExplorerCoordinator({chain,signer,keplr,storage:{setItem(){},removeItem(){},getItem(){return null;}}});
  const receipt=await explorer.hybrid({...wallet,kind:'send',recipient:owner,amount:'1',memo:''},guard);
  assert.equal(receipt.state,'confirmed');
  assert.equal(receipt.txhash,txhash);
  assert.deepEqual(await restarted.exportBackup(owner,'signing',undefined,undefined,plainExport),backup);
});

test('discard only the selected inactive draft after all released signatures expire',async()=>{
  const {keyring}=await fixture(),owner=wallet.owner,guard=async()=>{};
  const keys=await keyring.createAccount(owner);
  const chain=fakeChain(keys,true);
  const backup=await keyring.rotationBackup(owner,keys,guard,undefined,plainExport);
  const publicKey=(await keyring.account(owner)).rotation.publicKey;
  await keyring.verifyRotationBackup(owner,backup,guard);
  const review={state:chain.state,keys};
  const discard=()=>keyring.discardRotation(owner,publicKey,review,guard);
  await keyring.recordRotationAuthorization(owner,{newSigningPublicKey:publicKey,timeoutHeight:'101'},guard);
  chain.state.height='101';
  await assert.rejects(discard(),/expires at block 101/);
  chain.state.height='102';
  chain.state.policy.policy.pending_effective_height='103';
  await assert.rejects(discard(),/Registered keys changed/);
  chain.state.policy.policy.pending_effective_height='0';
  await assert.rejects(keyring.discardRotation(owner,'different',review,guard),/Registered keys changed/);
  await discard();
  assert.equal((await keyring.account(owner)).rotation,undefined);
  assert.equal((await keyring.account(owner)).signingPublicKey,keys.signingPublicKey);
});

// Inspect both requests, including the second simulation at the final fee.
function observeSimulations(chain) {
  const calls=[], query=chain.query;
  chain.query=async(path,...args)=>{
    if(path.endsWith('/simulate')) calls.push(Buffer.from(args[0].tx_bytes,'base64'));
    return query(path,...args);
  };
  return result=>{
    assert.equal(calls.length,2);
    const body=Buffer.from(result.bodyBytes,'base64');
    for(const proof of Object.values(result.proofs)){
      const bytes=Buffer.from(proof,'base64');
      assert.ok(body.includes(bytes));
      const offset=body.indexOf(bytes);
      body.fill(0,offset,offset+bytes.length);
    }
    for(const bytes of calls)assert.ok(bytes.includes(body));
  };
}

for(const signingAlgorithm of [1,2])for(const recoveryAlgorithm of [1,2]){
  test(`registration and encrypted restore with signing ${signingAlgorithm}, recovery ${recoveryAlgorithm}`,async()=>{
    const {keyring}=await fixture(), {owner}=wallet;
    const source=await keyring.createAccount(owner,undefined,undefined,{signingAlgorithm,recoveryAlgorithm});
    const {keyring:target,storage}=await fixture();
    const restore=new RestoreSession(()=>100);
    const guard=target.capture();
    for(const [role,id] of [['signing',signingAlgorithm],['recovery',recoveryAlgorithm]]){
      const backup=await keyring.exportBackup(owner,role,undefined,undefined,plainExport);
      assert.equal(backup.v,id===1?5:6);
      assert.equal(backupAlgorithm(backup),id);
      assert.equal(backup.algorithm,id===1?undefined:2);
      assert.equal(unb64(backup.seed).length,algorithmInfo(id).seedBytes);
      const record=await keyring.exportBackup(owner,role,undefined,undefined,{backupPassword:password});
      assert.ok(!record.seed && !record.private_key && record.ct);
      assert.equal(record.peer_sha256,backup.peer_sha256);
      assert.equal(record.v,7);
      assert.equal(new TextDecoder().decode(backupAAD(record)),JSON.stringify([
        7,backup.chain_id,backup.network_id,owner,role,backup.public_key_sha256,'PBKDF2-SHA256-600000',id,backup.peer_sha256,
      ]));
      assert.throws(()=>backupAlgorithm({...backup,algorithm:1}));
      for(const change of [{algorithm:3-id},{algorithm:'2'},{peer_sha256:null},{role:role==='signing'?'recovery':'signing'}])
        await assert.rejects(openSeed({...record,...change},password,binding(owner,role)));
      if(role==='signing'){
        const request={id:'restore',record,password,owner,expires:1000,guard};
        await assert.rejects(restore.verify({...request,keys:{...source,signingAlgorithm:3-id}}),/registered key/);
        await restore.verify({...request,keys:source});
        await assert.rejects(restore.save('restore',owner,target,{...source,recoveryAlgorithm:3-recoveryAlgorithm},guard,false,'Imported'),/changed/);
        await restore.verify({...request,keys:null});
        await restore.save('restore',owner,target,null,guard,false,'Imported');
      }else await target.importBackup(owner,record,password,null);
      assert.ok(!JSON.stringify(storage.saved).includes(backup.seed));
    }
    await target.changePassword(password,nextPassword,nextPassword);
    const reopened=new Keyring(storage);
    await assert.rejects(reopened.unlock(password));
    await reopened.unlock(nextPassword);
    const v=await reopened.accountView(owner);
    assert.deepEqual([v.signingAlgorithm,v.recoveryAlgorithm],[signingAlgorithm,recoveryAlgorithm]);
    assert.deepEqual([v.signingPublicKey,v.recoveryPublicKey],[source.signingPublicKey,source.recoveryPublicKey]);
    assert.equal(v.records.recovery,undefined);
    assert.equal(v.records.signing.algorithm,signingAlgorithm===2?2:undefined);
    await assert.rejects(reopened.seed({...v.records.signing,algorithm:3-signingAlgorithm},owner,'signing'));
    const intent={...wallet,kind:'register'},chain=fakeChain(v);
    chain.state.params.params={slh_verification_gas_floor:'1800'};
    const checkSimulations=observeSimulations(chain);
    delete chain.state.info.account_number;
    const prepared=await prepare(chain,intent,v,null,undefined,reopened.capture(),reopened.keys.bind(reopened));
    const result=await approve(chain,prepared,reopened.capture());
    checkSimulations(result);
    assert.equal(result.plan.accountNumber,'0');
    assert.equal(result.plan.v,signingAlgorithm===1&&recoveryAlgorithm===1?1:2);
    verifySignerResult(intent,v,result);
    assert.equal(unb64(result.proofs.signing).length,algorithmInfo(signingAlgorithm).signatureBytes);
    assert.equal(unb64(result.proofs.recovery).length,algorithmInfo(recoveryAlgorithm).signatureBytes);
    assert.throws(()=>verifySignerResult(intent,{...v,signingAlgorithm:3-signingAlgorithm},result),/algorithm/);
  });
}

for(const signingAlgorithm of [1,2]){
  const targetAlgorithm=3-signingAlgorithm;
  test(`rotate ${signingAlgorithm} to ${targetAlgorithm} with an independent recovery key`,async()=>{
    const {keyring}=await fixture(), guard=keyring.capture(), {owner}=wallet;
    const v=await keyring.createAccount(owner,undefined,undefined,{signingAlgorithm,recoveryAlgorithm:2});
    const file=await keyring.rotationBackup(owner,v,guard,targetAlgorithm,plainExport);
    await assert.rejects(keyring.rotationBackup(owner,v,guard,signingAlgorithm),/signer password/);
    await assert.rejects(keyring.rotationBackup(owner,v,guard,signingAlgorithm,plainExport),/saved draft/);
    assert.deepEqual(await keyring.rotationBackup(owner,v,guard,undefined,plainExport),file);
    assert.equal(backupAlgorithm(file),targetAlgorithm);
    await keyring.verifyRotationBackup(owner,file,guard);
    const vault=await keyring.accountView(owner),chain=fakeChain(v,true),intent={...wallet,kind:'rotate'};
    const build=()=>prepare(chain,intent,vault,null,undefined,guard,keyring.keys.bind(keyring));
    await assert.rejects(build(),/not enabled/);
    chain.state.params.params={slh_verification_gas_floor:'1800'};
    const checkSimulations=observeSimulations(chain);
    const result=await approve(chain,await build(),guard);
    checkSimulations(result);
    assert.deepEqual([result.plan.signingAlgorithm,result.plan.newSigningAlgorithm],[signingAlgorithm,targetAlgorithm]);
    verifySignerResult(intent,{...v,replacementPublicKey:vault.rotation.publicKey,replacementAlgorithm:targetAlgorithm},result);
    assert.equal(unb64(result.proofs.replacement).length,algorithmInfo(targetAlgorithm).signatureBytes);
    assert.equal(unb64(result.proofs.transaction).length,algorithmInfo(signingAlgorithm).signatureBytes);
    const active={...v,signingPublicKey:vault.rotation.publicKey,signingAlgorithm:targetAlgorithm};
    for(const patch of [{signingAlgorithm},{recoveryAlgorithm:1}]){
      assert.equal((await keyring.activateRotation(owner,{...active,...patch})).signingPublicKey,v.signingPublicKey);
    }
    const promoted=await keyring.activateRotation(owner,active);
    assert.equal(promoted.signingAlgorithm,targetAlgorithm);
    assert.equal(promoted.signingPublicKey,active.signingPublicKey);
    assert.equal(promoted.recoveryPublicKey,v.recoveryPublicKey);
    assert.deepEqual(await keyring.exportBackup(owner,'signing',undefined,undefined,plainExport),file);
  });
}

test('creating a draft preserves recovery access when the network goes offline at commit',async()=>{
  const {keyring,storage}=await fixture(),owner=wallet.owner;
  const beforeSave=async()=>{if(storage.saved[vaultKey(owner)])throw Error('network offline');};
  await keyring.createAccount(owner,beforeSave);
  assert.equal((await keyring.accountView(owner)).recoveryAvailable,true);
  assert.equal((await keyring.exportBackup(owner,'recovery',undefined,undefined,plainExport)).role,'recovery');
  assert.equal(storage.saved[vaultKey(owner)].records.recovery,undefined);
});

test('registered recovery material stays offline and public refresh preserves the encrypted signing key',async()=>{
  const {keyring,storage}=await fixture(),{owner}=wallet;
  const before=await keyring.createAccount(owner);
  const original=await keyring.exportBackup(owner,'recovery',undefined,undefined,plainExport);
  const next={...before,recoveryAlgorithm:2,recoveryPublicKey:b64(new Uint8Array(32).fill(29))};
  const sync=(expected,registered,check=async()=>{})=>keyring.syncRecovery(owner,expected,registered,check);
  await assert.rejects(sync(before,next),/Saved keys changed/);
  await keyring.importBackup(owner,original,'',null);
  await assert.rejects(keyring.importBackup(owner,original,'',before),/offline/);
  await assert.rejects(keyring.importBackup(owner,original,'',null),/offline/);
  await assert.rejects(keyring.verifyExport(owner,original),/offline/);
  for(const changed of [{signingAlgorithm:2},{signingPublicKey:before.recoveryPublicKey},{recoveryAlgorithm:1},{recoveryAlgorithm:9}]){
    await assert.rejects(sync(before,{...next,...changed}));
  }
  await assert.rejects(sync(before,next,async()=>keyring.lock()),/locked/i);
  await keyring.unlock(password);
  assert.equal(storage.saved[vaultKey(owner)].recoveryPublicKey,before.recoveryPublicKey);
  await sync(before,next);
  const v=await keyring.account(owner);
  assert.deepEqual(v.records,{signing:before.records.signing});
  assert.equal(v.recoveryProof,undefined);
  assert.equal(v.verified.recovery,false);
  assert.equal(v.recoveryAlgorithm,2);
  assert.equal(v.recoveryPublicKey,next.recoveryPublicKey);
  await assert.rejects(sync(before,next),/Saved keys changed/);
  await sync(next,before);
  assert.deepEqual((await keyring.account(owner)).records,v.records);
  await assert.rejects(keyring.exportBackup(owner,'recovery',undefined,undefined,plainExport),/not stored/);
});

test('legacy recovery backup can be verified once without returning ciphertext or issuing another proof',async()=>{
  const {keyring,storage}=await fixture(),{owner}=wallet;
  const legacy=await oldPasswordVault(password);
  legacy.verified={signing:true,recovery:false};
  await storage.set({[vaultKey(owner)]:legacy});
  await keyring.migrate(owner,password);
  assert.deepEqual((await keyring.accountView(owner)).records.recovery,{v:2});
  const result=await keyring.importBackup(owner,legacy.records.recovery,password,legacy);
  assert.equal(result.records.recovery,undefined);
  assert.equal(result.recoveryProof,undefined);
  await assert.rejects(keyring.importBackup(owner,legacy.records.recovery,password,legacy),/offline/);
});

test('default export requires the actual signer password and never silently falls back to plaintext',async()=>{
 const {keyring}=await fixture(), {owner}=wallet;await keyring.createAccount(owner);
 const write=options=>keyring.exportBackup(owner,'signing',undefined,undefined,options);
 for(const options of [undefined,{plaintext:true},{confirmPlaintext:true},{backupPassword:nextPassword}])
   await assert.rejects(write(options));
 const backup=await write({backupPassword:password});
 assert.equal(backup.v,7);assert.ok(backup.ct&&!backup.seed);
 await keyring.changePassword(password,nextPassword,nextPassword);
 await assert.rejects(keyring.verifyExport(owner,backup,nextPassword));
 assert.equal(await keyring.verifyExport(owner,backup,password),true);
});
test('a verified signing candidate plus a different recovery key needs explicit sync and a fresh chain check',async()=>{
 const {keyring}=await fixture(), {owner}=wallet;const v=await keyring.createAccount(owner);
 const rec=await keyring.exportBackup(owner,'recovery',undefined,undefined,plainExport);
 await keyring.importBackup(owner,rec,null,null);
 const guard=keyring.capture();
 await assert.rejects(keyring.rotationBackup(owner,v,guard,2,{backupPassword:nextPassword}));
 assert.equal((await keyring.account(owner)).rotation,undefined);
 const file=await keyring.rotationBackup(owner,v,guard,2,{backupPassword:password});
 const draft=(await keyring.account(owner)).rotation;
 const registered={...v,signingAlgorithm:2,signingPublicKey:draft.publicKey,recoveryPublicKey:b64(generateKeyPair(1).publicKey)};
 await assert.rejects(keyring.syncRecovery(owner,v,registered,guard));
 await assert.rejects(keyring.verifyRotationBackup(owner,file,guard,nextPassword));
 await keyring.verifyRotationBackup(owner,file,guard,password);
 assert.equal((await keyring.activateRotation(owner,registered)).signingPublicKey,v.signingPublicKey);
 await assert.rejects(keyring.syncRecovery(owner,v,registered,()=>{throw Error('changed');}),/changed/);
 assert.ok((await keyring.account(owner)).rotation);
 await keyring.syncRecovery(owner,v,registered,guard);
 const next=await keyring.account(owner);
 assert.equal(next.signingPublicKey,draft.publicKey);assert.equal(next.signingAlgorithm,2);
 assert.equal(next.recoveryPublicKey,registered.recoveryPublicKey);assert.equal(next.rotation,undefined);
 assert.ok(!next.records.recovery&&!next.recoveryProof);
});

test('all plaintext downloads require the current password, including rotation and recovery',async()=>{
  const {keyring}=await fixture(),{owner}=wallet;
  const account=await keyring.createAccount(owner);
  for(const backupPassword of ['',nextPassword]){
    const options={...plainExport,backupPassword};
    for(const role of ['signing','recovery'])
      await assert.rejects(keyring.exportBackup(owner,role,undefined,undefined,options),/signer password/);
    await assert.rejects(keyring.rotationBackup(owner,account,keyring.capture(),1,options),/signer password/);
    assert.equal((await keyring.account(owner)).rotation,undefined);
  }
  await assert.rejects(keyring.exportBackup(owner,'signing',undefined,undefined,{plaintext:true,backupPassword:password}),/Confirm/);
});

test('legacy password unlocks for migration but cannot create or restart a key pair',async()=>{
  const old='legacy-test',salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12));
  const h={v:1,id:crypto.randomUUID(),salt:b64(salt),exportSalt:b64(crypto.getRandomValues(new Uint8Array(16))),kdf:'PBKDF2-SHA256-600000',iv:b64(iv)};
  const enc=new TextEncoder(),input=await crypto.subtle.importKey('raw',enc.encode(old),'PBKDF2',false,['deriveKey']);
  const root=await crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:600000,hash:'SHA-256'},input,{name:'AES-GCM',length:256},false,['encrypt']);
  const additionalData=enc.encode(JSON.stringify(['Dora PQC keyring',h.v,h.id,h.salt,h.exportSalt,h.kdf]));
  h.ct=b64(new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData},root,crypto.getRandomValues(new Uint8Array(32)))));
  const storage=memoryStorage({[KEYRING_KEY]:h}),ring=new Keyring(storage),{owner}=wallet;
  await ring.unlock(old);
  assert.equal((await ring.status()).unlocked,true);
  const check=async()=>assert.fail('must stop before writing a draft');
  await assert.rejects(ring.createAccount(owner,check),/Update your old signer password/);
  assert.deepEqual(storage.saved,{[KEYRING_KEY]:h});
  const unfinished={owner,signingPublicKey:'draft',recoveryIsolation:1,verified:{recovery:false},records:{}};
  await storage.set({[vaultKey(owner)]:unfinished});
  await assert.rejects(ring.restartDraft(owner,'draft',check),/Update your old signer password/);
  assert.deepEqual(await ring.account(owner),unfinished);
  await ring.changePassword(old,password,password);
  await storage.remove(vaultKey(owner));
  await ring.createAccount(owner);
  assert.equal((await ring.exportBackup(owner,'signing',undefined,undefined,{backupPassword:password})).v,7);
});
