import { accountName, nameKey } from '../src/accounts.js';
import {renderExplorerReview} from '../src/review-ui.js';
import {normalizeMessages,reviewMessages} from '@dorafactory/pqcauth-sdk/explorer-messages';
import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {readFileSync} from 'node:fs';
import * as passwordTools from '@dorafactory/pqcauth-core/password';
import * as bytes from '@dorafactory/pqcauth-core/bytes';import * as vaultTools from '../src/vault.js';import * as engine from '../src/engine.js';
import {formatDora} from '@dorafactory/pqcauth-sdk';import {SIGNER_NETWORK as N} from '@dorafactory/pqcauth-sdk/signer-config';
import {wallet,fakeChain} from './fixtures.mjs';
import {Keyring,KEYRING_KEY} from '../src/keyring.js';
const master='fixture-master-R8mQ2vK9xT4pN7zF6bW3jH5c';
const source=readFileSync(new URL('../src/approve.js',import.meta.url),'utf8').replace(/^import[\s\S]*?;\n/gm,'');
function fixture(initial,registered=false,waitForSnapshot=false,withoutSaved=false,request,legacy=false,resume){
  const element=()=>({children:[],append(...nodes){this.children.push(...nodes);},replaceChildren(...nodes){this.children=nodes;},click(){}});
  const nodes=new Map(),saved=structuredClone(resume||{}),sent=[],chain=fakeChain(initial,registered);
  const node=id=>{if(!nodes.has(id))nodes.set(id,{...element(),textContent:'',value:'',hidden:false,disabled:false,files:[],focus(){},click(){return this.onclick?.();}});return nodes.get(id);};

  const context={id:'request',origin:N.origin,request:request||{method:'connect',args:wallet}};
  if(initial&&!withoutSaved)saved[vaultTools.vaultKey(wallet.owner)]=structuredClone(initial);
  const storage={get:async k=>structuredClone(k===null?saved:{[k]:saved[k]}),set:async v=>Object.assign(saved,structuredClone(v)),remove:async k=>delete saved[k]};
  const keyring=new Keyring(storage);let workerPrepared,gateCallback,unlocked=true;
  const serviceReady=(async()=>{if(saved[KEYRING_KEY])await keyring.unlock(master);else await keyring.create(master,master);if(initial&&!withoutSaved&&!legacy)await keyring.migrate(wallet.owner,request?request.testPassword:initial.testPassword);})();
  const snapshot=chain.snapshot;chain.snapshot=async()=>{await serviceReady;return waitForSnapshot?new Promise(()=>{}):snapshot();};
  const keyringCall=async(action,args={})=>{await serviceReady;sent.push({action,args});
    if(action==='create')return keyring.createAccount(wallet.owner);
    if(action==='export')return keyring.exportBackup(wallet.owner,args.role);
    if(action==='import')return keyring.importBackup(wallet.owner,args.record,args.password,registered?{signingPublicKey:initial.signingPublicKey,recoveryPublicKey:initial.recoveryPublicKey}:null);
    if(action==='migrate')return keyring.migrate(wallet.owner,args.password,args.recoveryPassword||args.password);
    if(action==='prepare'){workerPrepared=await engine.prepare(chain,context.request.args,await keyring.account(wallet.owner),null,()=>{},keyring.capture(),keyring.keys.bind(keyring));return {plan:workerPrepared.plan};}
    if(action==='discard'){vaultTools.erase(workerPrepared?.signing);workerPrepared=null;return true;}
    if(action==='connect')return true;
    throw Error('Unexpected action '+action);
  };
  const ctx=vm.createContext({keyringCall,mountKeyring:(_host,cb)=>{gateCallback=cb;return {state:()=>({unlocked}),refresh:async()=>{},render(){},setAccountState(value){sent.push({gateState:value});}};},accountName,nameKey,...passwordTools,...bytes,...vaultTools,...engine,renderExplorerReview,reviewMessages,formatDora,N,Uint8Array,crypto,Blob,URL,setTimeout,clearInterval(){},setInterval(){return 1;},
    SignerChain:class{constructor(){return chain;}},location:{hash:'#request'},
    setupLanguage(){},translate:s=>s,uiText:(id,s)=>node(id).textContent=s,localStorage:{},
    document:{documentElement:{lang:'en'},getElementById:node,querySelectorAll:()=>[...nodes.values()],createElement:element},
    window:{addEventListener(){},close(){sent.push('closed');}},navigator:{language:'en',locks:{request:async(n,fn)=>fn()}},
    chrome:{runtime:{sendMessage:(m,cb)=>{sent.push(m);cb({ok:true,result:m.op==='context'?context:true});}},storage:{local:{get:async k=>({[k]:saved[k]}),set:async v=>Object.assign(saved,structuredClone(v))}}},
  });vm.runInContext(source,ctx);
  return {node,saved,sent,chain,keyring,run:s=>vm.runInContext(s,ctx),lock:()=>{unlocked=false;keyring.lock();gateCallback({unlocked:false});},ready:async()=>{await serviceReady;await new Promise(r=>setTimeout(r,10));}};
}

