import {exportOptions,needsRecoveryPassword,resetExport} from '../src/backup-form.js';
import * as algorithmUi from '../src/algorithm-ui.js';
import * as portable from '@dorafactory/pqcauth-core/backup';
import {translate} from '../../playground/i18n.js';
import { accountName, nameKey, requiredAccountName } from '../src/accounts.js';
import {renderExplorerReview,renderOperationReview} from '../src/review-ui.js';
import {normalizeMessages,reviewMessages} from '@dorafactory/pqcauth-sdk/explorer-messages';
import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {readFileSync} from 'node:fs';
import * as passwordTools from '@dorafactory/pqcauth-core/password';
import * as bytes from '@dorafactory/pqcauth-core/bytes';import * as vaultTools from '../src/vault.js';import * as engine from '../src/engine.js';
import {formatDora} from '@dorafactory/pqcauth-sdk';import {SIGNER_NETWORK as N} from '@dorafactory/pqcauth-sdk/signer-config';
import {wallet,fakeChain,oldPasswordVault} from './fixtures.mjs';
import {RestoreSession} from '../src/restore.js';
import {Keyring,KEYRING_KEY} from '../src/keyring.js';
const master='fixture-master-R8mQ2vK9xT4pN7zF6bW3jH5c';
const plainExport={plaintext:true,confirmPlaintext:true,backupPassword:master};
const source=readFileSync(new URL('../src/approve.js',import.meta.url),'utf8').replace(/^import[\s\S]*?;\n/gm,'');
function visibleText(el) {
  return [el.textContent || '', ...el.children.map(visibleText)].join('\n');
}
function fixture(initial,registered=false,waitForSnapshot=false,withoutSaved=false,request,legacy=false,resume,withoutRoot=false){
  let downloaded;
  class FixtureURL extends URL { static createObjectURL(blob){downloaded=blob;return URL.createObjectURL(blob);} }
  const element=()=>({children:[],append(...nodes){this.children.push(...nodes);},replaceChildren(...nodes){this.children=nodes;},click(){}});
  const nodes=new Map(),saved=structuredClone(resume||{}),sent=[],chain=fakeChain(initial,registered);
  const node=id=>{if(!nodes.has(id))nodes.set(id,{...element(),textContent:'',value:'',hidden:false,disabled:false,files:[],setAttribute(k,v){this[k]=v;},focus(){if(!this.disabled&&!this.hidden)ctx.document.activeElement=this;},click(){return this.onclick?.();}});return nodes.get(id);};

  const context={id:'request',origin:N.origin,request:request||{method:'connect',args:wallet}};
  if(initial&&!withoutSaved)saved[vaultTools.vaultKey(wallet.owner)]=structuredClone(initial);
  const storage={get:async k=>structuredClone(k===null?saved:{[k]:saved[k]}),set:async v=>Object.assign(saved,structuredClone(v)),remove:async keys=>{for(const key of [].concat(keys))delete saved[key];}};
  const restoreSession=new RestoreSession(),keyring=new Keyring(storage,Date.now,()=>restoreSession.clear());let workerPrepared,gateCallback,languageChange,heartbeat,requestExpired=false,unlocked=!withoutRoot;
  const serviceReady=(async()=>{if(withoutRoot)return;if(saved[KEYRING_KEY])await keyring.unlock(master);else await keyring.create(master,master);if(initial&&!withoutSaved&&!legacy)await keyring.migrate(wallet.owner,request?request.testPassword:initial.testPassword);})();
  const loading=Promise.withResolvers();
  const snapshot=chain.snapshot;chain.snapshot=async()=>{
    await serviceReady;
    if(waitForSnapshot){loading.resolve();return new Promise(()=>{});}
    return snapshot();
  };
  const reviewAccount=()=>engine.readReviewAccount(chain,wallet.owner,async()=>{});
  const keyringCall=async(action,args={})=>{await serviceReady;sent.push({action,args});
    if(action==='reviewAccount')return reviewAccount();
    if(action==='syncRecovery'){
      assert.equal(args.confirm,true);
      await keyring.syncRecovery(wallet.owner,args.previous,args.registered,async()=>assert.ok(vaultTools.sameKeys((await reviewAccount()).keys,args.registered)));
      return keyring.accountView(wallet.owner);
    }
    if(action==='discardRotation')return keyring.discardRotation(wallet.owner,args.publicKey,await reviewAccount(),async()=>{});
    if(action==='rotationBackup')return keyring.rotationBackup(wallet.owner,(await reviewAccount()).keys,async()=>{},args.newSigningAlgorithm,args);
    if(action==='verifyRotationBackup')return keyring.verifyRotationBackup(wallet.owner,args.record,async()=>{},args.password);
    if(action==='verifyRestore')return restoreSession.verify({id:'request',owner:wallet.owner,record:args.record,password:args.password,keys:(await reviewAccount()).keys,expires:Date.now()+300000,guard:async()=>{}});
    if(action==='saveRestore'){await restoreSession.save('request',wallet.owner,keyring,(await reviewAccount()).keys,async()=>{},args.confirmReplacement,args.name);return keyring.accountView(wallet.owner);}
    if(action==='accountView')return keyring.accountView(wallet.owner);
    if(action==='create'){await keyring.createAccount(wallet.owner,undefined,requiredAccountName(args.name),args);return keyring.accountView(wallet.owner);}
    if(action==='restartDraft'){if((await reviewAccount()).keys)throw Error('Account is already registered. Import its backup.');await keyring.restartDraft(wallet.owner,args.signingPublicKey,async()=>{},args);return keyring.accountView(wallet.owner);}
    if(action==='export')return keyring.exportBackup(wallet.owner,args.role,args.password,undefined,args);
    if(action==='import'){await keyring.importBackup(wallet.owner,args.record,args.password,(await reviewAccount()).keys,undefined,args.confirmLegacyPair);return keyring.accountView(wallet.owner);}
    if(action==='migrate'){await keyring.migrate(wallet.owner,args.password,args.recoveryPassword||args.password);return keyring.accountView(wallet.owner);}
    if(action==='prepare'){workerPrepared=await engine.prepare(chain,context.request.args,await keyring.account(wallet.owner),null,()=>{},keyring.capture(),keyring.keys.bind(keyring));return {plan:workerPrepared.plan};}
    if(action==='discard'){restoreSession.clear();vaultTools.erase(workerPrepared?.signing);workerPrepared=null;return true;}
    if(action==='connect')return true;
    throw Error('Unexpected action '+action);
  };
  const ctx=vm.createContext({exportOptions,needsRecoveryPassword,resetExport,...algorithmUi,downloadBackup:file=>{downloaded=file;},keyringCall,mountKeyring:(_host,cb)=>{gateCallback=cb;return {state:()=>({unlocked,exists:!!saved[KEYRING_KEY],loading:false}),refresh:async()=>{},render(){},setAccountState(value){sent.push({gateState:value});}};},accountName,nameKey,requiredAccountName,...passwordTools,...portable,...bytes,...vaultTools,...engine,renderExplorerReview,renderOperationReview,reviewMessages,formatDora,N,Uint8Array,crypto,Blob,TextDecoder,URL:FixtureURL,setTimeout,clearInterval(){},setInterval(fn,ms){if(ms===20000)heartbeat=fn;return 1;},
    SignerChain:class{constructor(){return chain;}},location:{hash:'#request'},
    setupSignerLanguage(_doc,_store,_preferred,cb){languageChange=cb;},translate,uiText:(id,s)=>node(id).textContent=s,localStorage:{},
    document:{documentElement:{lang:'en'},getElementById:node,querySelectorAll:()=>[...nodes.values()],createElement:element},
    window:{addEventListener(){},close(){sent.push('closed');}},navigator:{language:'en',locks:{request:async(n,fn)=>fn()}},
    chrome:{runtime:{sendMessage:(m,cb)=>{sent.push(m);cb(requestExpired?{ok:false,error:'Signer request expired'}:{ok:true,result:m.op==='context'?context:true});}},storage:{local:{get:async k=>({[k]:saved[k]}),set:async v=>Object.assign(saved,structuredClone(v))}}},
  });
  // approve.js ends in loadAccount(). Wait for that render, or for the
  // intentionally blocked snapshot in the loading-state test.
  const loaded=vm.runInContext(source,ctx);
  assert.equal(typeof loaded?.then,'function');
  return {node,saved,sent,chain,keyring,chooseDownload:async(fileId='file')=>{node(fileId).files=[Object.assign(downloaded,{name:'signing.json'})];await node(fileId).onchange();},languageChange:language=>{ctx.document.documentElement.lang=language;languageChange();},expireRequest:async()=>{requestExpired=true;await heartbeat();},setupDevice:async()=>{await keyring.create(master,master);unlocked=true;gateCallback({unlocked:true});},run:s=>vm.runInContext(s,ctx),lock:()=>{unlocked=false;keyring.lock();gateCallback({unlocked:false});},ready:()=>waitForSnapshot?loading.promise:loaded};
}

