// Only encrypted backup envelopes, public verification receipts and UI progress may persist.
import { b64, unb64, sha256 } from './client-core.js';
const fields = ['v', 'chain_id', 'network_id', 'owner', 'role', 'public_key_sha256', 'kdf', 'salt', 'iv', 'ct'];
function envelope(record, binding, role) {
  if (![2,4].includes(record?.v) || record.role !== role || record.kdf !== 'PBKDF2-SHA256-600000' ||
      Object.entries(binding).some(([name, value]) => record[name] !== value) ||
      !/^[a-f0-9]{64}$/.test(record.public_key_sha256 || '') ||
      unb64(record.salt).length !== 16 || unb64(record.iv).length !== 12 || unb64(record.ct).length !== 48) {
    throw new Error('Saved setup does not match this account or network. Keep your files and check the account.');
  }
  return Object.fromEntries((record.v === 4 ? [...fields, 'peer_sha256'] : fields).map(name => [name, record[name]]));
}
export function setupDraft(signing, recovery, binding, previous) {
  if ((signing?.v === 4 && signing.peer_sha256 !== recovery?.public_key_sha256) ||
      (recovery?.v === 4 && recovery.peer_sha256 !== signing?.public_key_sha256)) {
    throw new Error('These backups belong to different key pairs.');
  }
  const draft = { v: 1, ...binding, signing: envelope(signing, binding, 'signing'), recovery: envelope(recovery, binding, 'recovery'),
    downloaded: {}, receipts: {} };
  for (const role of ['signing', 'recovery']) {
    const unchanged = previous && JSON.stringify(previous[role]) === JSON.stringify(draft[role]);
    draft.downloaded[role] = !!(unchanged && previous.downloaded?.[role]);
    if (unchanged && previous.receipts?.[role]) draft.receipts[role] = previous.receipts[role];
  }
  return draft;
}
export function readSetupDraft(raw, binding) {
  if (!raw) return null;
  if (raw.length > 40000) throw new Error('Saved setup is invalid. Keep your files and retry.');
  const parsed = JSON.parse(raw);
  if (parsed.v !== 1 || Object.entries(binding).some(([name, value]) => parsed[name] !== value)) {
    throw new Error('Saved setup does not match this account or network. Keep your files and check the account.');
  }
  const draft = setupDraft(parsed.signing, parsed.recovery, binding);
  for (const role of ['signing', 'recovery']) {
    draft.downloaded[role] = parsed.downloaded?.[role] === true;
    const receipt = parsed.receipts?.[role];
    if (receipt && typeof receipt.publicKey === 'string' && typeof receipt.signature === 'string' &&
        receipt.publicKey.length < 3000 && receipt.signature.length < 5000) {
      draft.receipts[role] = { publicKey: receipt.publicKey, signature: receipt.signature };
    }
  }
  return draft;
}
const receiptBytes = (draft, role) => new TextEncoder().encode('DoraFactory/PQCAuth/LocalBackupChecked/v1\0' + JSON.stringify(draft[role]));
export function recordSetupCheck(draft, role, keys, algorithm) {
  // A local-only domain: these receipts are never broadcast or accepted as transaction signatures.
  draft.receipts[role] = { publicKey: b64(keys.publicKey), signature: b64(algorithm.sign(receiptBytes(draft, role), keys.secretKey, { extraEntropy: false })) };
}
export async function hasSetupCheck(draft, role, algorithm) {
  try {
    const receipt = draft.receipts[role];
    if (!receipt) return false;
    const publicKey = unb64(receipt.publicKey);
    return await sha256(publicKey) === draft[role].public_key_sha256 &&
      algorithm.verify(unb64(receipt.signature), receiptBytes(draft, role), publicKey);
  } catch { return false; }
}
