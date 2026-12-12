import {readFileSync} from 'node:fs';
import {normalizeMessages} from '@dorafactory/pqcauth-sdk/explorer-messages';
import test from 'node:test';import assert from 'node:assert/strict';
import {ml_dsa65} from '@noble/post-quantum/ml-dsa.js';
import {generateVault,verifyBackup,importBackup,unlock,erase,publicAccount} from '../src/vault.js';
import {prepare,approve,registeredKeys} from '../src/engine.js';
import {verifySignerResult} from '@dorafactory/pqcauth-sdk/signer-protocol';
import {assertPlanState} from '@dorafactory/pqcauth-sdk/signer-chain';
import {wallet,owner,fakeChain} from './fixtures.mjs';
const password='synthetic-test-password-R8mQ2vK9xT4pN7zF6bW3jH5c';let v=await generateVault(owner,password);
test('vault has only ciphertext; wrong password, owner and role fail closed',async()=>{
  assert.equal(v.records.signing.v,2);assert.equal(JSON.stringify(v).includes('secretKey'),false);assert.equal(JSON.stringify(v).includes(password),false);
  for(const [pw,who,role] of [['wrong',owner,'signing'],[password,'another-owner','signing'],[password,owner,'recovery']])await assert.rejects(unlock(v.records.signing,pw,who,role));
  const key=await unlock(v.records.signing,password,owner,'signing');erase(key);assert.ok(key.secretKey.every(x=>x===0));
});
test('registration refuses unchecked backups and erases secret on cancellation',async()=>{
  await assert.rejects(prepare(fakeChain(v),{...wallet,kind:'register'},v,password),/both backups/);
  await assert.rejects(prepare(fakeChain(v),{...wallet,kind:'transfer'},v,password,()=>{},async()=>{throw Error('Cancelled');}),/Cancelled/);
});
test('save and reimport both backups then register; verify real ML-DSA proofs',async()=>{
  v=await verifyBackup(v,v.records.signing,password,'signing');v=await verifyBackup(v,v.records.recovery,password,'recovery');
  const chain=fakeChain(v),intent={...wallet,kind:'register'},prepared=await prepare(chain,intent,v,password);
  const result=await approve(chain,prepared);assert.ok(prepared.signing.secretKey.every(x=>x===0));
  assert.ok(verifySignerResult(intent,v,result,ml_dsa65).body.length>10000);
  for(const field of ['memo','owner','feeAmount','sequence','timeoutHeight','signingPublicKey']){
    const bad=structuredClone(result);bad.plan[field]=field==='sequence'?'1':field==='timeoutHeight'?'221':'tampered';assert.throws(()=>verifySignerResult(intent,v,bad,ml_dsa65));
  }
  const bad=structuredClone(result);bad.bodyBytes=btoa('modified');assert.throws(()=>verifySignerResult(intent,v,bad,ml_dsa65),/modified/);
});
test('registered import requires matching public key and does not require recovery secret',async()=>{
  const imported=await importBackup(null,v.records.signing,password,owner,'signing',{signingPublicKey:v.signingPublicKey,recoveryPublicKey:v.recoveryPublicKey});
  assert.equal(imported.records.recovery,undefined);
  await assert.rejects(importBackup(null,v.records.signing,password,owner,'signing',{signingPublicKey:'different'}),/registered key/);
});
test('registered keys use the recovery record from the reviewed policy height',async()=>{
  const legacy={owner,signingPublicKey:v.signingPublicKey,recoveryPublicKey:v.recoveryPublicKey};
  const chain=fakeChain(legacy,true),before=chain.state.policy,after=structuredClone(before);
  after.next_key_id='4';
  Object.assign(after.policy,{policy_version:'2',recovery_key_id:'3'});
  const rotation=JSON.parse(readFileSync(new URL('../../../packages/core/tests/rotate-recovery-transaction.json',import.meta.url)));
  const [message]=rotation.tx.body.messages;
  const replacement={owner,key_id:'3',role:'KEY_ROLE_RECOVERY',status:'KEY_STATUS_LIVE',
    algorithm:message.new_algorithm,public_key:message.new_public_key};
  const oldQuery=chain.query;
  chain.query=async(path,body,optional,height)=>{
    if(height==='101' && path===`/doravota/pqcauth/v1/accounts/${owner}/keys/3`)return {key:replacement};
    return oldQuery(path,body,optional,height);
  };
  assert.deepEqual(await registeredKeys(chain,owner,after,'101'),{
    signingPublicKey:legacy.signingPublicKey,signingAlgorithm:1,recoveryPublicKey:replacement.public_key,recoveryAlgorithm:2});
  assert.deepEqual(await registeredKeys(chain,owner,before,'100'),{
    signingPublicKey:legacy.signingPublicKey,signingAlgorithm:1,recoveryPublicKey:legacy.recoveryPublicKey,recoveryAlgorithm:1});
  await assert.rejects(registeredKeys(chain,owner,after,'100'),/Registered keys unavailable/);
  await assert.rejects(chain.recoveryKeyAtHeight(owner,'3','101'),/requires SLH-DSA support/);
  for(const algorithm of [undefined,'ALGORITHM_UNSPECIFIED']){
    replacement.algorithm=algorithm;
    await assert.rejects(registeredKeys(chain,owner,after,'101'),/Unsupported on-chain PQC algorithm/);
  }
});
test('transfer, disable and enable produce verifiable signatures bound to final fee and state',async()=>{
  for(const kind of ['transfer','disable','enable']){
    const chain=fakeChain(v,true);if(kind==='enable')chain.state.policy.policy.self_enforced=false;
    const intent={...wallet,kind},prepared=await prepare(chain,intent,v,password),result=await approve(chain,prepared);
    verifySignerResult(intent,v,result,ml_dsa65);
    const bad=structuredClone(result);bad.plan.sequence='1';assert.throws(()=>verifySignerResult(intent,v,bad,ml_dsa65),/signature/);
    const corrupted=structuredClone(result);corrupted.proofs.transaction=corrupted.proofs.transaction.replace(/^./,corrupted.proofs.transaction[0]==='A'?'B':'A');assert.throws(()=>verifySignerResult(intent,v,corrupted,ml_dsa65));
  }
});
test('account/policy change between review and approval cancels and wipes key',async()=>{
  const chain=fakeChain(v,true),prepared=await prepare(chain,{...wallet,kind:'transfer'},v,password);chain.state.info.sequence='1';
  await assert.rejects(approve(chain,prepared),/sequence/);assert.ok(prepared.signing.secretKey.every(x=>x===0));
});
test('expired plan, pending change, mandatory disable and wrong chain key are rejected',async()=>{
  const chain=fakeChain(v,true),prepared=await prepare(chain,{...wallet,kind:'disable'},v,password);erase(prepared.signing);
  const d=prepared.plan;
  for(const mutate of [s=>s.height=d.timeoutHeight,s=>s.policy.policy.pending_effective_height='101',s=>s.params.effective_enforcement_mode='ENFORCEMENT_MODE_MANDATORY',s=>s.policy.active_signing_key.public_key='changed']){
    const s=structuredClone(chain.state);mutate(s);assert.throws(()=>assertPlanState(d,s));
  }
});
test('recovery draft is removed only after active matching registration and both backup checks',async()=>{
  const {pruneRecoveryDraft}=await import('../src/vault.js'),keys={signingPublicKey:v.signingPublicKey,recoveryPublicKey:v.recoveryPublicKey},policy={self_enforced:true,pending_effective_height:'0'};
  assert.equal(pruneRecoveryDraft(v,keys,policy).records.recovery,undefined);
  assert.equal(pruneRecoveryDraft(v,keys,{...policy,pending_effective_height:'102'}),v);
  assert.equal(pruneRecoveryDraft(v,{...keys,recoveryPublicKey:'different'},policy),v);
  const unchecked={...v,verified:{signing:true,recovery:false}};assert.equal(pruneRecoveryDraft(unchecked,keys,policy),unchecked);
});
test('native send binds recipient, amount and memo; global policy also supports self-protection off',async()=>{
  const chain=fakeChain(v,true),intent={...wallet,kind:'send',recipient:'dora1ch6xyn85japqc7vpdwk6jgkmyunlf2dmqr cmlt'.replace(' ',''),amount:'1234567890000000',memo:'Explorer send'};
  const prepared=await prepare(chain,intent,v,password),result=await approve(chain,prepared);
  verifySignerResult(intent,v,result,ml_dsa65);
  for(const patch of [{recipient:owner},{amount:'1234567890000001'},{memo:'another memo'}]){
    assert.throws(()=>verifySignerResult({...intent,...patch},v,result,ml_dsa65),/differs/);
    const altered=structuredClone(result);Object.assign(altered.plan,patch);assert.throws(()=>verifySignerResult(intent,v,altered,ml_dsa65));
  }
  chain.state.policy.policy.self_enforced=false;
  await assert.rejects(prepare(chain,intent,v,password),/Protection state/);
  chain.state.params.effective_enforcement_mode='ENFORCEMENT_MODE_REQUIRED_FOR_REGISTERED';
  const global=await prepare(chain,intent,v,password);verifySignerResult(intent,v,await approve(chain,global),ml_dsa65);
});

