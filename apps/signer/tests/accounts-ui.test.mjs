import {exportOptions,needsRecoveryPassword,resetExport} from '../src/backup-form.js';
import * as algorithmUi from '../src/algorithm-ui.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import {assessPassword} from '@dorafactory/pqcauth-core/password';
import * as model from '../src/accounts.js';
import { vaultKey } from '../src/vault.js';
import { SIGNER_NETWORK as N } from '@dorafactory/pqcauth-sdk/signer-config';
const source=readFileSync(new URL('../src/accounts-ui.js',import.meta.url),'utf8').replace(/^import[^\n]*\n/gm,'').replace('export function startAccounts','function startAccounts');
const a='dora1synthetic-account-a',b='dora1synthetic-account-b';
const record=owner=>({owner,recoveryPublicKey:'synthetic-recovery',verified:{signing:true,recovery:true},records:{signing:{v:3,ct:'fixture-'+owner}}});
function fixture(manager=true, supplied={},failRead=false,hash='',manifest={}) {
  const saved={[vaultKey(a)]:record(a),[vaultKey(b)]:record(b),[model.nameKey(a)]:'Personal',[model.nameKey(b)]:'Staking',['grant:http://127.0.0.1:5173:'+a]:'A',['grant:http://127.0.0.1:5173:'+b]:'B',...supplied};
  const opened=[];const nodes=new Map(),events={},changes=[],downloads=[],writes=[];let languageChange, pendingExport, gateCallback, passwordError; const calls=[]; let gateState={unlocked:true};
  function element(tag='div') {return {parentElement:{setAttribute(k,v){this[k]=v;}},tagName:tag,children:[],attributes:{},value:'',textContent:'',hidden:false,disabled:false,open:false,append(...nodes){this.children.push(...nodes);},replaceChildren(...nodes){this.children=nodes;},setAttribute(k,v){this.attributes[k]=v;},focus(){},click(){if(this.tagName==='a')downloads.push(this.download);return this.onclick?.();}};}
  const html=readFileSync(new URL(manager?'../manager.html':'../popup.html',import.meta.url),'utf8');
  for(const [,id] of html.matchAll(/id="([^"]+)"/g))nodes.set(id,element());
  const node=id=>nodes.get(id)||null;
  const flush=()=>new Promise(r=>setTimeout(r,5));
  const set=async values=>{Object.assign(saved,structuredClone(values));writes.push(structuredClone(values));for(const cb of changes)cb(Object.fromEntries(Object.keys(values).map(k=>[k,{}])),'local');};
  const ctx=vm.createContext({exportOptions,needsRecoveryPassword,resetExport,...algorithmUi,...model,assessPassword,N,console,Blob,TextDecoder,URL:{createObjectURL:()=> 'blob:fixture',revokeObjectURL(){}},setTimeout(){},
    sha256:async()=> 'fingerprint',unb64:s=>s,
    mountKeyring:(_host,cb)=>{gateCallback=cb;Promise.resolve().then(()=>cb(gateState));return {state:()=>gateState,refresh:async()=>{},render(){}};},
    keyringCall:async(action,args)=>{calls.push({action,args});if(action==='focusRequest')return false;if(action==='syncRotation'||action==='verifyExport')return true;if(action==='changePassword'){if(passwordError)throw Error(passwordError);return true;}return new Promise((resolve,reject)=>{pendingExport=(error)=>error?reject(Error(error)):resolve({public_key_sha256:'new-fingerprint',role:'signing',owner:a,chain_id:N.chainId,network_id:N.networkId});});},generateStrongPassword:()=> 'synthetic',
    document:{documentElement:{lang:'en'},getElementById:node,createElement:element},navigator:{language:'en',clipboard:{writeText:async()=>{}}},localStorage:{},location:{hash,assign(){}},downloadBackup:(_file,name)=>downloads.push(name),
    setupSignerLanguage(_d,_s,_l,cb){languageChange=cb;},translate:s=>s,
    window:{addEventListener:(type,cb)=>events[type]=cb},
    chrome:{runtime:{getManifest:()=>manifest,getURL:p=>'chrome-extension://fixture/'+p},tabs:{create:async tab=>opened.push(tab)},storage:{local:{get:async()=>{if(failRead)throw Error('Storage unavailable');return structuredClone(saved);},set,remove:async k=>{delete saved[k];for(const cb of changes)cb({[k]:{}},'local');}},onChanged:{addListener:cb=>changes.push(cb)}}},
  });
  vm.runInContext(source+'\nstartAccounts('+manager+');',ctx);
  return {saved,node,opened,writes,downloads,flush,events,set,calls,failRead:value=>{failRead=value;},passwordError:value=>{passwordError=value;},lock:()=>{gateState={unlocked:false};gateCallback(gateState);},languageChange:()=>languageChange(),finishExport:error=>pendingExport(error),options:()=>node('account-list').children};
}
test('popup and manager show the release name with a numeric fallback for older manifests',async()=>{
  for(const manager of [false,true]) {
    for(const [manifest,expected] of [
      [{version:'0.99.0',version_name:'1.0.0-beta'},'v1.0.0-beta'],
      [{version:'0.1.55'},'v0.1.55'],
    ]) {
      const f=fixture(manager,{},false,'',manifest);await f.flush();
      assert.equal(f.node('signer-version').textContent,expected);
    }
  }
});
test('actual account UI switches details, filters search, persists preference and clears password',async()=>{
  const f=fixture();await f.flush();assert.equal(f.node('account-address').textContent,a);
  assert.equal(f.node('screen-details').hidden,false,'manager entry survives the asynchronous account load');
  f.node('old-account-password').value='transient-password';
  await f.options()[1].onclick();
  assert.equal(f.node('account-address').textContent,b);assert.equal(f.node('old-account-password').value,'');
  assert.equal(f.saved[model.selectionKey],vaultKey(b));
  f.node('account-search').value='personal';f.node('account-search').oninput();assert.equal(f.options().length,1);
  assert.equal(f.options()[0].children[0].children[0].textContent,'Personal');
  f.node('account-search').value='missing';f.node('account-search').oninput();assert.equal(f.node('account-no-results').hidden,false);
  const reopened=fixture(true,f.saved);await reopened.flush();assert.equal(reopened.node('account-address').textContent,b);
});
test('rename stores only UI metadata and scoped disconnect leaves other account and both vaults untouched',async()=>{
  const f=fixture();await f.flush();const before=JSON.stringify([f.saved[vaultKey(a)],f.saved[vaultKey(b)]]);
  f.node('edit-name').onclick();f.node('account-alias').value='<b>Work</b>';await f.node('save-name').onclick();await f.flush();
  assert.equal(f.node('account-name').textContent,'<b>Work</b>');assert.equal(f.saved[model.nameKey(a)],'<b>Work</b>');
  assert.equal(f.node('status').textContent,'Account name saved on this device.');
  await f.node('grants').children[0].children[1].onclick();await f.flush();
  assert.equal(f.saved['grant:http://127.0.0.1:5173:'+a],undefined);assert.equal(f.saved['grant:http://127.0.0.1:5173:'+b],'B');
  assert.equal(f.node('connection-count').textContent,'0');assert.equal(f.node('status').textContent,'Website disconnected for this account.');
  assert.equal(JSON.stringify([f.saved[vaultKey(a)],f.saved[vaultKey(b)]]),before);
  assert.ok(f.writes.every(v=>Object.keys(v).every(k=>k.startsWith('ui:'))));
});
test('export completion after account switch or closing is discarded; same-account export succeeds',async()=>{
  const f=fixture();await f.flush();
  f.node('old-account-password').value='synthetic';const pending=f.node('backup-actions').children[0].onclick();
  await f.options()[1].onclick();f.finishExport();await pending;assert.deepEqual(f.downloads,[]);
  f.node('old-account-password').value='synthetic';const next=f.node('backup-actions').children[0].onclick();f.finishExport();await next;
  assert.deepEqual(f.downloads,[`pqcauth-signing-${b}.json`]);
  const closing=f.node('backup-actions').children[0].onclick();f.events.pagehide();f.finishExport();await closing;assert.equal(f.downloads.length,1);
});
test('only encrypted legacy recovery records require an original password in the account backup panel',async()=>{
  for(const v of [2,3,4,5,6,7]){
    const account=record(a);
    account.records.recovery={v};
    const f=fixture(true,{[vaultKey(a)]:account},false,'#backup:'+a);
    await f.flush();
    const encrypted=[2,4,7].includes(v);
    assert.equal(f.node('legacy-export-wrap').hidden,!encrypted);
    if(!encrypted)continue;
    f.node('legacy-export-password').value='original';
    f.node('download-password').value='current';
    const pending=f.node('backup-actions').children[1].onclick();
    const {args}=f.calls.find(call=>call.action==='export');
    assert.equal(args.password,'original');
    assert.equal(args.backupPassword,'current');
    f.finishExport();await pending;
    assert.equal(f.node('legacy-export-password').value,'');
    assert.equal(f.node('download-password').value,'');
  }
});
test('empty and stale preferences recover safely; storage updates refresh names and language clears input',async()=>{
  const f=fixture(true,{[model.selectionKey]:'deleted'});await f.flush();assert.equal(f.node('account-address').textContent,a);
  await f.set({[model.nameKey(a)]:'Updated elsewhere'});await f.flush();assert.equal(f.node('account-name').textContent,'Updated elsewhere');
  f.node('old-account-password').value='transient';f.languageChange();assert.equal(f.node('old-account-password').value,'');
  const e=fixture(false,{[vaultKey(a)]:null,[vaultKey(b)]:null});await e.flush();assert.equal(e.node('empty').hidden,false);assert.equal(e.node('manage').disabled,true);
});

