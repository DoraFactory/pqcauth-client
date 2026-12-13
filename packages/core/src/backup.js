import { b64, unb64, storageKey } from './bytes.js';
import { algorithmInfo, bytes } from './algorithms.js';
import { assertStrongPassword } from './password.js';

const encoder = new TextEncoder();
const fingerprint = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
export const expandedMLFormat = 'ML-DSA-65-expanded';
export function isExpandedBackup(record) {
  return [8,9].includes(record?.v) && record.algorithm === 1 && record.format === expandedMLFormat && record.role === 'signing';
}
export function backupAlgorithm(record) {
  if (isExpandedBackup(record)) return 1;
  if ([2,4,5].includes(record?.v) && !Object.hasOwn(record,'algorithm')) return 1;
  if ((record?.v===6 && record.algorithm===2) ||
      (record?.v===7 && [1,2].includes(record.algorithm))) return record.algorithm;
  throw Error('Invalid backup version or algorithm');
}
export function backupAAD(record) {
  backupAlgorithm(record);
  const fields=[record.v,record.chain_id,record.network_id,record.owner,record.role,record.public_key_sha256,record.kdf];
  if(record.v===4){
    if(!/^[a-f0-9]{64}$/.test(record.peer_sha256||''))throw Error('Invalid backup pair fingerprint');
    fields.push(record.peer_sha256);
  }else if(record.v===9){
    if(!isExpandedBackup(record)||!fingerprint(record.peer_sha256))throw Error('Invalid expanded signing backup');
    fields.push(record.algorithm,record.peer_sha256,record.format);
  }else if(record.v===7){
    if(record.peer_sha256!==null&&!fingerprint(record.peer_sha256))throw Error('Invalid backup pair fingerprint');
    fields.push(record.algorithm,record.peer_sha256);
  }else if(record.v!==2||record.peer_sha256!==undefined)throw Error('Invalid backup pair fingerprint');
  return encoder.encode(JSON.stringify(fields));
}
async function aesKey(password, salt) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 600000, hash: 'SHA-256' }, key,
    { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
export async function sealSeed(seed, password, binding) {
  if(binding.v===9)throw Error('Invalid seed backup version');
  return encryptMaterial(seed,password,binding);
}
export function sealExpandedBackup(material,password,binding) {
  if(binding.role!=='signing'||binding.algorithm!==1)throw Error('Invalid expanded signing backup');
  return encryptMaterial(material,password,{...binding,v:9});
}
async function encryptMaterial(seed,password,binding){
  assertStrongPassword(password, binding.owner);
  const {chain_id,network_id,owner,role,public_key_sha256}=binding;
  const v=binding.v??(Object.hasOwn(binding,'algorithm')?7:2);
  const record={v,chain_id,network_id,owner,role,public_key_sha256,kdf:'PBKDF2-SHA256-600000'};
  if(Object.hasOwn(binding,'algorithm'))record.algorithm=binding.algorithm;
  if(v===9)record.format=expandedMLFormat;
  if(v===7)record.peer_sha256=binding.peer_sha256??null;
  else if(Object.hasOwn(binding,'peer_sha256'))record.peer_sha256=binding.peer_sha256;
  const aad=backupAAD(record);
  const info=algorithmInfo(backupAlgorithm(record));
  bytes(seed,'key material',v===9?info.secretKeyBytes:info.seedBytes);
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await aesKey(password, salt);
  record.ct = b64(new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad }, key, seed)));
  return { ...record, salt: b64(salt), iv: b64(iv) };
}
export async function openSeed(record, password, binding) {
  if (![2,4,7].includes(record?.v))throw Error('Backup format, network, account, or key role mismatch');
  return decryptMaterial(record,password,binding);
}
async function decryptMaterial(record,password,binding){
  if (record.kdf !== 'PBKDF2-SHA256-600000' ||
      !['signing', 'recovery'].includes(record.role) || !/^[a-f0-9]{64}$/.test(record.public_key_sha256 || '') ||
      Object.entries(binding).some(([key, value]) => record[key] !== value)) throw new Error('Backup format, network, account, or key role mismatch');
  try {
    const salt = unb64(record.salt), iv = unb64(record.iv), ct = unb64(record.ct);
    if (salt.length !== 16 || iv.length !== 12 || ct.length !== (record.v===9?algorithmInfo(1).secretKeyBytes:algorithmInfo(backupAlgorithm(record)).seedBytes)+16) throw new Error('invalid size');
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: backupAAD(record) },
      await aesKey(password, salt), ct));
  } catch { throw new Error('Wrong backup password or corrupted file'); }
}

