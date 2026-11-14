import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import { assertStrongPassword } from '@dorafactory/pqcauth-core/password';
import { openSeed } from '@dorafactory/pqcauth-core/backup';
import { b64, unb64, sha256 } from '@dorafactory/pqcauth-core/bytes';
import { binding, vaultKey, erase } from './vault.js';

export const KEYRING_KEY = 'signer:keyring:v1';
export const IDLE_MS = 5 * 60 * 1000;
const enc = new TextEncoder();
const json = value => enc.encode(JSON.stringify(value));
const random = n => crypto.getRandomValues(new Uint8Array(n));
const rootAAD = r => json(['Dora PQC keyring',r.v,r.id,r.salt,r.exportSalt,r.kdf]);
const seedAAD = r => json(['Dora PQC local key',r.v,r.keyring,r.chain_id,r.network_id,r.owner,r.role,r.public_key_sha256]);
const backupAAD = r => json([r.v,r.chain_id,r.network_id,r.owner,r.role,r.public_key_sha256,r.kdf]);
const KDF = 'PBKDF2-SHA256-600000';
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
  const [key,exportKey]=await Promise.all([derive(password,h.salt),derive(password,h.exportSalt)]);
  h.iv=b64(iv);h.ct=b64(await aes(key,raw,rootAAD(h),iv));
  return {header:h,exportKey};
}
async function unwrap(header,password){
  validateHeader(header);
  try { const key=await derive(password,header.salt);return await aes(key,bytes(header.ct,48),rootAAD(header),bytes(header.iv,12),true); }
  catch {throw Error('Wrong signer password or damaged keyring');}
}

