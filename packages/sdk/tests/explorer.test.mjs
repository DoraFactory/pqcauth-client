import {readFileSync} from 'node:fs';
const messageVectors=JSON.parse(readFileSync(new URL('./explorer-message-vectors.json',import.meta.url))).vectors;
import test from 'node:test';import assert from 'node:assert/strict';
import {ExplorerCoordinator,transferIntent,routeTransaction} from '../src/explorer.js';
import {intentRequest} from '../src/signer-protocol.js';
import {wallet,owner,fakeChain} from '../../../apps/signer/tests/fixtures.mjs';
const tx=()=>({chainId:'vota-testnet',signerAddress:owner,messages:[{typeUrl:'/cosmos.bank.v1beta1.MsgSend',value:{fromAddress:owner,toAddress:owner,amount:[{denom:'peaka',amount:'1000'}]}}],memo:'test',fee:{gas:'400000',amount:[]},signerData:{accountNumber:'12',sequence:'0'}});
function setup(registered=false){
  const chain=fakeChain({owner,signingPublicKey:'pub',recoveryPublicKey:'recovery'},registered),map=new Map(),calls=[];
  const storage={getItem:k=>map.get(k)||null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};
  const c=new ExplorerCoordinator({chain,signer:{request:()=>{calls.push('plugin');throw Error('missing plugin');}},storage,locks:{request:async(_k,_o,fn)=>fn({})},capture:()=>()=>{},progress:s=>calls.push(s)});
  return {c,chain,calls,map};
}
test('ordinary account uses classic path without accessing PQC plugin; final hash persists',async()=>{
  const {c,calls}=setup(),hash='A'.repeat(64);
  const result=await c.execute({transaction:tx(),wallet:'Keplr'},async guard=>{const timeoutHeight=await guard('sign');await guard('broadcast',{timeoutHeight,sequence:'0',hash});return {tx_response:{code:0,txhash:hash}};});
  assert.equal(result.tx_response.txhash,hash);assert.equal(c.pending(owner).txhash,hash);assert.equal(calls.includes('plugin'),false);
  await assert.rejects(c.execute({transaction:tx(),wallet:'Keplr'},()=>assert.fail('duplicate')),/pending/);
});
test('ordinary unknown broadcast outcome remains pending and is never retried',async()=>{
  const {c}=setup();let broadcasts=0;
  const result=await c.execute({transaction:tx(),wallet:'Keplr'},async guard=>{const timeoutHeight=await guard('sign');await guard('broadcast',{timeoutHeight,sequence:'0',hash:'B'.repeat(64)});broadcasts++;throw Error('gateway 502');});
  assert.equal(result.broadcastUnknown,true);assert.equal(c.pending(owner).state,'pending');assert.equal(broadcasts,1);
});
test('query failure, pending policy and protected unsupported operations never reach classic signer',async()=>{
  const {c,chain}=setup();chain.snapshot=async()=>{throw Error('502');};await assert.rejects(c.execute({transaction:tx(),wallet:'Keplr'},()=>assert.fail('fallback')),/502/);
  const b=setup(true);b.c.identity=async()=>wallet;const unsupported=tx();unsupported.messages[0].typeUrl='/cosmos.authz.v1beta1.MsgExec';
  await assert.rejects(b.c.execute({transaction:unsupported,wallet:'Keplr'},()=>assert.fail('fallback')),/not supported/);assert.equal(b.calls.includes('plugin'),false);
  b.chain.state.policy.policy.pending_effective_height='101';await assert.rejects(b.c.execute({transaction:tx(),wallet:'Keplr'},()=>assert.fail('fallback')),/changing/);
});
test('protected transfer missing plugin stops with no Keplr/classic fallback',async()=>{
  const {c}=setup(true);c.identity=async()=>wallet;
  await assert.rejects(c.execute({transaction:tx(),wallet:'Keplr'},()=>assert.fail('fallback')),/missing plugin/);
});
test('self protection and global modes are combined, unknown mode is never ordinary',()=>{
  const {chain}=setup();const t=tx();assert.equal(routeTransaction(t,chain.state),'classic');
  chain.state.params.effective_enforcement_mode='ENFORCEMENT_MODE_REQUIRED';assert.throws(()=>routeTransaction(t,chain.state),/Register/);
  const r=setup(true).chain.state;r.policy.policy.self_enforced=false;assert.equal(routeTransaction(t,r),'classic');
  r.params.effective_enforcement_mode='ENFORCEMENT_MODE_REQUIRED_FOR_REGISTERED';assert.equal(routeTransaction(t,r),'hybrid');
  r.params.effective_enforcement_mode='unknown';assert.throws(()=>routeTransaction(t,r),/Unknown/);
});
test('state change after classic signing prevents broadcast and persistence',async()=>{
  const {c,chain}=setup();await assert.rejects(c.execute({transaction:tx(),wallet:'Keplr'},async guard=>{
    const timeoutHeight=await guard('sign');chain.state.info.sequence='1';await guard('broadcast',{timeoutHeight,sequence:'0',hash:'C'.repeat(64)});assert.fail('broadcast');
  }),/changed/);assert.equal(c.pending(owner),null);
});
test('request freezes before asynchronous classification and other chains do not query Dora',async()=>{
  const {c}=setup();const t=tx();t.chainId='osmosis-1';assert.equal(await c.execute({transaction:t},async()=>42),42);
});
test('strict send schema rejects unknown fields, bad amount, address, fee grant, oversized memo and multi-send',()=>{
  const i=transferIntent(tx(),wallet);assert.equal(i.kind,'send');
  for(const patch of [{amount:'01'},{amount:'0'},{amount:(1n<<256n).toString()},{amount:'-1'},{recipient:'dora1bad'},{memo:'x'.repeat(257)},{extra:'ignore'}])assert.throws(()=>intentRequest({...i,...patch}));
  for(const mutate of [t=>t.messages=Array(65).fill(t.messages[0]),t=>t.fee.granter=owner,t=>t.messages[0].value.amount[0].denom='?',t=>t.messages[0].value.unknown=1]){const t=tx();mutate(t);assert.throws(()=>transferIntent(t,wallet));}
});
test('explicit classic rejection clears pending; account guard failure stops signing',async()=>{
  const {c}=setup();const hash='D'.repeat(64);
  await assert.rejects(c.execute({transaction:tx(),wallet:'Keplr'},async guard=>{const timeoutHeight=await guard('sign');await guard('broadcast',{timeoutHeight,sequence:'0',hash});const e=Error('rejected');e.txResponse={txhash:hash,code:11};throw e;}),/rejected/);
  assert.equal(c.pending(owner),null);
  c.capture=()=>()=>{throw Error('Account changed');};await assert.rejects(c.execute({transaction:tx(),wallet:'Keplr'},()=>assert.fail('sign')),/changed/);
});
test('real signer result and Keplr signature roundtrip; changed Keplr bytes cannot broadcast',async()=>{
  const {generateVault,verifyBackup}=await import('../../../apps/signer/src/vault.js');
  const {prepare,approve}=await import('../../../apps/signer/src/engine.js');
  const {secp256k1}=await import('@noble/curves/secp256k1.js');
  const {classicSeed,pub}=await import('../../../apps/signer/tests/fixtures.mjs');
  const {b64,sha256}=await import('@dorafactory/pqcauth-core/bytes');
  const p=await import('@dorafactory/pqcauth-core/protocol');
  const password='synthetic-explorer-password-R8mQ2vK9xT4pN7zF6bW3jH5c';let v=await generateVault(owner,password);
  v=await verifyBackup(v,v.records.signing,password,'signing');v=await verifyBackup(v,v.records.recovery,password,'recovery');
  const {c}=setup(true);c.chain=fakeChain(v,true);const originalQuery=c.chain.query;let broadcasts=0,hash,changed=false;
  c.chain.query=async(path,body,...options)=>{
    if(path==='/cosmos/tx/v1beta1/txs'){broadcasts++;hash=await sha256(Uint8Array.from(Buffer.from(body.tx_bytes,'base64')));return {tx_response:{txhash:hash,code:0}};}
    if(path.startsWith('/cosmos/tx/v1beta1/txs/'))return {tx_response:{txhash:hash,code:0,height:'101'}};
    return originalQuery(path,body,...options);
  };
  c.signer={request:async()=>({version:1,actions:['send','delegate','explorer']}),getAccount:async()=>v,sign:async intent=>approve(c.chain,await prepare(c.chain,intent,v,password))};
  c.keplr=()=>({getKey:async()=>({bech32Address:owner,algo:'secp256k1',pubKey:pub}),signDirect:async(_id,_owner,doc)=>{
    const bytes=p.directSignDoc(doc.bodyBytes,doc.authInfoBytes,doc.chainId,String(doc.accountNumber));
    const signature=secp256k1.sign(bytes,classicSeed);
    return {signed:{...doc,bodyBytes:changed?new Uint8Array([1]):doc.bodyBytes},signature:{pub_key:{type:'tendermint/PubKeySecp256k1',value:b64(pub)},signature:b64(signature)}};
  }});
  const result=await c.execute({transaction:tx(),wallet:'Keplr'},()=>assert.fail('classic fallback'));
  assert.equal(result.tx_response.state,'confirmed');assert.equal(broadcasts,1);assert.equal(c.pending(owner),null);
  const staked=await c.execute({transaction:delegation(),wallet:'Keplr'},()=>assert.fail('delegation fallback'));
  assert.equal(staked.tx_response.state,'confirmed');assert.equal(broadcasts,2);
  for(const {message} of messageVectors){const t=tx();t.messages=[message];assert.equal((await c.execute({transaction:t,wallet:'Keplr'},()=>assert.fail('fallback'))).tx_response.state,'confirmed');}
  const expectedBroadcasts=2+messageVectors.length;assert.equal(broadcasts,expectedBroadcasts);
  changed=true;await assert.rejects(c.execute({transaction:tx(),wallet:'Keplr'},()=>assert.fail('fallback')),/Keplr changed/);assert.equal(broadcasts,expectedBroadcasts);
  changed=false;let active=true;const originalKeplr=c.keplr();
  c.keplr=()=>({...originalKeplr,signDirect:async(...args)=>{const signed=await originalKeplr.signDirect(...args);active=false;return signed;}});
  await assert.rejects(c.execute({transaction:tx(),wallet:'Keplr',assertActive(){if(!active)throw Error('Dialog closed during Keplr');}},()=>assert.fail('fallback')),/Dialog closed/);
  assert.equal(broadcasts,expectedBroadcasts);assert.equal(c.pending(owner),null);

  // Real Keplr returns signed Long containers for high-bit uint64 accounts.
  // Keep the full two-signature verification and broadcast path in this case.
  c.chain.state.info.account_number='18446744073709551614';
  c.keplr=()=>({...originalKeplr,signDirect:async(...args)=>{
    const result=await originalKeplr.signDirect(...args);
    result.signed.accountNumber=result.signed.accountNumber.toSigned();
    return result;
  }});
  const highAccount=await c.execute({transaction:tx(),wallet:'Keplr'},()=>assert.fail('high uint64 account must not downgrade'));
  assert.equal(highAccount.tx_response.state,'confirmed');assert.equal(broadcasts,expectedBroadcasts+1);

});