function enterName(f,value) {
  f.node('setup-account-name').value=value;
  f.node('setup-account-name').oninput();
}
async function createNamed(f) {
  await f.node('choose-create').onclick();
  assert.equal(f.node('account-naming').hidden,false);
  assert.equal(f.node('create-key').disabled,true);
  enterName(f,'  \u65e5\u5e38\u59d4\u6258  ');
  assert.equal(f.node('create-key').disabled,false);
  await f.node('create-key').onclick();
  assert.equal(f.saved[nameKey(wallet.owner)],'\u65e5\u5e38\u59d4\u6258');
}
async function saveNamed(f) {
  assert.equal(f.node('account-naming').hidden,false);
  enterName(f,' ');
  assert.equal(f.node('save-restore').disabled,true);
  enterName(f,'a'.repeat(33));
  assert.equal(f.node('save-restore').disabled,true);
  enterName(f,'\u6062\u590d\u8d26\u6237');
  assert.equal(f.node('save-restore').disabled,false);
  await f.node('save-restore').onclick();
  assert.equal(f.saved[nameKey(wallet.owner)],'\u6062\u590d\u8d26\u6237');
}
test('new account creates both managed keys without another password and verifies portable backups',async()=>{
  const f=fixture();await f.ready();await createNamed(f);const key=vaultTools.vaultKey(wallet.owner),saved=f.saved[key];
  assert.equal(saved.records.signing.v,3);assert.equal(saved.records.recovery,undefined);assert.equal(f.node('password-wrap').hidden,true);
  // Recovery is available only in the creating worker, until backup verification.
  for(const role of ['signing','recovery']){await verifyNewBackup(f);assert.equal(f.saved[key].verified[role],true);}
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
  assert.equal(f.node('backup-password-label').textContent,'Password used to encrypt this file');
  assert.equal(f.node('file-password-help').hidden,true);
  f.node('password').value='wrong';await f.node('import-confirm').onclick();assert.equal(f.saved[vaultTools.vaultKey(wallet.owner)],undefined);assert.equal(f.node('password').value,'');
  assert.equal(f.run('stagedBackup'),null);await chooseFile(f,created.records.signing);
  f.node('password').value=password;await f.node('import-confirm').onclick();await saveNamed(f);assert.equal(f.saved[vaultTools.vaultKey(wallet.owner)].records.signing.v,3);assert.equal(f.node('password').value,'');assert.equal(f.node('continue').hidden,false);
});
test('legacy conversion is explicit and never offered as creating replacement keys',async()=>{
  const password='fixture-legacy-R8mQ2vK9xT4pN7zF6bW3jH5c',created=await vaultTools.generateVault(wallet.owner,password);
  const f=fixture(created,true,false,false,undefined,true);await f.ready();assert.equal(f.node('legacy-conversion').hidden,false);assert.equal(f.node('setup-choice').hidden,true);assert.equal(f.node('continue').hidden,true);
  f.node('legacy-password').value=password;await f.node('convert').onclick();assert.equal(f.node('legacy-password').value,'');assert.equal(f.node('legacy-conversion').hidden,true);assert.equal(f.node('continue').hidden,true);assert.equal(f.node('backup-heading').textContent,'Signing backup');assert.equal(f.saved[vaultTools.vaultKey(wallet.owner)].signingPublicKey,created.signingPublicKey);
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
  const text=n=>[n.textContent||'',...(n.children||[]).map(text)].join('\n');
  const review=text(f.node('explorer-review'));
  for(const expected of ['Stake DORA','1.25 DORA','Validator address',validator,'Stake test'])assert.ok(review.includes(expected),expected);
  assert.equal((review.match(/Network fee/g)||[]).length,1);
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
  assert.equal(f.node('review-card').hidden,false);
  for(const expected of ['1 / 3','2 / 3','3 / 3','9007199254740993','No with veto','Claim staking rewards','determined on chain','channel-6',messages[2].value.receiver,'2030-01-01','destination memo','User transaction memo','Network fee'])assert.ok(review.includes(expected),expected);
  assert.equal(f.node('approve').hidden,false);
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
    assert.equal(f.node('account-naming').hidden,true);
  }
});


