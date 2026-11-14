import {secp256k1} from '@noble/curves/secp256k1.js';
import {sha256} from '@noble/hashes/sha2.js';
import {ripemd160} from '@noble/hashes/legacy.js';
import {b64} from '@dorafactory/pqcauth-core/bytes';
import {address} from './fixtures.mjs';
import {selectionKey, nameKey} from '../src/accounts.js';
import test from 'node:test';import assert from 'node:assert/strict';
import {SIGNER_CHANNEL,SIGNER_NETWORK as N} from '@dorafactory/pqcauth-sdk/signer-config';
import {wallet,fakeChain} from './fixtures.mjs';
import {SignerChain} from '@dorafactory/pqcauth-sdk/signer-chain';import {vaultKey} from '../src/vault.js';import {grantKey} from '../src/gateway.js';
const listeners={},saved={},windows=[];let seq=1;
const event=name=>({addListener:fn=>listeners[name]=fn});
globalThis.chrome={runtime:{getManifest:()=>({version:'0.1.22'}),id:'extension',getContexts:async()=>windows.map(w=>({tabId:w.id+100,windowId:w.id,documentUrl:w.url,frameId:0})),getURL:p=>'chrome-extension://extension/'+p,onMessageExternal:event('external'),onMessage:event('internal')},storage:{local:{setAccessLevel:async()=>{},get:async keys=>Object.fromEntries((Array.isArray(keys)?keys:[keys]).filter(k=>k in saved).map(k=>[k,saved[k]])),set:async v=>Object.assign(saved,v),remove:async k=>delete saved[k]}},windows:{create:async options=>{const id=seq++;windows.push({id,...options});return {id,tabs:[{id:id+100}]};},remove:async()=>{},onRemoved:event('windowRemoved')},tabs:{get:async()=>({url:N.origin+'/signer/'}),onRemoved:event('tabRemoved'),onUpdated:event('tabUpdated'),create:async()=>{}},action:{onClicked:event('click')}};
SignerChain.prototype.snapshot=async owner=>fakeChain(saved[vaultKey(owner)],false).snapshot();
SignerChain.prototype.query=async()=>({gas_info:{gas_used:'300000'}});
await import('../src/worker.js');
const from={origin:N.origin,url:N.origin+'/signer/',tab:{id:1},frameId:0,documentId:'doc1'};
const flush=()=>new Promise(r=>setTimeout(r,0));
function request(method='connect'){let response;const done=new Promise(resolve=>{listeners.external({channel:SIGNER_CHANNEL,method,args:wallet},from,r=>{response=r;resolve(r);});});return {done,get response(){return response;}};}
function ui(win){return {id:'extension',documentId:'approval-doc',url:win.url,frameId:0,tab:{id:win.id+100,windowId:win.id}};}
const internal=(op,win,extra={})=>new Promise(resolve=>listeners.internal({op,id:win.url.split('#')[1],...extra},ui(win),resolve));
test('actual worker grants only after popup completion; getAccount returns public metadata only',async()=>{
  const q=request();await flush();const win=windows.at(-1);const c=await internal('context',win);assert.equal(c.result.origin,N.origin);
  assert.equal(saved[grantKey(N.origin,wallet.owner)],undefined);
  const invoke=(action,args={})=>internal('keyring',win,{action,args});
  const password='synthetic-master-R8mQ2vK9xT4pN7zF6bW3jH5c';
  assert.equal((await invoke('setup',{password,confirm:password})).ok,true);
  assert.equal((await invoke('create')).ok,true);
  for(const role of ['signing','recovery']){const record=(await invoke('export',{role})).result;assert.equal((await invoke('import',{record})).ok,true);}
  assert.equal((await internal('finish',win)).ok,false,'old bypass completion is disabled');
  assert.equal((await invoke('connect')).ok,true);assert.equal((await q.done).ok,true);
  const r=await request('getAccount').done;assert.equal(JSON.stringify(r).includes('records'),false);assert.equal(saved[grantKey(N.origin,wallet.owner)],wallet.walletPublicKey);
});
test('actual worker cancels on requester navigation and rejects old popup response',async()=>{
  const q=request();await flush();const win=windows.at(-1);listeners.tabUpdated(1,{status:'loading'});assert.equal((await q.done).ok,false);assert.equal((await internal('finish',win)).ok,false);
});
test('actual worker cancels on closing popup, and rejects another concurrent approval',async()=>{
  const first=request();await flush();const win=windows.at(-1),second=request();assert.match((await second.done).error,/Another/);listeners.windowRemoved(win.id);assert.equal((await first.done).ok,false);
});
test('unapproved signing requests never open a popup',async()=>{
  delete saved[grantKey(N.origin,wallet.owner)];const before=windows.length;
  const r=await new Promise(resolve=>listeners.external({channel:SIGNER_CHANNEL,method:'sign',args:{...wallet,kind:'transfer'}},from,resolve));assert.equal(r.ok,false);assert.equal(windows.length,before);
});

test('actual worker advertises delegation support without reading or returning key material',async()=>{
  const before=windows.length;
  const r=await new Promise(resolve=>listeners.external({channel:SIGNER_CHANNEL,method:'ping',args:{}},from,resolve));
  assert.equal(r.ok,true);assert.equal(r.result.extensionVersion,'0.1.22');assert.ok(r.result.actions.includes('delegate'));
  assert.equal(windows.length,before);assert.equal(JSON.stringify(r).includes('records'),false);
});
test('actual external gateway accepts the delegation envelope and forwards all review fields',async()=>{
  saved[grantKey(N.origin,wallet.owner)]=wallet.walletPublicKey;
  const args={...wallet,kind:'delegate',validator:'doravaloper16yazemxnx6kk9gcv9wpujk6e27v78ttsjraq0z',amount:'1000000000000000000',memo:'Stake test'};
  const done=new Promise(resolve=>listeners.external({channel:SIGNER_CHANNEL,method:'sign',args},from,resolve));
  await flush();const win=windows.at(-1);const c=await internal('context',win);
  assert.deepEqual(c.result.request.args,args);
  await internal('reject',win);assert.equal((await done).ok,false);
});

