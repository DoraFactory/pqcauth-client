// Offline escape hatch for signer backups. Never connects to a node.
import { readFile, writeFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import { isPlainBackup, readBackupSeed } from '@dorafactory/pqcauth-core/backup';
import { sha256 } from '@dorafactory/pqcauth-core/bytes';

export async function exportLegacyKey(record, password, destination) {
  const seed = await readBackupSeed(record, password, { chain_id: 'vota-testnet',
    network_id: '0XSwgkx4YtjVQ27PGAvvRNVehBUCpPYruAazPamiX0M=', owner: record.owner, role: record.role });
  let keys;
  try {
    keys = ml_dsa65.keygen(seed);
    if (await sha256(keys.publicKey) !== record.public_key_sha256 || keys.secretKey.length !== 4032) throw new Error('Key fingerprint or length mismatch');
    await writeFile(destination, keys.secretKey, { mode: 0o600, flag: 'wx' });
  } finally { seed.fill(0); keys?.secretKey.fill(0); }
}
function hiddenPassword() {
  if (!process.stdin.isTTY) throw new Error('Run in an interactive terminal; passwords are not accepted through arguments or environment variables');
  process.stdout.write('Backup password (hidden): ');
  process.stdin.setRawMode(true); process.stdin.resume(); process.stdin.setEncoding('utf8');
  return new Promise((resolve, reject) => {
    let value = '';
    const finish = (error) => {
      process.stdin.removeListener('data', onData); process.stdin.setRawMode(false); process.stdin.pause();
      process.stdout.write('\n'); error ? reject(error) : resolve(value);
    };
    const onData = data => {
      for (const char of data) {
        if (char === '\u0003') return finish(new Error('cancelled'));
        if (char === '\r' || char === '\n') return finish();
        if (char === '\u007f' || char === '\b') value = value.slice(0, -1);
        else if (char >= ' ') value += char;
      }
    };
    process.stdin.on('data', onData);
  });
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const [source, destination] = process.argv.slice(2);
    if (!source || !destination || process.argv.length !== 4) throw new Error('Usage: node backup-cli.mjs backup.json new-output.key');
    if ((await stat(source)).size > 8192) throw new Error('Backup file is too large');
    const record = JSON.parse(await readFile(source, 'utf8'));
    console.log(`Offline export of ${record.role} key. Output is a plaintext binary private key with 0600 permissions, for emergency CLI use only.`);
    console.log(`Account: ${record.owner}\nPublic key fingerprint: ${record.public_key_sha256}`);
    await exportLegacyKey(record, isPlainBackup(record) ? undefined : await hiddenPassword(), destination);
    console.log('Wrote a new 4032-byte private key file without network access or overwriting existing files. Handle the plaintext file securely after use.');
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