async function chooseFile(f,record){
  f.node('file').files=[Object.assign(new Blob([JSON.stringify(record)]),{name:record.role+'.json'})];
  await f.node('file').onchange();
}
test('unfinished new registration resumes recovery backup without regenerating either key',async()=>{
  const first=fixture();await first.ready();await createNamed(first);
  const before=structuredClone(first.saved[vaultTools.vaultKey(wallet.owner)]);
  await verifyNewBackup(first);
  assert.equal(first.node('continue').hidden,true);assert.equal(first.node('backup-heading').textContent,'Recovery backup');
  const recovery=await first.keyring.exportBackup(wallet.owner,'recovery',undefined,undefined,plainExport);first.lock();
  const reopened=fixture(undefined,false,false,false,undefined,false,first.saved);await reopened.ready();
  assert.equal(reopened.node('setup-choice').hidden,true);assert.equal(reopened.node('backups').hidden,true);assert.equal(reopened.node('interrupted-recovery').hidden,false);
  assert.equal(reopened.node('backup-heading').textContent,'Recovery backup');
  await chooseFile(reopened,recovery);reopened.node('password').value=master;await reopened.node('import-confirm').onclick();
  assert.equal(reopened.node('continue').hidden,false);await reopened.node('continue').onclick();
  const after=reopened.saved[vaultTools.vaultKey(wallet.owner)];
  assert.equal(after.signingPublicKey,before.signingPublicKey);assert.equal(after.recoveryPublicKey,before.recoveryPublicKey);
  assert.equal(reopened.sent.some(m=>m.action==='create'),false);
});
test('unpaired plaintext backups focus the required pairing confirmation before import',async()=>{
  const creator=fixture();await creator.ready();await createNamed(creator);
  const unpaired=async role=>({
    ...await creator.keyring.exportBackup(wallet.owner,role,undefined,undefined,plainExport),
    peer_sha256:null,
  });
  const f=fixture();await f.ready();f.node('restore').onclick();
  await chooseFile(f,await unpaired('signing'));
  await f.node('import-confirm').onclick();await saveNamed(f);
  await chooseFile(f,await unpaired('recovery'));
  assert.equal(f.node('legacy-pair').hidden,false);
  assert.equal(f.run('document.activeElement'),f.node('confirm-pair'));
  assert.equal(f.node('confirm-pair').checked,false);
  assert.equal(f.node('import-confirm').disabled,true);
});
test('unregistered backup owner imports both roles before connection, using original keys',async()=>{
  const password='fixture-import-R8mQ2vK9xT4pN7zF6bW3jH5c',original=await vaultTools.generateVault(wallet.owner,password);
  const f=fixture();await f.ready();f.node('restore').onclick();
  await chooseFile(f,original.records.signing);f.node('password').value=password;await f.node('import-confirm').onclick();await saveNamed(f);
  assert.equal(f.node('continue').hidden,true);assert.equal(f.node('import-backup').hidden,false);
  assert.match(f.node('import-heading').textContent,/recovery/);
  await chooseFile(f,original.records.recovery);f.node('confirm-pair').checked=true;f.node('confirm-pair').onchange();f.node('password').value=password;await f.node('import-confirm').onclick();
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
  assert.equal(f.node('operation-intent').textContent,'Account verification did not finish. Retry to continue; no transaction was signed or sent.');
  assert.equal(f.node('reject').disabled,false);assert.equal(f.node('continue').hidden,true);
  await f.node('choose-create').onclick();assert.equal(f.sent.some(m=>m.action==='create'),false);
  assert.equal(f.saved[vaultTools.vaultKey(wallet.owner)].signingPublicKey,original.signingPublicKey);
  f.chain.snapshot=good;await f.node('retry-load').onclick();
  assert.equal(f.node('retry-load').hidden,true);assert.equal(f.node('flow-wrap').hidden,false);
  assert.equal(f.node('legacy-conversion').hidden,false);assert.equal(f.node('setup-choice').hidden,true);
});
test('registered account with a retained signing key reconnects without backup or creation prompts',async()=>{
  const first=fixture();await first.ready();await createNamed(first);
  const saved=structuredClone(first.saved),v=saved[vaultTools.vaultKey(wallet.owner)];delete v.records.recovery;
  v.verified={signing:true,recovery:true};
  const f=fixture(undefined,false,false,false,undefined,false,saved);
  f.chain.setRegistered(v);await f.ready();
  assert.equal(f.node('continue').hidden,false);assert.equal(f.node('setup-choice').hidden,true);
  assert.equal(f.node('backups').hidden,true);assert.equal(f.node('import-backup').hidden,true);
  await f.node('continue').onclick();assert.ok(f.sent.some(m=>m.action==='connect'));
  assert.equal(f.sent.some(m=>['create','import','migrate'].includes(m.action)),false);
});
test('registered key mismatch cannot connect, sign or silently create a replacement',async()=>{
  const password='fixture-legacy-R8mQ2vK9xT4pN7zF6bW3jH5c',original=await vaultTools.generateVault(wallet.owner,password);
  const f=fixture(original,true,false,false,undefined,true);f.chain.state.policy.active_signing_key.public_key='different';await f.ready();
  assert.equal(f.node('setup-choice').hidden,true);assert.equal(f.node('continue').hidden,true);
  assert.match(f.node('title').textContent,/Restore the registered signing key/);
  assert.equal(f.node('save-restore').hidden,true);
  assert.equal(f.sent.some(m=>['create','connect','prepare'].includes(m.action)),false);
});


test('completed new-account backups reach verifiable registration and cannot register twice',async()=>{
  const f=fixture();await f.ready();await createNamed(f);
  const intent={...wallet,kind:'register'},chain=f.chain;
  await assert.rejects(engine.prepare(chain,intent,await f.keyring.account(wallet.owner),null,()=>{},f.keyring.capture(),f.keyring.keys.bind(f.keyring)),/both backups/);
  await verifyNewBackup(f);await verifyNewBackup(f);
  const v=await f.keyring.account(wallet.owner),ready=await engine.prepare(chain,intent,v,null,()=>{},f.keyring.capture(),f.keyring.keys.bind(f.keyring));
  const result=await engine.approve(chain,ready,f.keyring.capture());
  assert.equal(result.plan.kind,'register');assert.ok(result.proofs.signing);assert.ok(result.proofs.recovery);
  assert.ok(ready.signing.secretKey.every(x=>x===0));
  chain.setRegistered(v);
  await assert.rejects(engine.prepare(chain,intent,v,null,()=>{},f.keyring.capture(),f.keyring.keys.bind(f.keyring)),/already registered/);
});

test('registered backup imports with a pre-policy short password through the actual approval controls',async()=>{
  const password='old-password',created=await oldPasswordVault(password),f=fixture(created,true,false,true);await f.ready();
  assert.equal(f.node('setup-choice').hidden,true);
  f.node('file').files=[{name:'old-signing.json',size:1000,text:async()=>JSON.stringify(created.records.signing)}];await f.node('file').onchange();
  f.node('password').value=password;f.node('password').oninput();assert.equal(f.node('import-confirm').disabled,false);
  await f.node('import-confirm').onclick();await saveNamed(f);const saved=f.saved[vaultTools.vaultKey(wallet.owner)];
  assert.equal(saved.signingPublicKey,created.signingPublicKey);assert.equal(saved.records.signing.v,3);
  assert.equal(f.node('password').value,'');assert.equal(f.node('continue').hidden,false);
  assert.equal(f.sent.some(x=>x.action==='create'),false);
});

