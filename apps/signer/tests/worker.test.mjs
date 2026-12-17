import {consentKey,revision,isCurrent} from '../src/legal.js';
const consent=()=>({agreed:true,checkedAt:Date.now(),revision});
import {secp256k1} from '@noble/curves/secp256k1.js';
import {sha256} from '@noble/hashes/sha2.js';
import {ripemd160} from '@noble/hashes/legacy.js';
import {b64} from '@dorafactory/pqcauth-core/bytes';
import {address} from './fixtures.mjs';
import {selectionKey, nameKey} from '../src/accounts.js';
import test from 'node:test';import assert from 'node:assert/strict';
import {SIGNER_CHANNEL,SIGNER_NETWORK as N} from '@dorafactory/pqcauth-sdk/signer-config';
import {wallet,fakeChain,oldPasswordVault} from './fixtures.mjs';
import {SignerChain} from '@dorafactory/pqcauth-sdk/signer-chain';import {vaultKey} from '../src/vault.js';import {grantKey} from '../src/gateway.js';
const listeners={},saved={},windows=[],extraContexts=[];let seq=1;
const event=name=>({addListener:fn=>listeners[name]=fn});
globalThis.chrome={runtime:{getManifest:()=>({version:'0.1.22'}),id:'extension',getContexts:async(filter={})=>[...windows.map(w=>({contextType:'TAB',documentId:'approval-doc-'+w.id,tabId:w.id+100,windowId:w.id,documentUrl:w.url,frameId:0})),...extraContexts].filter(c=>(!filter.documentIds||filter.documentIds.includes(c.documentId))&&(!filter.documentUrls||filter.documentUrls.includes(c.documentUrl))&&(!filter.contextTypes||filter.contextTypes.includes(c.contextType))),getURL:p=>'chrome-extension://extension/'+p,onMessageExternal:event('external'),onMessage:event('internal')},storage:{local:{setAccessLevel:async()=>{},get:async keys=>Object.fromEntries((keys===null?Object.keys(saved):Array.isArray(keys)?keys:[keys]).filter(k=>k in saved).map(k=>[k,saved[k]])),set:async v=>Object.assign(saved,v),remove:async keys=>{for(const k of [].concat(keys))delete saved[k];}}},windows:{create:async options=>{const id=seq++;windows.push({id,...options});return {id,tabs:[{id:id+100}]};},remove:async()=>{},onRemoved:event('windowRemoved')},tabs:{get:async()=>({url:N.origin+'/signer/'}),onRemoved:event('tabRemoved'),onUpdated:event('tabUpdated'),onReplaced:event('tabReplaced'),create:async()=>{}},action:{onClicked:event('click')}};
SignerChain.prototype.snapshot=async owner=>fakeChain(saved[vaultKey(owner)],false).snapshot();
SignerChain.prototype.query=async()=>({gas_info:{gas_used:'300000'}});
await import('../src/worker.js');
const from={origin:N.origin,url:N.origin+'/signer/',tab:{id:1},frameId:0,documentId:'doc1'};
const flush=()=>new Promise(r=>setTimeout(r,0));
function request(method='connect'){let response;const done=new Promise(resolve=>{listeners.external({channel:SIGNER_CHANNEL,method,args:wallet},from,r=>{response=r;resolve(r);});});return {done,get response(){return response;}};}
function ui(win){return {id:'extension',documentId:'approval-doc-'+win.id,url:win.url,frameId:0,tab:{id:win.id+100,windowId:win.id}};}
const internal=(op,win,extra={})=>new Promise(resolve=>listeners.internal({op,id:win.url.split('#')[1],...extra},ui(win),resolve));
test('actual worker grants only after popup completion; getAccount returns public metadata only',async()=>{
  const ticket=await request('startConnect').done;
  const poll=()=>new Promise(resolve=>listeners.external({channel:SIGNER_CHANNEL,method:'connectionStatus',args:{requestId:ticket.result.requestId}},from,resolve));
  assert.deepEqual((await poll()).result,{pending:true});
  await flush();const win=windows.at(-1);const c=await internal('context',win);assert.equal(c.result.origin,N.origin);
  assert.equal(saved[grantKey(N.origin,wallet.owner)],undefined);
  const invoke=(action,args={})=>internal('keyring',win,{action,args});
  const password='synthetic-master-R8mQ2vK9xT4pN7zF6bW3jH5c';
  assert.equal((await invoke('setup',{password,confirm:password})).ok,false);
  for(const action of ['create','restartDraft','verifyRestore','saveRestore','import','migrate','rotationBackup'])
    assert.match((await invoke(action)).error,/accept the current terms/);
  for(const args of [{...consent(),agreed:false},{...consent(),revision:'old'},{...consent(),checkedAt:0}])
    assert.equal((await invoke('acceptLegal',args)).ok,false);
  assert.equal(saved[consentKey],undefined);
  const agreed=await invoke('acceptLegal',consent());
  assert.equal(isCurrent(agreed.result),true);
  assert.deepEqual(saved[consentKey],agreed.result);
  assert.equal((await invoke('setup',{password,confirm:password})).ok,true);
  assert.equal((await invoke('create',{name:'   '})).ok,false);
  assert.equal(saved[vaultKey(wallet.owner)],undefined);
  assert.equal((await invoke('create',{name:' Daily '})).ok,true);
  assert.equal(saved[nameKey(wallet.owner)],'Daily');
  for(const role of ['signing','recovery']){const record=(await invoke('export',{role,backupPassword:password})).result;assert.equal(record.v,7);assert.equal((await invoke('import',{record,password})).ok,true);}
  assert.equal((await internal('finish',win)).ok,false,'old bypass completion is disabled');
  const now=Date.now;
  try {
    const start=now();
    Date.now=()=>start+240000;
    assert.equal((await invoke('activity')).ok,true);
    Date.now=()=>start+310000;
    assert.deepEqual((await poll()).result,{pending:true});
    assert.equal((await invoke('connect')).ok,true);
    const approved=await poll();
    assert.equal(approved.result.account.owner,wallet.owner);
    assert.equal(JSON.stringify(approved).includes('records'),false);
  } finally { Date.now=now; }
  const r=await request('getAccount').done;assert.equal(JSON.stringify(r).includes('records'),false);assert.equal(saved[grantKey(N.origin,wallet.owner)],wallet.walletPublicKey);
});
test('actual worker cancels on requester navigation and rejects old popup response',async()=>{
  const q=request();await flush();const win=windows.at(-1);listeners.tabUpdated(1,{status:'loading'});assert.equal((await q.done).ok,false);assert.equal((await internal('finish',win)).ok,false);
});
test('tab navigation and closure during initial storage lookup cancel admission before opening a window',async()=>{
  const original=chrome.storage.local.get;
  try{
    for(const cancel of [()=>listeners.tabUpdated(from.tab.id,{status:'loading'}),()=>listeners.tabRemoved(from.tab.id),()=>listeners.tabReplaced(10,from.tab.id)]){
      const read=Promise.withResolvers(),resume=Promise.withResolvers();
      chrome.storage.local.get=async keys=>{read.resolve();await resume.promise;return original(keys);};
      const before=windows.length,pending=request();
      await read.promise;cancel();resume.resolve();
      assert.equal((await pending.done).ok,false);
      assert.equal(windows.length,before);
    }
  }finally{chrome.storage.local.get=original;}
});
test('a closed approval cannot resume an unlock from its old document',async()=>{
  const pending=request();await flush();const win=windows.at(-1);
  await internal('keyring',win,{action:'lock'});
  await internal('reject',win);await pending.done;
  const stale=await internal('keyring',win,{action:'unlock',args:{password:'synthetic-master-R8mQ2vK9xT4pN7zF6bW3jH5c'}});
  assert.equal(stale.ok,false);
  assert.equal((await internal('keyring',win,{action:'status'})).result.unlocked,false);
  const fresh=request();await flush();const current=windows.at(-1);
  assert.equal((await internal('keyring',current,{action:'unlock',args:{password:'synthetic-master-R8mQ2vK9xT4pN7zF6bW3jH5c'}})).ok,true);
  await internal('reject',current);await fresh.done;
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
  assert.deepEqual(r.result.backupVersions,[2,4,5,6,7,8,9]);
  assert.deepEqual(r.result.encryptedBackupVersions,[7,9]);
  assert.equal(r.result.cancelRecoveryDuringPause,true);
  assert.equal(r.result.exportRequiresPassword,true);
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

test('two accounts keep grants and request-bound keys separate from manager selection',async t=>{
  const before=structuredClone(saved);
  t.after(()=>{for(const key of Object.keys(saved))delete saved[key];Object.assign(saved,before);});
  saved[vaultKey(wallet.owner)]={owner:wallet.owner,signingPublicKey:'A signing',recoveryPublicKey:'A recovery',verified:{signing:true,recovery:true},records:{signing:{ct:'A ciphertext'}}};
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
  const status=await internal('keyring',win,{action:'status'});assert.deepEqual(Object.keys(status.result).sort(),['epoch','exists','expires','hasSavedKeys','pendingRequest','recoveryRequired','unlocked']);
  const denied=await internal('keyring',win,{action:'export',args:{owner:'another-owner',role:'signing',backupPassword:'synthetic-master-R8mQ2vK9xT4pN7zF6bW3jH5c'}});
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
  assert.equal((await invoke('prepare')).ok,false);
  const review=await invoke('prepare',{allowFeeSimulation:true});assert.equal(review.ok,true);assert.deepEqual(Object.keys(review.result),['plan']);assert.ok(!JSON.stringify(review).includes('secretKey'));
  await invoke('lock');assert.equal((await invoke('approve')).ok,false);
  assert.equal((await done).ok,false);
  assert.equal((await invoke('unlock',{password:'synthetic-master-R8mQ2vK9xT4pN7zF6bW3jH5c'})).ok,false);
  const retry=new Promise(r=>listeners.external({channel:SIGNER_CHANNEL,method:'sign',args:{...wallet,kind:'register'}},from,r));await flush();
  const next=windows.at(-1),again=(action,args={})=>internal('keyring',next,{action,args});
  await again('unlock',{password:'synthetic-master-R8mQ2vK9xT4pN7zF6bW3jH5c'});
  assert.equal((await again('prepare',{allowFeeSimulation:true})).ok,true);
  delete saved[grantKey(N.origin,wallet.owner)];assert.match((await again('approve')).error,/revoked/);
  await internal('reject',next);assert.equal((await retry).ok,false);
});

test('actual worker verifies registered backup before setup and saves only after local password creation',async()=>{
  const original=structuredClone(saved),snapshot=SignerChain.prototype.snapshot,query=SignerChain.prototype.query;
  const legacy=await oldPasswordVault();
  const prior=request();await flush();await internal('keyring',windows.at(-1),{action:'lock'});await prior.done;
  const q=request();await flush();const win=windows.at(-1);
  const invoke=(action,args={})=>internal('keyring',win,{action,args});
  try{
    for(const k of Object.keys(saved))delete saved[k];
    SignerChain.prototype.snapshot=async()=>fakeChain(legacy,true).snapshot();
    SignerChain.prototype.query=async()=>({key:{owner:wallet.owner,key_id:'2',role:'KEY_ROLE_RECOVERY',status:'KEY_STATUS_LIVE',algorithm:'ALGORITHM_ML_DSA_65',public_key:legacy.recoveryPublicKey}});
    assert.equal((await invoke('status')).result.exists,false);
    assert.equal((await invoke('acceptLegal',consent())).ok,true);
    const beforeVerify=structuredClone(saved);
    const wrong=await invoke('verifyRestore',{record:legacy.records.signing,password:'wrong'});assert.equal(wrong.ok,false);assert.deepEqual(saved,beforeVerify);
    const checked=await invoke('verifyRestore',{record:legacy.records.signing,password:'old-password'});assert.deepEqual(checked,{ok:true,result:true});assert.deepEqual(saved,beforeVerify);
    assert.equal((await invoke('saveRestore')).ok,false,'cannot save without an unlocked root');
    const password='q7!Rm2@Vx9#Lp4z';assert.equal((await invoke('setup',{password,confirm:password})).ok,true);
    const imported=await invoke('saveRestore',{name:'Cold account'});assert.equal(saved[nameKey(wallet.owner)],'Cold account');assert.equal(imported.ok,true);assert.equal(imported.result.signingPublicKey,legacy.signingPublicKey);
    assert.deepEqual(imported,await invoke('accountView'));assert.equal(imported.result.records.signing.v,3);assert.equal(JSON.stringify(imported).includes('old-password'),false);
    assert.equal((await invoke('saveRestore')).ok,false,'cannot consume staged restoration twice');
    await invoke('lock');
  }finally{
    await internal('reject',win);await q.done;
    for(const k of Object.keys(saved))delete saved[k];Object.assign(saved,original);
    SignerChain.prototype.snapshot=snapshot;SignerChain.prototype.query=query;
  }
});


test('toolbar popup without tab or document metadata can read status and unlock through live POPUP context',async()=>{
  const url=chrome.runtime.getURL('popup.html'),origin='chrome-extension://extension';
  const sender={id:'extension',url,origin};
  const context={contextType:'POPUP',documentId:'toolbar-doc',documentUrl:url,documentOrigin:origin,tabId:-1,windowId:-1,frameId:0};
  const invoke=(action,args={})=>new Promise(r=>listeners.internal({op:'keyring',action,args},sender,r));
  extraContexts.push(context);
  try{
    await invoke('lock');const status=await invoke('status');assert.equal(status.ok,true);assert.equal(status.result.exists,true);
    const documented=await new Promise(r=>listeners.internal({op:'keyring',action:'status'},{...sender,documentId:'toolbar-doc',frameId:0},r));assert.equal(documented.ok,true);
    assert.equal((await invoke('unlock',{password:'synthetic-master-R8mQ2vK9xT4pN7zF6bW3jH5c'})).ok,true);
    assert.equal((await invoke('status')).result.unlocked,true);
    for(const action of ['connect','prepare','approve','create','verifyRestore','saveRestore'])assert.equal((await invoke(action,{owner:wallet.owner})).ok,false,'toolbar is not an approval window');
    await invoke('lock');
    assert.equal((await invoke('export',{owner:wallet.owner,role:'signing'})).ok,false);
    extraContexts.pop();assert.equal((await invoke('status')).ok,false,'closed popup must fail');
  }finally{extraContexts.length=0;}
});
test('toolbar compatibility never accepts webpages, missing origin, frames, tabs or missing approval identity',async()=>{
  const url=chrome.runtime.getURL('popup.html'),origin='chrome-extension://extension';
  const base={id:'extension',url,origin};
  extraContexts.push({contextType:'POPUP',documentId:'toolbar-doc',documentUrl:url,documentOrigin:origin,tabId:-1,windowId:-1,frameId:0});
  try{
    for(const sender of [from,{...base,id:'other'},{...base,origin:undefined},{...base,origin:'https://example.com'},
      {...base,documentId:''},{...base,documentId:'stale-doc'},{...base,frameId:1},{...base,tab:{id:1}},
      {...base,url:chrome.runtime.getURL('approve.html')+'#request'},{...base,url:chrome.runtime.getURL('manager.html')},
      {...base,url:url+'?unexpected'},{...base,url:undefined}]){
      const reply=await new Promise(r=>listeners.internal({op:'keyring',action:'status'},sender,r));assert.equal(reply.ok,false);
    }
    for(const change of [{contextType:'TAB'},{contextType:'SIDE_PANEL'},{frameId:1},{tabId:10},{documentId:''},{documentOrigin:'https://example.com'}]){
      const original={...extraContexts[0]};Object.assign(extraContexts[0],change);
      const reply=await new Promise(r=>listeners.internal({op:'keyring',action:'status'},base,r));assert.equal(reply.ok,false);
      extraContexts[0]=original;
    }
  }finally{extraContexts.length=0;}
});


test('worker close discards temporary recovery and restart cannot bypass fresh registered-state checks',async()=>{
  const pub=secp256k1.getPublicKey(new Uint8Array(32).fill(17)),account={owner:address(ripemd160(sha256(pub))),walletPublicKey:b64(pub)};
  const begin=()=>{const done=new Promise(resolve=>listeners.external({channel:SIGNER_CHANNEL,method:'connect',args:account},from,resolve));return done;};
  let done=begin();await flush();let win=windows.at(-1);
  const invoke=(action,args={})=>internal('keyring',win,{action,args});
  await invoke('unlock',{password:'synthetic-master-R8mQ2vK9xT4pN7zF6bW3jH5c'});
  const created=await invoke('create',{name:'Validator'});assert.equal(created.ok,true);assert.equal(created.result.recoveryAvailable,true);assert.equal(saved[vaultKey(account.owner)].records.recovery,undefined);
  const original=created.result.signingPublicKey;
  listeners.windowRemoved(win.id);assert.equal((await done).ok,false);
  done=begin();await flush();win=windows.at(-1);
  assert.equal((await invoke('accountView')).result.recoveryAvailable,false);assert.equal((await invoke('export',{role:'recovery'})).ok,false);
  assert.equal((await invoke('restartDraft',{signingPublicKey:original})).ok,false);
  const snapshot=SignerChain.prototype.snapshot;
  try{
    SignerChain.prototype.snapshot=async()=>fakeChain(saved[vaultKey(account.owner)],true).snapshot();
    const denied=await invoke('restartDraft',{confirm:true,signingPublicKey:original});assert.equal(denied.ok,false);assert.match(denied.error,/registered/);
    assert.equal(saved[vaultKey(account.owner)].signingPublicKey,original);
  }finally{SignerChain.prototype.snapshot=snapshot;}
  const restarted=await invoke('restartDraft',{confirm:true,signingPublicKey:original});assert.equal(restarted.ok,true);assert.notEqual(restarted.result.signingPublicKey,original);assert.equal(saved[vaultKey(account.owner)].records.recovery,undefined);
  await internal('reject',win);await done;
});
test('closing a request during its account write cannot resurrect temporary recovery state',async()=>{
  const pub=secp256k1.getPublicKey(new Uint8Array(32).fill(18)),account={owner:address(ripemd160(sha256(pub))),walletPublicKey:b64(pub)};
  const begin=()=>new Promise(resolve=>listeners.external({channel:SIGNER_CHANNEL,method:'connect',args:account},from,resolve));
  let done=begin();await flush();let win=windows.at(-1);const set=chrome.storage.local.set;
  try{
    chrome.storage.local.set=async values=>{await set(values);if(values[vaultKey(account.owner)])listeners.windowRemoved(win.id);};
    assert.equal((await internal('keyring',win,{action:'create',args:{name:'Interrupted'}})).ok,false);assert.equal((await done).ok,false);
  }finally{chrome.storage.local.set=set;}
  done=begin();await flush();win=windows.at(-1);
  const view=await internal('keyring',win,{action:'accountView'});assert.equal(view.ok,true);assert.equal(view.result.recoveryAvailable,false);assert.equal(view.result.records.recovery,undefined);
  await internal('reject',win);await done;
});

test('removal is local, unlocked, confirmed, and bound to the saved signing key',async()=>{
  const sender={id:'extension',documentId:'remove-manager',url:chrome.runtime.getURL('manager.html'),frameId:0};
  extraContexts.push({...sender,documentUrl:sender.url});
  const invoke=(action,args={})=>new Promise(resolve=>listeners.internal({op:'keyring',action,args},sender,resolve));
  const owner=wallet.owner,key=vaultKey(owner),name=nameKey(owner),grant=grantKey(N.origin,owner),stage='keyring:staged:'+key;
  const other=address(new Uint8Array(20).fill(61)),otherKey=vaultKey(other);
  const args={owner,confirm:true,signingPublicKey:'selected-test-key'};
  try {
    Object.assign(saved,{[key]:{owner,signingPublicKey:args.signingPublicKey,records:{signing:{v:3}}},[name]:'Local name',[grant]:'grant',[stage]:'partial',[selectionKey]:key,[otherKey]:'keep'});
    await invoke('lock');
    assert.equal((await invoke('removeAccount',args)).ok,false);
    assert.equal((await invoke('unlock',{password:'synthetic-master-R8mQ2vK9xT4pN7zF6bW3jH5c'})).ok,true);
    assert.equal((await invoke('removeAccount',{...args,confirm:false})).ok,false);
    assert.equal((await invoke('removeAccount',{...args,signingPublicKey:'stale'})).ok,false);
    const pending=request();await flush();
    assert.equal((await invoke('removeAccount',args)).ok,false);
    const win=windows.at(-1);
    assert.equal((await internal('keyring',win,{action:'removeAccount',args})).ok,false);
    await internal('reject',win);await pending.done;
    assert.equal((await invoke('removeAccount',args)).ok,true);
    for(const k of [key,name,grant,stage,selectionKey])assert.equal(saved[k],undefined);
    assert.equal(saved[otherKey],'keep');assert.equal((await invoke('status')).result.exists,true);
  } finally {extraContexts.pop();}
});

test('a rejected popup opens the same approval in a tab and rejection closes only that tab',async()=>{
  const createWindow=chrome.windows.create,createTab=chrome.tabs.create,removeTab=chrome.tabs.remove,removeWindow=chrome.windows.remove;
  const closedTabs=[],closedWindows=[];
  let fallback;
  try {
    chrome.windows.create=async()=>{throw Error('Window unavailable');};
    chrome.tabs.create=async options=>{fallback={...options,id:814,windowId:714};return fallback;};
    chrome.tabs.remove=async id=>{closedTabs.push(id);};
    chrome.windows.remove=async id=>{closedWindows.push(id);};
    const q=request();await flush();
    assert.equal(fallback.active,true);
    const sender={id:'extension',documentId:'fallback-doc',frameId:0,url:fallback.url,tab:{id:fallback.id,windowId:fallback.windowId}};
    extraContexts.push({documentId:sender.documentId,frameId:0,tabId:fallback.id,windowId:fallback.windowId,documentUrl:fallback.url});
    const invoke=op=>new Promise(resolve=>listeners.internal({op,id:fallback.url.split('#')[1]},sender,resolve));
    assert.equal((await invoke('context')).ok,true);
    await invoke('reject');assert.equal((await q.done).ok,false);
    assert.deepEqual(closedTabs,[814]);assert.deepEqual(closedWindows,[]);
  }finally{
    chrome.windows.create=createWindow;chrome.windows.remove=removeWindow;chrome.tabs.create=createTab;chrome.tabs.remove=removeTab;
    const i=extraContexts.findIndex(c=>c.documentId==='fallback-doc');if(i>=0)extraContexts.splice(i,1);
  }
});

test('manual rotation sync checks both chain keys and pending height before activation',async()=>{
 const owner=wallet.owner, key=vaultKey(owner), previous=saved[key];
 const sender={id:'extension',documentId:'sync-manager',url:chrome.runtime.getURL('manager.html'),frameId:0};
 extraContexts.push({...sender,documentUrl:sender.url});
 const snapshot=SignerChain.prototype.snapshot,query=SignerChain.prototype.query;
 const invoke=(action,args)=>new Promise(resolve=>listeners.internal({op:'keyring',action,args},sender,resolve));
 try{
  await invoke('unlock',{password:'synthetic-master-R8mQ2vK9xT4pN7zF6bW3jH5c'});
  const draft={verified:true,publicKey:'replacement',record:{v:3}};
  const recoveryPublicKey=b64(new Uint8Array(1952).fill(1));
  saved[key]={owner,signingPublicKey:'current',recoveryPublicKey,records:{signing:{v:3}},rotation:draft};
  const policy={active_signing_key:{algorithm:'ALGORITHM_ML_DSA_65',public_key:'current'},policy:{recovery_key_id:'2',pending_effective_height:'0'}};
  let recovery=b64(new Uint8Array(1952).fill(2));
  SignerChain.prototype.snapshot=async()=>({height:'101',policy});
  SignerChain.prototype.query=async()=>({key:{owner,key_id:'2',role:'KEY_ROLE_RECOVERY',status:'KEY_STATUS_LIVE',algorithm:'ALGORITHM_ML_DSA_65',public_key:recovery}});
  assert.match((await invoke('syncRotation',{owner})).error,/differ from the chain/);
  recovery=recoveryPublicKey;policy.active_signing_key.public_key='replacement';policy.policy.pending_effective_height='102';
  assert.match((await invoke('syncRotation',{owner})).error,/after activation/);
  assert.equal(saved[key].rotation,draft);
  policy.policy.pending_effective_height='0';
  assert.equal((await invoke('syncRotation',{owner})).result,true);assert.equal(saved[key].rotation,undefined);
 }finally{SignerChain.prototype.snapshot=snapshot;SignerChain.prototype.query=query;extraContexts.pop();if(previous)saved[key]=previous;else delete saved[key];}
});

test('revoked site access displays a recoverable message and no approval',async()=>{
  const q=request();await flush();
  const win=windows.at(-1),get=chrome.tabs.get;
  try {
    chrome.tabs.get=async()=>({});
    const reply=await internal('context',win);
    assert.equal(reply.ok,false);
    assert.match(reply.error,/Allow PQC Signer to access the Explorer site/);
  } finally {chrome.tabs.get=get;listeners.windowRemoved(win.id);await q.done;}
});
test('connection ticket is bound to the requesting document and returns its cancellation',async()=>{
  const call=(method,args,sender=from)=>new Promise(resolve=>listeners.external({channel:SIGNER_CHANNEL,method,args},sender,resolve));
  const ticket=await call('startConnect',wallet);
  assert.equal(ticket.ok,true);
  const args={requestId:ticket.result.requestId};
  assert.deepEqual((await call('connectionStatus',args)).result,{pending:true});
  assert.equal((await call('connectionStatus',args,{...from,documentId:'other'})).ok,false);
  assert.match((await call('startConnect',wallet)).error,/Another approval/);
  await flush();
  listeners.windowRemoved(windows.at(-1).id);
  assert.match((await call('connectionStatus',args)).error,/closed/);
  assert.match((await call('connectionStatus',{requestId:crypto.randomUUID()})).error,/Reconnect/);
});

test('trusted worker selects algorithms at a pinned height and withholds invalidated SLH signatures',async()=>{
  const original=structuredClone(saved),snapshot=SignerChain.prototype.snapshot,now=Date.now;
  const external=(method,args)=>new Promise(resolve=>listeners.external({channel:SIGNER_CHANNEL,method,args},from,resolve));
  let win,pending,webResponse,barrier;
  const begin=async(method,args)=>{
    webResponse=undefined;
    pending=external(method,args).then(result=>(webResponse=result));
    await flush();win=windows.at(-1);
  };
  const invoke=(action,args={})=>internal('keyring',win,{action,args});
  const must=async(action,args)=>{
    const response=await invoke(action,args);assert.equal(response.ok,true,response.error);return response.result;
  };
  const {owner}=wallet,password='synthetic-master-R8mQ2vK9xT4pN7zF6bW3jH5c';
  const reset=()=>{for(const k of Object.keys(saved))delete saved[k];};
  try{
    const ping=await external('ping',{});
    assert.equal(ping.result.version,1);assert.deepEqual(ping.result.algorithms,[1,2]);
    for(const field of ['signingAlgorithm','recoveryAlgorithm','newSigningAlgorithm','algorithm']){
      assert.match((await external('sign',{...wallet,kind:'rotate',[field]:2})).error,/fields/);
      assert.match((await external('connect',{...wallet,[field]:2})).error,/fields/);
    }
    await begin('connect',wallet);await must('lock');await pending;reset();await begin('connect',wallet);
    await must('acceptLegal',consent());
    await must('setup',{password,confirm:password});
    let state=fakeChain(null).state;
    SignerChain.prototype.snapshot=async()=>structuredClone(state);
    const selection={name:'Mixed',signingAlgorithm:2,recoveryAlgorithm:1};
    assert.match((await invoke('create',selection)).error,/not enabled/);
    assert.equal(saved[vaultKey(owner)],undefined);
    state.params.params={slh_verification_gas_floor:'1800'};
    assert.match((await invoke('create',{...selection,signingAlgorithm:'2'})).error,/algorithm/);
    const pinned=SignerChain.prototype.snapshot;
    SignerChain.prototype.snapshot=async()=>{
      if(saved[vaultKey(owner)])throw Error('Node disconnected after committed write');
      return pinned(owner);
    };
    const first=await must('create',{name:'Draft',signingAlgorithm:1,recoveryAlgorithm:2});
    assert.equal(first.recoveryAvailable,true);
    SignerChain.prototype.snapshot=pinned;
    await internal('reject',win);assert.equal((await pending).ok,false);
    await begin('connect',wallet);
    const restart={...selection,confirm:true,signingPublicKey:first.signingPublicKey};
    state.params.params={};
    assert.match((await invoke('restartDraft',restart)).error,/not enabled/);
    assert.equal(saved[vaultKey(owner)].signingPublicKey,first.signingPublicKey);
    state.params.params={slh_verification_gas_floor:'1800'};
    const vault=await must('restartDraft',restart);
    assert.deepEqual([vault.signingAlgorithm,vault.recoveryAlgorithm],[2,1]);
    for(const role of ['signing','recovery'])await must('import',{record:await must('export',{role,backupPassword:password}),password});
    await must('connect');
    const account=(await pending).result;
    assert.deepEqual([account.signingAlgorithm,account.recoveryAlgorithm],[2,1]);
    assert.deepEqual((await external('getAccount',wallet)).result,account);
    state=fakeChain(vault,true).state;
    state.params.params={slh_verification_gas_floor:'1800'};
    state.policy.active_signing_key.algorithm='ALGORITHM_SLH_DSA_SHA2_128S';
    state.recoveryKey={publicKey:vault.recoveryPublicKey,algorithm:1};
    assert.ok(ping.result.actions.includes('cancelRecovery'));
    const cancellation={...wallet,kind:'cancelRecovery'};
    assert.match((await external('sign',{...cancellation,pendingKeyId:'4'})).error,/fields/);
    const beforeRecovery=structuredClone(state);
    Object.assign(state.policy.policy,{pending_change_kind:'POLICY_CHANGE_KIND_RECOVER_SIGNING',
      pending_signing_key_id:'3',pending_policy_version:'2',pending_effective_height:'150'});
    state.policy.active_signing_key.inactive_from_height='150';
    await begin('sign',cancellation);
    const cancellationPlan=(await must('prepare')).plan;
    assert.equal(cancellationPlan.timeoutHeight,'149');
    assert.equal(webResponse,undefined);
    await must('approve');
    assert.equal((await pending).ok,true);
    state=beforeRecovery;
    const rotationIntent={...wallet,kind:'rotate'};
    await begin('sign',rotationIntent);
    delete state.params.params.slh_verification_gas_floor;
    assert.match((await invoke('rotationBackup',{newSigningAlgorithm:2})).error,/not enabled/);
    assert.equal(saved[vaultKey(owner)].rotation,undefined);
    state.params.params.slh_verification_gas_floor='1800';
    const replacement=await must('rotationBackup',{newSigningAlgorithm:1,backupPassword:password});
    assert.match((await invoke('rotationBackup',{newSigningAlgorithm:2})).error,/signer password/);
    assert.match((await invoke('rotationBackup',{newSigningAlgorithm:2,backupPassword:password})).error,/saved draft/);
    await must('verifyRotationBackup',{record:replacement,password});
    assert.match((await invoke('prepare')).error,/Confirm fee estimation/);
    const rotation=(await must('prepare',{allowFeeSimulation:true})).plan;
    assert.deepEqual([rotation.signingAlgorithm,rotation.newSigningAlgorithm],[2,1]);
    await must('approve');
    assert.equal((await pending).ok,true);
    assert.equal(saved[vaultKey(owner)].rotation.authorizedThrough,rotation.timeoutHeight);
    const intent={...wallet,kind:'transfer'};
    for(const interruption of ['discard','lock','expire','approval reload','recovery changed','none']){
      await begin('sign',intent);
      await must('unlock',{password});
      const plan=(await must('prepare')).plan;
      assert.deepEqual([plan.signingAlgorithm,plan.recoveryAlgorithm],[2,1]);
      let snapshots=0;
      const reached=Promise.withResolvers();
      barrier=Promise.withResolvers();
      SignerChain.prototype.snapshot=async()=>{
        if(++snapshots===2){reached.resolve();await barrier.promise;}
        return structuredClone(state);
      };
      const approval=invoke('approve');
      await Promise.race([reached.promise,approval.then(r=>assert.fail(r.error||'Signature returned without final state check'))]);
      assert.equal(webResponse,undefined);
      if(interruption==='discard'||interruption==='lock')await must(interruption);
      if(interruption==='approval reload')listeners.tabUpdated(win.id+100,{status:'loading'});
      if(interruption==='expire'){
        const {expires}=(await internal('context',win)).result;
        Date.now=()=>expires;
      }
      if(interruption==='recovery changed')state.recoveryKey.algorithm=2;
      barrier.resolve();
      const completed=await approval;
      Date.now=now;state.recoveryKey.algorithm=1;
      SignerChain.prototype.snapshot=async()=>structuredClone(state);
      if(interruption==='none'){
        assert.equal(completed.ok,true,completed.error);
        const result=(await pending).result;
        (await import('@dorafactory/pqcauth-sdk/signer-protocol')).verifySignerResult(intent,account,result);
      }else{
        assert.equal(completed.ok,false,interruption);
        assert.notEqual(webResponse?.ok,true);
        await internal('reject',win);assert.equal((await pending).ok,false);
      }
    }
    await begin('connect',wallet);
    const previous=(await must('reviewAccount')).keys;
    const savedSigning=structuredClone(saved[vaultKey(owner)].records.signing);
    state.recoveryKey={publicKey:b64(new Uint8Array(32).fill(27)),algorithm:2};
    Object.assign(state.policy.policy,{policy_version:'2',recovery_key_id:'4'});
    const registered=(await must('reviewAccount')).keys;
    const sync={previous,registered,confirm:true,policyVersion:'2',recoveryKeyId:'4'};
    for(const patch of [{confirm:false},{policyVersion:'1'},{recoveryKeyId:'2'},{registered:previous}]){
      assert.equal((await invoke('syncRecovery',{...sync,...patch})).ok,false);
    }
    let reads=0;
    SignerChain.prototype.snapshot=async()=>{
      const snap=structuredClone(state);
      if(++reads===2)snap.policy.policy.policy_version='3';
      return snap;
    };
    assert.match((await invoke('syncRecovery',sync)).error,/Registered keys changed/);
    assert.equal(saved[vaultKey(owner)].recoveryPublicKey,previous.recoveryPublicKey);
    SignerChain.prototype.snapshot=async()=>structuredClone(state);
    const refreshed=await must('syncRecovery',sync);
    assert.equal(refreshed.recoveryPublicKey,registered.recoveryPublicKey);
    assert.deepEqual(refreshed.records,{signing:savedSigning});
    assert.equal(webResponse,undefined);
    await must('connect');
    assert.equal((await pending).result.recoveryAlgorithm,2);
  }finally{
    barrier?.resolve();Date.now=now;SignerChain.prototype.snapshot=snapshot;
    if(win){await invoke('lock');await internal('reject',win);}
    reset();Object.assign(saved,original);
  }
});

test('worker migration returns the same redacted recovery metadata as accountView',async()=>{
  const original=structuredClone(saved);
  const prior=request();await flush();await internal('keyring',windows.at(-1),{action:'lock'});await prior.done;
  const q=request();await flush();const win=windows.at(-1);
  const invoke=(action,args={})=>internal('keyring',win,{action,args});
  try{
    for(const k of Object.keys(saved))delete saved[k];
    const password='q7!Rm2@Vx9#Lp4z';
    assert.equal((await invoke('acceptLegal',consent())).ok,true);
    assert.equal((await invoke('setup',{password,confirm:password})).ok,true);
    const legacy=await oldPasswordVault();
    legacy.verified.recovery=false;
    saved[vaultKey(wallet.owner)]=legacy;
    const migrated=await invoke('migrate',{password:'old-password'});
    assert.equal(migrated.ok,true);
    assert.deepEqual(migrated,await invoke('accountView'));
    assert.deepEqual(migrated.result.records.recovery,{v:2});
    assert.equal(migrated.result.signingAlgorithm,1);
    assert.equal(migrated.result.recoveryAlgorithm,1);
    assert.equal(JSON.stringify(migrated).includes(legacy.records.recovery.ct),false);
  }finally{
    await invoke('lock');
    await internal('reject',win);await q.done;
    for(const k of Object.keys(saved))delete saved[k];Object.assign(saved,original);
  }
});

test('approval popup follows the requesting browser window across displays',async()=>{
  const get=chrome.windows.get;
  try {
    for(const [bounds,left,top] of [
      [{left:100,top:50,width:1280,height:900},944,98],
      [{left:-1920,top:-900,width:1600,height:700},-756,-880],
      [{left:30,top:40,width:400,height:600},30,40],
      [null,undefined,undefined],
    ]){
      let queried;
      chrome.windows.get=async id=>{queried=id;if(!bounds)throw Error('Unavailable');return bounds;};
      const sender={...from,tab:{...from.tab,windowId:75}};
      const done=new Promise(resolve=>listeners.external({channel:SIGNER_CHANNEL,method:'connect',args:wallet},sender,resolve));
      await flush();
      const win=windows.at(-1);
      assert.equal(queried,75);
      assert.deepEqual([win.left,win.top,win.width,win.height],[left,top,420,680]);
      listeners.windowRemoved(win.id);
      assert.equal((await done).ok,false);
    }
  } finally {chrome.windows.get=get;}
});
