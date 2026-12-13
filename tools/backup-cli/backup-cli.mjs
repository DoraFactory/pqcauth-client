// Offline escape hatch for signer backups. Never connects to a node.
import { readFile, writeFile, lstat, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { argon2idAsync } from '@noble/hashes/argon2.js';
import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { assertStrongPassword } from '@dorafactory/pqcauth-core/password';
import { algorithmInfo, expandedMLKeyPair, generateKeyPair } from '@dorafactory/pqcauth-core/protocol';
import { openExpandedBackup, isExpandedBackup, acceptsBackup, backupAlgorithm, isPlainBackup, readBackupSeed, sealSeed } from '@dorafactory/pqcauth-core/backup';
import { decodeAddress } from '@dorafactory/pqcauth-sdk';
import { SIGNER_NETWORK } from '@dorafactory/pqcauth-sdk/signer-config';
import { b64, sha256 } from '@dorafactory/pqcauth-core/bytes';

async function withBackupKey(record,password,write){
  const algo=algorithmInfo(backupAlgorithm(record));
  const binding={chain_id:SIGNER_NETWORK.chainId,network_id:SIGNER_NETWORK.networkId,owner:record.owner,role:record.role};
  const expanded=isExpandedBackup(record);
  const seed=expanded?await openExpandedBackup(record,password,binding):await readBackupSeed(record,password,binding);
  let keys;
  try {
    keys=expanded?expandedMLKeyPair(seed):generateKeyPair(algo.id,seed);
    if(await sha256(keys.publicKey)!==record.public_key_sha256)throw Error('Key fingerprint mismatch');
    return await write(algo,seed,keys);
  } finally {seed.fill(0);keys?.secretKey.fill(0);}
}
export async function exportLegacyKey(record,password,destination){
  if(backupAlgorithm(record)!==1)throw Error('For SLH keys, use export-factor to write an encrypted dorad factor file.');
  return withBackupKey(record,password,(_algo,_seed,keys)=>writeFile(destination,keys.secretKey,{mode:0o600,flag:'wx'}));
}
export async function exportFactorKey(record,password,destination,factorPassword){
  if(isExpandedBackup(record))throw Error('This SDK key has no keygen seed. Use the ML-DSA raw key export.');
  if(record.peer_sha256)console.warn('Legacy export-factor drops the paired key fingerprint. '+
    (record.v===4?'Keep the original file and check both public keys separately.':'Use dorad tx pqcauth pqc-key restore to preserve it.'));
  decodeAddress(record.owner);
  assertStrongPassword(factorPassword,record.owner);
  return withBackupKey(record,password,async(algo,seed,keys)=>{
    // Key order matches Go factorIdentity's authenticated JSON serialization.
    const identity={format:'doravota/pqcauth/keygen-material/v1',algorithm:algo.name,owner:record.owner,
      role:record.role,chain_id:record.chain_id,network_id:record.network_id,public_key_base64:b64(keys.publicKey)};
    const aad=new TextEncoder().encode(JSON.stringify(identity));
    const salt=crypto.getRandomValues(new Uint8Array(16)),nonce=crypto.getRandomValues(new Uint8Array(24));
    const pass=new TextEncoder().encode(factorPassword);
    let key;
    try{
      key=await argon2idAsync(pass,salt,{t:1,m:65536,p:4,dkLen:32});
      const encrypted=xchacha20poly1305(key,nonce,aad).encrypt(seed);
      await writeFile(destination,JSON.stringify({identity,salt:b64(salt),nonce:b64(nonce),ciphertext:b64(encrypted)}),{mode:0o600,flag:'wx'});
    }finally{pass.fill(0);key?.fill(0);}
  });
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
    const record=await sealSeed(seed,password,{...binding,algorithm:info.id,public_key_sha256:fingerprint,peer_sha256:null});
    await writeFile(destination,JSON.stringify(record),{mode:0o600,flag:'wx'});
    return b64(pair.publicKey);
  } finally { seed.fill(0);pair?.secretKey.fill(0); }
}
async function checkNewDestination(destination){
  try{await lstat(destination);}
  catch(error){if(error.code==='ENOENT')return;throw error;}
  throw Error('Output already exists. Choose a new file.');
}
async function loadBackup(source) {
  if ((await stat(source)).size > 8192) throw Error('Backup file is too large');
  let record;
  try { record = JSON.parse(await readFile(source,'utf8')); }
  catch { throw Error('Invalid backup file'); }
  const binding = {chain_id:SIGNER_NETWORK.chainId, network_id:SIGNER_NETWORK.networkId};
  if (!acceptsBackup(record,binding)) throw Error('Invalid backup metadata');
  decodeAddress(record.owner);
  return record;
}
export async function exportFactorFromFile(source,destination,prompt){
  const record=await loadBackup(source);
  if(isExpandedBackup(record))throw Error('This SDK key has no keygen seed. Use the ML-DSA raw key export.');
  await checkNewDestination(destination);
  const backupPassword=isPlainBackup(record)?undefined:await prompt('Existing backup password (hidden): ');
  const factorPassword=await prompt('New dorad factor password (hidden): ');
  assertStrongPassword(factorPassword,record.owner);
  if(await prompt('Confirm dorad factor password (hidden): ')!==factorPassword)throw Error('Passwords do not match');
  await exportFactorKey(record,backupPassword,destination,factorPassword);
}
export function hiddenPassword(prompt='Backup password (hidden): ', input=process.stdin, output=process.stdout) {
  if (!input.isTTY) throw new Error('Run in an interactive terminal; passwords are not accepted through arguments or environment variables');
  output.write(prompt);
  const wasRaw = input.isRaw;
  return new Promise((resolve, reject) => {
    const chars = [];
    let escape = '';
    const cancelled = () => finish(new Error('cancelled'));
    const finish = error => {
      input.off('data', onData).off('end', cancelled).off('close', cancelled).off('error', cancelled);
      input.pause();
      try { input.setRawMode(!!wasRaw); output.write('\n'); }
      catch { error = new Error('Unable to restore terminal'); }
      error ? reject(error) : resolve(chars.join(''));
      chars.length = 0;
    };
    const onData = data => {
      for (const char of data) {
        if (char === '\u0003' || char === '\u0004') return cancelled();
        if (char === '\r' || char === '\n') return finish();
        // Keep CSI and SS3 state across chunks, including modified arrow keys.
        if (char === '\x1b') { escape = 'start'; continue; }
        if (escape === 'start') {
          escape = char === '[' || char === 'O' ? 'sequence' : '';
          continue;
        }
        if (escape === 'sequence') {
          if (char >= '@' && char <= '~') escape = '';
          continue;
        }
        if (char === '\u007f' || char === '\b') chars.pop();
        else if (char >= ' ') chars.push(char);
      }
    };
    input.setEncoding('utf8');
    input.setRawMode(true);
    input.on('data', onData).once('end', cancelled).once('close', cancelled).once('error', cancelled);
    input.resume();
  });
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    if(process.argv[2]==='create-signing-backup'){
      const [owner,destination,flag,name]=process.argv.slice(3);
      if(!owner||!destination||!(process.argv.length===5||(process.argv.length===7 && flag==='--algorithm')))
        throw Error('Usage: create-signing-backup OWNER NEW-FILE.json [--algorithm ML-DSA-65|SLH-DSA-SHA2-128s]');
      const algorithm=algorithmInfo(name??'ML-DSA-65');
      decodeAddress(owner);await checkNewDestination(destination);
      const password=await hiddenPassword('New backup password (hidden): ');
      assertStrongPassword(password,owner);
      if(await hiddenPassword('Confirm backup password (hidden): ')!==password)throw Error('Passwords do not match');
      const publicKey=await createReplacementBackup(owner,destination,algorithm.id,password);
      console.error('Replacement signing public key SHA-256: '+await sha256(Buffer.from(publicKey,'base64')));
      console.log(publicKey);
    } else if(process.argv[2]==='export-factor'){
      const [source,destination]=process.argv.slice(3);
      if(!source || !destination || process.argv.length!==5)throw Error('Usage: export-factor BACKUP.json NEW-FACTOR.json');
      await exportFactorFromFile(source,destination,hiddenPassword);
      console.log('Wrote the encrypted dorad factor file.');
    } else {
      const [source, destination] = process.argv.slice(2);
      if (!source || !destination || process.argv.length !== 4) throw new Error('Usage: node backup-cli.mjs backup.json new-output.key');
      const record = await loadBackup(source);
      await checkNewDestination(destination);
      if(backupAlgorithm(record)!==1)throw Error('Use export-factor for this SLH backup.');
      console.log(`Offline export of ${record.role} key. Output is a plaintext binary private key with 0600 permissions, for emergency CLI use only.`);
      console.log(`Account: ${record.owner}\nPublic key fingerprint: ${record.public_key_sha256}`);
      await exportLegacyKey(record, isPlainBackup(record) ? undefined : await hiddenPassword(), destination);
      console.log('Wrote the offline private key to the requested file.');
    }
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
