import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {readFileSync} from 'node:fs';
import * as bytes from '@dorafactory/pqcauth-core/bytes';import * as vaultTools from '../src/vault.js';import * as engine from '../src/engine.js';
import {formatDora} from '@dorafactory/pqcauth-sdk';import {SIGNER_NETWORK as N} from '@dorafactory/pqcauth-sdk/signer-config';
import {wallet,fakeChain} from './fixtures.mjs';
const source=readFileSync(new URL('../src/approve.js',import.meta.url),'utf8').replace(/^import[\s\S]*?;\n/gm,'');
function fixture(initial){
  const nodes=new Map(),saved={},sent=[],chain=fakeChain(initial,false);
  const node=id=>{if(!nodes.has(id))nodes.set(id,{textContent:'',value:'',hidden:false,disabled:false,files:[],click(){return this.onclick?.();}});return nodes.get(id);};
  const context={id:'request',origin:N.origin,request:{method:'connect',args:wallet}};
  if(initial)saved[vaultTools.vaultKey(wallet.owner)]=structuredClone(initial);
  const ctx=vm.createContext({...bytes,...vaultTools,...engine,formatDora,N,Uint8Array,crypto,Blob,URL,setTimeout,clearInterval(){},setInterval(){return 1;},
    SignerChain:class{constructor(){return chain;}},location:{hash:'#request'},
    setupLanguage(){},translate:s=>s,uiText:(id,s)=>node(id).textContent=s,localStorage:{},
    document:{documentElement:{lang:'en'},getElementById:node,querySelectorAll:()=>[...nodes.values()],createElement:()=>({click(){}})},
    window:{addEventListener(){},close(){sent.push('closed');}},navigator:{language:'en',locks:{request:async(n,fn)=>fn()}},
    chrome:{runtime:{sendMessage:(m,cb)=>{sent.push(m);cb({ok:true,result:m.op==='context'?context:true});}},storage:{local:{get:async k=>({[k]:saved[k]}),set:async v=>Object.assign(saved,structuredClone(v))}}},
  });vm.runInContext(source,ctx);
  return {node,saved,sent,run:s=>vm.runInContext(s,ctx),ready:()=>new Promise(r=>setTimeout(r,10))};
}
test('actual approval UI persists both encrypted backups before download and resumes recovery after reload',async()=>{
  const f=fixture();await f.ready();f.node('password').value='synthetic-ui-password';await f.node('generate').onclick();
  const key=vaultTools.vaultKey(wallet.owner),saved=f.saved[key];assert.ok(saved.records.signing&&saved.records.recovery);assert.equal(f.node('download').hidden,false);
  f.node('file').files=[{size:1000,text:async()=>JSON.stringify(saved.records.signing)}];await f.node('file').onchange();assert.equal(f.saved[key].verified.signing,true);assert.equal(f.saved[key].verified.recovery,false);assert.match(f.node('backup-step').textContent,/Step 2/);assert.equal(f.node('download').hidden,false);
  const reload=fixture(f.saved[key]);await reload.ready();assert.match(reload.node('backup-step').textContent,/Step 2/);assert.equal(reload.node('download').hidden,false);
  reload.node('password').value='synthetic-ui-password';reload.node('file').files=[{size:1000,text:async()=>JSON.stringify(saved.records.recovery)}];await reload.node('file').onchange();assert.equal(reload.node('continue').hidden,false);
  await reload.node('continue').onclick();assert.ok(reload.sent.some(m=>m.op==='finish'));assert.equal(reload.node('password').value,'');
});
test('actual approval UI rejects wrong-role backup without losing encrypted recovery draft',async()=>{
  const f=fixture();await f.ready();f.node('password').value='synthetic-ui-password';await f.node('generate').onclick();const key=vaultTools.vaultKey(wallet.owner),saved=f.saved[key];
  f.node('file').files=[{size:1000,text:async()=>JSON.stringify(saved.records.recovery)}];await f.node('file').onchange();assert.equal(f.saved[key].verified.signing,false);assert.ok(f.saved[key].records.recovery);assert.match(f.node('status').textContent,/role mismatch/);assert.equal(f.node('password').value,'');
});