const validator='doravaloper16yazemxnx6kk9gcv9wpujk6e27v78ttsjraq0z';
function delegation(){const t=tx();t.messages=[{typeUrl:'/cosmos.staking.v1beta1.MsgDelegate',value:{delegatorAddress:owner,validatorAddress:validator,amount:{denom:'peaka',amount:'1000000000000000000'}}}];return t;}
test('strict delegation intent rejects mismatched signer, prefix/checksum, extra fields and unsupported coin amounts',()=>{
  const d=transferIntent(delegation(),wallet);assert.equal(d.kind,'delegate');assert.equal(d.validator,validator);
  for(const patch of [{validator:owner},{validator:validator.slice(0,-1)+'x'},{amount:'0'},{amount:'01'},{amount:'-1'},{amount:(1n<<256n).toString()},{memo:'x'.repeat(257)},{unknown:true}])assert.throws(()=>intentRequest({...d,...patch}));
  for(const mutate of [t=>t.messages[0].value.delegatorAddress='other',t=>t.messages[0].value.amount.denom='uatom',t=>t.messages[0].value.amount.extra=1,t=>t.messages[0].value.extra=1,t=>t.messages=Array(65).fill(t.messages[0]),t=>t.fee.granter=owner]){const t=delegation();mutate(t);assert.throws(()=>transferIntent(t,wallet));}
});
test('ordinary delegation uses classic signer; protected delegation missing plugin never downgrades',async()=>{
  const {c,calls}=setup();const hash='F'.repeat(64);
  await c.execute({transaction:delegation(),wallet:'Keplr'},async guard=>{const timeoutHeight=await guard('sign');await guard('broadcast',{timeoutHeight,sequence:'0',hash});return {tx_response:{code:0,txhash:hash}};});
  assert.equal(calls.includes('plugin'),false);
  const protectedAccount=setup(true);protectedAccount.c.identity=async()=>wallet;
  await assert.rejects(protectedAccount.c.execute({transaction:delegation(),wallet:'Keplr'},()=>assert.fail('downgrade')),/missing plugin/);
});
test('settlement clears pending only after an independently matched included receipt',async()=>{
  const {c,chain}=setup(),hash='E'.repeat(64);
  c.persist(owner,{owner,txhash:hash,state:'pending'});
  chain.query=async()=>({tx_response:{txhash:hash,code:0,height:'0'}});
  await assert.rejects(c.settle(owner,hash),/inclusion/);assert.ok(c.pending(owner));
  chain.query=async()=>({tx_response:{txhash:'A'.repeat(64),code:0,height:'101'}});
  await assert.rejects(c.settle(owner,hash),/mismatch/);assert.ok(c.pending(owner));
  chain.query=async()=>({tx_response:{txhash:hash,code:0,height:'101'}});
  assert.equal((await c.settle(owner,hash)).state,'confirmed');assert.equal(c.pending(owner),null);
});