test('delegation signs validator, amount, memo and fee; changes and stale account state fail closed',async()=>{
  const chain=fakeChain(v,true),intent={...wallet,kind:'delegate',validator:'doravaloper16yazemxnx6kk9gcv9wpujk6e27v78ttsjraq0z',amount:'1000000000000000000',memo:'Stake test'};
  const prepared=await prepare(chain,intent,v,password),result=await approve(chain,prepared);
  verifySignerResult(intent,v,result,ml_dsa65);
  for(const patch of [{validator:'doravaloper1q8sgeajxemz2rawe7rr6ln4lfvvxpqwn3prvcp'},{amount:'2000000000000000000'},{memo:'changed'}]){
    assert.throws(()=>verifySignerResult({...intent,...patch},v,result,ml_dsa65),/differs/);
    const altered=structuredClone(result);Object.assign(altered.plan,patch);
    assert.throws(()=>verifySignerResult(intent,v,altered,ml_dsa65));
  }
  const fee=structuredClone(result);fee.plan.gasLimit=String(BigInt(fee.plan.gasLimit)+1n);fee.plan.feeAmount=String(BigInt(fee.plan.feeAmount)+10000000000n);
  assert.throws(()=>verifySignerResult(intent,v,fee,ml_dsa65),/signature/);
  const stale=await prepare(chain,intent,v,password);chain.state.info.sequence='1';
  await assert.rejects(approve(chain,stale),/sequence/);assert.ok(stale.signing.secretKey.every(x=>x===0));
});

