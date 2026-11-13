import {renderExplorerReview} from '../src/review-ui.js';
import {normalizeMessages,reviewMessages} from '@dorafactory/pqcauth-sdk/explorer-messages';
import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {readFileSync} from 'node:fs';
import * as passwordTools from '@dorafactory/pqcauth-core/password';
import * as bytes from '@dorafactory/pqcauth-core/bytes';import * as vaultTools from '../src/vault.js';import * as engine from '../src/engine.js';
import {formatDora} from '@dorafactory/pqcauth-sdk';import {SIGNER_NETWORK as N} from '@dorafactory/pqcauth-sdk/signer-config';
import {wallet,fakeChain} from './fixtures.mjs';
const source=readFileSync(new URL('../src/approve.js',import.meta.url),'utf8').replace(/^import[\s\S]*?;\n/gm,'');
function fixture(initial,registered=false,waitForSnapshot=false,withoutSaved=false,request){
  const element=()=>({children:[],append(...nodes){this.children.push(...nodes);},replaceChildren(...nodes){this.children=nodes;},click(){}});
  const nodes=new Map(),saved={},sent=[],chain=fakeChain(initial,registered);
  const node=id=>{if(!nodes.has(id))nodes.set(id,{...element(),textContent:'',value:'',hidden:false,disabled:false,files:[],focus(){},click(){return this.onclick?.();}});return nodes.get(id);};
  if(waitForSnapshot)chain.snapshot=()=>new Promise(()=>{});
  const context={id:'request',origin:N.origin,request:request||{method:'connect',args:wallet}};
  if(initial&&!withoutSaved)saved[vaultTools.vaultKey(wallet.owner)]=structuredClone(initial);
  const ctx=vm.createContext({...passwordTools,...bytes,...vaultTools,...engine,renderExplorerReview,reviewMessages,formatDora,N,Uint8Array,crypto,Blob,URL,setTimeout,clearInterval(){},setInterval(){return 1;},
    SignerChain:class{constructor(){return chain;}},location:{hash:'#request'},
    setupLanguage(){},translate:s=>s,uiText:(id,s)=>node(id).textContent=s,localStorage:{},
    document:{documentElement:{lang:'en'},getElementById:node,querySelectorAll:()=>[...nodes.values()],createElement:element},
    window:{addEventListener(){},close(){sent.push('closed');}},navigator:{language:'en',locks:{request:async(n,fn)=>fn()}},
    chrome:{runtime:{sendMessage:(m,cb)=>{sent.push(m);cb({ok:true,result:m.op==='context'?context:true});}},storage:{local:{get:async k=>({[k]:saved[k]}),set:async v=>Object.assign(saved,structuredClone(v))}}},
  });vm.runInContext(source,ctx);
  return {node,saved,sent,run:s=>vm.runInContext(s,ctx),ready:()=>new Promise(r=>setTimeout(r,10))};
}
test('actual approval UI persists both encrypted backups before download and resumes recovery after reload',async()=>{
  const f=fixture();await f.ready();f.node('choose-create').onclick();f.node('password').value='synthetic-ui-password-R8mQ2vK9xT4pN7zF6bW3jH5c';f.node('password-confirm').value=f.node('password').value;await f.node('generate').onclick();
  const key=vaultTools.vaultKey(wallet.owner),saved=f.saved[key];assert.ok(saved.records.signing&&saved.records.recovery);assert.equal(f.node('download').hidden,false);
  f.node('file').files=[{size:1000,text:async()=>JSON.stringify(saved.records.signing)}];await f.node('file').onchange();assert.equal(f.saved[key].verified.signing,true);assert.equal(f.saved[key].verified.recovery,false);assert.match(f.node('backup-step').textContent,/Step 2/);assert.equal(f.node('download').hidden,false);
  const reload=fixture(f.saved[key]);await reload.ready();assert.match(reload.node('backup-step').textContent,/Step 2/);assert.equal(reload.node('download').hidden,false);
  reload.node('password').value='synthetic-ui-password-R8mQ2vK9xT4pN7zF6bW3jH5c';reload.node('file').files=[{size:1000,text:async()=>JSON.stringify(saved.records.recovery)}];await reload.node('file').onchange();assert.equal(reload.node('continue').hidden,false);
  await reload.node('continue').onclick();assert.ok(reload.sent.some(m=>m.op==='finish'));assert.equal(reload.node('password').value,'');
});
test('actual approval UI rejects wrong-role backup without losing encrypted recovery draft',async()=>{
  const f=fixture();await f.ready();f.node('choose-create').onclick();f.node('password').value='synthetic-ui-password-R8mQ2vK9xT4pN7zF6bW3jH5c';f.node('password-confirm').value=f.node('password').value;await f.node('generate').onclick();const key=vaultTools.vaultKey(wallet.owner),saved=f.saved[key];
  f.node('file').files=[{size:1000,text:async()=>JSON.stringify(saved.records.recovery)}];await f.node('file').onchange();assert.equal(f.saved[key].verified.signing,false);assert.ok(f.saved[key].records.recovery);assert.match(f.node('status').textContent,/role mismatch/);assert.equal(f.node('password').value,'');
});