test('restore starts with file and old password before any new device password or root exists',async()=>{
  const password='old-password',created=await oldPasswordVault(password),f=fixture(created,true,false,true,undefined,false,undefined,true);await f.ready();
  assert.equal(f.saved[KEYRING_KEY],undefined);assert.equal(f.node('keyring-host').hidden,true);
  assert.equal(f.node('flow-wrap').hidden,false);assert.equal(f.node('import-backup').hidden,false);
  await chooseFile(f,created.records.signing);f.node('password').value=password;f.node('password').oninput();
  assert.equal(f.node('import-confirm').hidden,false);await f.node('import-confirm').onclick();
  assert.equal(f.node('password').value,'');assert.equal(f.saved[KEYRING_KEY],undefined);assert.equal(f.saved[vaultTools.vaultKey(wallet.owner)],undefined);
  assert.equal(f.node('keyring-host').hidden,false);assert.ok(f.sent.some(x=>x.gateState==='restore-verified'));
  await f.setupDevice();await saveNamed(f);
  assert.equal(f.saved[vaultTools.vaultKey(wallet.owner)].signingPublicKey,created.signingPublicKey);
  assert.equal(f.node('continue').hidden,false);assert.equal(f.sent.some(x=>x.action==='create'),false);
});

async function verifyNewBackup(f){
  assert.equal(f.node('backups').hidden,false);
  assert.equal(f.node('download').textContent,'Download encrypted backup');
  assert.match(f.node('download-help').textContent,/unlock password encrypts/);
  f.node('download-password').value=master;await f.node('download').onclick();
  assert.equal(f.node('download-password').value,'');
  assert.equal(f.node('backups').hidden,true);assert.equal(f.node('import-backup').hidden,false);
  await f.chooseDownload();
  assert.equal(f.node('password-wrap').hidden,false);
  assert.equal(f.node('backup-password-label').textContent,'Re-enter your PQC Signer unlock password');
  assert.equal(f.node('file-password-help').hidden,false);
  assert.equal(f.node('password').value,'');
  assert.equal(f.node('import-confirm').disabled,true);
  f.node('password').value=master;f.node('password').oninput();assert.equal(f.node('import-confirm').hidden,false);
  assert.equal(f.node('import-confirm').disabled,false);
  await f.node('import-confirm').onclick();
}

test('registered plaintext signing backup restores on a fresh device without the previous password',async()=>{
  const creator=fixture();await creator.ready();await createNamed(creator);
  const record=await creator.keyring.exportBackup(wallet.owner,'signing',undefined,undefined,plainExport);
  const account=await creator.keyring.account(wallet.owner);
  const f=fixture(account,true,false,true,undefined,false,undefined,true);await f.ready();
  await chooseFile(f,record);
  assert.equal(f.node('file-password-help').hidden,true);
  assert.equal(f.node('password-wrap').hidden,true);assert.equal(f.node('import-confirm').disabled,false);
  assert.equal(f.run('document.activeElement'),f.node('import-confirm'));
  await f.node('import-confirm').onclick();assert.equal(f.saved[KEYRING_KEY],undefined);
  await f.setupDevice();await saveNamed(f);
  assert.equal(f.saved[vaultTools.vaultKey(wallet.owner)].signingPublicKey,account.signingPublicKey);
  assert.ok(!JSON.stringify(f.saved).includes(record.seed));
});

test('wrong role or malformed verification file cannot mark a newly created backup verified',async()=>{
  const f=fixture();await f.ready();await createNamed(f);f.node('download-password').value=master;await f.node('download').onclick();
  const recovery=await f.keyring.exportBackup(wallet.owner,'recovery',undefined,undefined,plainExport);
  for(const content of [JSON.stringify(recovery),'{broken']){
    await f.chooseDownload();f.node('password').value=master;
    f.node('file').files=[{name:'wrong.json',size:1000,arrayBuffer:()=>new Blob([content]).arrayBuffer(),text:async()=>content}];await f.node('file').onchange();
    assert.equal(f.node('password-wrap').hidden,true);assert.equal(f.node('password').value,'');
    assert.equal(f.saved[vaultTools.vaultKey(wallet.owner)].verified.signing,false);assert.equal(f.node('continue').hidden,true);
  }
});

test('expired approval becomes a closed view without actionable setup, signing or misleading loading title',async()=>{
 const f=fixture();await f.ready();await f.expireRequest();
 assert.equal(f.node('title').textContent,'Request closed');assert.equal(f.node('reject').textContent,'Close');
 assert.equal(f.node('flow-wrap').hidden,true);assert.equal(f.node('keyring-host').hidden,true);
 assert.equal(f.node('retry-load').hidden,true);assert.equal(f.node('prepare').hidden,true);assert.equal(f.node('continue').hidden,true);
});
test('locking after restore verification discards the saved-step UI and requires verification again',async()=>{
 const original=await oldPasswordVault('old-password'),f=fixture(original,true,false,true);await f.ready();
 await chooseFile(f,original.records.signing);f.node('password').value='old-password';await f.node('import-confirm').onclick();
 assert.equal(f.node('save-restore').hidden,false);f.lock();
 assert.equal(f.node('save-restore').hidden,true);assert.equal(f.node('import-backup').hidden,false);
 assert.equal(f.node('password-wrap').hidden,true);assert.equal(f.saved[vaultTools.vaultKey(wallet.owner)],undefined);
 assert.match(f.node('status').textContent,/Verify the backup again/);
});
test('all direct operation review branches show one fee and preserve full destination and memo',()=>{
 const node=()=>({children:[],append(...ns){this.children.push(...ns);},replaceChildren(...ns){this.children=ns;}}),doc={createElement:node};
 const text=n=>[n.textContent||'',...(n.children||[]).map(text)].join('\n');
 for(const kind of ['send','delegate','register','enable','disable','transfer','rotate','cancelRecovery']){
  const root=node();renderOperationReview(doc,root,{kind,pendingKeyId:'3579',effectiveHeight:'12346',v:2,signingAlgorithm:2,recoveryAlgorithm:1,newSigningAlgorithm:1,amount:'1000000000000000000',recipient:'full-recipient',validator:'full-validator',feeAmount:'1000000000000000',timeoutHeight:'12345',memo:'Keep full memo'});
  const review=text(root);assert.match(review,/SLH-DSA-SHA2-128s/);assert.match(review,/ML-DSA-65/);assert.doesNotMatch(review,/Category/);
  if(kind==='rotate'){assert.match(review,/Current signing key\nSLH-DSA/);assert.match(review,/Replacement signing key\nML-DSA/);}
  if(kind==='cancelRecovery'){assert.match(review,/Cancel pending recovery/);assert.match(review,/3579/);assert.match(review,/12346/);assert.doesNotMatch(review,/next block/);}
  assert.equal((review.match(/Network fee/g)||[]).length,1);assert.ok(review.includes('Keep full memo'));assert.ok(review.includes('12345'));
  if(kind==='send')assert.ok(review.includes('full-recipient'));if(kind==='delegate')assert.ok(review.includes('full-validator'));
 }
 assert.throws(()=>renderOperationReview(doc,node(),{kind:'unknown'}),/Unsupported/);
});