test('wallet navigation stays in the popup; backup shortcut opens the selected account without losing its guard',async()=>{
 const f=fixture(false);await f.flush();
 assert.equal(f.node('screen-home').hidden,false);assert.equal(f.node('screen-settings').hidden,true);
 f.node('nav-settings').onclick();await f.node('backup-shortcut').onclick();
 assert.deepEqual(f.opened.map(t=>t.url),['chrome-extension://fixture/manager.html#backup:'+a]);
 assert.equal(f.node('screen-backup').hidden,true);
 const tab=fixture(true,{[model.selectionKey]:vaultKey(b)},false,'#backup:'+a);await tab.flush();
 assert.equal(tab.node('screen-backup').hidden,false);assert.equal(tab.node('account-address').textContent,a);
 const pending=tab.node('backup-actions').children[0].onclick();tab.finishExport();await pending;
 assert.deepEqual(tab.downloads,[`pqcauth-signing-${a}.json`]);
 f.node('old-signer-password').value='synthetic transient';f.node('nav-accounts').onclick();assert.equal(f.node('old-signer-password').value,'');
 assert.equal(f.node('screen-accounts').hidden,false);await f.options()[1].onclick();
 assert.equal(f.node('screen-home').hidden,false);assert.equal(f.node('account-name').textContent,'Staking');
});
test('navigation away or session locking discards a pending export and hides all account management',async()=>{
 for(const action of ['navigate','lock']){
  const f=fixture(true);await f.flush();f.node('backup-shortcut').onclick();
  const pending=f.node('backup-actions').children[0].onclick();
  if(action==='navigate')f.node('nav-home').onclick();else f.lock();
  f.finishExport();await pending;assert.deepEqual(f.downloads,[]);
  if(action==='lock'){assert.equal(f.node('saved-area').hidden,true);assert.equal(f.node('wallet-footer').hidden,true);}
 }
});
test('empty signer offers account onboarding and settings, with no misleading connected key',async()=>{
 const f=fixture(false,{[vaultKey(a)]:null,[vaultKey(b)]:null});await f.flush();
 assert.equal(f.node('empty').hidden,false);assert.equal(f.node('account-content').hidden,true);
 f.node('empty-add').onclick();assert.equal(f.node('screen-add').hidden,false);assert.equal(f.node('back').hidden,false);
 f.node('back').onclick();assert.equal(f.node('screen-accounts').hidden,false);
 f.node('nav-settings').onclick();assert.equal(f.node('screen-settings').hidden,false);
});

