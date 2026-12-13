import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import { assertStrongPassword } from '@dorafactory/pqcauth-core/password';
import { b64, unb64, sha256 } from '@dorafactory/pqcauth-core/bytes';
import { openSeed, makePlainBackup, readBackupSeed } from '@dorafactory/pqcauth-core/backup';
import { binding, vaultKey, erase } from './vault.js';
import { proofDocument } from '@dorafactory/pqcauth-sdk/signer-protocol';

import { nameKey, selectionKey } from './accounts.js';

export const KEYRING_KEY = 'signer:keyring:v1';
export const IDLE_MS = 5 * 60 * 1000;
const enc = new TextEncoder();
const json = value => enc.encode(JSON.stringify(value));
// Chrome storage may reorder object properties. Compare every stored field and
// value, not JSON insertion order; a changed/missing/extra field still fails.
function sameStoredValue(a,b){
  if(a===b)return true;
  if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
  const keys=Object.keys(a);
  return keys.length===Object.keys(b).length&&keys.every(key=>Object.hasOwn(b,key)&&sameStoredValue(a[key],b[key]));
}
const random = n => crypto.getRandomValues(new Uint8Array(n));
const rootAAD = r => json(['Dora PQC keyring',r.v,r.id,r.salt,r.exportSalt,r.kdf]);
const seedAAD = r => json(['Dora PQC local key',r.v,r.keyring,r.chain_id,r.network_id,r.owner,r.role,r.public_key_sha256]);
const KDF = 'PBKDF2-SHA256-600000';
function savedKeyState(entries){
  const vaults=Object.entries(entries)
    .filter(([k])=>k.startsWith('vault:')||k.startsWith('keyring:staged:vault:'))
    .map(([,vault])=>vault);
  const hasSavedKeys=vaults.some(v=>v?.records?.signing||v?.records?.recovery||v?.rotation?.record);
  const recoveryRequired=vaults.some(v=>[v?.records?.signing,v?.records?.recovery,v?.rotation?.record].some(r=>r?.v===3));
  return {hasSavedKeys,recoveryRequired};
}
function bytes(value, length) { const v=unb64(value); if(v.length!==length||b64(v)!==value)throw Error('Invalid encrypted keyring');return v; }
async function derive(password,salt){
  const input=await crypto.subtle.importKey('raw',enc.encode(password),'PBKDF2',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'PBKDF2',salt:bytes(salt,16),iterations:600000,hash:'SHA-256'},input,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
async function aes(key, data, aad, iv, decrypt=false){
  return new Uint8Array(await crypto.subtle[decrypt?'decrypt':'encrypt']({name:'AES-GCM',iv,additionalData:aad},key,data));
}
function validateHeader(h){
  if(h?.v!==1||h.kdf!==KDF||typeof h.id!=='string'||!/^[a-f0-9-]{36}$/.test(h.id))throw Error('Invalid encrypted keyring');
  bytes(h.salt,16);bytes(h.exportSalt,16);bytes(h.iv,12);bytes(h.ct,48);
}
async function wrap(raw,password,id=crypto.randomUUID()){
  assertStrongPassword(password);
  const h={v:1,id,kdf:KDF,salt:b64(random(16)),exportSalt:b64(random(16))},iv=random(12);
  const key=await derive(password,h.salt);
  h.iv=b64(iv);h.ct=b64(await aes(key,raw,rootAAD(h),iv));
  return h;
}
async function unwrap(header,password){
  validateHeader(header);
  try { const key=await derive(password,header.salt);return await aes(key,bytes(header.ct,48),rootAAD(header),bytes(header.iv,12),true); }
  catch {throw Error('Wrong signer password or damaged keyring');}
}

// Lives only in the extension service worker. No passwords, root keys or decrypted
// account keys are written to local/session storage. Only trusted export UI receives a seed.
export class Keyring {
  constructor(storage,now=Date.now,onLock=()=>{}){this.storage=storage;this.now=now;this.onLock=onLock;this.epoch=0;this.session=null;this.queue=Promise.resolve();this.recoveryDrafts=new Map();}
  serial(task){
    const epoch=this.epoch;
    const result=this.queue.then(()=>{
      if(this.epoch!==epoch)throw Error('Signer was locked. Start again.');
      return task(epoch);
    });
    // Keep ordering only. An export result can contain a plaintext backup.
    this.queue=result.then(()=>{},()=>{});
    return result;
  }
  clearRecovery(owner){if(owner)this.recoveryDrafts.delete(owner);else this.recoveryDrafts.clear();}
  lock(){this.clearRecovery();this.session=null;this.epoch++;this.onLock();}
  check(){if(this.session&&this.now()>=this.session.expires)this.lock();if(!this.session)throw Error('Signer is locked. Unlock it to continue.');return this.session;}
  capture(){const s=this.check(),epoch=this.epoch;return ()=>{if(this.check()!==s||this.epoch!==epoch)throw Error('Signer was locked. Start again.');};}
  touch(){this.check().expires=this.now()+IDLE_MS;}
  async status(){
    if(this.session&&this.now()>=this.session.expires)this.lock();
    const h=(await this.storage.get(KEYRING_KEY))[KEYRING_KEY];
    const {hasSavedKeys,recoveryRequired}=h?{hasSavedKeys:false,recoveryRequired:false}:savedKeyState(await this.storage.get(null));
    if(recoveryRequired&&this.session)this.lock();
    return {exists:!!h,unlocked:!!this.session,epoch:this.epoch,expires:this.session?.expires||0,hasSavedKeys,recoveryRequired};
  }
  async activate(raw,header,epoch,guard){
    const key=await crypto.subtle.importKey('raw',raw,{name:'AES-GCM'},false,['encrypt','decrypt']);
    if(this.epoch!==epoch)throw Error('Signer was locked. Start again.');
    guard();
    this.session={key,header,expires:this.now()+IDLE_MS};
  }
  create(password,confirm,guard=()=>{}){return this.serial(async epoch=>{
    if(password!==confirm)throw Error('Passwords do not match. Enter the same password again.');
    if((await this.storage.get(KEYRING_KEY))[KEYRING_KEY])throw Error('Signer password already exists. Unlock instead.');
    const entries=await this.storage.get(null);
    if(savedKeyState(entries).recoveryRequired)throw Error('Signer keyring is missing. Restore from your backups.');
    const raw=random(32);
    try{const header=await wrap(raw,password);if(this.epoch!==epoch)throw Error('Signer was locked. Start again.');
      guard();await this.storage.set({[KEYRING_KEY]:header});await this.activate(raw,header,epoch,guard);return this.status();
    }finally{raw.fill(0);}
  });}
  unlock(password,guard=()=>{}){return this.serial(async epoch=>{
    const header=(await this.storage.get(KEYRING_KEY))[KEYRING_KEY];
    const raw=await unwrap(header,password);
    try{await this.activate(raw,header,epoch,guard);return this.status();}finally{raw.fill(0);}
  });}
  changePassword(oldPassword,password,confirm){return this.serial(async()=>{
    const guard=this.capture(),s=this.check();
    if(password!==confirm)throw Error('Passwords do not match. Enter the same password again.');
    const raw=await unwrap(s.header,oldPassword);
    try{const header=await wrap(raw,password,s.header.id);guard();
      await this.storage.set({[KEYRING_KEY]:header});
      // The header write commits the new password. A concurrent lock must win.
      if(this.session===s&&this.now()<s.expires){
        this.lock();
        this.session={key:s.key,header,expires:this.now()+IDLE_MS};
      }else if(this.session===s){this.lock();}
      return {changed:true,unlocked:!!this.session};
    }finally{raw.fill(0);}
  });}
  async account(owner){return (await this.storage.get(vaultKey(owner)))[vaultKey(owner)]||null;}
  async accountView(owner){
    await this.status();const v=await this.account(owner);if(!v)return null;
    return {...v,recoveryAvailable:!!this.session&&this.recoveryDrafts.has(owner)};
  }
  recoveryProof(v,keys){
    const doc=proofDocument(v,'recovery'),proof=ml_dsa65.sign(doc,keys.secretKey,{extraEntropy:false});
    if(!ml_dsa65.verify(proof,doc,unb64(v.recoveryPublicKey)))throw Error('Recovery registration proof is invalid');
    return b64(proof);
  }
  async seal(seed,owner,role,publicKey){
    const guard=this.capture(),s=this.check(),iv=random(12);
    const r={v:3,keyring:s.header.id,...binding(owner,role),public_key_sha256:await sha256(publicKey)};
    r.iv=b64(iv);r.ct=b64(await aes(s.key,seed,seedAAD(r),iv));guard();return r;
  }
  async seed(record,owner,role){
    const guard=this.capture(),s=this.check();
    if(record?.v!==3||record.keyring!==s.header.id||!['signing','recovery'].includes(role)||Object.entries(binding(owner,role)).some(([k,v])=>record[k]!==v)||!/^[a-f0-9]{64}$/.test(record.public_key_sha256||''))throw Error('This account needs conversion to the signer password.');
    const seed=await aes(s.key,bytes(record.ct,48),seedAAD(record),bytes(record.iv,12),true);
    try{guard();const pair=ml_dsa65.keygen(seed);try{if(await sha256(pair.publicKey)!==record.public_key_sha256)throw Error('Key fingerprint mismatch');guard();}finally{erase(pair);}return seed;}
    catch(e){seed.fill(0);throw e;}
  }
  async keys(record,_password,owner,role){const seed=await this.seed(record,owner,role);try{return ml_dsa65.keygen(seed);}finally{seed.fill(0);}}
  async save(owner,v,guard,beforeSave=async()=>{},name){
    if(v.records.recovery){const old=await this.account(owner);if(JSON.stringify(old?.records.recovery)!==JSON.stringify(v.records.recovery))throw Error('Persisting a new recovery key is not allowed');}
    await beforeSave();guard();const entries = {[vaultKey(owner)]:v};
    if (name !== undefined) entries[nameKey(owner)] = name;
    await this.storage.set(entries);guard();this.touch();return v;}
  async newAccount(owner,guard,beforeSave,name){
    const v={v:3,owner,recoveryIsolation:1,records:{},verified:{signing:false,recovery:false}};
    let recoveryRecord;
    for(const role of ['signing','recovery']){
      const seed=random(32),keys=ml_dsa65.keygen(seed);
      try{
        const record=await this.seal(seed,owner,role,keys.publicKey);v[role+'PublicKey']=b64(keys.publicKey);
        if(role==='signing')v.records.signing=record;
        else{recoveryRecord=record;v.recoveryProof=this.recoveryProof(v,keys);}
      }finally{seed.fill(0);erase(keys);}
    }
    const result=await this.save(owner,v,guard,beforeSave,name);await beforeSave();guard();
    // Ciphertext is held only by this worker session, never by extension storage.
    this.recoveryDrafts.set(owner,recoveryRecord);return result;
  }
  createAccount(owner,beforeSave=async()=>{},name){return this.serial(async()=>{
    const guard=this.capture();if(await this.account(owner))throw Error('Keys already exist; overwrite refused');
    return this.newAccount(owner,guard,beforeSave,name);
  });}
  removeAccount(owner, expectedSigningKey) {
    const guard = this.capture();
    return this.serial(async () => {
      const saved = await this.storage.get(null);
      const key = vaultKey(owner);
      const vault = saved[key];
      if (!expectedSigningKey || vault?.owner !== owner || vault.signingPublicKey !== expectedSigningKey)
        throw Error('Saved keys changed. Reopen account settings.');
      const grants = Object.keys(saved).filter(k => k.startsWith('grant:') && k.endsWith(':' + owner));
      const keys = [key, 'keyring:staged:' + key, nameKey(owner), ...grants];
      if (saved[selectionKey] === key) keys.push(selectionKey);
      guard();
      await this.storage.remove(keys);
      this.clearRecovery(owner);
      return true;
    });
  }
  abandonPartialImport(owner,expectedSigningPublicKey,beforeRemove){return this.serial(async()=>{
    const guard=this.capture(),v=await this.account(owner);
    if(v?.records?.signing?.v!==3||v.signingPublicKey!==expectedSigningPublicKey||v.recoveryPublicKey||v.records.recovery||
       v.verified?.signing!==true||v.verified.recovery===true||this.recoveryDrafts.has(owner))throw Error('Only a partial signing backup import can be abandoned.');
    const entries=await this.storage.get(null);
    if(Object.keys(entries).some(k=>entries[k]&&k.startsWith('grant:')&&k.endsWith(':'+owner)))throw Error('Connected accounts cannot be restarted.');
    await beforeRemove();guard();await this.storage.remove([vaultKey(owner),nameKey(owner)]);
  });}
  restartDraft(owner,expectedSigningPublicKey,beforeSave){return this.serial(async()=>{
    const guard=this.capture(),v=await this.account(owner);
    if(!v||v.recoveryIsolation!==1||v.signingPublicKey!==expectedSigningPublicKey||v.verified.recovery||v.records.recovery||this.recoveryDrafts.has(owner))throw Error('This account cannot be restarted. Use its existing backups.');
    const entries=await this.storage.get(null);
    if(Object.keys(entries).some(k=>entries[k]&&k.startsWith('grant:')&&k.endsWith(':'+owner)))throw Error('Connected accounts cannot be restarted.');
    return this.newAccount(owner,guard,beforeSave);
  });}
  migrate(owner,password,recoveryPassword=password,beforeSave=async()=>{}){return this.serial(async()=>{
    const guard=this.capture(),v=await this.account(owner);if(!v)throw Error('Account key is not saved');
    if(v.records.signing?.v===3)return v;
    const next={...v,v:3,records:{}};
    for(const role of ['signing','recovery'])if(v.records[role]){
      const seed=await openSeed(v.records[role],role==='signing'?password:recoveryPassword,binding(owner,role)),keys=ml_dsa65.keygen(seed);
      try{if(b64(keys.publicKey)!==v[role+'PublicKey'])throw Error('Key fingerprint mismatch');if(role==='signing')next.records.signing=await this.seal(seed,owner,role,keys.publicKey);else{next.recoveryProof=this.recoveryProof(next,keys);if(!v.verified.recovery)next.records.recovery=v.records.recovery;}}finally{seed.fill(0);erase(keys);}
    }
    // Stage ciphertext and validate persisted data before replacing the legacy entry.
    const stage='keyring:staged:'+vaultKey(owner);await beforeSave();guard();await this.storage.set({[stage]:{...next,records:{signing:next.records.signing}}});guard();
    const staged=(await this.storage.get(stage))[stage];
    const seed=await this.seed(staged.records.signing,owner,'signing');seed.fill(0);
    if(!sameStoredValue(staged,{...next,records:{signing:next.records.signing}}))throw Error('Converted account verification failed');
    if(next.records.recovery)staged.records.recovery=next.records.recovery;else staged.recoveryIsolation=1;
    const result=await this.save(owner,staged,guard,beforeSave);await this.storage.remove(stage);return result;
  });}
  rotationBackup(owner, registered, beforeSave) {
    return this.serial(async () => {
      const guard=this.capture(), vault=await this.account(owner);
      if(!vault || vault.records.signing?.v!==3 || vault.records.recovery || !registered ||
         vault.signingPublicKey!==registered.signingPublicKey || vault.recoveryPublicKey!==registered.recoveryPublicKey)
        throw Error('Reconnect this account and verify its registered signing key.');
      let draft=vault.rotation, seed;
      try {
        if(draft) seed=await this.seed(draft.record,owner,'signing');
        else {
          seed=random(32);
          const pair=ml_dsa65.keygen(seed);
          try {
            draft={authorizedThrough:'0',publicKey:b64(pair.publicKey),record:await this.seal(seed,owner,'signing',pair.publicKey),verified:false};
          } finally { erase(pair); }
          await this.save(owner,{...vault,rotation:draft},guard,beforeSave);
        }
        const peer=await sha256(unb64(vault.recoveryPublicKey));
        await beforeSave();guard();
        return makePlainBackup(seed,binding(owner,'signing'),draft.record.public_key_sha256,peer);
      } finally { seed?.fill(0); }
    });
  }
  verifyRotationBackup(owner, record, beforeSave) {
    return this.serial(async()=>{
      const guard=this.capture(),vault=await this.account(owner), draft=vault?.rotation;
      if(!draft || record?.v!==5 || record.public_key_sha256!==draft.record.public_key_sha256 ||
         record.peer_sha256!==await sha256(unb64(vault.recoveryPublicKey)))
        throw Error('Choose the backup for the replacement signing key.');
      const seed=await readBackupSeed(record,undefined,binding(owner,'signing'));
      try {
        const pair=ml_dsa65.keygen(seed);
        try {
          if(b64(pair.publicKey)!==draft.publicKey)throw Error('Choose the backup for the replacement signing key.');
        } finally { erase(pair); }
        await this.save(owner,{...vault,rotation:{...draft,verified:true}},guard,beforeSave);
      } finally { seed.fill(0); }
    });
  }
  recordRotationAuthorization(owner,plan,beforeSave){
    return this.serial(async()=>{
      const guard=this.capture(),vault=await this.account(owner),draft=vault?.rotation;
      if(!draft?.verified || draft.publicKey!==plan.newSigningPublicKey)throw Error('Choose the backup for the replacement signing key.');
      const until=BigInt(plan.timeoutHeight);
      // Legacy drafts may have an outstanding authorization, but every such signature
      // expires within 120 blocks of its preparation, as does this new plan.
      const previous=BigInt(draft.authorizedThrough??0);
      await this.save(owner,{...vault,rotation:{...draft,authorizedThrough:String(previous>until?previous:until)}},guard,beforeSave);
    });
  }
  discardRotation(owner,publicKey,review,beforeSave){
    return this.serial(async()=>{
      const guard=this.capture(),vault=await this.account(owner),draft=vault?.rotation;
      const {state,keys}=review;
      if(!draft || draft.publicKey!==publicKey || !keys || keys.signingPublicKey!==vault.signingPublicKey ||
         keys.recoveryPublicKey!==vault.recoveryPublicKey || BigInt(state.policy.policy.pending_effective_height??0)!==0n)
        throw Error('Registered keys changed. Verify the backup again.');
      const height=BigInt(state.height);
      if(draft.verified && draft.authorizedThrough===undefined){
        const until = height + 120n;
        await this.save(owner,{...vault,rotation:{...draft,authorizedThrough:String(until)}},guard,beforeSave);
        throw Error(`The rotation authorization expires at block ${until}. Retry after that block.`);
      }
      if(height<=BigInt(draft.authorizedThrough??0))throw Error(`The rotation authorization expires at block ${draft.authorizedThrough}. Retry after that block.`);
      const next={...vault};
      delete next.rotation;
      await this.save(owner,next,guard,beforeSave);
    });
  }
  activateRotation(owner, keys) {
    return this.serial(async()=>this.applyActiveRotation(owner,await this.account(owner),keys));
  }
  // Caller holds the keyring serialization lock.
  async applyActiveRotation(owner,vault,keys){
    const draft=vault?.rotation;
    if(!draft?.verified || draft.publicKey!==keys?.signingPublicKey || keys.recoveryPublicKey!==vault.recoveryPublicKey)return vault;
    const next={...vault,signingPublicKey:draft.publicKey,records:{signing:draft.record},verified:{...vault.verified,signing:true}};
    delete next.rotation;
    delete next.recoveryProof;
    delete next.expectedRecoveryHash;
    await this.storage.set({[vaultKey(owner)]:next});
    return next;
  }
  exportBackup(owner,role,password,readActiveKeys){return this.serial(async()=>{
    const guard=this.capture();
    let v=await this.account(owner);
    if(role==='signing' && v?.rotation?.verified){
      if(!readActiveKeys)throw Error('Check signing key activation before exporting.');
      const keys=await readActiveKeys();
      guard();
      v=await this.applyActiveRotation(owner,v,keys);
      if(v.rotation?.verified && keys?.signingPublicKey===v.signingPublicKey)
        throw Error('A verified replacement is waiting. Finish or discard the rotation before exporting the active signing key.');
      if(!keys || v.signingPublicKey!==keys.signingPublicKey || v.recoveryPublicKey!==keys.recoveryPublicKey)
        throw Error('Saved keys differ from the chain. Reconnect this account and restore its registered signing backup.');
    }
    if(!['signing','recovery'].includes(role))throw Error('Invalid backup role');
    const record=v?.records[role]||(role==='recovery'?this.recoveryDrafts.get(owner):null);
    if(!record)throw Error('Recovery key is not stored here. Select your saved recovery backup.');
    const seed=record.v===2?await readBackupSeed(record,password,binding(owner,role)):await this.seed(record,owner,role);
    try{
      if(record.v===2){
        const pair=ml_dsa65.keygen(seed);
        try{if(b64(pair.publicKey)!==v[role+'PublicKey']||await sha256(pair.publicKey)!==record.public_key_sha256)throw Error('Key fingerprint mismatch');}
        finally{erase(pair);}
      }
      const peer=v[role==='signing'?'recoveryPublicKey':'signingPublicKey'];
      const peerHash=peer?await sha256(unb64(peer)):v.expectedRecoveryHash;
      guard();this.touch();
      return makePlainBackup(seed,binding(owner,role),record.public_key_sha256,peerHash);
    }finally{seed.fill(0);}
  });}
  verifyExport(owner,record,password){return this.serial(async()=>{
    const guard=this.capture(),v=await this.account(owner),role=record?.role;
    if(!v||!['signing','recovery'].includes(role))throw Error('Backup format, network, account, or key role mismatch');
    const seed=await readBackupSeed(record,password,binding(owner,role));
    try{const pair=ml_dsa65.keygen(seed);try{
      if(b64(pair.publicKey)!==v[role+'PublicKey']||await sha256(pair.publicKey)!==record.public_key_sha256)throw Error('This backup does not match the selected account.');
      guard();this.touch();return true;
    }finally{erase(pair);}}finally{seed.fill(0);}
  });}
  importRestoredSeed(owner,seed,onChain,beforeSave=async()=>{},previous=null,expectedRecoveryHash=null,name){return this.serial(async()=>{
    const guard=this.capture();
    const local=await this.account(owner);
    if(JSON.stringify(local)!==JSON.stringify(previous))throw Error('Keys already exist; overwrite refused');
    if(previous&&(!onChain||this.recoveryDrafts.has(owner)||(local.signingPublicKey===onChain.signingPublicKey&&local.recoveryPublicKey===onChain.recoveryPublicKey)))throw Error('Keys already exist; overwrite refused');
    const pair=ml_dsa65.keygen(seed);
    try{
      if(onChain&&(b64(pair.publicKey)!==onChain.signingPublicKey||!onChain.recoveryPublicKey))throw Error('This backup does not match the registered key');
      const record=await this.seal(seed,owner,'signing',pair.publicKey);
      const v={v:3,owner,signingPublicKey:b64(pair.publicKey),...(onChain?{recoveryPublicKey:onChain.recoveryPublicKey}:{}),records:{signing:record},verified:{signing:true,recovery:false}};
      if(!onChain&&expectedRecoveryHash)v.expectedRecoveryHash=expectedRecoveryHash;
      if(previous){
        // Clear old website permissions in the same write as the replacement.
        const entries=await this.storage.get(null);
        const revoked=Object.fromEntries(Object.keys(entries).filter(k=>k.startsWith('grant:')&&k.endsWith(':'+owner)).map(k=>[k,null]));
        await beforeSave();guard();
        await this.storage.set({...revoked,[vaultKey(owner)]:v});
        return v;
      }
      return await this.save(owner,v,guard,beforeSave,name);
    }finally{erase(pair);}
  });}
  importBackup(owner,record,password,onChain,beforeSave=async()=>{},confirmLegacyPair=false){return this.serial(async()=>{
    const guard=this.capture(),role=record?.role;
    if(!['signing','recovery'].includes(role))throw Error('Invalid backup role');
    const v=await this.account(owner);
    if(v?.records.signing?.v===2)throw Error('Convert this account to the signer password first.');
    const seed=await readBackupSeed(record,password,binding(owner,role)),keys=ml_dsa65.keygen(seed);
    try{const pub=b64(keys.publicKey);if(await sha256(keys.publicKey)!==record.public_key_sha256)throw Error('Key fingerprint mismatch');
      if(v?.[role+'PublicKey']&&v[role+'PublicKey']!==pub)throw Error('A different key is already saved; overwrite refused');
      if(onChain?.[role+'PublicKey']&&onChain[role+'PublicKey']!==pub)throw Error('This backup does not match the registered key');
      const next={...(v||{v:3,owner,records:{},verified:{signing:false,recovery:false},...onChain}),[role+'PublicKey']:pub,
        records:{...v?.records},verified:{...v?.verified,[role]:true}};
      if(next.signingPublicKey===next.recoveryPublicKey)throw Error('Signing and recovery keys must differ');
      if(role==='signing'){
        if(!onChain&&record.peer_sha256&&[4,5].includes(record.v)){
          if(next.recoveryPublicKey&&await sha256(unb64(next.recoveryPublicKey))!==record.peer_sha256)
            throw Error('These backups belong to different key pairs.');
          next.expectedRecoveryHash=record.peer_sha256;
        }
        next.records.signing=await this.seal(seed,owner,role,keys.publicKey);
      }
      else{
        if(!next.records.signing)throw Error('Import the signing backup first.');
        if(!onChain){
          if((v.expectedRecoveryHash&&v.expectedRecoveryHash!==record.public_key_sha256)||
             ([4,5].includes(record.v)&&record.peer_sha256!==await sha256(unb64(v.signingPublicKey))))throw Error('These backups belong to different key pairs.');
          if(!v.recoveryPublicKey&&!v.expectedRecoveryHash&&record.v===2&&!confirmLegacyPair)throw Error('Confirm the two legacy fingerprints before continuing.');
        }
        delete next.expectedRecoveryHash;
        next.recoveryProof=this.recoveryProof(next,keys);delete next.records.recovery;next.recoveryIsolation=1;
      }
      const result=await this.save(owner,next,guard,beforeSave);
      if(role==='recovery'){
        this.clearRecovery(owner);
        await this.storage.remove('keyring:staged:'+vaultKey(owner));guard();
      }
      return result;
    }finally{seed.fill(0);erase(keys);}
  });}
}