test('legacy signer is rejected with reload guidance before requesting account, signature or broadcast',async()=>{
  for(const capabilities of [{version:1},{version:1,actions:['send']},{version:2,actions:['delegate']}]){
    const {c}=setup(true);c.identity=async()=>wallet;
    c.signer={request:async()=>capabilities,getAccount:()=>assert.fail('account request'),sign:()=>assert.fail('sign request')};
    await assert.rejects(c.execute({transaction:delegation(),wallet:'Keplr'},()=>assert.fail('classic fallback')),e=>e.code==='SIGNER_UPDATE_REQUIRED'&&/Reload/.test(e.message));
    assert.equal(c.pending(owner),null);
  }
});

test('every supported Explorer message keeps ordinary accounts on their original wallet path',async()=>{
 for(const {message} of messageVectors){const {c,calls}=setup();const t=tx();t.messages=[message];
   const hash='E'.repeat(64);let classic=0;
   await c.execute({transaction:t,wallet:'Keplr'},async guard=>{classic++;const timeoutHeight=await guard('sign');await guard('broadcast',{timeoutHeight,sequence:'0',hash});return {tx_response:{code:0,txhash:hash}};});
   assert.equal(classic,1);assert.equal(calls.includes('plugin'),false);
 }
});

const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
test('UI cancellation during classification and classic preparation cannot sign or broadcast',async()=>{
 for(const stage of ['classification','prepare','sign']){
  const {c,chain}=setup(),gate=deferred();let active=true,signs=0,broadcasts=0;
  if(stage==='classification'){const snapshot=chain.snapshot;chain.snapshot=async(...args)=>{await gate.promise;return snapshot(...args);};}
  const operation=c.execute({transaction:tx(),wallet:'Keplr',assertActive(){if(!active)throw Error('UI cancelled');}},async checkpoint=>{
   if(stage==='prepare')await gate.promise;
   const timeoutHeight=await checkpoint('sign');signs++;
   if(stage==='sign')await gate.promise;
   await checkpoint('broadcast',{timeoutHeight,sequence:'0',hash:'A'.repeat(64)});broadcasts++;
  });
  await new Promise(r=>setImmediate(r));active=false;gate.resolve();
  await assert.rejects(operation,/UI cancelled/);assert.equal(signs,stage==='sign'?1:0);assert.equal(broadcasts,0);assert.equal(c.pending(owner),null);
 }
});
test('closing while PQC approval is pending stops before Keplr',async()=>{
 const {c}=setup(true),gate=deferred();let active=true,requested=false;
 c.identity=async()=>wallet;c.signer={request:async()=>({version:1,actions:['send']}),getAccount:async()=>({}),sign:async()=>{requested=true;await gate.promise;return {};}};
 c.keplr=()=>assert.fail('Keplr must not be requested');
 const operation=c.execute({transaction:tx(),wallet:'Keplr',assertActive(){if(!active)throw Error('UI cancelled');}},()=>assert.fail('fallback'));
 await new Promise(r=>setImmediate(r));assert.equal(requested,true);active=false;gate.resolve();
 await assert.rejects(operation,/UI cancelled/);assert.equal(c.pending(owner),null);
});
test('local hash is announced before submission; cancelled broadcast retains the pending record across instances',async t=>{
 const network=t.mock.method(globalThis,'fetch',async()=>{throw Error('Unexpected network request');});
 const {c,chain}=setup(),hash='A'.repeat(64);let active=true,announced;
 const context={transaction:tx(),wallet:'Keplr',assertActive(){if(!active)throw Error('UI cancelled');},onBroadcast:h=>announced=h};
 const result=await c.execute(context,async checkpoint=>{
  const timeoutHeight=await checkpoint('sign');await checkpoint('broadcast',{timeoutHeight,sequence:'0',hash});assert.equal(announced,hash);assert.equal(c.pending(owner).txhash,hash);
  active=false;throw Error('transport timeout');
 });
 assert.equal(result.broadcastUnknown,true);assert.equal(c.pending(owner).txhash,hash);
 const pending=c.pending(owner),queries=[];
 chain.query=async(path,body)=>{
   queries.push({path,body});
   throw Object.assign(Error('Receipt not found'),{status:404});
 };
 const resumed=new ExplorerCoordinator({chain,storage:c.storage,locks:c.locks,capture:()=>()=>{}});
 await assert.rejects(resumed.execute({transaction:tx()},()=>assert.fail('second transaction')),
   e=>e.code==='PREVIOUS_TRANSACTION'&&e.previousTxhash===hash&&e.previousState==='pending'&&!e.txhash);
 assert.deepEqual(queries,[{path:'/cosmos/tx/v1beta1/txs/'+hash,body:undefined}]);
 assert.equal(network.mock.callCount(),0);
 assert.deepEqual(resumed.pending(owner),pending);
});
test('malformed or wrong-hash classic replies never clear the locally identified pending transaction',async()=>{
 for(const response of [{txhash:'B'.repeat(64),code:0},{txhash:'A'.repeat(64),code:null},{txhash:'A'.repeat(64),code:false}]){
  const {c}=setup();const result=await c.execute({transaction:tx()},async checkpoint=>{const timeoutHeight=await checkpoint('sign');await checkpoint('broadcast',{timeoutHeight,sequence:'0',hash:'A'.repeat(64)});return {tx_response:response};});
  assert.equal(result.broadcastUnknown,true);assert.equal(c.pending(owner).txhash,'A'.repeat(64));
 }
});