test('account read failure blocks empty-account onboarding and offers a working retry',async()=>{
 const f=fixture(false,{},true);await f.flush();
 assert.equal(f.node('accounts-error').hidden,false);assert.equal(f.node('screen-home').hidden,true);
 assert.equal(f.node('screen-accounts').hidden,true);assert.equal(f.node('nav-accounts').disabled,true);
 f.failRead(false);await f.node('retry-accounts').onclick();
 assert.equal(f.node('accounts-error').hidden,true);assert.equal(f.node('screen-home').hidden,false);
 assert.equal(f.node('nav-accounts').disabled,false);assert.equal(f.node('account-name').textContent,'Personal');
});
test('fallback account labels are searchable and incomplete backup state is not called ready',async()=>{
 const f=fixture(false,{[model.nameKey(a)]:'',[vaultKey(a)]:{...record(a),verified:{signing:false,recovery:false}}});await f.flush();
 assert.equal(f.node('key-readiness').textContent,'Backup verification needed');
 assert.equal(f.node('key-readiness').parentElement['data-state'],'incomplete');
 f.node('account-search').value='Account 1';f.node('account-search').oninput();assert.equal(f.options().length,1);
 assert.equal(f.options()[0].children[0].children[0].textContent,'Account 1');
});

test('resume setup has one heading, retains the same owner and never creates replacement keys',async()=>{
 const f=fixture(false,{[vaultKey(a)]:{...record(a),verified:{signing:false,recovery:false}}});await f.flush();
 const before=JSON.stringify(f.saved);
 await f.node('home-resume').onclick();
 assert.equal(f.node('screen-add').hidden,false);
 assert.equal(f.node('add-title').textContent,'Continue account setup');
 assert.equal(f.node('add-subtitle').hidden,true);
 assert.equal(f.node('resume-owner').textContent,a);
 assert.equal(f.node('resume-owner').hidden,false);
 assert.equal(f.node('resume-instructions').hidden,false);
 assert.equal(f.node('add-instructions').hidden,true);
 f.languageChange();assert.equal(f.node('add-subtitle').hidden,true);
 assert.equal(JSON.stringify(f.saved),before);assert.deepEqual(f.writes,[]);
 assert.deepEqual(f.calls.map(c=>c.action),['focusRequest']);
 f.node('back').onclick();f.node('add-account').onclick();
 assert.equal(f.node('add-title').textContent,'Add account');
 assert.equal(f.node('add-subtitle').hidden,false);
 assert.equal(f.node('add-subtitle').textContent,'Connect a Keplr account');
 assert.equal(f.node('resume-instructions').hidden,true);
 assert.equal(f.node('resume-owner').hidden,true);
});

