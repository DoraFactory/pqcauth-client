import test from 'node:test';
import assert from 'node:assert/strict';
import { b64 } from '@dorafactory/pqcauth-core/bytes';
import { wallet } from '../../../apps/signer/tests/fixtures.mjs';
import { SIGNER_NETWORK as N, MEMOS } from '../src/signer-config.js';
import { SignerChain, assertPlanState, requiresPqc, slhEnabled } from '../src/signer-chain.js';
import { validatePlan, unsignedParts, transactionDocument, buildSignedParts, verifySignerResult } from '../src/signer-protocol.js';
import { slh_dsa_sha2_128s } from '@noble/post-quantum/slh-dsa.js';

const ml=b64(new Uint8Array(1952).fill(5));
test('registration stays pending without querying key zero, then loads both live roles at activation',async()=>{
  const {owner}=wallet,chain=new SignerChain(),requests=[];
  let height='100',recoveryId='2';
  const signing={owner,role:'KEY_ROLE_SIGNING',status:'KEY_STATUS_LIVE',algorithm:'ALGORITHM_ML_DSA_65',key_id:'1',public_key:ml};
  const recovery={...signing,role:'KEY_ROLE_RECOVERY',algorithm:'ALGORITHM_SLH_DSA_SHA2_128S',key_id:'2',public_key:b64(new Uint8Array(32).fill(3))};
  chain.status=async()=>({chain_id:N.chainId,height,time:new Date().toISOString()});
  chain.query=async(path,body,optional,pinned)=>{
    if(path.endsWith('/node_info'))return {default_node_info:{network:N.chainId},application_version:{app_name:'dorad'}};
    assert.equal(pinned,height);
    if(path.endsWith('/params'))return {params:{network_id:N.networkId,slh_verification_gas_floor:'1800'},
      effective_emergency_mode:'EMERGENCY_MODE_NORMAL',effective_enforcement_mode:'ENFORCEMENT_MODE_OPTIONAL'};
    if(path.includes('/account_info/'))return {info:{address:owner}};
    if(path.endsWith('/keys?pagination.limit=1'))return {keys:[signing],pagination:{next_key:'next'}};
    if(path.endsWith('/'+owner))return height==='100'
      ? {policy:{owner,self_enforced:false,recovery_key_id:'0',pending_recovery_key_id:'2',pending_effective_height:'101'}}
      : {policy:{owner,self_enforced:true,current_signing_key_id:'1',recovery_key_id:recoveryId},active_signing_key:signing};
    requests.push(path);
    return {key:recovery};
  };
  const pending=await chain.snapshot(owner);
  assert.throws(()=>requiresPqc(pending),/changing/);
  assert.deepEqual(requests,[]);
  height='101';
  const active=await chain.snapshot(owner);
  assert.equal(active.slhEnabled,true);
  assert.equal(requiresPqc(active),true);
  assert.equal(active.recoveryKey.algorithm,2);
  recoveryId='0';
  await assert.rejects(chain.snapshot(owner),/recovery key unavailable/);
  assert.deepEqual(requests,[`/doravota/pqcauth/v1/accounts/${owner}/keys/2`]);
});
function plan(signingPublicKey) {
  return {...wallet,v:2,kind:'transfer',chainId:N.chainId,networkId:N.networkId,accountNumber:'1',sequence:'2',
    keyId:'3',policyVersion:'4',timeoutHeight:'150',gasLimit:'100000',feeAmount:String(100000n*BigInt(N.gasPrice)),
    memo:MEMOS.transfer,signingPublicKey,recoveryPublicKey:ml,signingAlgorithm:2,recoveryAlgorithm:1};
}
test('mixed-algorithm plans use the active key for the transaction; v1 cannot encode an SLH key',()=>{
  const keys=slh_dsa_sha2_128s.keygen(new Uint8Array(48).fill(9));
  try{
    const d=plan(b64(keys.publicKey));
    const {signingAlgorithm,recoveryAlgorithm,...legacy}=d;
    assert.throws(()=>validatePlan({...legacy,v:1}));
    for(const id of [undefined,null,0,3,'2'])
      assert.throws(()=>validatePlan({...d,signingAlgorithm:id}));
    const intent={...wallet,kind:d.kind};
    const account={owner:d.owner,signingPublicKey:d.signingPublicKey,recoveryPublicKey:ml,signingAlgorithm,recoveryAlgorithm};
    const proofs={transaction:b64(slh_dsa_sha2_128s.sign(transactionDocument(d),keys.secretKey))};
    const parts=buildSignedParts(d,proofs);
    const result={plan:d,proofs,bodyBytes:b64(parts.body),authInfoBytes:b64(parts.auth)};
    assert.deepEqual(verifySignerResult(intent,account,result).body,parts.body);
    assert.throws(()=>verifySignerResult(intent,{...account,signingAlgorithm:1},result));
    assert.throws(()=>buildSignedParts(d,{transaction:b64(new Uint8Array(3309))}));
    assert.throws(()=>verifySignerResult(intent,account,{...result,authInfoBytes:'AA=='}));
  }finally{keys.secretKey.fill(0);}
});
test('registration simulation reserves the full size of each role proof',()=>{
  const d={...plan(b64(new Uint8Array(32).fill(1))),kind:'register',keyId:'1',policyVersion:'0',memo:MEMOS.register};
  const unsigned=unsignedParts(d);
  assert.deepEqual(unsigned.body,unsignedParts(d,{signing:b64(new Uint8Array(7856)),recovery:b64(new Uint8Array(3309))}).body);
  assert.throws(()=>unsignedParts(d,{signing:b64(new Uint8Array(3309))}));
  const state={info:{account_number:'1',sequence:'2'},height:'100',policy:null,params:{effective_emergency_mode:'EMERGENCY_MODE_NORMAL',params:{}}};
  assert.throws(()=>assertPlanState(d,state),/not enabled/);
  state.params.params.slh_verification_gas_floor='1800';
  assert.doesNotThrow(()=>assertPlanState(d,state));
});
test('height-pinned recovery record keeps its own algorithm and validates its public key length',async()=>{
  const chain=new SignerChain(),pub=b64(new Uint8Array(32).fill(2));
  const key={owner:wallet.owner,role:'KEY_ROLE_RECOVERY',key_id:'8',status:'KEY_STATUS_LIVE',algorithm:'ALGORITHM_SLH_DSA_SHA2_128S',public_key:pub};
  chain.query=async(path,body,optional,height)=>{
    assert.match(path,/\/keys\/8$/);assert.equal(height,'100');return {key};
  };
  assert.deepEqual(await chain.recoveryKeyRecordAtHeight(wallet.owner,'8','100'),{algorithm:2,publicKey:pub});
  await assert.rejects(chain.recoveryKeyAtHeight(wallet.owner,'8','100'),/Update/);
  key.algorithm='ALGORITHM_ML_DSA_65';
  await assert.rejects(chain.recoveryKeyRecordAtHeight(wallet.owner,'8','100'));
  key.algorithm='ALGORITHM_UNKNOWN';
  await assert.rejects(chain.recoveryKeyRecordAtHeight(wallet.owner,'8','100'),/Update/);
});
test('a protected SLH account stops before an older extension can request approval',async()=>{
  const {ExplorerCoordinator}=await import('../src/explorer.js');
  const state={policy:{active_signing_key:{algorithm:'ALGORITHM_SLH_DSA_SHA2_128S'}}};
  const calls=[];
  const signer={request(method){calls.push(method);return {version:1};},getAccount(){assert.fail('must stop before requesting account');}};
  const coordinator=new ExplorerCoordinator({chain:{},signer,storage:{getItem:()=>null}});
  await assert.rejects(coordinator.hybrid({...wallet,kind:'transfer'},()=>{},undefined,state),{code:'SIGNER_UPDATE_REQUIRED'});
  assert.deepEqual(calls,['ping']);
});
test('a plan with a stale recovery role is rejected even when the signing key still matches',()=>{
  const d=plan(b64(new Uint8Array(32).fill(1)));
  const snapshot={height:'100',params:{effective_emergency_mode:'EMERGENCY_MODE_NORMAL',effective_enforcement_mode:'ENFORCEMENT_MODE_OPTIONAL',params:{slh_verification_gas_floor:'1800'}},
    info:{account_number:d.accountNumber,sequence:d.sequence},
    policy:{policy:{self_enforced:true,policy_version:d.policyVersion},active_signing_key:{
      key_id:d.keyId,algorithm:'ALGORITHM_SLH_DSA_SHA2_128S',public_key:d.signingPublicKey}},
    recoveryKey:{algorithm:1,publicKey:ml}};
  assert.doesNotThrow(()=>assertPlanState(d,snapshot));
  snapshot.recoveryKey={algorithm:2,publicKey:d.signingPublicKey};
  assert.throws(()=>assertPlanState(d,snapshot),/recovery key/);
});