test('new account creates both managed keys without another password and verifies portable backups',async()=>{
  const f=fixture();await f.ready();await f.node('choose-create').onclick();const key=vaultTools.vaultKey(wallet.owner),saved=f.saved[key];
  assert.equal(saved.records.signing.v,3);assert.ok(saved.records.recovery);assert.equal(f.node('password-wrap').hidden,true);
  const exported=async role=>{await f.node('download').onclick();return f.sent.findLast(m=>m.action==='export');};
  // Use a separate real keyring session against the same synthetic storage to obtain portable files.
  const k=new Keyring({get:async key=>({[key]:f.saved[key]}),set:async v=>Object.assign(f.saved,v)});await k.unlock(master);
  for(const role of ['signing','recovery']){const record=await k.exportBackup(wallet.owner,role);f.node('file').files=[{name:role+'.json',size:1000,text:async()=>JSON.stringify(record)}];await f.node('file').onchange();assert.equal(f.saved[key].verified[role],true);}
  assert.equal(f.node('continue').hidden,false);await f.node('continue').onclick();assert.ok(f.sent.some(m=>m.action==='connect'));assert.equal(f.node('password').value,'');
});
test('loading is neutral, request owner stays visible, and locked state hides private controls',async()=>{
  const f=fixture(undefined,false,true);await f.ready();assert.equal(f.node('title').textContent,'Checking your account');assert.equal(f.node('setup-choice').hidden,true);assert.equal(f.node('request-owner').textContent,wallet.owner);
  assert.equal(f.node('status-spinner').hidden,false);f.lock();assert.equal(f.node('flow-wrap').hidden,true);assert.equal(f.node('prepare').hidden,true);
});
test('import is file first, uses old password once, saves managed encryption and clears the password',async()=>{
  const password='fixture-import-R8mQ2vK9xT4pN7zF6bW3jH5c',created=await vaultTools.generateVault(wallet.owner,password);
  const f=fixture(created,true,false,true);await f.ready();assert.equal(f.node('import-backup').hidden,false);assert.equal(f.node('password-wrap').hidden,true);
  f.node('file').files=[{name:'signing.json',size:1000,text:async()=>JSON.stringify(created.records.signing)}];await f.node('file').onchange();assert.equal(f.node('password-wrap').hidden,false);assert.equal(f.node('import-confirm').disabled,true);
  f.node('password').value='wrong';await f.node('import-confirm').onclick();assert.equal(f.saved[vaultTools.vaultKey(wallet.owner)],undefined);assert.equal(f.node('password').value,'');
  f.node('password').value=password;await f.node('import-confirm').onclick();assert.equal(f.saved[vaultTools.vaultKey(wallet.owner)].records.signing.v,3);assert.equal(f.node('password').value,'');assert.equal(f.node('continue').hidden,false);
});
test('legacy conversion is explicit and never offered as creating replacement keys',async()=>{
  const password='fixture-legacy-R8mQ2vK9xT4pN7zF6bW3jH5c',created=await vaultTools.generateVault(wallet.owner,password);
  const f=fixture(created,true,false,false,undefined,true);await f.ready();assert.equal(f.node('legacy-conversion').hidden,false);assert.equal(f.node('setup-choice').hidden,true);assert.equal(f.node('continue').hidden,true);
  f.node('legacy-password').value=password;await f.node('convert').onclick();assert.equal(f.node('legacy-password').value,'');assert.equal(f.node('legacy-conversion').hidden,true);assert.equal(f.node('continue').hidden,false);assert.equal(f.saved[vaultTools.vaultKey(wallet.owner)].signingPublicKey,created.signingPublicKey);
});
test('wrong-role or malformed replacement clears staged file and does not save an account',async()=>{
  const created=await vaultTools.generateVault(wallet.owner,'fixture-import-R8mQ2vK9xT4pN7zF6bW3jH5c'),f=fixture(created,true,false,true);await f.ready();
  for(const bad of [JSON.stringify(created.records.recovery),'{broken']){f.node('file').files=[{name:'signing.json',size:1000,text:async()=>JSON.stringify(created.records.signing)}];await f.node('file').onchange();f.node('password').value='transient';f.node('file').files=[{name:'bad.json',size:1000,text:async()=>bad}];await f.node('file').onchange();assert.equal(f.node('password-wrap').hidden,true);assert.equal(f.node('password').value,'');assert.equal(f.saved[vaultTools.vaultKey(wallet.owner)],undefined);}
});
test('delegation approval shows the exact validator, DORA amount and computed network fee',async()=>{
  const password='synthetic-delegate-ui-password-R8mQ2vK9xT4pN7zF6bW3jH5c';
  const created=await vaultTools.generateVault(wallet.owner,password);
  const saved={...created,records:{signing:created.records.signing},verified:{signing:true,recovery:false}};
  const validator='doravaloper16yazemxnx6kk9gcv9wpujk6e27v78ttsjraq0z';
  saved.testPassword=password;const f=fixture(saved,true,false,false,{testPassword:password,method:'sign',args:{...wallet,kind:'delegate',validator,amount:'1250000000000000000',memo:'Stake test'}});await f.ready();
  await f.node('prepare').onclick();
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
  saved.testPassword=password;const f=fixture(saved,true,false,false,{testPassword:password,method:'sign',args:{...wallet,kind:'explorer',messages,memo:'User transaction memo'}});await f.ready();
  await f.node('prepare').onclick();
  const text=n=>[n.textContent||'',...(n.children||[]).map(text)].join('\n');
  const review=text(f.node('explorer-review'));
  assert.equal(f.node('explorer-review').hidden,false);assert.equal(f.node('review').hidden,true);
  for(const expected of ['1 / 3','2 / 3','3 / 3','9007199254740993','No with veto','Claim staking rewards','determined on chain','channel-6',messages[2].value.receiver,'2030-01-01','destination memo','User transaction memo','Network fee'])assert.ok(review.includes(expected),expected);
  assert.equal(f.node('approve').hidden,false);assert.equal(f.node('movement-review').hidden,true);
  assert.equal(f.sent.some(m=>m.op==='finish'),false);
});

