import { b64, unb64, storageKey } from './bytes.js';

const encoder = new TextEncoder();
const aad = record => encoder.encode(JSON.stringify([record.v, record.chain_id, record.network_id, record.owner,
  record.role, record.public_key_sha256, record.kdf]));
async function aesKey(password, salt) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 600000, hash: 'SHA-256' }, key,
    { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
export async function sealSeed(seed, password, binding) {
  if (password.length < 12) throw new Error('备份密码至少 12 位，请单独保存');
  const record = { v: 2, ...binding, kdf: 'PBKDF2-SHA256-600000' };
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await aesKey(password, salt);
  record.ct = b64(new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad(record) }, key, seed)));
  return { ...record, salt: b64(salt), iv: b64(iv) };
}
export async function openSeed(record, password, binding) {
  if (record?.v !== 2 || record.kdf !== 'PBKDF2-SHA256-600000' ||
      !['signing', 'recovery'].includes(record.role) || !/^[a-f0-9]{64}$/.test(record.public_key_sha256 || '') ||
      Object.entries(binding).some(([key, value]) => record[key] !== value)) throw new Error('备份格式、网络、账户或密钥角色不匹配');
  try {
    const salt = unb64(record.salt), iv = unb64(record.iv), ct = unb64(record.ct);
    if (salt.length !== 16 || iv.length !== 12 || ct.length !== 48) throw new Error('invalid size');
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: aad(record) },
      await aesKey(password, salt), ct));
  } catch { throw new Error('备份密码错误或文件已损坏'); }
}

// Capture the destination before encryption, then guard immediately before writing.
export async function saveNewSeed({ session, storage, chain, seed, password, binding }) {
  const token = session.capture(), destination = storageKey(chain, token.owner);
  if (binding.owner !== token.owner || binding.chain_id !== chain) throw new Error('账户绑定不一致');
  if (storage.getItem(destination)) throw new Error('该账户已有密钥，禁止覆盖；请解锁或导入备份');
  const record = await sealSeed(seed, password, binding);
  token.assert();
  if (storage.getItem(destination)) throw new Error('其他页面已保存密钥，禁止覆盖');
  storage.setItem(destination, JSON.stringify(record));
  return record;
}
