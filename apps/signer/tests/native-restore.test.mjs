import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPair, signProtocol, verifyProtocol} from '@dorafactory/pqcauth-core/protocol';
import {makeExpandedBackup, makePlainBackup, sealSeed} from '@dorafactory/pqcauth-core/backup';
import {b64, sha256} from '@dorafactory/pqcauth-core/bytes';
import {Keyring} from '../src/keyring.js';
import {RestoreSession} from '../src/restore.js';
import {binding} from '../src/vault.js';
import {wallet} from './fixtures.mjs';

const owner=wallet.owner, password='q7!Rm2@Vx9#Lp4z';
const plainExport={plaintext:true,confirmPlaintext:true,backupPassword:password+'x'};
async function fixture() {
  const values={}, storage={
    get:async k=>structuredClone(k===null?values:{[k]:values[k]}),
    set:async entries=>Object.assign(values,structuredClone(entries)),
    remove:async key=>{delete values[key];},
  };
  const keyring=new Keyring(storage), session=new RestoreSession();
  const signing=generateKeyPair(1), recovery=generateKeyPair(1);
  const keys={signingAlgorithm:1,signingPublicKey:b64(signing.publicKey),recoveryAlgorithm:1,recoveryPublicKey:b64(recovery.publicKey)};
  const backup=makeExpandedBackup(signing.secretKey,binding(owner,'signing'),await sha256(signing.publicKey),await sha256(recovery.publicKey));
  const args={id:'restore',record:backup,owner,keys,expires:Date.now()+60000,guard:async()=>{}};
  return {keyring,session,args,signing,recovery};
}
test('registered expanded ML key restores, signs after password change, and exports the same material', async()=>{
  const {keyring,session,args,signing}=await fixture();
  await session.verify(args);
  await keyring.create(password,password);
  const account=await session.save(args.id,owner,keyring,args.keys,args.guard,false,'Restored');
  await keyring.changePassword(password,password+'x',password+'x');
  keyring.lock();await keyring.unlock(password+'x');
  const pair=await keyring.keys(account.records.signing,null,owner,'signing');
  const challenge=crypto.getRandomValues(new Uint8Array(32));
  assert.ok(verifyProtocol(1,signing.publicKey,'test',challenge,signProtocol(1,pair.secretKey,'test',challenge)));
  const exported=await keyring.exportBackup(owner,'signing',undefined,undefined,plainExport);
  assert.deepEqual(exported,args.record);
  assert.equal(await keyring.verifyExport(owner,exported),true);
  const damaged=pair.secretKey.slice();
  damaged[64]^=1;
  await assert.rejects(keyring.verifyExport(owner,{...exported,private_key:b64(damaged)}),/Invalid expanded signing key/);
  await assert.rejects(keyring.keys({...account.records.signing,material_format:undefined},null,owner,'signing'));
});
test('expanded signing backup requires the registered ML key and correct private material', async()=>{
  const {session,args,signing}=await fixture();
  const damaged=signing.secretKey.slice();
  damaged[64]^=1; // Stored public-key hash; public-key reconstruction alone would miss this.
  for(const changed of [
    {keys:null}, {keys:{...args.keys,signingAlgorithm:2}}, {keys:{...args.keys,signingPublicKey:args.keys.recoveryPublicKey}},
    {record:{...args.record,owner:'different'}}, {record:{...args.record,role:'recovery'}},
    {record:{...args.record,private_key:b64(damaged)}}, {record:{...args.record,private_key:'short'}},
  ]){
    await assert.rejects(session.verify({...args,...changed}));
    assert.equal(session.pending,null);
  }
});
test('independently generated encrypted SLH backups require explicit pairing before registration', async()=>{
  const {keyring,session,args}=await fixture();
  const seed=crypto.getRandomValues(new Uint8Array(48)),pair=generateKeyPair(2,seed);
  const record=await sealSeed(seed,password,{...binding(owner,'signing'),algorithm:2,public_key_sha256:await sha256(pair.publicKey)});
  await session.verify({...args,record,password,keys:null});
  await keyring.create(password,password);
  await session.save(args.id,owner,keyring,null,args.guard,false,'SLH');
  const otherSeed=crypto.getRandomValues(new Uint8Array(48)),other=generateKeyPair(2,otherSeed);
  const recovery=await sealSeed(otherSeed,password,{...binding(owner,'recovery'),algorithm:2,public_key_sha256:await sha256(other.publicKey)});
  await assert.rejects(keyring.importBackup(owner,recovery,password,null),/fingerprints/);
  const account=await keyring.importBackup(owner,recovery,password,null,args.guard,true);
  assert.equal(account.recoveryPublicKey,b64(other.publicKey));
  assert.equal(account.records.recovery,undefined);
});