test('approval alias follows request owner, not the account viewed in manager',async()=>{
  const f=fixture(undefined,false,true);
  f.saved[nameKey(wallet.owner)]='Requested account';
  f.saved['ui:selected-account:'+N.chainId]='vault:'+N.chainId+':different-owner';
  f.saved[nameKey('different-owner')]='Different account';
  await f.ready();
  assert.equal(f.node('request-account-name').textContent,'Requested account');
  assert.equal(f.node('request-owner').textContent,wallet.owner);
});


test('saved key is identified before slow network checks and create is refused for existing accounts',async()=>{
  const password='fixture-legacy-R8mQ2vK9xT4pN7zF6bW3jH5c',created=await vaultTools.generateVault(wallet.owner,password);
  const loading=fixture(created,true,true,false,undefined,true);await loading.ready();
  assert.ok(loading.sent.some(m=>m.gateState==='saved'));assert.equal(loading.node('setup-choice').hidden,true);
  for(const withoutSaved of [false,true]){
    const f=fixture(created,true,false,withoutSaved,undefined,true);await f.ready();
    assert.equal(f.node('setup-choice').hidden,true);
    await f.node('choose-create').onclick();assert.equal(f.sent.some(m=>m.action==='create'),false);
    assert.match(f.node('status').textContent,/Existing keys must be reused/);
  }
});