test('empty accounts are distinct from a search with no matches; navigation names the visible screen',async()=>{
 const empty=fixture(false,{[vaultKey(a)]:null,[vaultKey(b)]:null});await empty.flush();
 empty.node('nav-accounts').onclick();
 assert.match(empty.node('account-no-results').textContent,/No accounts added yet/);
 assert.equal(empty.node('nav-accounts').attributes['aria-current'],'page');
 const f=fixture(false);await f.flush();
 assert.equal(f.node('key-readiness').parentElement['data-state'],'saved');
 f.node('nav-accounts').onclick();f.node('account-search').value='missing';f.node('account-search').oninput();
 assert.equal(f.node('account-no-results').textContent,'No matching accounts.');
 await f.options();f.node('account-search').value='';f.node('account-search').oninput();await f.options()[1].onclick();
 assert.equal(f.node('screen-home').hidden,false);assert.equal(f.node('nav-home').attributes['aria-current'],'page');
 assert.equal(f.node('nav-accounts').attributes['aria-current'],'false');
});

test('a verified rotation disables the stale signing-key export before the worker rejects it',async()=>{
 const f=fixture(true,{[vaultKey(a)]:{...record(a),rotation:{publicKey:'replacement',verified:true}}});await f.flush();
 assert.equal(f.node('backup-actions').children[0].disabled,true);
 assert.equal(f.node('backup-actions').children[0].attributes['aria-describedby'],'backup-rotation-note');
 assert.match(f.node('backup-rotation-note').textContent,/finish or discard/);
});
test('password change validates before calling worker, preserves correctable input and clears on navigation',async()=>{
 const f=fixture(false);await f.flush();f.node('nav-settings').onclick();
 const old=f.node('old-signer-password'),next=f.node('new-signer-password'),confirm=f.node('confirm-signer-password');
 old.value='old-password';next.value=confirm.value='too-short';await f.node('change-signer-password').onclick();
 assert.equal(f.calls.length,0);assert.equal(next.value,'too-short');assert.equal(next.attributes['aria-invalid'],'true');
 next.value='Maple-pine-7456!';confirm.value='mismatch';await f.node('change-signer-password').onclick();
 assert.equal(f.calls.length,0);assert.match(f.node('change-password-match').textContent,/do not match/);
 confirm.value=next.value;f.passwordError('Wrong signer password');await f.node('change-signer-password').onclick();
 assert.equal(f.calls.length,1);assert.equal(old.value,'');assert.equal(next.value,'Maple-pine-7456!');
 f.node('reveal-signer-password').onclick();assert.equal(next.type,'text');assert.equal(confirm.type,'text');
 assert.equal(f.node('status').attributes['data-tone'],'error');f.languageChange();
 assert.equal(f.node('status').attributes['data-tone'],'error');
 f.node('nav-home').onclick();assert.equal(next.value,'');assert.equal(confirm.value,'');assert.equal(next.type,'password');
});

