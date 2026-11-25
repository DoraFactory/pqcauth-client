import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import * as p from '@dorafactory/pqcauth-core/protocol';
import { b64, unb64 } from '@dorafactory/pqcauth-core/bytes';
import { SIGNER_NETWORK as N, MEMOS } from '@dorafactory/pqcauth-sdk/signer-config';
import { assertPlanState } from '@dorafactory/pqcauth-sdk/signer-chain';
import { intentRequest, unsignedParts, buildSignedParts, rotationProofDocument, proofDocument, transactionDocument, verifySignerResult } from '@dorafactory/pqcauth-sdk/signer-protocol';
import { unlock, erase, publicAccount } from './vault.js';
export async function registeredKeys(chain,owner,policy,height){
  if(!policy)return null;
  if(!height)throw Error('Missing snapshot height for registered keys');
  const r=await chain.query(`/doravota/pqcauth/v1/accounts/${owner}/keys/${p.uint64(policy.policy.recovery_key_id)}`,undefined,false,height);
  if(!r.key?.public_key||!policy.active_signing_key?.public_key)throw Error('Registered keys unavailable');
  return {signingPublicKey:policy.active_signing_key.public_key,recoveryPublicKey:r.key.public_key};
}
export async function readReviewAccount(chain,owner,guard){
  const state=await chain.snapshot(owner);
  await guard();
  const keys=await registeredKeys(chain,owner,state.policy,state.height);
  await guard();
  return {state,keys};
}
export async function prepare(chain,intent,vault,password,progress=()=>{},guard=async()=>{},open=unlock,preview){
  intentRequest(intent);intent=structuredClone(intent);if(vault?.owner!==intent.owner)throw Error('Missing account key');
  let signing,recovery;
  try{
    progress('Checking the network and account');
    const {state,keys}=preview??await readReviewAccount(chain,intent.owner,guard);
    await guard();
    if(keys&&(keys.signingPublicKey!==vault.signingPublicKey||keys.recoveryPublicKey!==vault.recoveryPublicKey))throw Error('Stored keys do not match the chain');
    const d={v:1,...structuredClone(intent),chainId:N.chainId,networkId:N.networkId,accountNumber:p.uint64(state.info.account_number).toString(),sequence:p.uint64(state.info.sequence??'0').toString(),keyId:state.policy?p.uint64(state.policy.active_signing_key.key_id).toString():'1',policyVersion:state.policy?p.uint64(state.policy.policy.policy_version).toString():'0',timeoutHeight:(BigInt(state.height)+120n).toString(),gasLimit:'2000000',feeAmount:(2000000n*BigInt(N.gasPrice)).toString(),memo:['send','delegate','explorer'].includes(intent.kind)?intent.memo:MEMOS[intent.kind],signingPublicKey:vault.signingPublicKey,recoveryPublicKey:vault.recoveryPublicKey};
    if(intent.kind==='rotate'){
      if(!keys||!vault.rotation?.verified)throw Error('Verify the replacement signing backup before rotation.');
      const latest=await chain.query(`/doravota/pqcauth/v1/accounts/${intent.owner}/keys?pagination.reverse=true&pagination.limit=1`,undefined,false,state.height);
      await guard();
      if(latest.keys?.length!==1||latest.keys[0].owner!==intent.owner)throw Error('Unable to determine the next key ID.');
      const ids=[latest.keys[0].key_id,state.policy.policy.recovery_key_id,d.keyId,
        ...(state.policy.key_histories??[]).map(h=>h.last_compacted_key_id??'0')];
      const highest=ids.map(id=>p.uint64(id)).reduce((a,b)=>a>b?a:b);
      d.newKeyId=p.uint64(highest+1n).toString();
      d.newSigningPublicKey=vault.rotation.publicKey;
    }
    assertPlanState(d,state);
    progress('Unlocking your PQC key');signing=await open(vault.records.signing,password,intent.owner,'signing');await guard();
    if(b64(signing.publicKey)!==d.signingPublicKey)throw Error('Signing key mismatch');
    const proofs={};
    if(intent.kind==='register'){
      if(!vault.verified.signing||!vault.verified.recovery)throw Error('Save and verify both backups first');
      proofs.signing=b64(ml_dsa65.sign(proofDocument(d,'signing'),signing.secretKey,{extraEntropy:false}));
      if(vault.recoveryProof){
        const proof=unb64(vault.recoveryProof);
        if(!ml_dsa65.verify(proof,proofDocument(d,'recovery'),unb64(d.recoveryPublicKey)))throw Error('Recovery registration proof is invalid');
        proofs.recovery=vault.recoveryProof;
      }else{
        if(vault.records.signing.v===3)throw Error('Verify your recovery backup before registration.');
        recovery=await open(vault.records.recovery,password,intent.owner,'recovery');await guard();
        if(b64(recovery.publicKey)!==d.recoveryPublicKey)throw Error('Recovery key mismatch');
        proofs.recovery=b64(ml_dsa65.sign(proofDocument(d,'recovery'),recovery.secretKey,{extraEntropy:false}));
        erase(recovery);recovery=null;
      }
    }
    if(intent.kind==='rotate'){
      const replacement=await open(vault.rotation.record,password,intent.owner,'signing');
      try{
        await guard();
        if(b64(replacement.publicKey)!==d.newSigningPublicKey)throw Error('Replacement signing key mismatch');
        proofs.replacement=b64(ml_dsa65.sign(rotationProofDocument(d),replacement.secretKey,{extraEntropy:false}));
      }finally{erase(replacement);}
    }
    const simulate=async()=>{
      const x=buildSignedParts(d,d.kind==='register'?proofs:{...proofs,transaction:b64(new Uint8Array(3309))});
      await guard();
      const result=await chain.query('/cosmos/tx/v1beta1/simulate',{tx_bytes:b64(p.txRaw(x.body,x.auth,new Uint8Array(64)))});await guard();
      const gas=p.uint64(result.gas_info?.gas_used);if(gas<1n||gas>2000000n)throw Error('Invalid gas estimate');return gas;
    };
    progress('Estimating the network fee');const gas=(await simulate())*14n/10n+30000n;
    if(gas>2000000n)throw Error('Fee exceeds the test limit');
    d.gasLimit=gas.toString();d.feeAmount=(gas*BigInt(N.gasPrice)).toString();
    if(await simulate()>gas)throw Error('Fee estimate changed; prepare again');
    await guard();
    return {plan:d,proofs,signing,account:publicAccount(vault),intent};
  }catch(e){erase(signing);erase(recovery);throw e;}
}
export async function approve(chain,prepared,guard=async()=>{}){
  try{
    await guard();assertPlanState(prepared.plan,await chain.snapshot(prepared.plan.owner));await guard();
    const {plan,proofs,signing}=prepared;
    if(plan.kind!=='register')proofs.transaction=b64(ml_dsa65.sign(transactionDocument(plan,proofs),signing.secretKey,{extraEntropy:false}));
    const x=buildSignedParts(plan,proofs),result={plan,proofs,bodyBytes:b64(x.body),authInfoBytes:b64(x.auth)};
    verifySignerResult(prepared.intent,prepared.account,result,ml_dsa65);await guard();return result;
  }finally{erase(prepared.signing);}
}