test('registered account reopens from extension ciphertext with password only and rejects a wrong password',async()=>{
  const password='synthetic-local-vault-password-R8mQ2vK9xT4pN7zF6bW3jH5c';
  const created=await vaultTools.generateVault(wallet.owner,password);
  const saved={...created,records:{signing:created.records.signing},verified:{signing:true,recovery:false}};
  const f=fixture(saved,true);await f.ready();
  assert.equal(f.node('setup').hidden,true);
  assert.equal(f.node('backups').hidden,true);
  assert.equal(f.node('continue').hidden,false);
  assert.equal(f.node('password-wrap').hidden,false);
  assert.match(f.node('password-help').textContent,/key is saved here/);
  const ciphertext=JSON.stringify(f.saved);
  f.node('password').value='wrong-password';await f.node('continue').onclick();
  assert.equal(f.sent.some(m=>m.op==='finish'),false);
  assert.equal(f.node('password').value,'');
  f.node('password').value=password;await f.node('continue').onclick();
  assert.ok(f.sent.some(m=>m.op==='finish'));
  assert.equal(f.node('password').value,'');
  assert.equal(JSON.stringify(f.saved),ciphertext);
  assert.equal(ciphertext.includes(password),false);
});

test('connection loading shows neutral account review and hides setup until state is known',async()=>{
  const f=fixture(undefined,false,true);await f.ready();
  assert.equal(f.node('title').textContent,'Connect your account');
  assert.equal(f.node('setup').hidden,true);
  assert.equal(f.node('password-wrap').hidden,true);
  assert.equal(f.node('site-origin').textContent,N.origin);
  assert.equal(f.node('request-owner').textContent,wallet.owner);
  assert.equal(f.node('feedback').hidden,false);
  assert.equal(f.node('status-spinner').hidden,false);
});

test('new-key UI requires strength and matching confirmation, and persists no password',async()=>{
  const f=fixture();await f.ready();
  assert.equal(f.node('setup-choice').hidden,false);
  assert.equal(f.node('password-wrap').hidden,true);
  f.node('choose-create').onclick();
  assert.equal(f.node('password-tools').hidden,false);
  f.node('password').value='Password1234567890!!!!';f.node('password-confirm').value=f.node('password').value;
  f.node('password').oninput();assert.equal(f.node('generate').disabled,true);
  await f.node('generate').onclick();assert.deepEqual(Object.keys(f.saved),[]);
  f.node('password-generate').onclick();
  const generated=f.node('password').value;
  assert.match(generated,/^[A-Za-z0-9_-]{43}$/);
  assert.equal(f.node('password').type,'text');assert.equal(f.node('password-confirm').value,'');
  assert.equal(f.node('generate').disabled,true);
  f.node('password-confirm').value='different';await f.node('generate').onclick();
  assert.match(f.node('status').textContent,/do not match/);assert.deepEqual(Object.keys(f.saved),[]);
  f.node('password').value=generated;f.node('password-confirm').value=generated;f.node('password-confirm').oninput();
  assert.equal(f.node('generate').disabled,false);
  await f.node('generate').onclick();
  assert.ok(f.saved[vaultTools.vaultKey(wallet.owner)].records.signing);
  assert.equal(JSON.stringify(f.saved).includes(generated),false);
  assert.equal(f.node('password-tools').hidden,true);assert.equal(f.node('password').type,'password');
  assert.equal(f.node('password-confirm').value,'');
});