test('changing language retains the selected backup and step while clearing password input',async()=>{
 const f=fixture();await f.ready();await createNamed(f);f.node('download-password').value=master;await f.node('download').onclick();
 await f.chooseDownload();f.node('password').value='transient';f.languageChange('zh-CN');
 assert.equal(f.node('import-filename').textContent,'signing.json');assert.equal(f.node('password-wrap').hidden,false);assert.equal(f.node('password').value,'');assert.equal(f.node('import-confirm').disabled,true);assert.equal(f.node('backups').hidden,true);assert.equal(f.run('backupRole()'),'signing');
});

test('changing review language preserves prepared transaction fields, key fingerprints and approval state',async()=>{
 const password=master,created=await vaultTools.generateVault(wallet.owner,password);created.testPassword=password;
 const validator='doravaloper16yazemxnx6kk9gcv9wpujk6e27v78ttsjraq0z';
 const f=fixture(created,true,false,false,{testPassword:password,method:'sign',args:{...wallet,kind:'delegate',validator,amount:'11000000000000000000',memo:'Unchanged memo'}});await f.ready();await f.node('prepare').onclick();
 const before=f.run('JSON.stringify(prepared.plan)'),hashes=visibleText(f.node('fingerprints')).match(/[a-f0-9]{64}/g),text=n=>[n.textContent||'',...(n.children||[]).map(text)].join('\n');
 assert.equal(hashes.length,2);
 for(const row of f.node('fingerprints').children) {
   assert.equal(row.className,'key-print');
   assert.match(row.children[2].textContent,/^[a-f0-9]{64}$/);
   assert.doesNotMatch(visibleText(row),/Category/);
 }
 for(const lang of ['zh-CN','en']){f.languageChange(lang);assert.equal(f.run('JSON.stringify(prepared.plan)'),before);assert.deepEqual(visibleText(f.node('fingerprints')).match(/[a-f0-9]{64}/g),hashes);assert.ok(visibleText(f.node('fingerprints')).includes(translate('Signing key fingerprint',lang)));assert.ok(text(f.node('explorer-review')).includes(validator));assert.ok(text(f.node('explorer-review')).includes('11 DORA'));assert.ok(text(f.node('explorer-review')).includes('Unchanged memo'));assert.equal(f.node('approve').hidden,false);}
 assert.equal(f.sent.some(m=>m.action==='approve'),false);
});

test('interrupted recovery offers file import and explicit restart, never silent replacement',async()=>{
  const first=fixture();await first.ready();await createNamed(first);const original=first.saved[vaultTools.vaultKey(wallet.owner)];first.lock();
  const f=fixture(undefined,false,false,false,undefined,false,first.saved);await f.ready();
  assert.equal(f.node('interrupted-recovery').hidden,false);assert.equal(f.node('restart-draft').disabled,true);
  await f.node('restart-draft').onclick();assert.equal(f.saved[vaultTools.vaultKey(wallet.owner)].signingPublicKey,original.signingPublicKey);
  f.run("state.params.params={slh_verification_gas_floor:'1800'}");
  f.node('restart-recovery').value='2';
  f.node('restart-confirm').checked=true;f.node('restart-confirm').onchange();await f.node('restart-draft').onclick();
  const restarted=f.saved[vaultTools.vaultKey(wallet.owner)];
  assert.equal(restarted.signingAlgorithm,1);
  assert.equal(restarted.recoveryAlgorithm,2);
  assert.notEqual(f.saved[vaultTools.vaultKey(wallet.owner)].signingPublicKey,original.signingPublicKey);assert.equal(f.node('interrupted-recovery').hidden,true);assert.equal(f.node('backups').hidden,false);
});

for(const v of [2,4,7])test(`migrated encrypted recovery v${v} accepts its original password separately from export authentication`,async()=>{
  const original=master+'-old',initial=await oldPasswordVault(original);
  initial.verified.recovery=false;
  if(v!==2){
    const binding=vaultTools.binding(wallet.owner,'recovery'),record=initial.records.recovery;
    const seed=await portable.openSeed(record,original,binding);
    try{
      initial.records.recovery=await portable.sealSeed(seed,original,{
        ...binding,v,public_key_sha256:record.public_key_sha256,peer_sha256:initial.records.signing.public_key_sha256,
        ...(v===7?{algorithm:1}:{}),
      });
    }finally{seed.fill(0);}
  }
  const f=fixture(initial,false,false,false,{method:'connect',args:wallet,testPassword:original});
  await f.ready();
  assert.equal(f.node('legacy-export-wrap').hidden,false);
  if(v===7){
    f.node('legacy-export-password').value=master;
    f.node('download-password').value=master;
    await f.node('download').onclick();
    assert.match(f.node('status').textContent,/Wrong backup password/);
    assert.equal(f.node('legacy-export-password').value,'');
    assert.deepEqual((await f.keyring.account(wallet.owner)).records.recovery,initial.records.recovery);
  }
  f.node('legacy-export-password').value=original;
  await verifyNewBackup(f);
  assert.equal(f.node('legacy-export-password').value,'');
  assert.equal(f.node('legacy-export-wrap').hidden,true);
  assert.equal((await f.keyring.account(wallet.owner)).records.recovery,undefined);
  assert.equal(f.node('continue').hidden,false);
});