test('adapter cancellation after reserving a hash but before broadcast releases the reservation',async()=>{
 const {c}=setup();await assert.rejects(c.execute({transaction:tx()},async checkpoint=>{
  const timeoutHeight=await checkpoint('sign');
  await checkpoint('broadcast',{timeoutHeight,sequence:'0',hash:'A'.repeat(64)});
  const e=Error('Dialog closed before network submission');e.code='BROADCAST_NOT_ATTEMPTED';throw e;
 }),/Dialog closed/);assert.equal(c.pending(owner),null);
});

test('only asks for PQC confirmation when dispatching sign, after any required connection',async()=>{
  for(const granted of [false,true]){
    const {c,calls}=setup(true);
    c.signer={
      request:async()=>{calls.push('ping');return {version:1};},
      getAccount:async()=>{calls.push('account');if(!granted)throw Error('Connect and approve this account');return wallet;},
      connect:async()=>{calls.push('popup-connect');return wallet;},
      sign:async()=>{calls.push('popup-sign');throw Error('stop at approval');}
    };
    await assert.rejects(c.hybrid({...wallet,kind:'send'},()=>{}),/stop at approval/);
    assert.deepEqual(calls,['checkingSigner','ping','account',...(granted?[]:['connect','popup-connect']),'pqc','popup-sign']);
  }
});