test('all Explorer messages survive transport cloning and bind every decoded field and batch order',async()=>{
  const fixtures=JSON.parse(readFileSync(new URL('../../../packages/sdk/tests/explorer-message-vectors.json',import.meta.url)));
  const password='synthetic-all-messages-R8mQ2vK9xT4pN7zF6bW3jH5c';
  const vault=await generateVault(wallet.owner,password),chain=fakeChain(vault,true);
  for(const {message} of fixtures.vectors){
    const intent={...wallet,kind:'explorer',messages:normalizeMessages([message],wallet.owner),memo:'Test operation'};
    const prepared=await prepare(chain,intent,vault,password);const result=JSON.parse(JSON.stringify(await approve(chain,prepared)));
    assert.ok(verifySignerResult(JSON.parse(JSON.stringify(intent)),publicAccount(vault),result,ml_dsa65));
    const changed=structuredClone(result);changed.plan.messages[0].value.unreviewed='extra';
    assert.throws(()=>verifySignerResult(intent,publicAccount(vault),changed,ml_dsa65));
    const changedValue=structuredClone(result),value=changedValue.plan.messages[0].value;
    if(value.amount){const c=Array.isArray(value.amount)?value.amount[0]:value.amount;c.amount='2';}
    else if(value.option)value.option=value.option===1?2:1;
    else if(value.receiver)value.receiver+='tampered';
    else if(value.delegatorAddress)value.validatorAddress=fixtures.vectors[3].message.value.validatorDstAddress;
    if(JSON.stringify(changedValue)!==JSON.stringify(result)){
      const changedIntent={...intent,messages:structuredClone(changedValue.plan.messages)};
      assert.throws(()=>verifySignerResult(changedIntent,publicAccount(vault),changedValue,ml_dsa65),/Invalid PQC transaction signature/);
    }
    const fee=structuredClone(result);fee.plan.gasLimit=String(BigInt(fee.plan.gasLimit)+1n);fee.plan.feeAmount=String(BigInt(fee.plan.feeAmount)+10000000000n);
    assert.throws(()=>verifySignerResult(intent,publicAccount(vault),fee,ml_dsa65));
  }
  const intent={...wallet,kind:'explorer',messages:normalizeMessages([fixtures.vectors[4].message,fixtures.vectors[5].message],wallet.owner),memo:''};
  const prepared=await prepare(chain,intent,vault,password);prepared.plan.messages.reverse();
  await assert.rejects(approve(chain,prepared),/differs/);assert.ok(prepared.signing.secretKey.every(x=>x===0));
});

