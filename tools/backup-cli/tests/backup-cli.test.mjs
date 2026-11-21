import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, stat, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import { sealSeed } from '@dorafactory/pqcauth-core/backup';
import { sha256 } from '@dorafactory/pqcauth-core/bytes';
import { exportLegacyKey } from '../backup-cli.mjs';

test('offline encrypted backup exports exact expanded key with 0600 permissions and refuses overwrite', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'pqc-synthetic-backup-'));
  try {
    const seed = new Uint8Array(32).fill(17), keys = ml_dsa65.keygen(seed);
    const record = await sealSeed(seed, 'synthetic-password-R8mQ2vK9xT4pN7zF6bW3jH5c', { chain_id: 'vota-testnet',
      network_id: '0XSwgkx4YtjVQ27PGAvvRNVehBUCpPYruAazPamiX0M=', owner: 'synthetic-owner', role: 'recovery', public_key_sha256: await sha256(keys.publicKey) });
    const destination = join(dir, 'recovery.key');
    await exportLegacyKey(record, 'synthetic-password-R8mQ2vK9xT4pN7zF6bW3jH5c', destination);
    assert.deepEqual(new Uint8Array(await readFile(destination)), keys.secretKey);
    assert.equal((await stat(destination)).mode & 0o777, 0o600);
    await assert.rejects(exportLegacyKey(record, 'synthetic-password-R8mQ2vK9xT4pN7zF6bW3jH5c', destination), { code: 'EEXIST' });
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('offline export reads a v5 recovery file without a password', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'pqc-synthetic-backup-'));
  try {
    const seed = new Uint8Array(32).fill(21), keys = ml_dsa65.keygen(seed);
    const record = { v: 5, format: 'ML-DSA-65-plaintext-seed', seed: Buffer.from(seed).toString('base64'),
      chain_id: 'vota-testnet', network_id: '0XSwgkx4YtjVQ27PGAvvRNVehBUCpPYruAazPamiX0M=',
      owner: 'synthetic-owner', role: 'recovery', public_key_sha256: await sha256(keys.publicKey), peer_sha256: 'a'.repeat(64) };
    const destination = join(dir, 'recovery.key');
    await exportLegacyKey(record, undefined, destination);
    assert.deepEqual(new Uint8Array(await readFile(destination)), keys.secretKey);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
