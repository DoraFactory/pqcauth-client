import test from 'node:test';import assert from 'node:assert/strict';
import {validateExternal,isApprovalSender,PendingApproval} from '../src/gateway.js';
import {SIGNER_CHANNEL,SIGNER_NETWORK as N} from '@dorafactory/pqcauth-sdk/signer-config';
import {wallet} from './fixtures.mjs';
const message={channel:SIGNER_CHANNEL,method:'connect',args:wallet};
const sender={origin:N.origin,url:N.origin+'/signer/',tab:{id:4},frameId:0,documentId:'doc-1'};
test('browser sender must be approved origin, port, top-level frame and document',()=>{
  assert.equal(validateExternal(message,sender),message);
  assert.equal(validateExternal(message,{...sender,documentLifecycle:'active'}),message);
  for(const documentLifecycle of ['cached','prerender','pending_deletion'])assert.throws(()=>validateExternal(message,{...sender,documentLifecycle}));
  for(const patch of [{origin:'https://evil.example'},{url:'http://127.0.0.1:8790/'},{frameId:1},{id:'another-extension'},{documentId:''},{tab:{}}])assert.throws(()=>validateExternal(message,{...sender,...patch}));
});
test('gateway rejects oversized, unknown and extra-secret requests',()=>{
  for(const m of [{...message,password:'secret'},{...message,method:'signBytes'},{...message,args:{...wallet,seed:'s'}},{...message,args:{owner:'x'.repeat(5000)}}])assert.throws(()=>validateExternal(m,sender));
});
test('only one request exists and closed/replayed/restarted approvals cannot finish',()=>{
  const pending=new PendingApproval();let result;const p=pending.begin(message,sender,r=>result=r);assert.throws(()=>pending.begin(message,sender,()=>{}),/Another/);
  pending.finish(p.id,null,'User closed');assert.equal(result.ok,false);assert.throws(()=>pending.finish(p.id,{}));assert.throws(()=>new PendingApproval().take(p.id));
});
test('approval must originate from its exact extension page and window before expiry',()=>{
  const pending={id:'request',uiTabId:8,windowId:9,expires:Date.now()+10000};
  const own={id:'extension',documentId:'approval-doc',url:'chrome-extension://extension/approve.html#request',tab:{id:8,windowId:9},frameId:0};
  assert.ok(isApprovalSender(own,'extension',pending));
  for(const documentLifecycle of ['cached','pending_deletion','prerender'])assert.equal(isApprovalSender({...own,documentLifecycle},'extension',pending),false);
  const withoutTab={...own};delete withoutTab.tab;delete withoutTab.frameId;assert.ok(isApprovalSender(withoutTab,'extension',pending));
  for(const patch of [{id:'evil'},{url:'chrome-extension://extension/manager.html'},{tab:{id:9,windowId:9}},{frameId:1},{documentId:''}])assert.equal(isApprovalSender({...own,...patch},'extension',pending),false);
  assert.equal(isApprovalSender(own,'extension',{...pending,expires:0}),false);
});
test('local Explorer is allowed only at its exact port and matching browser origin',()=>{
  const explorer={...sender,origin:'http://127.0.0.1:5173',url:'http://127.0.0.1:5173/doravotatestnet/pqcauth'};
  assert.equal(validateExternal(message,explorer),message);
  assert.throws(()=>validateExternal(message,{...explorer,url:sender.url}));
  assert.throws(()=>validateExternal(message,{...explorer,origin:'http://localhost:5173',url:'http://localhost:5173/'}));
});

test('top-level memo must remain readable in the signature review',()=>{
 const args={...wallet,kind:'send',recipient:wallet.owner,amount:'1',memo:'Invoice 123'};
 const sign=memo=>validateExternal({...message,method:'sign',args:{...args,memo}},sender);
 assert.ok(sign(args.memo));
 for(const memo of [String.fromCharCode(0x202e),String.fromCharCode(0x2067),'line\nbreak'])assert.throws(()=>sign(memo),/Invalid transaction text/);
});
