// Offline escape hatch for signer backups. Never connects to a node.
import { readFile, writeFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { algorithmInfo, generateKeyPair } from '@dorafactory/pqcauth-core/protocol';
import { backupAlgorithm, makePlainBackup, isPlainBackup, readBackupSeed, sealSeed } from '@dorafactory/pqcauth-core/backup';
import { decodeAddress } from '@dorafactory/pqcauth-sdk';
import { SIGNER_NETWORK } from '@dorafactory/pqcauth-sdk/signer-config';
import { b64, sha256 } from '@dorafactory/pqcauth-core/bytes';

export async function exportLegacyKey(record, password, destination) {
  const seed = await readBackupSeed(record, password, { chain_id: SIGNER_NETWORK.chainId,
    network_id: SIGNER_NETWORK.networkId, owner: record.owner, role: record.role });
  let keys;
  try {
    const algorithm = algorithmInfo(backupAlgorithm(record));
    keys = generateKeyPair(algorithm.id, seed);
    if (await sha256(keys.publicKey) !== record.public_key_sha256 || keys.secretKey.length !== algorithm.secretKeyBytes) throw new Error('Key fingerprint or length mismatch');
    await writeFile(destination, keys.secretKey, { mode: 0o600, flag: 'wx' });
  } finally { seed.fill(0); keys?.secretKey.fill(0); }
}
// Produce a portable seed first. The existing export command derives the CLI key from it.
export async function createReplacementBackup(owner,destination,algorithm=1,password) {
  decodeAddress(owner);
  const info=algorithmInfo(algorithm);
  const seed=crypto.getRandomValues(new Uint8Array(info.seedBytes));
  let pair;
  try {
    pair=generateKeyPair(info.id,seed);
    const binding={owner,chain_id:SIGNER_NETWORK.chainId,network_id:SIGNER_NETWORK.networkId,role:'signing'};
    const fingerprint=await sha256(pair.publicKey);
    const record=info.id===1
      ? makePlainBackup(seed,binding,fingerprint,null)
      : await sealSeed(seed,password,{...binding,algorithm:info.id,public_key_sha256:fingerprint,peer_sha256:null});
    await writeFile(destination,JSON.stringify(record),{mode:0o600,flag:'wx'});
    return b64(pair.publicKey);
  } finally { seed.fill(0);pair?.secretKey.fill(0); }
}
function hiddenPassword(prompt='Backup password (hidden): ') {
  if (!process.stdin.isTTY) throw new Error('Run in an interactive terminal; passwords are not accepted through arguments or environment variables');
  process.stdout.write(prompt);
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
    if(process.argv[2]==='create-signing-backup'){
      const [owner,destination,flag,name]=process.argv.slice(3);
      if(!owner||!destination||!(process.argv.length===5||(process.argv.length===7 && flag==='--algorithm')))
        throw Error('Usage: create-signing-backup OWNER NEW-FILE.json [--algorithm ML-DSA-65|SLH-DSA-SHA2-128s]');
      const algorithm=algorithmInfo(name??'ML-DSA-65');
      let password;
      if(algorithm.id===2){
        password=await hiddenPassword('New backup password (hidden): ');
        if(await hiddenPassword('Confirm backup password (hidden): ')!==password)throw Error('Passwords do not match');
      }
      const publicKey=await createReplacementBackup(owner,destination,algorithm.id,password);
      console.error('Replacement signing public key SHA-256: '+await sha256(Buffer.from(publicKey,'base64')));
      console.log(publicKey);
    } else {
      const [source, destination] = process.argv.slice(2);
      if (!source || !destination || process.argv.length !== 4) throw new Error('Usage: node backup-cli.mjs backup.json new-output.key');
      if ((await stat(source)).size > 8192) throw new Error('Backup file is too large');
      const record = JSON.parse(await readFile(source, 'utf8'));
      console.log(`Offline export of ${record.role} key. Output is a plaintext binary private key with 0600 permissions, for emergency CLI use only.`);
      console.log(`Account: ${record.owner}\nPublic key fingerprint: ${record.public_key_sha256}`);
      await exportLegacyKey(record, isPlainBackup(record) ? undefined : await hiddenPassword(), destination);
      console.log('Wrote the offline private key to the requested file.');
    }
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
