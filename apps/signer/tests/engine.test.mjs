import test from 'node:test';import assert from 'node:assert/strict';
import {ml_dsa65} from '@noble/post-quantum/ml-dsa.js';
import {generateVault,verifyBackup,importBackup,unlock,erase} from '../src/vault.js';
import {prepare,approve} from '../src/engine.js';
import {verifySignerResult} from '@dorafactory/pqcauth-sdk/signer-protocol';
import {assertPlanState} from '@dorafactory/pqcauth-sdk/signer-chain';
import {wallet,owner,fakeChain} from './fixtures.mjs';
const password='synthetic-test-password';let v=await generateVault(owner,password);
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