async function chooseFile(f,record){
  f.node('file').files=[{name:record.role+'.json',size:1000,text:async()=>JSON.stringify(record)}];
  await f.node('file').onchange();
}
test('unfinished new registration resumes recovery backup without regenerating either key',async()=>{
  const first=fixture();await first.ready();await first.node('choose-create').onclick();
  const before=structuredClone(first.saved[vaultTools.vaultKey(wallet.owner)]);
  const signing=await first.keyring.exportBackup(wallet.owner,'signing');await chooseFile(first,signing);
  assert.equal(first.node('continue').hidden,true);assert.equal(first.node('backup-heading').textContent,'Recovery backup');
  const reopened=fixture(undefined,false,false,false,undefined,false,first.saved);await reopened.ready();
  assert.equal(reopened.node('setup-choice').hidden,true);assert.equal(reopened.node('backups').hidden,false);
  assert.equal(reopened.node('backup-heading').textContent,'Recovery backup');
  const recovery=await reopened.keyring.exportBackup(wallet.owner,'recovery');await chooseFile(reopened,recovery);
  assert.equal(reopened.node('continue').hidden,false);await reopened.node('continue').onclick();
  const after=reopened.saved[vaultTools.vaultKey(wallet.owner)];
  assert.equal(after.signingPublicKey,before.signingPublicKey);assert.equal(after.recoveryPublicKey,before.recoveryPublicKey);
  assert.equal(reopened.sent.some(m=>m.action==='create'),false);
});
test('unregistered backup owner imports both roles before connection, using original keys',async()=>{
  const password='fixture-import-R8mQ2vK9xT4pN7zF6bW3jH5c',original=await vaultTools.generateVault(wallet.owner,password);
  const f=fixture();await f.ready();f.node('restore').onclick();
  await chooseFile(f,original.records.signing);f.node('password').value=password;await f.node('import-confirm').onclick();
  assert.equal(f.node('continue').hidden,true);assert.equal(f.node('import-backup').hidden,false);
  assert.match(f.node('import-heading').textContent,/recovery/);
  await chooseFile(f,original.records.recovery);f.node('password').value=password;await f.node('import-confirm').onclick();
  assert.equal(f.node('continue').hidden,false);assert.equal(f.node('password').value,'');
  const saved=f.saved[vaultTools.vaultKey(wallet.owner)];assert.equal(saved.signingPublicKey,original.signingPublicKey);assert.equal(saved.recoveryPublicKey,original.recoveryPublicKey);
  assert.equal(f.sent.some(m=>m.action==='create'),false);
});
test('account query failure offers an in-window retry without private actions or loss of saved keys',async()=>{
  const password='fixture-legacy-R8mQ2vK9xT4pN7zF6bW3jH5c',original=await vaultTools.generateVault(wallet.owner,password);
  const f=fixture(original,true,false,false,undefined,true),good=f.chain.snapshot;
  f.chain.snapshot=async()=>{throw Error('Network request timed out');};await f.ready();
  assert.equal(f.node('retry-load').hidden,false);assert.equal(f.node('flow-wrap').hidden,true);
  assert.equal(f.node('title').textContent,'Check your account to continue');
  assert.equal(f.node('reject').disabled,false);assert.equal(f.node('continue').hidden,true);
  await f.node('choose-create').onclick();assert.equal(f.sent.some(m=>m.action==='create'),false);
  assert.equal(f.saved[vaultTools.vaultKey(wallet.owner)].signingPublicKey,original.signingPublicKey);
  f.chain.snapshot=good;await f.node('retry-load').onclick();
  assert.equal(f.node('retry-load').hidden,true);assert.equal(f.node('flow-wrap').hidden,false);
  assert.equal(f.node('legacy-conversion').hidden,false);assert.equal(f.node('setup-choice').hidden,true);
});
test('registered account with a retained signing key reconnects without backup or creation prompts',async()=>{
  const first=fixture();await first.ready();await first.node('choose-create').onclick();
  const saved=structuredClone(first.saved),v=saved[vaultTools.vaultKey(wallet.owner)];delete v.records.recovery;
  v.verified={signing:true,recovery:true};
  const f=fixture(undefined,false,false,false,undefined,false,saved);
  f.chain.state=fakeChain(v,true).state;f.chain.query=async()=>({key:{public_key:v.recoveryPublicKey}});await f.ready();
  assert.equal(f.node('continue').hidden,false);assert.equal(f.node('setup-choice').hidden,true);
  assert.equal(f.node('backups').hidden,true);assert.equal(f.node('import-backup').hidden,true);
  await f.node('continue').onclick();assert.ok(f.sent.some(m=>m.action==='connect'));
  assert.equal(f.sent.some(m=>['create','import','migrate'].includes(m.action)),false);
});
test('registered key mismatch cannot connect, sign or silently create a replacement',async()=>{
  const password='fixture-legacy-R8mQ2vK9xT4pN7zF6bW3jH5c',original=await vaultTools.generateVault(wallet.owner,password);
  const f=fixture(original,true,false,false,undefined,true);f.chain.state.policy.active_signing_key.public_key='different';await f.ready();
  assert.equal(f.node('flow-wrap').hidden,true);assert.equal(f.node('continue').hidden,true);
  assert.match(f.node('status').textContent,/Saved keys differ/);
  await f.node('choose-create').onclick();await f.node('continue').onclick();
  assert.equal(f.sent.some(m=>['create','connect','prepare'].includes(m.action)),false);
});