test('details keeps rename drafts across language changes and discards them on cancel or account switch',async()=>{
 const f=fixture(false);await f.flush();
 f.node('nav-settings').onclick();f.node('manage').onclick();f.node('edit-name').onclick();
 f.node('account-alias').value='Unsaved name';f.languageChange();
 assert.equal(f.node('screen-details').hidden,false);assert.equal(f.node('alias-editor').hidden,false);
 assert.equal(f.node('account-alias').value,'Unsaved name');f.node('cancel-name').onclick();
 assert.equal(f.node('details-account-name').textContent,'Personal');assert.equal(f.node('alias-editor').hidden,true);
 f.node('edit-name').onclick();f.node('account-alias').value='Other draft';f.node('choose-account').onclick();await f.options()[1].onclick();
 assert.equal(f.node('screen-details').hidden,false);assert.equal(f.node('account-alias').value,'Staking');
 assert.equal(f.node('alias-editor').hidden,true);assert.equal(f.node('fingerprints').children.length,2);
});

test('rotation activation preserves only the current account export and its verification',async()=>{
 const old={...record(a),signingPublicKey:'old',rotation:{publicKey:'new',verified:true}};
 const active={...record(a),signingPublicKey:'new',records:{signing:{v:3,public_key_sha256:'new-fingerprint'}}};
 for(const fail of [false,true]){
  const f=fixture(true,{[vaultKey(a)]:old});await f.flush();f.node('backup-shortcut').onclick();
  const download=f.node('backup-actions').children[0].onclick();
  if(fail){await f.set({[vaultKey(a)]:active});await f.flush();f.finishExport('Download unavailable');await download;
   assert.equal(f.node('status').textContent,'Download unavailable');
  }else{
   f.finishExport();await download;await f.set({[vaultKey(a)]:active});await f.flush();
   assert.equal(f.node('export-check').hidden,false);
   assert.match(f.node('status').textContent,/Select the downloaded/);
   f.node('export-file').files=[Object.assign(new Blob([JSON.stringify({public_key_sha256:'new-fingerprint',role:'signing',owner:a,chain_id:N.chainId,network_id:N.networkId})]),{name:'key.json'})];
   await f.node('export-file').onchange();await f.node('export-verify').onclick();
   assert.equal(f.node('status').textContent,'Backup verified.');
  }
 }
});

test('reselecting a matching download clears stale file errors and never reuses a password',async()=>{
  const f=fixture();await f.flush();f.node('backup-shortcut').onclick();
  const download=f.node('backup-actions').children[0].onclick();f.finishExport();await download;
  const choose=async owner=>{
    const file=JSON.stringify({owner,role:'signing',chain_id:N.chainId,network_id:N.networkId,ct:'fixture'});
    f.node('export-file').files=[Object.assign(new Blob([file]),{name:'backup.json'})];
    await f.node('export-file').onchange();
  };
  await choose(a);
  f.node('export-password').value='previous';
  await choose(b);
  assert.match(f.node('status').textContent,/mismatch/);
  assert.equal(f.node('export-password').value,'');
  assert.equal(f.node('export-password-wrap').hidden,true);
  assert.equal(f.node('export-verify').hidden,true);
  await choose(a);
  assert.equal(f.node('status').textContent,'');
  assert.equal(f.node('export-password-wrap').hidden,false);
  assert.equal(f.node('export-verify').hidden,false);
  assert.equal(f.calls.some(c=>c.action==='verifyExport'),false);
});
