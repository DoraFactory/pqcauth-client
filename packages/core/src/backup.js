import { b64, unb64, storageKey } from './bytes.js';
import { assertStrongPassword } from './password.js';

const encoder = new TextEncoder();
export function backupAAD(record) {
  const fields=[record.v,record.chain_id,record.network_id,record.owner,record.role,record.public_key_sha256,record.kdf];
  if(record.v===4){
    if(!/^[a-f0-9]{64}$/.test(record.peer_sha256||''))throw Error('Invalid backup pair fingerprint');
    fields.push(record.peer_sha256);
  }else if(record.v!==2||record.peer_sha256!==undefined)throw Error('Invalid backup pair fingerprint');
  return encoder.encode(JSON.stringify(fields));
}
async function aesKey(password, salt) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 600000, hash: 'SHA-256' }, key,
    { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
export async function sealSeed(seed, password, binding) {
  assertStrongPassword(password, binding.owner);
  const record = { v: 2, ...binding, kdf: 'PBKDF2-SHA256-600000' };
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await aesKey(password, salt);
  record.ct = b64(new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: backupAAD(record) }, key, seed)));
  return { ...record, salt: b64(salt), iv: b64(iv) };
}
export async function openSeed(record, password, binding) {
  if (![2,4].includes(record?.v) || record.kdf !== 'PBKDF2-SHA256-600000' ||
      !['signing', 'recovery'].includes(record.role) || !/^[a-f0-9]{64}$/.test(record.public_key_sha256 || '') ||
      Object.entries(binding).some(([key, value]) => record[key] !== value)) throw new Error('Backup format, network, account, or key role mismatch');
  try {
    const salt = unb64(record.salt), iv = unb64(record.iv), ct = unb64(record.ct);
    if (salt.length !== 16 || iv.length !== 12 || ct.length !== 48) throw new Error('invalid size');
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