test('rotation approval requires a verified replacement backup before fee simulation',async()=>{
  const initial=await oldPasswordVault();
  const f=fixture(initial,true,false,false,{method:'sign',args:{...wallet,kind:'rotate'},testPassword:'old-password'});
  await f.ready();
  assert.equal(f.node('rotation-backup').hidden,false);
  assert.equal(f.node('prepare').hidden,true);
  assert.equal(f.node('rotation-verify-wrap').hidden,true);
  f.node('rotation-password').value=master;await f.node('rotation-download').onclick();
  assert.equal(f.node('rotation-select').hidden,false);
  assert.equal(f.node('rotation-again').hidden,false);
  assert.equal(f.node('rotation-export').open,false);
  f.node('rotation-export').open=true; f.node('rotation-export').ontoggle();
  f.node('rotation-password').value=master;
  f.node('rotation-plain').open=true;f.node('rotation-confirm').checked=true;
  f.node('rotation-export').open=false; f.node('rotation-export').ontoggle();
  assert.equal(f.node('rotation-plain').open,false);
  assert.equal(f.node('rotation-confirm').checked,false);
  assert.equal(f.node('rotation-password').value,'');
  assert.equal(f.node('rotation-verify-wrap').hidden,true);
  assert.equal(f.node('rotation-target').disabled,true);
  f.languageChange('zh-CN');
  assert.equal(f.node('rotation-target').value,'1');
  f.languageChange('en');
  await f.chooseDownload('rotation-file');
  assert.equal(f.node('rotation-verify-wrap').hidden,false);
  assert.equal(f.run('document.activeElement'),f.node('rotation-verify-password'));
  assert.equal(f.node('rotation-verify').disabled,true);
  assert.equal(f.node('rotation-filename').textContent,'signing.json');
  assert.equal(f.sent.some(m=>m.action==='verifyRotationBackup'),false);
  f.node('rotation-verify-password').value=master;f.node('rotation-verify-password').oninput();
  assert.equal(f.node('rotation-verify').disabled,false);
  await f.node('rotation-verify').onclick();
  assert.equal(f.run('rotationFile'),null);
  assert.equal(f.node('rotation-verify-password').value,'');
  assert.equal(f.node('rotation-verify-wrap').hidden,true);
  assert.equal(f.node('rotation-backup').hidden,false);
  assert.equal(f.node('rotation-select').hidden,true);
  assert.equal(f.node('rotation-download').hidden,false);
  assert.equal(f.node('rotation-discard').hidden,false);
  f.run('vault.rotation.algorithm=2;render()');
  assert.equal(f.node('prepare').disabled,true);
  f.run('vault.rotation.algorithm=1;render()');
  assert.equal(f.node('prepare').disabled,false);
  assert.equal(f.node('prepare').hidden,false);
  await f.node('prepare').onclick();
  assert.equal(f.node('review-card').hidden,false);
  assert.match(visibleText(f.node('fingerprints')),/Replacement signing key fingerprint/);
  assert.equal((await f.keyring.account(wallet.owner)).signingPublicKey,initial.signingPublicKey);
});

test('a rotation file saved before a password change still needs the password used at export',async()=>{
  const initial=await oldPasswordVault();
  const f=fixture(initial,true,false,false,{method:'sign',args:{...wallet,kind:'rotate'},testPassword:'old-password'});
  await f.ready();
  f.node('rotation-password').value=master;
  await f.node('rotation-download').onclick();
  const current=master+'-changed';
  await f.keyring.changePassword(master,current,current);
  f.node('rotation-password').value=master;
  await f.chooseDownload('rotation-file');
  f.node('rotation-verify-password').value=current;
  await f.node('rotation-verify').onclick();
  assert.equal((await f.keyring.account(wallet.owner)).rotation.verified,false);
  assert.equal(f.node('rotation-verify-password').value,'');
  assert.equal(f.node('rotation-password').value,'');
  f.node('rotation-password').value=current;
  await f.chooseDownload('rotation-file');
  f.node('rotation-verify-password').value=master;
  await f.node('rotation-verify').onclick();
  assert.equal((await f.keyring.account(wallet.owner)).rotation.verified,true);
  assert.equal(f.node('rotation-verify-password').value,'');
  assert.equal(f.node('rotation-password').value,'');
});

test('rotation draft is discarded only after the inline confirmation',async()=>{
 const initial=await oldPasswordVault();
 const f=fixture(initial,true,false,false,{method:'sign',args:{...wallet,kind:'rotate'},testPassword:'old-password'});
 await f.ready();f.node('rotation-password').value=master;await f.node('rotation-download').onclick();
 f.node('rotation-discard').onclick();
 assert.equal(f.node('discard-confirmation').hidden,false);
 f.node('keep-replacement').onclick();
 assert.ok((await f.keyring.account(wallet.owner)).rotation);
 f.node('rotation-discard').onclick();await f.node('confirm-discard').onclick();
 assert.equal((await f.keyring.account(wallet.owner)).rotation,undefined);
 assert.equal(f.node('discard-confirmation').hidden,true);
});

test('trusted draft choices survive a language change and reach only the internal create action',async()=>{
  const f=fixture();await f.ready();
  f.run("state.params.params={slh_verification_gas_floor:'1800'}");
  await f.node('choose-create').onclick();
  assert.equal(f.node('create-recovery-wrap').hidden,true);
  assert.equal(f.node('customize-recovery')['aria-expanded'],'false');
  enterName(f,'Mixed account');
  f.node('create-signing').value='2';
  f.node('create-signing').onchange();
  f.node('customize-recovery').onclick();
  assert.equal(f.node('create-recovery-wrap').hidden,false);
  assert.equal(f.node('customize-recovery')['aria-expanded'],'true');
  assert.equal(f.node('create-recovery').value,'2');
  f.node('create-recovery').value='1';
  f.languageChange('zh-CN');
  for (const role of ['create-signing', 'create-recovery']) {
    assert.equal(f.node(role+'-ml').textContent,'ML-DSA-65');
    assert.equal(f.node(role+'-slh').textContent,'SLH-DSA-SHA2-128s');
  }
  assert.equal(f.node('create-signing').value,'2');
  assert.equal(f.node('create-recovery').value,'1');
  await f.node('create-key').onclick();
  const args=f.sent.find(message=>message.action==='create').args;
  assert.equal(args.signingAlgorithm,2);
  assert.equal(args.recoveryAlgorithm,1);
  assert.equal(f.node('create-algorithms').hidden,true);
});

test('create flow derives recovery from signing by default and supports toggling all four combinations',async()=>{
  for(const [signingAlgorithm,recoveryAlgorithm,customize] of [[1,1,false],[2,2,false],[1,2,true],[2,1,true],[2,2,true]]){
    const f=fixture();await f.ready();
    f.run("state.params.params={slh_verification_gas_floor:'1800'}");
    await f.node('choose-create').onclick();
    enterName(f,'Combo '+signingAlgorithm+recoveryAlgorithm);
    f.node('create-signing').value=String(signingAlgorithm);
    f.node('create-signing').onchange();
    if(customize){
      f.node('customize-recovery').onclick();
      assert.equal(f.node('create-recovery').value,String(signingAlgorithm));
      f.node('create-recovery').value=String(recoveryAlgorithm);
      // Preserves independent recovery selection across re-renders and signing edits.
      enterName(f,'Combo '+signingAlgorithm+recoveryAlgorithm+' edited');
      assert.equal(f.node('create-recovery').value,String(recoveryAlgorithm));
    }else{
      // Stale or tampered DOM recovery value is ignored when customization is off.
      f.node('create-recovery').value='invalid';
    }
    await f.node('create-key').onclick();
    const args=f.sent.find(message=>message.action==='create').args;
    assert.deepEqual([args.signingAlgorithm,args.recoveryAlgorithm],[signingAlgorithm,recoveryAlgorithm]);
  }
  // Toggling off restores following signing, and toggling on again starts from the latest signing value.
  const f=fixture();await f.ready();
  f.run("state.params.params={slh_verification_gas_floor:'1800'}");
  await f.node('choose-create').onclick();
  f.node('customize-recovery').onclick();
  f.node('create-recovery').value='2';
  f.node('customize-recovery').onclick();
  assert.equal(f.node('create-recovery-wrap').hidden,true);
  assert.equal(f.node('customize-recovery')['aria-expanded'],'false');
  assert.equal(f.node('create-recovery').value,'1');
  f.node('create-signing').value='2';
  f.node('create-signing').onchange();
  assert.equal(f.node('create-recovery').value,'2');
  f.node('customize-recovery').onclick();
  assert.equal(f.node('create-recovery-wrap').hidden,false);
  assert.equal(f.node('create-recovery').value,'2');
});

