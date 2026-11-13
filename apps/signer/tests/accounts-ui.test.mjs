import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import * as model from '../src/accounts.js';
import { vaultKey } from '../src/vault.js';
import { SIGNER_NETWORK as N } from '@dorafactory/pqcauth-sdk/signer-config';
const source=readFileSync(new URL('../src/accounts-ui.js',import.meta.url),'utf8').replace(/^import[^\n]*\n/gm,'').replace('export function startAccounts','function startAccounts');
const a='dora1synthetic-account-a',b='dora1synthetic-account-b';
const record=owner=>({owner,records:{signing:{v:3,ct:'fixture-'+owner}}});
function fixture(manager=true, supplied={}) {
  const saved={[vaultKey(a)]:record(a),[vaultKey(b)]:record(b),[model.nameKey(a)]:'Personal',[model.nameKey(b)]:'Staking',['grant:http://127.0.0.1:5173:'+a]:'A',['grant:http://127.0.0.1:5173:'+b]:'B',...supplied};
  const nodes=new Map(),events={},changes=[],downloads=[],writes=[];let languageChange, pendingExport;
  function element(tag='div') {return {parentElement:{},tagName:tag,children:[],attributes:{},value:'',textContent:'',hidden:false,disabled:false,open:false,append(...nodes){this.children.push(...nodes);},replaceChildren(...nodes){this.children=nodes;},setAttribute(k,v){this.attributes[k]=v;},focus(){},click(){if(this.tagName==='a')downloads.push(this.download);return this.onclick?.();}};}
  const html=readFileSync(new URL(manager?'../manager.html':'../popup.html',import.meta.url),'utf8');
  for(const [,id] of html.matchAll(/id="([^"]+)"/g))nodes.set(id,element());
  const node=id=>nodes.get(id)||null;
  const flush=()=>new Promise(r=>setTimeout(r,5));
  const set=async values=>{Object.assign(saved,structuredClone(values));writes.push(structuredClone(values));for(const cb of changes)cb(Object.fromEntries(Object.keys(values).map(k=>[k,{}])),'local');};
  const ctx=vm.createContext({...model,N,console,Blob,URL:{createObjectURL:()=> 'blob:fixture',revokeObjectURL(){}},setTimeout(){},
    sha256:async()=> 'fingerprint',unb64:s=>s,
    mountKeyring:(_host,cb)=>{Promise.resolve().then(()=>cb({unlocked:true}));return {state:()=>({unlocked:true}),refresh:async()=>{},render(){}};},
    keyringCall:async()=>{await new Promise(r=>{pendingExport=r;});return {ct:'verified encrypted fixture'};},generateStrongPassword:()=> 'synthetic',
    document:{documentElement:{lang:'en'},getElementById:node,createElement:element},navigator:{language:'en',clipboard:{writeText:async()=>{}}},localStorage:{},location:{assign(){}},
    setupLanguage(_d,_s,_l,cb){languageChange=cb;},translate:s=>s,
    window:{addEventListener:(type,cb)=>events[type]=cb},
    chrome:{storage:{local:{get:async()=>structuredClone(saved),set,remove:async k=>{delete saved[k];for(const cb of changes)cb({[k]:{}},'local');}},onChanged:{addListener:cb=>changes.push(cb)}}},
  });
  vm.runInContext(source+'\nstartAccounts('+manager+');',ctx);
  return {saved,node,writes,downloads,flush,events,set,languageChange:()=>languageChange(),finishExport:()=>pendingExport(),options:()=>node('account-list').children};
}
test('actual account UI switches details, filters search, persists preference and clears password',async()=>{
  const f=fixture();await f.flush();assert.equal(f.node('account-address').textContent,a);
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
  f.node('account-alias').value='<b>Work</b>';await f.node('save-name').onclick();await f.flush();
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
test('empty and stale preferences recover safely; storage updates refresh names and language clears input',async()=>{
  const f=fixture(true,{[model.selectionKey]:'deleted'});await f.flush();assert.equal(f.node('account-address').textContent,a);
  await f.set({[model.nameKey(a)]:'Updated elsewhere'});await f.flush();assert.equal(f.node('account-name').textContent,'Updated elsewhere');
  f.node('old-account-password').value='transient';f.languageChange();assert.equal(f.node('old-account-password').value,'');
  const e=fixture(false,{[vaultKey(a)]:null,[vaultKey(b)]:null});await e.flush();assert.equal(e.node('empty').hidden,false);assert.equal(e.node('manage').disabled,true);
});