// Lives only in the extension service worker. No passwords, root keys or decrypted
// account keys are written to local/session storage or returned through messages.
export class Keyring {
  constructor(storage,now=Date.now,onLock=()=>{}){this.storage=storage;this.now=now;this.onLock=onLock;this.epoch=0;this.session=null;this.queue=Promise.resolve();}
  serial(task){const result=this.queue.then(task);this.queue=result.catch(()=>{});return result;}
  lock(){this.session=null;this.epoch++;this.onLock();}
  check(){if(this.session&&this.now()>=this.session.expires)this.lock();if(!this.session)throw Error('Signer is locked. Unlock it to continue.');return this.session;}
  capture(){const s=this.check(),epoch=this.epoch;return ()=>{if(this.check()!==s||this.epoch!==epoch)throw Error('Signer was locked. Start again.');};}
  touch(){this.check().expires=this.now()+IDLE_MS;}
  async status(){
    if(this.session&&this.now()>=this.session.expires)this.lock();
    const h=(await this.storage.get(KEYRING_KEY))[KEYRING_KEY];
    const saved=h?[]:Object.entries(await this.storage.get(null)).filter(([k,v])=>k.startsWith('vault:')&&v?.records?.signing).map(([,v])=>v);
    const recoveryRequired=!h&&saved.some(v=>v.records.signing.v===3);
    if(recoveryRequired&&this.session)this.lock();
    return {exists:!!h,unlocked:!!this.session,epoch:this.epoch,expires:this.session?.expires||0,hasSavedKeys:saved.length>0,recoveryRequired};
  }
  async activate(raw,header,exportKey,epoch){
    const key=await crypto.subtle.importKey('raw',raw,{name:'AES-GCM'},false,['encrypt','decrypt']);
    if(this.epoch!==epoch)throw Error('Signer was locked. Start again.');
    this.session={key,header,exportKey,expires:this.now()+IDLE_MS};
  }
  create(password,confirm){return this.serial(async()=>{
    if(password!==confirm)throw Error('Passwords do not match. Enter the same password again.');
    if((await this.storage.get(KEYRING_KEY))[KEYRING_KEY])throw Error('Signer password already exists. Unlock instead.');
    const entries=await this.storage.get(null);
    if(Object.entries(entries).some(([k,v])=>k.startsWith('vault:')&&v?.records?.signing?.v===3))throw Error('Signer keyring is missing. Restore from your encrypted backups.');
    const epoch=this.epoch,raw=random(32);
    try{const {header,exportKey}=await wrap(raw,password);if(this.epoch!==epoch)throw Error('Signer was locked. Start again.');
      await this.storage.set({[KEYRING_KEY]:header});await this.activate(raw,header,exportKey,epoch);return this.status();
    }finally{raw.fill(0);}
  });}
  unlock(password){return this.serial(async()=>{
    const epoch=this.epoch,header=(await this.storage.get(KEYRING_KEY))[KEYRING_KEY];
    const raw=await unwrap(header,password);
    try{const exportKey=await derive(password,header.exportSalt);await this.activate(raw,header,exportKey,epoch);return this.status();}finally{raw.fill(0);}
  });}
  changePassword(oldPassword,password,confirm){return this.serial(async()=>{
    const guard=this.capture(),s=this.check();
    if(password!==confirm)throw Error('Passwords do not match. Enter the same password again.');
    const raw=await unwrap(s.header,oldPassword);
    try{const {header,exportKey}=await wrap(raw,password,s.header.id);guard();
      await this.storage.set({[KEYRING_KEY]:header});guard();this.lock();await this.activate(raw,header,exportKey,this.epoch);return this.status();
    }finally{raw.fill(0);}
  });}
  async account(owner){return (await this.storage.get(vaultKey(owner)))[vaultKey(owner)]||null;}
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
  async save(owner,v,guard,beforeSave=async()=>{}){await beforeSave();guard();await this.storage.set({[vaultKey(owner)]:v});guard();this.touch();return v;}
  createAccount(owner,beforeSave=async()=>{}){return this.serial(async()=>{
    const guard=this.capture();if(await this.account(owner))throw Error('Keys already exist; overwrite refused');
    const v={v:3,owner,records:{},verified:{signing:false,recovery:false}};
    for(const role of ['signing','recovery']){const seed=random(32),keys=ml_dsa65.keygen(seed);try{v.records[role]=await this.seal(seed,owner,role,keys.publicKey);v[role+'PublicKey']=b64(keys.publicKey);}finally{seed.fill(0);erase(keys);}}
    return this.save(owner,v,guard,beforeSave);
  });}
  migrate(owner,password,recoveryPassword=password,beforeSave=async()=>{}){return this.serial(async()=>{
    const guard=this.capture(),v=await this.account(owner);if(!v)throw Error('Account key is not saved');
    if(v.records.signing?.v===3)return v;
    const next={...v,v:3,records:{}};
    for(const role of ['signing','recovery'])if(v.records[role]){
      const seed=await openSeed(v.records[role],role==='signing'?password:recoveryPassword,binding(owner,role)),keys=ml_dsa65.keygen(seed);
      try{if(b64(keys.publicKey)!==v[role+'PublicKey'])throw Error('Key fingerprint mismatch');next.records[role]=await this.seal(seed,owner,role,keys.publicKey);}finally{seed.fill(0);erase(keys);}
    }
    // Stage ciphertext and validate persisted data before replacing the legacy entry.
    const stage='keyring:staged:'+vaultKey(owner);await beforeSave();guard();await this.storage.set({[stage]:next});guard();
    const staged=(await this.storage.get(stage))[stage];
    for(const role of Object.keys(next.records)){const seed=await this.seed(staged.records[role],owner,role);seed.fill(0);}
    const result=await this.save(owner,staged,guard,beforeSave);await this.storage.remove(stage);return result;
  });}
  exportBackup(owner,role){return this.serial(async()=>{
    const guard=this.capture(),s=this.check(),v=await this.account(owner);
    const seed=await this.seed(v?.records[role],owner,role);
    try{
      // Portable v2 backups remain readable by the existing CLI. The export KDF
      // has its own salt/key, separate from wrapping the keyring root. Each file
      // gets a new GCM nonce; password changes rotate the export salt/key.
      const r={v:2,...binding(owner,role),public_key_sha256:v.records[role].public_key_sha256,kdf:KDF,salt:s.header.exportSalt},iv=random(12);
      r.iv=b64(iv);r.ct=b64(await aes(s.exportKey,seed,backupAAD(r),iv));guard();this.touch();return r;
    }finally{seed.fill(0);}
  });}
  async backupSeed(record,password,owner,role){
    const guard=this.capture(),s=this.check();
    if(record?.v!==2||record.kdf!==KDF||Object.entries(binding(owner,role)).some(([k,v])=>record[k]!==v))throw Error('Backup format, network, account, or key role mismatch');
    if(password)return openSeed(record,password,binding(owner,role));
    if(record.salt!==s.header.exportSalt)throw Error('Enter the original password for this backup.');
    try{const seed=await aes(s.exportKey,bytes(record.ct,48),backupAAD(record),bytes(record.iv,12),true);try{guard();return seed;}catch(e){seed.fill(0);throw e;}}
    catch{throw Error('Wrong backup password or corrupted file');}
  }
  importBackup(owner,record,password,onChain,beforeSave=async()=>{}){return this.serial(async()=>{
    const guard=this.capture(),role=record?.role;
    if(!['signing','recovery'].includes(role))throw Error('Invalid backup role');
    const v=await this.account(owner);
    if(v?.records.signing?.v===2)throw Error('Convert this account to the signer password first.');
    const seed=await this.backupSeed(record,password,owner,role),keys=ml_dsa65.keygen(seed);
    try{const pub=b64(keys.publicKey);if(await sha256(keys.publicKey)!==record.public_key_sha256)throw Error('Key fingerprint mismatch');
      if(v?.[role+'PublicKey']&&v[role+'PublicKey']!==pub)throw Error('A different key is already saved; overwrite refused');
      if(onChain?.[role+'PublicKey']&&onChain[role+'PublicKey']!==pub)throw Error('This backup does not match the registered key');
      const next={...(v||{v:3,owner,records:{},verified:{signing:false,recovery:false},...onChain}),[role+'PublicKey']:pub,
        records:{...v?.records,[role]:await this.seal(seed,owner,role,keys.publicKey)},verified:{...v?.verified,[role]:true}};
      return this.save(owner,next,guard,beforeSave);
    }finally{seed.fill(0);erase(keys);}
  });}
}
