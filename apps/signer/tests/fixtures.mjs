import {secp256k1} from '@noble/curves/secp256k1.js';
import {sha256} from '@noble/hashes/sha2.js';import {ripemd160} from '@noble/hashes/legacy.js';
import {b64} from '@dorafactory/pqcauth-core/bytes';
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
  let state={height:'100',info:{account_number:'12',sequence:'0',pub_key:{'@type':'/cosmos.crypto.secp256k1.PubKey',key:wallet.walletPublicKey}},params:{effective_enforcement_mode:'ENFORCEMENT_MODE_OPTIONAL'},policy:registered?{active_signing_key:{key_id:'1',public_key:vault.signingPublicKey},policy:{policy_version:'1',recovery_key_id:'2',self_enforced:true,pending_effective_height:'0'}}:null};
  return {get state(){return state;},set state(s){state=s;},snapshot:async()=>structuredClone(state),query:async path=>path.includes('/keys/')?{key:{public_key:vault.recoveryPublicKey}}:{gas_info:{gas_used:'300000'}}};
}