test('import selects a local file before asking for its original password and only saves after explicit import',async()=>{
  const password='synthetic-import-password-R8mQ2vK9xT4pN7zF6bW3jH5c';
  const created=await vaultTools.generateVault(wallet.owner,password);
  const f=fixture(created,true,false,true);await f.ready();
  assert.equal(f.node('import-backup').hidden,false);
  assert.equal(f.node('password-wrap').hidden,true);
  assert.equal(f.node('setup').hidden,true);
  assert.equal(f.node('import-confirm').hidden,true);
  f.node('file').files=[{name:'signing.json',size:1000,text:async()=>JSON.stringify(created.records.signing)}];
  await f.node('file').onchange();
  assert.equal(f.node('import-filename').textContent,'signing.json');
  assert.equal(f.node('password-wrap').hidden,false);
  assert.equal(f.node('import-confirm').disabled,true);
  assert.deepEqual(Object.keys(f.saved),[]);
  f.node('password').value='wrong';f.node('password').oninput();
  assert.equal(f.node('import-confirm').disabled,false);
  await f.node('import-confirm').onclick();
  assert.deepEqual(Object.keys(f.saved),[]);
  assert.equal(f.node('password').value,'');
  assert.equal(f.node('import-filename').textContent,'signing.json');
  f.node('password').value=password;await f.node('import-confirm').onclick();
  assert.deepEqual(f.saved[vaultTools.vaultKey(wallet.owner)].records.signing,created.records.signing);
  assert.equal(f.node('import-backup').hidden,true);
  assert.equal(f.node('import-confirm').hidden,true);
  assert.equal(f.node('continue').hidden,false);
  assert.equal(f.sent.some(m=>m.op==='finish'),false);
  await f.node('continue').onclick();assert.ok(f.sent.some(m=>m.op==='finish'));
});

test('replacing a staged import with a wrong-role or malformed file clears the previous selection',async()=>{
  const created=await vaultTools.generateVault(wallet.owner,'synthetic-import-password-R8mQ2vK9xT4pN7zF6bW3jH5c');
  const f=fixture(created,true,false,true);await f.ready();
  for(const bad of [JSON.stringify(created.records.recovery),'{broken']){
    f.node('file').files=[{name:'signing.json',size:1000,text:async()=>JSON.stringify(created.records.signing)}];
    await f.node('file').onchange();
    f.node('password').value='entered-password';
    f.node('file').files=[{name:'other.json',size:1000,text:async()=>bad}];await f.node('file').onchange();
    assert.equal(f.node('import-filename').hidden,true);
    assert.equal(f.node('password-wrap').hidden,true);
    assert.equal(f.node('import-confirm').hidden,true);
    assert.equal(f.node('password').value,'');
    assert.deepEqual(Object.keys(f.saved),[]);
  }
});


test('setup chooses a branch before showing passwords; back clears transient input without saving keys',async()=>{
  const f=fixture();await f.ready();
  assert.equal(f.node('setup-choice').hidden,false);
  assert.equal(f.node('password-wrap').hidden,true);
  assert.equal(f.node('generate').hidden,true);
  assert.equal(f.node('back').hidden,true);
  assert.equal(f.node('reject').hidden,false);
  f.node('choose-create').onclick();
  assert.equal(f.node('setup-choice').hidden,true);
  assert.equal(f.node('password-wrap').hidden,false);
  assert.equal(f.node('generate').hidden,false);
  assert.equal(f.node('back').hidden,false);
  assert.equal(f.node('reject').hidden,true);
  f.node('password').value='temporary-password';f.node('password-confirm').value='temporary-password';
  f.node('back').onclick();
  assert.equal(f.node('password').value,'');assert.equal(f.node('password-confirm').value,'');
  assert.equal(f.node('setup-choice').hidden,false);
  f.node('restore').onclick();
  assert.equal(f.node('import-backup').hidden,false);
  assert.equal(f.node('password-wrap').hidden,true);
  assert.equal(f.node('password-tools').hidden,true);
  assert.equal(f.node('generate').hidden,true);
  f.node('back').onclick();assert.equal(f.node('setup-choice').hidden,false);
  assert.deepEqual(Object.keys(f.saved),[]);
});