test('v1 verifies both ML roles on upgraded chains and supports legacy snapshots',()=>{
  const base=plan(b64(new Uint8Array(1952).fill(7)));
  const {signingAlgorithm,recoveryAlgorithm,...legacy}=base;
  const d={...legacy,v:1};
  const snapshot={height:'100',params:{effective_emergency_mode:'EMERGENCY_MODE_NORMAL',effective_enforcement_mode:'ENFORCEMENT_MODE_OPTIONAL'},
    info:{account_number:d.accountNumber,sequence:d.sequence},
    policy:{policy:{self_enforced:true,policy_version:d.policyVersion},active_signing_key:{
      key_id:d.keyId,algorithm:'ALGORITHM_ML_DSA_65',public_key:d.signingPublicKey}}};
  assert.doesNotThrow(()=>assertPlanState(d,snapshot));
  snapshot.params.params={slh_verification_gas_floor:'1800'};
  assert.throws(()=>assertPlanState(d,snapshot),/recovery/);
  snapshot.recoveryKey={publicKey:d.recoveryPublicKey,algorithm:1};
  assert.doesNotThrow(()=>assertPlanState(d,snapshot));
  for(const key of [{publicKey:d.signingPublicKey,algorithm:1},{publicKey:d.recoveryPublicKey,algorithm:2}]){
    assert.throws(()=>assertPlanState(d,{...snapshot,recoveryKey:key}),/recovery/);
  }
  for(const [floor,enabled] of [['0',false],['1799',false],['1800',true],['10000000',true],['10000001',false]])
    assert.equal(slhEnabled({params:{slh_verification_gas_floor:floor}}),enabled);
});