// Capture the destination before encryption, then guard immediately before writing.
export async function saveNewSeed({ session, storage, chain, seed, password, binding }) {
  const token = session.capture(), destination = storageKey(chain, token.owner);
  if (binding.owner !== token.owner || binding.chain_id !== chain) throw new Error('Account binding mismatch');
  if (storage.getItem(destination)) throw new Error('This account already has a key; overwrite refused. Unlock it or import a backup');
  const record = await sealSeed(seed, password, binding);
  token.assert();
  if (storage.getItem(destination)) throw new Error('Another page saved a key; overwrite refused');
  storage.setItem(destination, JSON.stringify(record));
  return record;
}

export const isPlainBackup = record => record?.v === 5 || record?.v === 6 || (record?.v===8 && isExpandedBackup(record));

export function makePlainBackup(seed, binding, publicHash, peerHash, id = Object.hasOwn(binding,'algorithm') ? binding.algorithm : 1) {
  if (![1,2].includes(id) || (Object.hasOwn(binding,'algorithm') && binding.algorithm !== id)) throw Error('Invalid backup algorithm');
  const info=algorithmInfo(id);
  bytes(seed,'seed',info.seedBytes);
  const record={...binding,v:id===1?5:6,format:info.name+'-plaintext-seed',public_key_sha256:publicHash,
    peer_sha256:peerHash??null,seed:b64(seed)};
  if(id===1)delete record.algorithm;else record.algorithm=id;
  return record;
}

export function makeExpandedBackup(material, binding, publicHash, peerHash) {
  bytes(material, 'ML-DSA-65 private key', algorithmInfo(1).secretKeyBytes);
  return {...binding, v:8, algorithm:1, format:expandedMLFormat, private_key:b64(material),
    public_key_sha256:publicHash, peer_sha256:peerHash};
}

export async function openExpandedBackup(record,password,binding){
  if(record?.v===8)return readExpandedBackup(record,binding);
  if(!isExpandedBackup(record)||!acceptsBackup(record,binding)||!password)throw Error('Invalid encrypted signing backup or missing password');
  return decryptMaterial(record,password,binding);
}
export function readExpandedBackup(record, binding) {
  if(record?.v!==8)throw Error('Invalid expanded signing backup');
  if (!isExpandedBackup(record) || !acceptsBackup(record, binding)) throw Error('Invalid expanded signing backup');
  return unb64(record.private_key);
}

function canonicalBase64(value, size) {
  if (typeof value !== 'string' || value.length !== 4 * Math.ceil(size / 3)) return false;
  let decoded;
  try {
    decoded = unb64(value);
    return decoded.length === size && b64(decoded) === value;
  } catch { return false; }
  finally { decoded?.fill(0); }
}

// Validate the portable file before prompting for credentials. A v3 local
// vault record is a different format and must never be treated as a backup.
export function acceptsBackup(record, binding) {
  if (!record || !['signing','recovery'].includes(record.role) ||
      !['chain_id','network_id','owner'].every(k => typeof record[k] === 'string' && record[k]) ||
      !fingerprint(record.public_key_sha256) ||
      Object.entries(binding).some(([k,v]) => record[k] !== v)) return false;
  let info;
  try { info = algorithmInfo(backupAlgorithm(record)); } catch { return false; }
  const {v, peer_sha256: peer} = record;
  const expanded = isExpandedBackup(record), plain = isPlainBackup(record);
  const fields = ['v','chain_id','network_id','owner','role','public_key_sha256'];
  if (v >= 6) fields.push('algorithm');
  if (v !== 2) {
    fields.push('peer_sha256');
    if (peer === record.public_key_sha256 || (!fingerprint(peer) && !(peer === null && [5,6,7].includes(v)))) return false;
  }
  if (expanded || plain) fields.push('format');
  if (plain) fields.push(expanded ? 'private_key' : 'seed');
  else fields.push('kdf','salt','iv','ct');
  if (Object.keys(record).length !== fields.length || !fields.every(k => Object.hasOwn(record,k))) return false;
  if (plain) {
    if (expanded) return canonicalBase64(record.private_key,info.secretKeyBytes);
    return record.format === info.name+'-plaintext-seed' && canonicalBase64(record.seed,info.seedBytes);
  }
  return record.kdf === 'PBKDF2-SHA256-600000' && canonicalBase64(record.salt,16) &&
    canonicalBase64(record.iv,12) && canonicalBase64(record.ct,(expanded ? info.secretKeyBytes : info.seedBytes)+16);
}

export async function readBackupSeed(record, password, binding) {
  if (isExpandedBackup(record) || !acceptsBackup(record, binding)) throw Error('Backup format, network, account, or key role mismatch');
  if (!isPlainBackup(record)) {
    if (!password) throw Error('Enter the original password for this backup.');
    return openSeed(record, password, binding);
  }
  const seed = unb64(record.seed);
  if (seed.length !== algorithmInfo(backupAlgorithm(record)).seedBytes || b64(seed) !== record.seed) {
    seed.fill(0);
    throw Error('Invalid backup seed');
  }
  return seed;
}