test('old-chain SLH selection and unknown algorithm identifiers fail closed',()=>{
  assert.throws(()=>algorithmUi.readAlgorithm({value:'2'},{},'en'),/does not support/);
  for(const id of [null,0,3,'2'])assert.throws(()=>algorithmUi.algorithmLabel(id));
  assert.equal(algorithmUi.algorithmLabel(undefined),'ML-DSA-65 · Category 3');
  const enabled={height:'100',params:{params:{slh_verification_gas_floor:'1800'}}};
  const map=vals=>id=>({value:vals[id]});
  assert.deepEqual(algorithmUi.readCreateAlgorithms(map({'create-signing':'2','create-recovery':'99'}),false,enabled,'en'),{signingAlgorithm:2,recoveryAlgorithm:2});
  assert.throws(()=>algorithmUi.readCreateAlgorithms(map({'create-signing':'99','create-recovery':'1'}),false,enabled,'en'),/Unsupported/);
  assert.throws(()=>algorithmUi.readCreateAlgorithms(map({'create-signing':'1','create-recovery':'99'}),true,enabled,'en'),/Unsupported/);
  assert.throws(()=>algorithmUi.readCreateAlgorithms(map({'create-signing':'2','create-recovery':'1'}),false,{height:'100',params:{}},'en'),/does not support/);
  assert.throws(()=>algorithmUi.readCreateAlgorithms(map({'create-signing':'1','create-recovery':'2'}),true,{height:'100',params:{}},'en'),/does not support/);
});

test('algorithm selectors preserve user choice during loading and lock a saved SLH draft on an old chain',()=>{
  const nodes=new Map();
  const get=id=>{if(!nodes.has(id))nodes.set(id,{value:''});return nodes.get(id);};
  const render=(state,draft)=>algorithmUi.renderAlgorithmChoices(get,state,draft,false,'en');
  const enabled={height:'100',params:{params:{slh_verification_gas_floor:'1800'}}};
  render(enabled);assert.equal(get('rotation-target').value,'1');
  for(const name of ['rotation-target','restart-signing','restart-recovery']){
    assert.equal(get(name+'-ml').textContent,'ML-DSA-65');
    assert.equal(get(name+'-slh').textContent,'SLH-DSA-SHA2-128s');
  }
  get('rotation-target').value='2';render(null);
  assert.equal(get('rotation-target').value,'2');
  render({height:'101',params:{}});assert.equal(get('rotation-target').value,'1');
  render({height:'101',params:{}},{algorithm:2});
  assert.equal(get('rotation-target').value,'2');assert.equal(get('rotation-target').disabled,true);
  assert.equal(get('rotation-target-slh').disabled,true);
});

test('an unknown plan version is rejected before the trusted UI renders its card',async()=>{
  const initial=await oldPasswordVault();
  const f=fixture(initial,true,false,false,{method:'sign',args:{...wallet,kind:'transfer'},testPassword:'old-password'});
  await f.ready();
  f.run("const originalCall=keyringCall;keyringCall=(action,...args)=>action==='prepare'?{plan:{v:3}}:originalCall(action,...args);");
  await f.node('prepare').onclick();
  assert.match(f.node('status').textContent,/Unsupported signing plan version/);
  assert.equal(f.node('approve').hidden,true);
  assert.equal(f.node('explorer-review').children.length,0);
});

test('connection after CLI recovery rotation requires a public fingerprint review then separate site consent',async()=>{
  const first=fixture();await first.ready();await createNamed(first);
  const saved=structuredClone(first.saved),v=saved[vaultTools.vaultKey(wallet.owner)];
  v.verified={signing:true,recovery:true};
  const next={...v,recoveryAlgorithm:2,recoveryPublicKey:bytes.b64(new Uint8Array(32).fill(22))};
  const f=fixture(undefined,false,false,false,undefined,false,saved);
  f.chain.state.params.params={slh_verification_gas_floor:'1800'};
  f.chain.setRegistered(next);await f.ready();
  assert.equal(f.node('recovery-sync').hidden,false);
  for(const id of ['continue','backups','import-backup','save-restore','approve'])assert.equal(f.node(id).hidden,true,id);
  const rows=f.node('sync-keys').children;
  for(const [i,pair] of [v,next].entries()){
    assert.equal(rows[i].children[2].textContent,await bytes.sha256(bytes.unb64(pair.recoveryPublicKey)));
  }
  assert.equal(f.node('sync-recovery').disabled,true);
  f.node('sync-confirm').checked=true;f.node('sync-confirm').onchange();
  assert.equal(f.node('sync-recovery').disabled,false);
  await f.node('sync-recovery').onclick();
  assert.equal(f.node('continue').hidden,false);
  assert.equal(f.node('recovery-sync').hidden,true);
  assert.equal(f.sent.some(m=>['connect','saveRestore','import','approve'].includes(m.action)),false);
  assert.deepEqual(f.saved[vaultTools.vaultKey(wallet.owner)].records,v.records);
});

test('locking during a recovery file read discards its late result',async()=>{
  const first=fixture();await first.ready();await createNamed(first);await verifyNewBackup(first);
  const recovery=await first.keyring.exportBackup(wallet.owner,'recovery',undefined,undefined,plainExport);
  first.lock();
  const f=fixture(undefined,false,false,false,undefined,false,first.saved);await f.ready();
  const read=Promise.withResolvers();
  f.node('file').files=[{name:'recovery.json',size:200,text:()=>read.promise}];
  const pending=f.node('file').onchange();
  f.lock();
  read.resolve(JSON.stringify(recovery));
  await pending;
  assert.equal(f.run('stagedBackup'),null);
  assert.equal(f.node('import-confirm').hidden,true);
  assert.equal(f.sent.some(m=>m.action==='import'),false);
  assert.equal(f.saved[vaultTools.vaultKey(wallet.owner)].records.recovery,undefined);
});
test('legacy signer with only the recovery public key changed can convert and sync without signing backup',async()=>{
  const password='old-password',original=await oldPasswordVault(password);
  delete original.records.recovery;
  const f=fixture(original,true,false,false,undefined,true);
  f.chain.state.params.params={slh_verification_gas_floor:'1800'};
  f.chain.setRegistered({...original,recoveryAlgorithm:2,recoveryPublicKey:bytes.b64(new Uint8Array(32).fill(22))});
  await f.ready();
  assert.equal(f.node('import-backup').hidden,true,'Signing backup should not be requested');
  assert.equal(f.node('convert').hidden,false);
  f.node('legacy-password').value=password;
  await f.node('convert').onclick();
  assert.equal(f.node('recovery-sync').hidden,false);
  assert.equal(f.node('continue').hidden,true);
  f.node('sync-confirm').checked=true;f.node('sync-confirm').onchange();
  await f.node('sync-recovery').onclick();
  assert.equal(f.node('continue').hidden,false);
  assert.equal(f.saved[vaultTools.vaultKey(wallet.owner)].recoveryAlgorithm,2);
});

