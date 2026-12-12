import { generateKeyPair, algorithmInfo } from '@dorafactory/pqcauth-core/protocol';
import { assertStrongPassword } from '@dorafactory/pqcauth-core/password';
import { sealSeed, openSeed, backupAlgorithm } from '@dorafactory/pqcauth-core/backup';
import { b64, sha256 } from '@dorafactory/pqcauth-core/bytes';
import { SIGNER_NETWORK as N } from '@dorafactory/pqcauth-sdk/signer-config';
export const vaultKey=owner=>'vault:'+N.chainId+':'+owner;
export const binding=(owner,role)=>({chain_id:N.chainId,network_id:N.networkId,owner,role});
export function selectedAlgorithm(id=1) {
  if(id!==1 && id!==2)throw Error('Unsupported key algorithm');
  return id;
}
export function roleAlgorithm(v,role) {
  return selectedAlgorithm(v[role+'Algorithm']);
}
export function sameRole(a,b,role) {
  return !!a?.[role+'PublicKey'] && !!b && a[role+'PublicKey']===b[role+'PublicKey'] && roleAlgorithm(a,role)===roleAlgorithm(b,role);
}
export const sameKeys=(a,b)=>sameRole(a,b,'signing')&&sameRole(a,b,'recovery');
export const publicAccount=v=>({owner:v.owner,signingAlgorithm:roleAlgorithm(v,"signing"),recoveryAlgorithm:roleAlgorithm(v,"recovery"),signingPublicKey:v.signingPublicKey,recoveryPublicKey:v.recoveryPublicKey,backupReady:v.verified.signing&&v.verified.recovery});
export function erase(keys){keys?.secretKey?.fill(0);}
export async function unlock(record,password,owner,role){
  const seed=await openSeed(record,password,binding(owner,role));
  let keys;
  try{keys=generateKeyPair(backupAlgorithm(record),seed);if(await sha256(keys.publicKey)!==record.public_key_sha256)throw Error('Backup public key mismatch');return keys;}
  catch(e){erase(keys);throw e;} finally{seed.fill(0);}
}
export async function generateVault(owner,password,algorithms={}){
  assertStrongPassword(password,owner);
  const records={},pubs={};
  for(const role of ['signing','recovery']){
    const id=roleAlgorithm(algorithms,role);
    pubs[role+"Algorithm"]=id;
    const seed=crypto.getRandomValues(new Uint8Array(algorithmInfo(id).seedBytes)),keys=generateKeyPair(id,seed);
    try{records[role]=await sealSeed(seed,password,{...binding(owner,role),...(id===2?{algorithm:id}:{}),public_key_sha256:await sha256(keys.publicKey)});pubs[role+'PublicKey']=b64(keys.publicKey);}
    finally{seed.fill(0);erase(keys);}
  }
  return {v:1,owner,...pubs,records,verified:{signing:false,recovery:false}};
}
export async function verifyBackup(v,record,password,role){
  const keys=await unlock(record,password,v.owner,role);
  try{if(backupAlgorithm(record)!==roleAlgorithm(v,role)||b64(keys.publicKey)!==v[role+'PublicKey'])throw Error('Select the backup for this key');return {...v,verified:{...v.verified,[role]:true}};}
  finally{erase(keys);}
}
export async function importBackup(v,record,password,owner,role,onChain){
  if(role==='recovery'&&onChain)throw Error('Keep your recovery backup offline.');
  const keys=await unlock(record,password,owner,role);
  try{
    const pub=b64(keys.publicKey);
    if(v?.[role+'PublicKey']&&(v[role+'PublicKey']!==pub||roleAlgorithm(v,role)!==backupAlgorithm(record)))throw Error('A different key is already saved; overwrite refused');
    if(onChain?.[role+'PublicKey']&&(onChain[role+'PublicKey']!==pub||roleAlgorithm(onChain,role)!==backupAlgorithm(record)))throw Error('This backup does not match the registered key');
    const result=v||{v:1,owner,records:{},verified:{signing:false,recovery:false},...onChain};
    if(result.owner!==owner)throw Error('Account mismatch');
    return {...result,[role+'PublicKey']:pub,[role+'Algorithm']:backupAlgorithm(record),records:{...result.records,[role]:record},verified:{...result.verified,[role]:true}};
  }finally{erase(keys);}
}
// Call only with freshly queried policy and both on-chain public keys.
export function pruneRecoveryDraft(v,keys,policy){
  if(!v?.records.recovery||!keys||!policy?.self_enforced||String(policy.pending_effective_height??'0')!=='0'||!v.verified.signing||!v.verified.recovery||!sameKeys(keys,v))return v;
  return {...v,records:{signing:v.records.signing}};
}