test('two accounts keep grants and request-bound keys separate from manager selection',async()=>{
  const pubB=secp256k1.getPublicKey(new Uint8Array(32).fill(8));
  const walletB={owner:address(ripemd160(sha256(pubB))),walletPublicKey:b64(pubB)};
  saved[vaultKey(walletB.owner)]={owner:walletB.owner,signingPublicKey:'B signing',recoveryPublicKey:'B recovery',verified:{signing:true,recovery:true},records:{signing:{ct:'B ciphertext'}}};
  saved[selectionKey]=vaultKey(walletB.owner);saved[nameKey(walletB.owner)]='Staking';
  saved[grantKey(N.origin,wallet.owner)]=wallet.walletPublicKey;
  const sendArgs=(method,args)=>new Promise(resolve=>listeners.external({channel:SIGNER_CHANNEL,method,args},from,resolve));
  assert.equal((await sendArgs('getAccount',wallet)).result.owner,wallet.owner);
  assert.equal((await sendArgs('getAccount',walletB)).ok,false,'A permission must not grant B access');
  const connecting=sendArgs('connect',walletB);await flush();const win=windows.at(-1);
  assert.equal((await internal('context',win)).result.request.args.owner,walletB.owner);
  assert.equal((await internal('keyring',win,{action:'connect'})).ok,false,'unconverted account cannot connect');
  await internal('reject',win);assert.equal((await connecting).ok,false);
  saved[grantKey(N.origin,walletB.owner)]=walletB.walletPublicKey;
  assert.equal((await sendArgs('getAccount',walletB)).result.signingPublicKey,'B signing');
  assert.equal((await sendArgs('getAccount',{...walletB,walletPublicKey:wallet.walletPublicKey})).ok,false);
  delete saved[grantKey(N.origin,walletB.owner)];
  assert.equal((await sendArgs('getAccount',walletB)).ok,false);assert.equal((await sendArgs('getAccount',wallet)).ok,true);
  const signing=sendArgs('sign',{...wallet,kind:'transfer'});await flush();const signWindow=windows.at(-1);
  assert.equal((await internal('context',signWindow)).result.request.args.owner,wallet.owner);
  await internal('reject',signWindow);assert.equal((await signing).ok,false);
});

test('keyring control rejects webpages, wrong extension and closed documents',async()=>{
  const q=request();await flush();const win=windows.at(-1);
  for(const sender of [from,{...ui(win),id:'other'},{...ui(win),url:'chrome-extension://extension/unknown.html'},{...ui(win),url:'chrome-extension://extension/popup.html'}]){
    const reply=await new Promise(r=>listeners.internal({op:'keyring',action:'status'},sender,r));assert.equal(reply.ok,false);
  }
  const status=await internal('keyring',win,{action:'status'});assert.deepEqual(Object.keys(status.result).sort(),['epoch','exists','expires','hasSavedKeys','recoveryRequired','unlocked']);
  const denied=await internal('keyring',win,{action:'export',args:{owner:'another-owner',role:'signing'}});
  assert.equal(denied.result?.owner,wallet.owner,'request-bound owner overrides supplied account');
  await internal('reject',win);await q.done;
});
test('locked signer refuses private actions, and a sign request requires review before approval',async()=>{
  saved[grantKey(N.origin,wallet.owner)]=wallet.walletPublicKey;
  const done=new Promise(r=>listeners.external({channel:SIGNER_CHANNEL,method:'sign',args:{...wallet,kind:'transfer'}},from,r));await flush();const win=windows.at(-1);
  assert.equal((await internal('keyring',win,{action:'approve'})).ok,false);
  await internal('keyring',win,{action:'lock'});
  for(const action of ['prepare','approve','export'])assert.equal((await internal('keyring',win,{action,args:{role:'signing'}})).ok,false);
  await internal('reject',win);await done;
});
test('worker never returns private key material with review and requires unlocked session plus live grant to sign',async()=>{
  saved[grantKey(N.origin,wallet.owner)]=wallet.walletPublicKey;
  const done=new Promise(r=>listeners.external({channel:SIGNER_CHANNEL,method:'sign',args:{...wallet,kind:'register'}},from,r));await flush();const win=windows.at(-1);
  const invoke=(action,args={})=>internal('keyring',win,{action,args});
  assert.equal((await invoke('unlock',{password:'synthetic-master-R8mQ2vK9xT4pN7zF6bW3jH5c'})).ok,true);
  const review=await invoke('prepare');assert.equal(review.ok,true);assert.deepEqual(Object.keys(review.result),['plan']);assert.ok(!JSON.stringify(review).includes('secretKey'));
  await invoke('lock');assert.equal((await invoke('approve')).ok,false);
  await invoke('unlock',{password:'synthetic-master-R8mQ2vK9xT4pN7zF6bW3jH5c'});assert.equal((await invoke('prepare')).ok,true);
  delete saved[grantKey(N.origin,wallet.owner)];assert.match((await invoke('approve')).error,/revoked/);
  await internal('reject',win);assert.equal((await done).ok,false);
});