for(const signingAlgorithm of [1,2])test('pending recovery cancellation uses only the current signer '+signingAlgorithm,async()=>{
  const vault=await generateVault(owner,password,{signingAlgorithm,recoveryAlgorithm:3-signingAlgorithm});
  delete vault.records.recovery;
  const chain=fakeChain(vault,true),intent={...wallet,kind:'cancelRecovery'};
  chain.state.params.params={slh_verification_gas_floor:'1800'};
  const {policy,active_signing_key}=chain.state.policy;
  await assert.rejects(prepare(chain,intent,vault,password),/No pending/);
  Object.assign(policy,{pending_change_kind:'POLICY_CHANGE_KIND_RECOVER_SIGNING',
    pending_signing_key_id:'9007199254740993',pending_policy_version:'2',pending_effective_height:'115'});
  active_signing_key.inactive_from_height='115';
  await assert.rejects(prepare(chain,{...intent,pendingKeyId:'4'},vault,password),/fields/);
  await assert.rejects(prepare(chain,{...intent,kind:'transfer'},vault,password),/policy/);
  const draft=await prepare(chain,intent,vault,password);
  assert.equal(draft.plan.timeoutHeight,'114');
  assert.equal(draft.plan.pendingKeyId,'9007199254740993');
  const result=await approve(chain,draft);
  assert.deepEqual(Object.keys(result.proofs),['transaction']);
  const built=verifySignerResult(intent,publicAccount(vault),result);
  const {msgCancelRecovery}=await import('@dorafactory/pqcauth-core/protocol');
  assert.deepEqual(built.message,msgCancelRecovery(owner,'9007199254740993','2'));
  assert.throws(()=>verifySignerResult(intent,publicAccount(vault),{...result,plan:{...result.plan,pendingKeyId:'4'}}));
  for(const changed of [{pending_change_kind:'POLICY_CHANGE_KIND_ROTATE_SIGNING'},{pending_policy_version:'3'},
      {pending_signing_key_id:'4'},{pending_effective_height:'116'}]){
    const state=await chain.snapshot();
    Object.assign(state.policy.policy,changed);
    assert.throws(()=>assertPlanState(result.plan,state));
  }
  const stale=await prepare(chain,intent,vault,password);
  policy.pending_signing_key_id='4';
  await assert.rejects(approve(chain,stale),/changed/);
  assert.ok(stale.signing.secretKey.every(x=>x===0));
  chain.state.height='114';
  await assert.rejects(prepare(chain,intent,vault,password),/window/);
});