import {SIGNER_NETWORK as N} from '../src/signer-config.js';
import {assertOperationAllowed} from '../src/signer-chain.js';
import {txResult} from '../src/index.js';
test('the two pause modes allow cancellation, never downgrade protected transfers and reject new keys',()=>{
 const {chain}=setup(true),s=chain.state;
 for(const mode of ['PAUSE_PQC_TRANSACTIONS','PAUSE_NEW_KEYS','UNKNOWN']){
   s.params.effective_emergency_mode='EMERGENCY_MODE_'+mode;
   for(const kind of ['register','rotate'])assert.throws(()=>assertOperationAllowed(s,kind));
   if(mode==='UNKNOWN')assert.throws(()=>assertOperationAllowed(s,'cancelRecovery'));
   else assert.doesNotThrow(()=>assertOperationAllowed(s,'cancelRecovery'));
   if(mode==='PAUSE_NEW_KEYS')assert.equal(routeTransaction(tx(),s),'hybrid');
   else assert.throws(()=>routeTransaction(tx(),s));
 }
});
test('pending status has no success code; only a validated receipt supplies it',()=>{
 const txhash='C'.repeat(64);
 assert.deepEqual(txResult({txhash,code:0}),{state:'pending',txhash});
 assert.equal(txResult({txhash,code:0,height:'2'},true).state,'confirmed');
 assert.equal(txResult({txhash,code:1,height:'2'},true).state,'failed');
 assert.throws(()=>txResult({txhash,state:'pending'},true));
});
test('only an expired and consumed sequence can yield to separately approved cancellation',async()=>{
 const {chain,c}=setup(true),s=chain.state;
 Object.assign(s.info,{address:owner,sequence:'4'});
 Object.assign(s.policy.policy,{pending_change_kind:'POLICY_CHANGE_KIND_RECOVER_SIGNING',pending_signing_key_id:'3',pending_policy_version:'2',pending_effective_height:'105'});
 s.policy.active_signing_key.inactive_from_height='105';
 const old={owner,chainId:N.chainId,networkId:N.networkId,kind:'send',accountNumber:'12',timeoutHeight:'99',sequence:'3',state:'pending',txhash:'A'.repeat(64)};
 c.identity=async()=>wallet;let started=0;
 c.hybrid=async(intent,guard)=>{started++;guard();assert.equal(intent.kind,'cancelRecovery');};
 for(const patch of [{timeoutHeight:'100'},{sequence:'4'},{sequence:'5'},{networkId:'other'},{accountNumber:'88'},{timeoutHeight:null},{txhash:'invalid'}]){
   c.persist(owner,{...old,...patch});await assert.rejects(c.manage('cancelRecovery',owner));
 }
 c.persist(owner,old);
 await assert.rejects(c.manage('rotate',owner),/pending/);
 assert.equal(started,0);
 await c.manage('cancelRecovery',owner);
 assert.equal(started,1);assert.deepEqual(c.pending(owner),old);
 s.height='104';await assert.rejects(c.manage('cancelRecovery',owner),/window/);
});
test('manage observes page closure during the chain read',async()=>{
 const {c,chain}=setup();let active=true;
 chain.snapshot=async()=>{active=false;return chain.state;};
 c.identity=async()=>assert.fail('stale request reached the wallet');
 await assert.rejects(c.manage('register',owner,()=>{if(!active)throw Error('page closed');}),/page closed/);
});