test('created keys advance to backup without repeating password entry or offering destructive back navigation',async()=>{
  const f=fixture();await f.ready();f.node('choose-create').onclick();
  f.node('password').value='synthetic-steps-password-R8mQ2vK9xT4pN7zF6bW3jH5c';
  f.node('password-confirm').value=f.node('password').value;await f.node('generate').onclick();
  assert.equal(f.node('title').textContent,'Save your backups');
  assert.equal(f.node('password-wrap').hidden,true);
  assert.equal(f.node('setup').hidden,false);
  assert.equal(f.node('setup-choice').hidden,true);
  assert.equal(f.node('generate').hidden,true);
  assert.equal(f.node('back').hidden,true);
  const reload=fixture(f.saved[vaultTools.vaultKey(wallet.owner)]);await reload.ready();
  assert.equal(reload.node('password-wrap').hidden,false);
  assert.equal(reload.node('setup-choice').hidden,true);
});

test('delegation approval shows the exact validator, DORA amount and computed network fee',async()=>{
  const password='synthetic-delegate-ui-password-R8mQ2vK9xT4pN7zF6bW3jH5c';
  const created=await vaultTools.generateVault(wallet.owner,password);
  const saved={...created,records:{signing:created.records.signing},verified:{signing:true,recovery:false}};
  const validator='doravaloper16yazemxnx6kk9gcv9wpujk6e27v78ttsjraq0z';
  const f=fixture(saved,true,false,false,{method:'sign',args:{...wallet,kind:'delegate',validator,amount:'1250000000000000000',memo:'Stake test'}});await f.ready();
  f.node('password').value=password;await f.node('prepare').onclick();
  assert.equal(f.node('movement-review').hidden,false);
  assert.equal(f.node('movement-label').textContent,'Stake DORA');
  assert.equal(f.node('movement-amount').textContent,'1.25 DORA');
  assert.equal(f.node('destination-label').textContent,'Validator address');
  assert.equal(f.node('destination-address').textContent,validator);
  assert.equal(f.node('movement-fee').textContent,f.run("formatDora(prepared.plan.feeAmount)+' DORA'"));
  assert.match(f.node('review').textContent,/Stake test/);
  assert.equal(f.node('password').value,'');
  assert.equal(f.sent.some(m=>m.op==='finish'),false);
});

test('batch review lists vote, rewards and IBC fields plus the transaction memo and fee',async()=>{
  const vectors=JSON.parse(readFileSync(new URL('../../../packages/sdk/tests/explorer-message-vectors.json',import.meta.url))).vectors;
  const password='synthetic-batch-ui-password-R8mQ2vK9xT4pN7zF6bW3jH5c';
  const created=await vaultTools.generateVault(wallet.owner,password);
  const saved={...created,records:{signing:created.records.signing},verified:{signing:true,recovery:false}};
  const messages=normalizeMessages([vectors[6].message,vectors[4].message,vectors[8].message],wallet.owner);
  const f=fixture(saved,true,false,false,{method:'sign',args:{...wallet,kind:'explorer',messages,memo:'User transaction memo'}});await f.ready();
  f.node('password').value=password;await f.node('prepare').onclick();
  const text=n=>[n.textContent||'',...(n.children||[]).map(text)].join('\n');
  const review=text(f.node('explorer-review'));
  assert.equal(f.node('explorer-review').hidden,false);assert.equal(f.node('review').hidden,true);
  for(const expected of ['1 / 3','2 / 3','3 / 3','9007199254740993','No with veto','Claim staking rewards','determined on chain','channel-6',messages[2].value.receiver,'2030-01-01','destination memo','User transaction memo','Network fee'])assert.ok(review.includes(expected),expected);
  assert.equal(f.node('approve').hidden,false);assert.equal(f.node('movement-review').hidden,true);
  assert.equal(f.sent.some(m=>m.op==='finish'),false);
});
