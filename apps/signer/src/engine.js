import * as p from '@dorafactory/pqcauth-core/protocol';
import { b64, unb64 } from '@dorafactory/pqcauth-core/bytes';
import { SIGNER_NETWORK as N, MEMOS } from '@dorafactory/pqcauth-sdk/signer-config';
import { assertPlanState, cancellationTarget, slhEnabled } from '@dorafactory/pqcauth-sdk/signer-chain';
import { intentRequest, buildSignedParts, rotationDoc, registerDoc, txDoc, verifySignerResult } from '@dorafactory/pqcauth-sdk/signer-protocol';
import { unlock, erase, publicAccount, roleAlgorithm, selectedAlgorithm, sameKeys } from './vault.js';
export function requireEnabled(state, ...algorithms) {
  for(const id of algorithms)selectedAlgorithm(id);
  if(!algorithms.includes(2))return;
  if(p.uint64(state.height)===0n || !slhEnabled(state.params))throw Error('SLH-DSA-SHA2-128s is not enabled at this block.');
}
export async function registeredKeys(chain,owner,policy,height,recoveryKey){
  if(policy===null)return null;
  if(!policy?.policy)throw Error('Incomplete PQC account state');
  if(!height)throw Error('Missing snapshot height for registered keys');
  if(!policy.active_signing_key&&p.uint64(policy.policy.pending_effective_height??'0')>p.uint64(height))
    throw Error('Protection is changing. Refresh after activation.');
  const recovery=recoveryKey??await chain.recoveryKeyRecordAtHeight(owner,policy.policy.recovery_key_id,height);
  const signingAlgorithm=p.algorithmInfo(policy.active_signing_key?.algorithm).id;
  const recoveryAlgorithm=p.algorithmInfo(recovery.algorithm).id;
  const recoveryPublicKey=recovery.publicKey;
  const signingPublicKey=policy.active_signing_key?.public_key;
  if(!signingPublicKey||!recoveryPublicKey||signingPublicKey===recoveryPublicKey)throw Error('Registered keys unavailable');
  return {signingPublicKey,recoveryPublicKey,signingAlgorithm,recoveryAlgorithm};
}
export async function readReviewAccount(chain,owner,guard){
  const state=await chain.snapshot(owner);
  await guard();
  const keys=await registeredKeys(chain,owner,state.policy,state.height,state.recoveryKey);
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
    if(keys&&!sameKeys(keys,vault))throw Error('Stored keys do not match the chain');
    const d={v:1,...structuredClone(intent),chainId:N.chainId,networkId:N.networkId,accountNumber:p.accountNumberOf(state.info),sequence:p.uint64(state.info.sequence??'0').toString(),keyId:state.policy?p.uint64(state.policy.active_signing_key.key_id).toString():'1',policyVersion:state.policy?p.uint64(state.policy.policy.policy_version).toString():'0',timeoutHeight:(BigInt(state.height)+120n).toString(),gasLimit:N.maxGas,feeAmount:(BigInt(N.maxGas)*BigInt(N.gasPrice)).toString(),memo:['send','delegate','explorer'].includes(intent.kind)?intent.memo:MEMOS[intent.kind],signingPublicKey:vault.signingPublicKey,recoveryPublicKey:vault.recoveryPublicKey};
    if(intent.kind==='cancelRecovery'){
      Object.assign(d,cancellationTarget(state));
      const lastBlock=BigInt(d.effectiveHeight)-1n;
      if(BigInt(d.timeoutHeight)>lastBlock)d.timeoutHeight=String(lastBlock);
    }
    if(intent.kind==='rotate'){
      if(!keys||!vault.rotation?.verified)throw Error('Verify the replacement signing backup before rotation.');
      // The keeper can reserve IDs even for cancelled recoveries.
      d.newKeyId=p.uint64(state.policy.next_key_id,'next_key_id').toString();
      d.newSigningPublicKey=vault.rotation.publicKey;
    }
    const signingId=roleAlgorithm(vault,'signing'),recoveryId=roleAlgorithm(vault,'recovery');
    const replacementId=intent.kind==='rotate'?selectedAlgorithm(vault.rotation.algorithm):undefined;
    if([signingId,recoveryId,replacementId].includes(2)){
      Object.assign(d,{v:2,signingAlgorithm:signingId,recoveryAlgorithm:recoveryId});
      if(intent.kind==='rotate')d.newSigningAlgorithm=replacementId;
    }
    assertPlanState(d,state);
    progress('Unlocking your PQC key');signing=await open(vault.records.signing,password,intent.owner,'signing');await guard();
    if(b64(signing.publicKey)!==d.signingPublicKey)throw Error('Signing key mismatch');
    const proofs={};
    if(intent.kind==='register'){
      if(!vault.verified.signing||!vault.verified.recovery)throw Error('Save and verify both backups first');
      proofs.signing=b64(p.signProtocol(signingId,signing.secretKey,p.REGISTER_CONTEXT,registerDoc(d,'signing')));
      if(vault.recoveryProof){
        const proof=unb64(vault.recoveryProof);
        if(!p.verifyProtocol(recoveryId,unb64(d.recoveryPublicKey),p.REGISTER_CONTEXT,registerDoc(d,'recovery'),proof))throw Error('Recovery registration proof is invalid');
        proofs.recovery=vault.recoveryProof;
      }else{
        if(vault.records.signing.v===3)throw Error('Verify your recovery backup before registration.');
        recovery=await open(vault.records.recovery,password,intent.owner,'recovery');await guard();
        if(b64(recovery.publicKey)!==d.recoveryPublicKey)throw Error('Recovery key mismatch');
        proofs.recovery=b64(p.signProtocol(recoveryId,recovery.secretKey,p.REGISTER_CONTEXT,registerDoc(d,'recovery')));
        erase(recovery);recovery=null;
      }
    }
    if(intent.kind==='rotate'){
      const replacement=await open(vault.rotation.record,password,intent.owner,'signing');
      try{
        await guard();
        if(b64(replacement.publicKey)!==d.newSigningPublicKey)throw Error('Replacement signing key mismatch');
        proofs.replacement=b64(p.signProtocol(replacementId,replacement.secretKey,p.ROTATE_CONTEXT,rotationDoc(d)));
      }finally{erase(replacement);}
    }
    // Match wire sizes and gas charges without sending usable proofs to REST.
    // Registration reserves both proof slots in unsignedParts by default.
    const placeholder=id=>b64(new Uint8Array(p.algorithmInfo(id).signatureBytes));
    const simulationProofs=d.kind==='register'?{}:{transaction:placeholder(signingId)};
    if(d.kind==='rotate')simulationProofs.replacement=placeholder(replacementId);
    const simulate=async()=>{
      const x=buildSignedParts(d,simulationProofs);
      await guard();
      const result=await chain.query('/cosmos/tx/v1beta1/simulate',{tx_bytes:b64(p.txRaw(x.body,x.auth,new Uint8Array(64)))});await guard();
      const gas=p.uint64(result.gas_info?.gas_used);if(gas<1n||gas>BigInt(N.maxGas))throw Error('Invalid gas estimate');return gas;
    };
    progress('Estimating the network fee');const gas=(await simulate())*14n/10n+30000n;
    if(gas>BigInt(N.maxGas))throw Error('This operation exceeds the signer gas limit. Split large batches into smaller transactions.');
    d.gasLimit=gas.toString();d.feeAmount=(gas*BigInt(N.gasPrice)).toString();
    if(await simulate()>gas)throw Error('Fee estimate changed; prepare again');
    await guard();
    return {plan:d,proofs,signing,account:publicAccount(vault),intent};
  }catch(e){erase(signing);erase(recovery);throw e;}
}
export async function approve(chain,prepared,guard=async()=>{}){
  try{
    const {plan,signing}=prepared, proofs={...prepared.proofs};
    async function checkState(){
      await guard();
      const {state,keys}=await readReviewAccount(chain,plan.owner,guard);
      assertPlanState(plan,state);
      if(keys&&!sameKeys(keys,prepared.account))throw Error('Stored keys do not match the chain');
    }
    await checkState();
    if(plan.kind!=='register')proofs.transaction=b64(p.signProtocol(roleAlgorithm(plan,'signing'),
      signing.secretKey,p.TX_CONTEXT,txDoc(plan,proofs)));
    const x=buildSignedParts(plan,proofs),result={plan,proofs,bodyBytes:b64(x.body),authInfoBytes:b64(x.auth)};
    verifySignerResult(prepared.intent,prepared.account,result);
    // Let queued extension events invalidate a review while synchronous crypto was busy.
    await new Promise(resolve=>setTimeout(resolve,0));
    await checkState();await guard();return result;
  }finally{erase(prepared.signing);}
}