test('feature negotiation distinguishes old protocol-v1 signers and blocks unsupported paused cancellation before approval',async()=>{
  const {c,chain}=setup(true);
  const old={version:1,extensionVersion:'0.1.51',algorithms:[1,2],actions:['cancelRecovery']};
  const current={...old,extensionVersion:'0.1.52',cancelRecoveryDuringPause:true,exportRequiresPassword:true,backupVersions:[2,4,5,6,7,8,9],encryptedBackupVersions:[7,9]};
  let capabilities=old;
  c.signer={request:async()=>capabilities,getAccount:()=>assert.fail('old signer must stop before consent')};
  assert.equal(await c.checkSigner(),false);
  for(const mode of ['PAUSE_PQC_TRANSACTIONS','PAUSE_NEW_KEYS']){
    chain.state.params.effective_emergency_mode='EMERGENCY_MODE_'+mode;
    await assert.rejects(c.hybrid({...wallet,kind:'cancelRecovery'},()=>{},undefined,chain.state),{code:'SIGNER_UPDATE_REQUIRED'});
  }
  capabilities=current;
  assert.equal(await c.checkSigner(),true);
  for(const patch of [{backupVersions:[7,8]},{encryptedBackupVersions:[7]},{exportRequiresPassword:false},{cancelRecoveryDuringPause:false}]){
    capabilities={...current,...patch};assert.equal(await c.checkSigner(),false);
  }
  const {assertSignerCapabilities}=await import('../src/explorer.js');
  chain.state.params.effective_emergency_mode='EMERGENCY_MODE_NORMAL';
  assert.doesNotThrow(()=>assertSignerCapabilities(old,chain.state,'cancelRecovery'));
});
test('archive lookup closes only a matched included receipt, preserving concurrent and live transactions',async()=>{
  const {c,chain,map}=setup(true);
  const hash='A'.repeat(64),archived={owner,chainId:N.chainId,networkId:N.networkId,state:'pending',txhash:hash};
  const active={...archived,txhash:'B'.repeat(64)},later={...archived,txhash:'C'.repeat(64)};
  const write=records=>map.set(c.historyKey(owner),JSON.stringify(records));
  c.persist(owner,active);
  write([archived]);
  let response;
  chain.query=async(path,body)=>{
    assert.equal(body,undefined);assert.equal(path,'/cosmos/tx/v1beta1/txs/'+hash);
    return {tx_response:response};
  };
  assert.equal(await c.settleArchived(owner,hash),null);
  assert.equal(await c.settleArchived(owner,active.txhash),null);
  for(const item of [{txhash:hash,code:0,height:'0'},{txhash:hash,height:'1'},{txhash:later.txhash,height:'2',code:0}]){
    response=item;await assert.rejects(c.settleArchived(owner,hash));
    assert.deepEqual(c.unresolved(owner),[archived]);assert.deepEqual(c.pending(owner),active);
  }
  response={txhash:hash,code:0,height:'12'};
  let live=true;
  c.locks.request=async(_,options,work)=>{live=false;return work();};
  await assert.rejects(c.settleArchived(owner,hash,()=>assert.ok(live)));
  assert.deepEqual(c.unresolved(owner),[archived]);
  c.locks.request=async(_,options,work)=>{write([archived,{...archived,txhash:hash.toLowerCase()},later]);return work();};
  for(const code of [0,5]){
    write([archived]);response={txhash:hash.toLowerCase(),code,height:'18'};
    assert.equal((await c.settleArchived(owner,hash.toLowerCase())).state,code?'failed':'confirmed');
    assert.deepEqual(c.unresolved(owner),[later]);assert.deepEqual(c.pending(owner),active);
  }
  for(const patch of [{owner:'other'},{networkId:'other'},{txhash:'bad'},{chainId:'other'}]){
    write([{...archived,...patch}]);
    await assert.rejects(c.settleArchived(owner,hash),/Invalid unresolved/);
  }
});