for (const [signingId, recoveryId] of [[1,2], [2,1]]) {
  test(`independent plaintext keys ${signingId}/${recoveryId} require confirmed pairing and encrypt signing material on import`, async()=>{
    const {keyring,session,args}=await fixture();
    function independent(role,id) {
      const seed=crypto.getRandomValues(new Uint8Array(id===1?32:48)), pair=generateKeyPair(id,seed);
      return sha256(pair.publicKey).then(hash=>makePlainBackup(seed,binding(owner,role),hash,null,id));
    }
    const signing=await independent('signing',signingId), recovery=await independent('recovery',recoveryId);
    await session.verify({...args,record:signing,keys:null});
    await keyring.create(password,password);
    await session.save(args.id,owner,keyring,null,args.guard,false,'Restored');
    await assert.rejects(keyring.importBackup(owner,recovery,null,null),/fingerprints/);
    const missingPeer={...recovery};
    delete missingPeer.peer_sha256;
    await assert.rejects(keyring.importBackup(owner,missingPeer,null,null,args.guard,true));
    const account=await keyring.importBackup(owner,recovery,null,null,args.guard,true);
    assert.equal(account.signingAlgorithm,signingId);
    assert.equal(account.recoveryAlgorithm,recoveryId);
    assert.ok(account.records.signing.ct);
    assert.equal(account.records.recovery,undefined);
    const persisted=JSON.stringify(await keyring.storage.get(null));
    assert.ok(!persisted.includes(signing.seed) && !persisted.includes(recovery.seed));
    keyring.lock();
    await keyring.unlock(password);
    assert.equal(b64(await keyring.seed(account.records.signing,owner,'signing')),signing.seed);
  });
}

test('native ML encrypted v9 restores only with the original password and bound metadata',async()=>{
  const {keyring,session,args}=await fixture();
  await session.verify(args);
  await keyring.create(password,password);
  await session.save(args.id,owner,keyring,args.keys,args.guard,false,'Restored');
  const record=await keyring.exportBackup(owner,'signing',undefined,undefined,{backupPassword:password});
  assert.equal(record.v,9);assert.ok(record.ct&&!record.private_key&&!record.seed);
  await keyring.changePassword(password,password+'x',password+'x');
  assert.equal(await keyring.verifyExport(owner,record,password),true);
  await assert.rejects(keyring.verifyExport(owner,record,password+'x'));
  for(const delta of [{v:7},{v:8},{peer_sha256:'1'.repeat(64)},{role:'recovery'},{algorithm:2},{format:'seed'},{owner:'other'}])
    await assert.rejects(session.verify({...args,record:{...record,...delta},password}));
  await session.verify({...args,record,password});
  session.clear();
});

test('a damaged t0 is rejected in v8, authenticated v9 and an already sealed local key',async()=>{
  const {keyring,session,args,signing}=await fixture();
  const {sealExpandedBackup,expandedMLFormat}=await import('@dorafactory/pqcauth-core/backup');
  const damaged=signing.secretKey.slice();
  damaged[1536]^=1;
  const plain={...args.record,private_key:b64(damaged)};
  const encrypted=await sealExpandedBackup(damaged,password,args.record);
  for(const record of [plain,encrypted]){
    await assert.rejects(session.verify({...args,record,password}),/Invalid expanded signing key/);
    assert.equal(session.pending,null);
  }
  await keyring.create(password,password);
  await session.verify(args);
  const v=await session.save(args.id,owner,keyring,args.keys,args.guard,false,'Restored');
  // Simulate a key accepted by a previous version before deterministic validation.
  v.records.signing=await keyring.seal(damaged,owner,'signing',signing.publicKey,1,expandedMLFormat);
  await keyring.save(owner,v,keyring.capture());
  for(const plaintext of [true,false]){
    await assert.rejects(keyring.exportBackup(owner,'signing',undefined,undefined,
      {backupPassword:password,plaintext,confirmPlaintext:plaintext}),/Invalid expanded signing key/);
  }
});
