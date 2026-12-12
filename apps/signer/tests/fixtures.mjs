import {secp256k1} from '@noble/curves/secp256k1.js';
import {sha256} from '@noble/hashes/sha2.js';import {ripemd160} from '@noble/hashes/legacy.js';
import {b64} from '@dorafactory/pqcauth-core/bytes';
import {SignerChain,slhEnabled} from '@dorafactory/pqcauth-sdk/signer-chain';
import {roleAlgorithm} from '../src/vault.js';
export const classicSeed=new Uint8Array(32).fill(7),pub=secp256k1.getPublicKey(classicSeed);
export function address(bytes){
  const alphabet='qpzry9x8gf2tvdw0s3jn54khce6mua7l',data=[];let acc=0,bits=0;
  for(const b of bytes){acc=(acc<<8)|b;bits+=8;while(bits>=5){bits-=5;data.push((acc>>bits)&31);}}if(bits)data.push((acc<<(5-bits))&31);
  const hrp=[...'dora'].map(c=>c.charCodeAt(0));let chk=1;
  for(const v of [...hrp.map(x=>x>>5),0,...hrp.map(x=>x&31),...data,0,0,0,0,0,0]){const top=chk>>>25;chk=((chk&0x1ffffff)<<5)^v;for(let i=0;i<5;i++)if((top>>>i)&1)chk^=[0x3b6a57b2,0x26508e6d,0x1ea119fa,0x3d4233dd,0x2a1462b3][i];}chk^=1;
  return 'dora1'+[...data,...Array.from({length:6},(_,i)=>(chk>>>(5*(5-i)))&31)].map(v=>alphabet[v]).join('');
}
export const owner=address(ripemd160(sha256(pub))),wallet={owner,walletPublicKey:b64(pub)};
export function fakeChain(vault,registered=false){
  const state={height:'100',info:{account_number:'12',sequence:'0',pub_key:{'@type':'/cosmos.crypto.secp256k1.PubKey',key:wallet.walletPublicKey}},
    params:{effective_emergency_mode:'EMERGENCY_MODE_NORMAL',effective_enforcement_mode:'ENFORCEMENT_MODE_OPTIONAL'},policy:null};
  let recovery;
  function setRegistered(account){
    const record=(role,key_id)=>({
      owner:account.owner,key_id,role:role==='signing'?'KEY_ROLE_SIGNING':'KEY_ROLE_RECOVERY',
      status:'KEY_STATUS_LIVE',algorithm:roleAlgorithm(account,role)===1?'ALGORITHM_ML_DSA_65':'ALGORITHM_SLH_DSA_SHA2_128S',
      public_key:account[role+'PublicKey']
    });
    const signing=record('signing','1');
    recovery=record('recovery','2');
    state.policy={next_key_id:'3',active_signing_key:signing,policy:{owner:signing.owner,current_signing_key_id:signing.key_id,
      policy_version:'1',recovery_key_id:recovery.key_id,self_enforced:true,pending_effective_height:'0'}};
  }
  if(registered)setRegistered(vault);
  const chain={
    state,setRegistered,
    snapshot:async()=>{
      const snap=structuredClone(state);
      if(snap.policy&&slhEnabled(snap.params)){
        const {owner,recovery_key_id}=snap.policy.policy;
        snap.recoveryKey=await chain.recoveryKeyRecordAtHeight(owner,recovery_key_id,snap.height);
      }
      return snap;
    },
    recoveryKeyRecordAtHeight:SignerChain.prototype.recoveryKeyRecordAtHeight,
    recoveryKeyAtHeight:SignerChain.prototype.recoveryKeyAtHeight,
    query:async(path,_body,_optional,height)=>{
      if(path.endsWith('/keys?pagination.reverse=true&pagination.limit=1'))return {keys:recovery?[structuredClone(recovery)]:[]};
      if(path.includes('/keys/')){
        if(height!==state.height)throw Error('Fixture has no records at the requested height');
        const key=[state.policy?.active_signing_key,recovery].find(k=>k&&path===`/doravota/pqcauth/v1/accounts/${k.owner}/keys/${k.key_id}`);
        return {key:structuredClone(key)};
      }
      return {gas_info:{gas_used:'300000'}};
    }
  };
  return chain;
}

// Historical-format synthetic fixture. New production encryption must retain its strong-password policy.
export async function oldPasswordVault(password='old-password'){
  const {ml_dsa65}=await import('@noble/post-quantum/ml-dsa.js');
  const {binding,erase}=await import('../src/vault.js');
  const enc=new TextEncoder(),v={v:2,owner,records:{},verified:{signing:true,recovery:true}};
  for(const [i,role] of ['signing','recovery'].entries()){
    const seed=new Uint8Array(32).fill(40+i),pair=ml_dsa65.keygen(seed);
    try{
      const record={v:2,...binding(owner,role),public_key_sha256:Buffer.from(sha256(pair.publicKey)).toString('hex'),kdf:'PBKDF2-SHA256-600000'};
      const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12));
      const material=await crypto.subtle.importKey('raw',enc.encode(password),'PBKDF2',false,['deriveKey']);
      const key=await crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:600000,hash:'SHA-256'},material,{name:'AES-GCM',length:256},false,['encrypt']);
      const aad=enc.encode(JSON.stringify([record.v,record.chain_id,record.network_id,record.owner,record.role,record.public_key_sha256,record.kdf]));
      v.records[role]={...record,salt:b64(salt),iv:b64(iv),ct:b64(new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad},key,seed)))};
      v[role+'PublicKey']=b64(pair.publicKey);
    }finally{seed.fill(0);erase(pair);}
  }
  return v;
}