test('legacy exports stop before new account connection, registration and rotation, but not a compatible account connection',async()=>{
  const {c,chain}=setup();
  let connected=0,capabilities={version:1,extensionVersion:'0.1.51',algorithms:[1,2],actions:['register','rotate','cancelRecovery']};
  c.identity=async()=>wallet;
  c.signer={
    request:async method=>{assert.equal(method,'ping');return capabilities;},
    connect:async identity=>{connected++;return identity;},
    getAccount:()=>assert.fail('stopped before the plugin opens'),
    sign:()=>assert.fail('no approval requested'),
  };
  const expected={code:'SIGNER_UPDATE_REQUIRED'};
  await assert.rejects(c.connect(owner),expected);
  await assert.rejects(c.manage('register',owner),expected);
  assert.equal(connected,0);
  chain.state.policy=setup(true).chain.state.policy;
  await assert.rejects(c.manage('rotate',owner),expected);
  assert.equal(await c.connect(owner),wallet);
  assert.equal(connected,1);
  chain.state.policy.active_signing_key=null;
  await assert.rejects(c.connect(owner),expected);
  chain.state.policy=null;
  capabilities={...capabilities,backupVersions:[7,9],encryptedBackupVersions:[7,9],exportRequiresPassword:true,cancelRecoveryDuringPause:true};
  assert.equal(await c.connect(owner),wallet);
  assert.equal(connected,2);
  chain.snapshot=async()=>{throw Error('offline');};
  await assert.rejects(c.connect(owner),/offline/);
  assert.equal(connected,2);
});

test('short cancellation windows show the strict review and last inclusion heights without relaxing pending checks',()=>{
  const {chain,c}=setup(true),s=chain.state;
  Object.assign(s.info,{address:owner,sequence:'4'});
  const old={owner,chainId:N.chainId,networkId:N.networkId,kind:'send',accountNumber:'12',timeoutHeight:'220',sequence:'3',state:'pending',txhash:'A'.repeat(64)};
  c.persist(owner,old);
  for(const [delay,count] of [[30,0],[120,0],[121,1],[130,10],[107520,107400]]){
    const effective=String(102+delay);
    s.height='102';
    Object.assign(s.policy.policy,{pending_change_kind:'POLICY_CHANGE_KIND_RECOVER_SIGNING',pending_signing_key_id:'3',pending_policy_version:'2',pending_effective_height:effective});
    s.policy.active_signing_key.inactive_from_height=effective;
    const w=c.cancellationWindow(owner,s);
    assert.deepEqual(w,{reviewHeight:'221',lastInclusionHeight:String(101+delay),overlap:count>0});
    assert.equal(Math.max(0,Number(w.lastInclusionHeight)-Number(w.reviewHeight)),count);
    assert.equal(c.canCancelPastPending(owner,s),false);
    if(count){
      s.height='220';assert.equal(c.canCancelPastPending(owner,s),false);
      s.height='221';assert.equal(c.canCancelPastPending(owner,s),true);
      assert.equal(c.cancellationWindow(owner,s),null);
      s.height=w.lastInclusionHeight;assert.throws(()=>c.canCancelPastPending(owner,s),/closed/);
    }
    assert.deepEqual(c.pending(owner),old);
  }
  s.height='9007199254740993';
  s.policy.policy.pending_effective_height=s.policy.active_signing_key.inactive_from_height='9007199254741000';
  c.persist(owner,{...old,timeoutHeight:'9007199254740994'});
  assert.deepEqual(c.cancellationWindow(owner,s),{reviewHeight:'9007199254740995',lastInclusionHeight:'9007199254740999',overlap:true});
});

test('archived receipt 404 means not found, other failures remain errors, no record is lost',async()=>{
  const {SignerChain}=await import('../src/signer-chain.js');
  const {c,map}=setup(true),hash='E'.repeat(64);
  const old={owner,chainId:N.chainId,networkId:N.networkId,state:'pending',txhash:hash};
  map.set(c.historyKey(owner),JSON.stringify([old]));
  for(const status of [404,500,502]){
    c.chain=new SignerChain(async(url,options)=>{
      assert.equal(options.method,'GET');assert.ok(url.endsWith('/'+hash));
      return Response.json({code:5,message:'not found'},{status});
    });
    if(status===404)assert.equal(await c.settleArchived(owner,hash),null);
    else await assert.rejects(c.settleArchived(owner,hash),{status});
    assert.deepEqual(c.unresolved(owner),[old]);
  }
});

test('checking an earlier delegation never confirms, signs or submits a new payment',async()=>{
  const hash='A'.repeat(64);
  for(const [response,state] of [
    [{txhash:hash,code:0,height:'42'},'confirmed'],
    [{txhash:hash,code:11,height:'42'},'failed'],
    [{txhash:hash,code:0,height:'0'},'pending'],
    [{txhash:'B'.repeat(64),code:0,height:'42'},'pending'],
    [null,'pending']
  ]){
    const {c,calls,chain}=setup();
    const previous={owner,chainId:tx().chainId,networkId:N.networkId,kind:'delegate',txhash:hash,state:'pending'};
    c.persist(owner,previous);
    c.receipt=()=>calls.push('receipt');
    const paths=[];
    chain.query=async path=>{paths.push(path);if(!response)throw Error('404');return {tx_response:response};};
    await assert.rejects(c.execute({transaction:tx(),wallet:'Keplr',onBroadcast:()=>calls.push('broadcast')},
      ()=>calls.push('classic')),e=>e.code==='PREVIOUS_TRANSACTION'&&e.previousTxhash===hash&&
        e.previousState===state&&!e.txhash&&/was not sent/.test(e.message));
    assert.deepEqual(paths,['/cosmos/tx/v1beta1/txs/'+hash]);
    assert.deepEqual(calls,[]);
    assert.deepEqual(c.pending(owner),state==='pending'?previous:null);
  }
});

