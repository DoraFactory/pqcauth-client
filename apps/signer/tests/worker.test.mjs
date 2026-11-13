import test from 'node:test';import assert from 'node:assert/strict';
import {SIGNER_CHANNEL,SIGNER_NETWORK as N} from '@dorafactory/pqcauth-sdk/signer-config';
import {wallet} from './fixtures.mjs';import {vaultKey} from '../src/vault.js';import {grantKey} from '../src/gateway.js';
const listeners={},saved={},windows=[];let seq=1;
const event=name=>({addListener:fn=>listeners[name]=fn});
globalThis.chrome={runtime:{getManifest:()=>({version:'0.1.18'}),id:'extension',getContexts:async()=>windows.map(w=>({tabId:w.id+100,windowId:w.id,documentUrl:w.url,frameId:0})),getURL:p=>'chrome-extension://extension/'+p,onMessageExternal:event('external'),onMessage:event('internal')},storage:{local:{setAccessLevel:async()=>{},get:async keys=>Object.fromEntries((Array.isArray(keys)?keys:[keys]).filter(k=>k in saved).map(k=>[k,saved[k]])),set:async v=>Object.assign(saved,v),remove:async k=>delete saved[k]}},windows:{create:async options=>{const id=seq++;windows.push({id,...options});return {id,tabs:[{id:id+100}]};},remove:async()=>{},onRemoved:event('windowRemoved')},tabs:{get:async()=>({url:N.origin+'/signer/'}),onRemoved:event('tabRemoved'),onUpdated:event('tabUpdated'),create:async()=>{}},action:{onClicked:event('click')}};
await import('../src/worker.js');
const from={origin:N.origin,url:N.origin+'/signer/',tab:{id:1},frameId:0,documentId:'doc1'};
const flush=()=>new Promise(r=>setTimeout(r,0));
function request(method='connect'){let response;const done=new Promise(resolve=>{listeners.external({channel:SIGNER_CHANNEL,method,args:wallet},from,r=>{response=r;resolve(r);});});return {done,get response(){return response;}};}
function ui(win){return {id:'extension',documentId:'approval-doc',url:win.url,frameId:0,tab:{id:win.id+100,windowId:win.id}};}
const internal=(op,win,extra={})=>new Promise(resolve=>listeners.internal({op,id:win.url.split('#')[1],...extra},ui(win),resolve));
test('actual worker grants only after popup completion; getAccount returns public metadata only',async()=>{
  const q=request();await flush();const win=windows.at(-1);const c=await internal('context',win);assert.equal(c.result.origin,N.origin);
  assert.equal(saved[grantKey(N.origin,wallet.owner)],undefined);
  saved[vaultKey(wallet.owner)]={owner:wallet.owner,signingPublicKey:'public signing',recoveryPublicKey:'public recovery',verified:{signing:true,recovery:true},records:{signing:{ct:'secret ciphertext'}}};
  assert.equal((await internal('finish',win)).ok,true);assert.equal((await q.done).ok,true);
  const r=await request('getAccount').done;assert.equal(JSON.stringify(r).includes('ciphertext'),false);assert.equal(saved[grantKey(N.origin,wallet.owner)],wallet.walletPublicKey);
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
  assert.equal(r.ok,true);assert.equal(r.result.extensionVersion,'0.1.18');assert.ok(r.result.actions.includes('delegate'));
  assert.equal(windows.length,before);assert.equal(JSON.stringify(r).includes('ciphertext'),false);
});
test('actual external gateway accepts the delegation envelope and forwards all review fields',async()=>{
  saved[grantKey(N.origin,wallet.owner)]=wallet.walletPublicKey;
  const args={...wallet,kind:'delegate',validator:'doravaloper16yazemxnx6kk9gcv9wpujk6e27v78ttsjraq0z',amount:'1000000000000000000',memo:'Stake test'};
  const done=new Promise(resolve=>listeners.external({channel:SIGNER_CHANNEL,method:'sign',args},from,resolve));
  await flush();const win=windows.at(-1);const c=await internal('context',win);
  assert.deepEqual(c.result.request.args,args);
  await internal('reject',win);assert.equal((await done).ok,false);
});
