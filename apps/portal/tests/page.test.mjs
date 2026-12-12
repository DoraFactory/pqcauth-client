import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {readFileSync} from 'node:fs';
import Long from 'long';import {ml_dsa65} from '@noble/post-quantum/ml-dsa.js';import {secp256k1} from '@noble/curves/secp256k1.js';
import * as p from '@dorafactory/pqcauth-core/protocol';import * as bytes from '@dorafactory/pqcauth-core/bytes';import * as sdk from '@dorafactory/pqcauth-sdk';
import {ExplorerCoordinator,supportsCurrentSigner,assertSignerCapabilities} from '@dorafactory/pqcauth-sdk/explorer';
import {verifySignerResult} from '@dorafactory/pqcauth-sdk/signer-protocol';import {assertOperationAllowed,assertPlanState} from '@dorafactory/pqcauth-sdk/signer-chain';import {SIGNER_NETWORK as N} from '@dorafactory/pqcauth-sdk/signer-config';
import {generateVault} from '../../signer/src/vault.js';import {prepare,approve} from '../../signer/src/engine.js';import {wallet,owner,pub,classicSeed,fakeChain} from '../../signer/tests/fixtures.mjs';
const password='synthetic-page-password-R8mQ2vK9xT4pN7zF6bW3jH5c',vault=await generateVault(owner,password);vault.verified={signing:true,recovery:true};
const source=readFileSync(new URL('../src/app.js',import.meta.url),'utf8').replace(/^import[\s\S]*?;\n/gm,'');
const currentSigner={version:1,algorithms:[1,2],actions:['register','rotate','cancelRecovery'],backupVersions:[7,9],encryptedBackupVersions:[7,9],cancelRecoveryDuringPause:true,exportRequiresPassword:true};
function fixture({registered=false,capabilities=currentSigner,mutation,switched=false,rejected=false,missing=false,tamper=false,fetcher}={}){
  const nodes=new Map(),store=new Map(),events=new Map(),calls={pqc:0,keplr:0,broadcast:0,queries:0,connected:0},chain=fakeChain(vault,registered);let hash,chainFetcher;
  const node=id=>{if(!nodes.has(id))nodes.set(id,{textContent:'',children:[],replaceChildren(...nodes){this.children=nodes;},append(...nodes){this.children.push(...nodes);},hidden:false,disabled:false,open:false,showModal(){this.open=true;},close(){this.open=false;},click(){return this.onclick?.();}});return nodes.get(id);};
  chain.state.info.address=owner;
  const originalQuery=chain.query;chain.query=async(path,body,...options)=>{
    if(path.endsWith('/txs')){calls.broadcast++;hash=(await bytes.sha256(bytes.unb64(body.tx_bytes))).toUpperCase();return {tx_response:{code:0,txhash:hash}};}
    if(path.includes('/txs/')){calls.queries++;if(missing||!hash||!path.endsWith(hash))throw Error('not found');return {tx_response:{code:0,txhash:hash,height:'101'}};}
    return originalQuery(path,body,...options);
  };
  class Signer{async request(){return capabilities;}async connect(){calls.connected++;return vault;}async getAccount(){return vault;}async sign(intent){calls.pqc++;if(rejected)throw Error('User rejected');const prepared=await prepare(chain,intent,vault,password);const result=await approve(chain,prepared);if(tamper)result.bodyBytes=btoa('evil');return result;}}
  const ctx=vm.createContext({p,...bytes,...sdk,ml_dsa65,secp256k1,Long,verifySignerResult,ExplorerCoordinator,supportsCurrentSigner,assertSignerCapabilities,assertOperationAllowed,assertPlanState,N,Uint8Array,TextEncoder,TextDecoder,AbortSignal,crypto,
    fetch:fetcher,PqcSignerClient:Signer,SignerChain:class{constructor(fetch){chainFetcher=fetch;return chain;}},
    translate:s=>s,document:{documentElement:{lang:'en'},createElement:()=>({}),getElementById:node},setupLanguage(){},uiText:(id,s)=>node(id).textContent=s,
    localStorage:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},
    navigator:{language:'en',locks:{request:async(n,o,fn)=>fn({})}},window:{addEventListener:(name,f)=>events.set(name,f),keplr:{
      experimentalSuggestChain:async()=>{},enable:async()=>{},getKey:async()=>({bech32Address:owner,pubKey:pub,algo:'secp256k1'}),
      signDirect:async(c,o,doc)=>{calls.keplr++;if(switched)events.get('keplr_keystorechange')();if(mutation)mutation(doc);return {signed:doc,signature:{pub_key:{type:'tendermint/PubKeySecp256k1',value:bytes.b64(pub)},signature:bytes.b64(secp256k1.sign(p.directSignDoc(doc.bodyBytes,doc.authInfoBytes,c,String(doc.accountNumber)),classicSeed))}}}}},
  });vm.runInContext(source,ctx);
  return {node,calls,store,chain,fetch:(...args)=>chainFetcher(...args),run:s=>vm.runInContext(s,ctx),connect:async()=>{await node('wallet').onclick();await node('connect-signer').onclick();}};
}
test('portal sends RPC status through the fixed same-origin proxy without weakening CSP',async()=>{
  const calls=[],f=fixture({fetcher:async(...args)=>{calls.push(args);return {ok:true};}});
  const options={cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)};
  await f.fetch(N.rpc+'/status',options);
  assert.equal(calls[0][0],'/api/network-status');assert.equal(calls[0][1],options);
  await f.fetch('/rest/doravota/pqcauth/v1/params',{method:'GET'});
  assert.equal(calls[1][0],'/rest/doravota/pqcauth/v1/params');
  const server=readFileSync(new URL('../../playground/testnet-server.mjs',import.meta.url),'utf8');
  assert.match(server,/connect-src 'self';/);
  assert.match(server,/req\.method === 'GET' && req\.url === '\/api\/network-status'/);
});
test('actual portal registers through independent signer, checks Keplr, broadcasts once and shows receipt',async()=>{
  const f=fixture();await f.connect();await f.node('register').onclick();assert.deepEqual([f.calls.pqc,f.calls.keplr,f.calls.broadcast],[1,1,1]);assert.equal(f.node('result').textContent,'Transaction confirmed.');assert.ok(f.node('progress').open);assert.equal(f.store.size,0);
});
test('actual portal transfer refuses modified PQC bytes before Keplr',async()=>{const f=fixture({registered:true,tamper:true});await f.connect();await f.node('transfer').onclick();assert.equal(f.calls.keplr,0);assert.equal(f.calls.broadcast,0);assert.match(f.node('progress-detail').textContent,/modified/);});
test('wallet byte mutation, account switch and PQC rejection never broadcast',async()=>{
  for(const options of [{mutation:d=>d.bodyBytes[0]^=1},{switched:true},{rejected:true}]){const f=fixture({registered:true,...options});await f.connect();await f.node('transfer').onclick();assert.equal(f.calls.broadcast,0);assert.equal(f.node('progress-title').textContent,'Operation stopped');}
});
test('pending receipt survives refresh and repeated click does not sign or broadcast again',async t=>{
  // Keep the entire receipt retry loop, skipping only the wait between polls.
  const timer = globalThis.setTimeout;
  t.mock.method(globalThis,'setTimeout',(fn,ms,...args)=>timer(fn,ms===1500?0:ms,...args));
  const f=fixture({registered:true,missing:true});await f.connect();await f.node('transfer').onclick();assert.equal(f.calls.broadcast,1);assert.equal(f.store.size,1);await f.node('refresh').onclick();await f.node('transfer').onclick();assert.equal(f.calls.broadcast,1);assert.equal(f.calls.pqc,1);
});
test('protection toggles use signer and Keplr through the actual page',async()=>{
  for(const kind of ['disable','enable']){const f=fixture({registered:true});if(kind==='enable')f.chain.state.policy.policy.self_enforced=false;await f.connect();await f.node(kind).onclick();assert.equal(f.calls.broadcast,1);}
});
test('portal source has no backup, password, storage vault or private signing imports',()=>{
  assert.doesNotMatch(source,/sealSeed|openSeed|\.secretKey|\.keygen\(|type=.password|vaultKey/);
});
test('portal ships its own responsive layout rather than relying on popup primitives',()=>{
  const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
  const build=readFileSync(new URL('../scripts/build.mjs',import.meta.url),'utf8');
  const css=readFileSync(new URL('../src/style.css',import.meta.url),'utf8');
  const server=readFileSync(new URL('../../playground/testnet-server.mjs',import.meta.url),'utf8');
  assert.match(html,/href="base.css"/);assert.match(html,/href="style.css"/);
  assert.match(build,/copyFile\('src\/style.css','dist\/style.css'\)/);
  assert.match(server,/\['\/signer\/base.css', 'base.css'\]/);
  assert.match(css,/header img\{[^}]*width:180px/);
  assert.match(css,/@media\(max-width:600px\)/);
});

test('portal stops a legacy signer for either registered SLH role before PQC or Keplr approval',async()=>{
  const rotation=JSON.parse(readFileSync(new URL('../../../packages/core/tests/rotate-recovery-transaction.json',import.meta.url)));
  const slhKeys={signing:rotation.activeSigningPublicKey,recovery:rotation.tx.body.messages[0].new_public_key};
  for(const role of ['signing','recovery']){
    const f=fixture({registered:true,capabilities:{version:1}});await f.connect();
    f.chain.setRegistered({...vault,[role+'Algorithm']:2,[role+'PublicKey']:slhKeys[role]});
    f.chain.state.params.params={slh_verification_gas_floor:'1800'};
    await f.node('transfer').onclick();
    assert.match(f.node('progress-detail').textContent,/Update PQC Signer/);
    assert.deepEqual([f.calls.pqc,f.calls.keplr,f.calls.broadcast],[0,0,0]);
  }
});

test('portal only offers cancellation for a pending recovery and submits the reviewed transaction once',async()=>{
  const f=fixture({registered:true}),{policy,active_signing_key}=f.chain.state.policy;
  await f.connect();
  assert.equal(f.node('cancelRecovery').hidden,true);
  Object.assign(policy,{pending_change_kind:'POLICY_CHANGE_KIND_RECOVER_SIGNING',pending_signing_key_id:'3',
    pending_policy_version:'2',pending_effective_height:'110'});
  active_signing_key.inactive_from_height='110';
  await f.node('refresh').onclick();
  assert.equal(f.node('cancelRecovery').hidden,false);
  assert.equal(f.node('cancelRecovery').disabled,false);
  assert.equal(f.node('transfer').disabled,true);
  await f.node('cancelRecovery').onclick();
  assert.deepEqual([f.calls.pqc,f.calls.keplr,f.calls.broadcast],[1,1,1]);
  assert.equal(f.node('result').textContent,'Transaction confirmed.');
});

test('an expired consumed payment cannot hide urgent cancellation in Portal or be resubmitted',async()=>{
  const f=fixture({registered:true}),s=f.chain.state;
  await f.connect();
  s.params.effective_emergency_mode='EMERGENCY_MODE_PAUSE_PQC_TRANSACTIONS';
  Object.assign(s.policy.policy,{pending_change_kind:'POLICY_CHANGE_KIND_RECOVER_SIGNING',pending_signing_key_id:'3',pending_policy_version:'2',pending_effective_height:'110'});
  s.policy.active_signing_key.inactive_from_height='110';
  const record={owner,chainId:N.chainId,networkId:N.networkId,state:'pending',txhash:'A'.repeat(64),accountNumber:'12',sequence:'0',timeoutHeight:'100',kind:'send'};
  const key=bytes.storageKey(N.chainId,owner,'pending');
  f.store.set(key,JSON.stringify(record));s.info.sequence='1';
  await f.node('refresh').onclick();
  assert.equal(f.node('cancelRecovery').disabled,true);
  assert.match(f.node('cancel-window').textContent,/block 101.*block 109/);
  s.height='101';await f.node('refresh').onclick();
  assert.equal(f.node('cancel-window').textContent,'');
  assert.equal(f.node('operations').hidden,false);assert.equal(f.node('cancelRecovery').disabled,false);
  assert.equal(f.node('transfer').disabled,true);assert.equal(f.node('rotate').disabled,true);
  await f.node('cancelRecovery').onclick();
  assert.deepEqual([f.calls.pqc,f.calls.keplr,f.calls.broadcast],[1,1,1]);
  assert.equal(f.store.has(key),false);
  assert.equal(f.node('history').hidden,false);
  assert.equal(f.node('history-list').children[0].textContent,record.txhash);
  for(const status of [404,503]){
    f.chain.query=async()=>{throw Object.assign(Error('proxy'),{status});};
    await f.node('history-list').children[1].onclick();
    assert.equal(f.node('history').hidden,false);
    assert.match(f.node('progress-detail').textContent,status===404?/No receipt yet/:/Could not verify/);
    assert.equal(f.calls.broadcast,1);
  }
  f.chain.query=async path=>{assert.ok(path.endsWith(record.txhash));return {tx_response:{txhash:record.txhash,code:5,height:'100'}};};
  await f.node('history-list').children[1].onclick();
  assert.equal(f.node('history').hidden,true);
  assert.equal(f.node('progress-title').textContent,'Transaction failed on-chain.');
  assert.equal(f.calls.broadcast,1);
});

test('portal puts the upgrade explanation in the foreground before legacy onboarding or rotation',async()=>{
  for(const registered of [false,true]){
    const f=fixture({registered,capabilities:{version:1,algorithms:[1,2],actions:['cancelRecovery','register','rotate']}});
    await f.connect();
    assert.equal(f.node('update').hidden,false);
    assert.equal(f.calls.connected,Number(registered));
    if(registered)await f.node('rotate').onclick();
    else assert.equal(f.node('operations').hidden,true);
    assert.equal(f.node('progress').open,true);
    assert.equal(f.node('progress-title').textContent,'Update PQC Signer');
    assert.match(f.node('progress-detail').textContent,/backup protections/);
    assert.deepEqual([f.calls.pqc,f.calls.keplr,f.calls.broadcast],[0,0,0]);
  }
});

test('portal displays chain availability and warns when expiry leaves no cancellation block',async()=>{
  const f=fixture({registered:true}),s=f.chain.state;
  await f.connect();
  assert.match(f.node('network-algorithms').textContent,/not enabled/);
  Object.assign(s.policy.policy,{pending_change_kind:'POLICY_CHANGE_KIND_RECOVER_SIGNING',pending_signing_key_id:'3',pending_policy_version:'2',pending_effective_height:'222'});
  s.policy.active_signing_key.inactive_from_height='222';
  s.height='102';s.info.sequence='1';s.slhEnabled=true;
  const r={owner,chainId:N.chainId,networkId:N.networkId,state:'pending',txhash:'A'.repeat(64),accountNumber:'12',sequence:'0',timeoutHeight:'220',kind:'send'};
  f.store.set(bytes.storageKey(N.chainId,owner,'pending'),JSON.stringify(r));
  await f.node('refresh').onclick();
  assert.match(f.node('network-algorithms').textContent,/Available on this chain/);
  assert.match(f.node('cancel-window').textContent,/Check the original receipt now/);
  assert.equal(f.node('cancelRecovery').disabled,true);
  assert.equal(f.calls.broadcast,0);
});