test('classic account zero can be omitted and is checked and persisted as zero',async()=>{
  const {c,chain}=setup(),transaction=tx(),hash='D'.repeat(64);
  delete chain.state.info.account_number;
  await assert.rejects(c.execute({transaction,wallet:'Keplr'},guard=>guard('sign')),/Account state changed/);
  transaction.signerData.accountNumber='0';
  await c.execute({transaction,wallet:'Keplr'},async guard=>{
    const timeoutHeight=await guard('sign');
    await guard('broadcast',{timeoutHeight,sequence:'0',hash});
    return {tx_response:{code:0,txhash:hash.toLowerCase()}};
  });
  assert.equal(c.pending(owner).accountNumber,'0');
  chain.state.height='500';
  chain.query=async()=>{throw Error('not found');};
  await c.reconcile(owner,chain.state);
  assert.equal(c.pending(owner),null);
});

test('confirmed classic broadcast clears and continues for a different tx while still guarding identical, pending, failed and unknown broadcasts',async()=>{
  const hash1='1'.repeat(64),hash2='2'.repeat(64);
  const {c,chain}=setup();
  const baseQuery=chain.query.bind(chain);
  await c.execute({transaction:tx(),wallet:'Keplr'},async guard=>{
    const timeoutHeight=await guard('sign');
    await guard('broadcast',{timeoutHeight,sequence:'0',hash:hash1});
    return {tx_response:{code:0,txhash:hash1}};
  });
  assert.equal(c.pending(owner).broadcastAccepted,true);
  // Confirmed prior classic Send still blocks an identical Send retry when unsettled.
  chain.query=async(path,body,...rest)=>path==='/cosmos/tx/v1beta1/txs/'+hash1?{tx_response:{txhash:hash1,code:0,height:'42'}}:baseQuery(path,body,...rest);
  await assert.rejects(c.execute({transaction:tx(),wallet:'Keplr'},()=>assert.fail('duplicate send')),
    e=>e.code==='PREVIOUS_TRANSACTION'&&e.previousState==='confirmed'&&e.previousTxhash===hash1);
  assert.equal(c.pending(owner),null);
  // Confirmed prior classic Send allows a different follow-up tx (Delegate) to proceed cleanly.
  await c.execute({transaction:tx(),wallet:'Keplr'},async guard=>{
    const timeoutHeight=await guard('sign');
    await guard('broadcast',{timeoutHeight,sequence:'0',hash:hash1});
    return {tx_response:{code:0,txhash:hash1}};
  });
  let delegated=0;
  const delRes=await c.execute({transaction:delegation(),wallet:'Keplr'},async guard=>{
    delegated++;
    const timeoutHeight=await guard('sign');
    await guard('broadcast',{timeoutHeight,sequence:'0',hash:hash2});
    return {tx_response:{code:0,txhash:hash2}};
  });
  assert.equal(delegated,1);
  assert.equal(delRes.tx_response.txhash,hash2);
  assert.equal(c.pending(owner).txhash,hash2);
  // Failed prior classic tx still blocks a different follow-up tx.
  chain.query=async(path,body,...rest)=>path==='/cosmos/tx/v1beta1/txs/'+hash2?{tx_response:{txhash:hash2,code:11,height:'43'}}:baseQuery(path,body,...rest);
  await assert.rejects(c.execute({transaction:tx(),wallet:'Keplr'},()=>assert.fail('after failed')),
    e=>e.code==='PREVIOUS_TRANSACTION'&&e.previousState==='failed'&&e.previousTxhash===hash2);
  assert.equal(c.pending(owner),null);
  // Unknown broadcast outcome still blocks a different follow-up tx even after confirmation.
  const unknown=await c.execute({transaction:tx(),wallet:'Keplr'},async guard=>{
    const timeoutHeight=await guard('sign');
    await guard('broadcast',{timeoutHeight,sequence:'0',hash:hash1});
    throw Error('gateway 502');
  });
  assert.equal(unknown.broadcastUnknown,true);
  assert.equal(c.pending(owner).broadcastAccepted,undefined);
  chain.query=async(path,body,...rest)=>path==='/cosmos/tx/v1beta1/txs/'+hash1?{tx_response:{txhash:hash1,code:0,height:'44'}}:baseQuery(path,body,...rest);
  await assert.rejects(c.execute({transaction:delegation(),wallet:'Keplr'},()=>assert.fail('after unknown')),
    e=>e.code==='PREVIOUS_TRANSACTION'&&e.previousState==='confirmed'&&e.previousTxhash===hash1);
  assert.equal(c.pending(owner),null);
});