test('completed new-account backups reach verifiable registration and cannot register twice',async()=>{
  const f=fixture();await f.ready();await f.node('choose-create').onclick();
  const intent={...wallet,kind:'register'},chain=f.chain;
  await assert.rejects(engine.prepare(chain,intent,await f.keyring.account(wallet.owner),null,()=>{},f.keyring.capture(),f.keyring.keys.bind(f.keyring)),/both backups/);
  for(const role of ['signing','recovery'])await chooseFile(f,await f.keyring.exportBackup(wallet.owner,role));
  const v=await f.keyring.account(wallet.owner),ready=await engine.prepare(chain,intent,v,null,()=>{},f.keyring.capture(),f.keyring.keys.bind(f.keyring));
  const result=await engine.approve(chain,ready,f.keyring.capture());
  assert.equal(result.plan.kind,'register');assert.ok(result.proofs.signing);assert.ok(result.proofs.recovery);
  assert.ok(ready.signing.secretKey.every(x=>x===0));
  chain.state=fakeChain(v,true).state;chain.query=async()=>({key:{public_key:v.recoveryPublicKey}});
  await assert.rejects(engine.prepare(chain,intent,v,null,()=>{},f.keyring.capture(),f.keyring.keys.bind(f.keyring)),/already registered/);
});