test('recovery-only sync never replaces an older saved recovery record',async()=>{
  const original=await oldPasswordVault();
  const f=fixture(original,true,false,false,undefined,true);
  f.chain.state.params.params={slh_verification_gas_floor:'1800'};
  f.chain.setRegistered({...original,recoveryAlgorithm:2,recoveryPublicKey:bytes.b64(new Uint8Array(32).fill(22))});
  await f.ready();
  assert.equal(f.node('sync-recovery').hidden,true);
  assert.equal(f.node('convert').hidden,true);
  assert.equal(f.node('continue').hidden,true);
  assert.equal(f.node('import-backup').hidden,false);
  assert.deepEqual(f.saved[vaultTools.vaultKey(wallet.owner)].records,original.records);
});

test('plaintext export needs a separate acknowledgement and resets after one download',()=>{
 const nodes=new Map();
 const get=id=>{if(!nodes.has(id))nodes.set(id,{});return nodes.get(id);};
 for(const prefix of ['download','rotation']){
   get(prefix+'-plain').open=true;
   assert.throws(()=>exportOptions(get,prefix),/Confirm/);
   get(prefix+'-plain').open=true;get(prefix+'-confirm').checked=true;
   const opts=exportOptions(get,prefix);
   assert.ok(opts.plaintext&&opts.confirmPlaintext);
   assert.equal(exportOptions(get,prefix).plaintext,false);
   assert.equal(get(prefix+'-password').value,'');
 }
});
test('a verified signing replacement and an external recovery rotation require both fingerprints before sync',async()=>{
  const first=fixture();await first.ready();await createNamed(first);
  const {owner}=wallet, ring=first.keyring, v=await ring.account(owner), guard=ring.capture();
  const file=await ring.rotationBackup(owner,v,guard,2,{backupPassword:master});
  await ring.verifyRotationBackup(owner,file,guard,master);
  const saved=structuredClone(first.saved),draft=saved[vaultTools.vaultKey(owner)].rotation;
  const next={...v,signingAlgorithm:2,signingPublicKey:draft.publicKey,
    recoveryAlgorithm:2,recoveryPublicKey:bytes.b64(new Uint8Array(32).fill(22))};
  const f=fixture(undefined,false,false,false,undefined,false,saved);
  f.chain.state.params.params={slh_verification_gas_floor:'1800'};
  f.chain.setRegistered(next);await f.ready();
  assert.equal(f.node('recovery-sync').hidden,false);
  assert.match(f.node('sync-label').textContent,/both fingerprints/);
  const rows=f.node('sync-keys').children;
  for(const [i,pk] of [next.signingPublicKey,v.recoveryPublicKey,next.recoveryPublicKey].entries())
    assert.equal(rows[i].children[2].textContent,await bytes.sha256(bytes.unb64(pk)));
  assert.equal(f.node('sync-recovery').disabled,true);
  f.node('sync-confirm').checked=true;f.node('sync-confirm').onchange();
  await f.node('sync-recovery').onclick();
  const current=await f.keyring.account(owner);
  assert.equal(current.signingPublicKey,draft.publicKey);assert.equal(current.recoveryPublicKey,next.recoveryPublicKey);
  assert.equal(current.rotation,undefined);assert.equal(current.records.recovery,undefined);
  assert.equal(f.sent.some(m=>['connect','saveRestore','import','approve'].includes(m.action)),false);
});
test('expanded native ML control warning survives plaintext and encrypted re-export',async()=>{
  const {generateKeyPair}=await import('@dorafactory/pqcauth-core/protocol');
  const pair=generateKeyPair(1),recovery=generateKeyPair(1);
  const account={owner:wallet.owner,signingAlgorithm:1,signingPublicKey:bytes.b64(pair.publicKey),
    recoveryAlgorithm:1,recoveryPublicKey:bytes.b64(recovery.publicKey)};
  const binding=vaultTools.binding(wallet.owner,'signing'),hash=await bytes.sha256(pair.publicKey),peer=await bytes.sha256(recovery.publicKey);
  for(const record of [portable.makeExpandedBackup(pair.secretKey,binding,hash,peer),
    await portable.sealExpandedBackup(pair.secretKey,master,{...binding,public_key_sha256:hash,peer_sha256:peer,algorithm:1})]){
    const f=fixture(account,true,false,true,undefined,false,undefined,true);await f.ready();
    await chooseFile(f,record);
    if(record.ct){f.node('password').value=master;f.node('password').oninput();}
    await f.node('import-confirm').onclick();
    assert.match(visibleText(f.node('verified-import-info')),/also controls its native ML-DSA account/);
  }
  vaultTools.erase(pair);vaultTools.erase(recovery);
});

test('plaintext replacement requires explicit verification and lock drops the selection',async()=>{
  for(const lock of [true,false]){
    const f=fixture(await oldPasswordVault(),true,false,false,{method:'sign',args:{...wallet,kind:'rotate'},testPassword:'old-password'});
    await f.ready();
    f.node('rotation-password').value=master;
    f.node('rotation-plain').open=true;f.node('rotation-confirm').checked=true;
    await f.node('rotation-download').onclick();await f.chooseDownload('rotation-file');
    assert.equal(f.node('rotation-verify-wrap').hidden,true);
    assert.equal(f.node('rotation-verify').hidden,false);
    assert.equal(f.node('rotation-verify').disabled,false);
    assert.equal(f.run('document.activeElement'),f.node('rotation-verify'));
    assert.equal(f.sent.some(m=>m.action==='verifyRotationBackup'),false);
    if(lock)f.lock();else await f.node('rotation-verify').onclick();
    assert.equal(f.run('rotationFile'),null);
    assert.equal((await f.keyring.account(wallet.owner)).rotation.verified,!lock);
  }
});

test('a failed plaintext signing import drops its seed and file selection', async()=>{
  const creator=fixture();await creator.ready();await createNamed(creator);
  const record=await creator.keyring.exportBackup(wallet.owner,'signing',undefined,undefined,plainExport);
  const account=await creator.keyring.account(wallet.owner);
  const f=fixture(account,true,false,true,undefined,false,undefined,true);await f.ready();
  await chooseFile(f,{...record,seed:Buffer.alloc(32).toString('base64')});
  assert.ok(f.run('stagedBackup.record.seed'));
  await f.node('import-confirm').onclick();
  assert.equal(f.run('stagedBackup'),null);
  assert.equal(f.node('file').value,'');
  assert.equal(f.node('import-filename').textContent,'');
  assert.equal(f.saved[vaultTools.vaultKey(wallet.owner)],undefined);
});
