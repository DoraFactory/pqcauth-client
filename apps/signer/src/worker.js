import { ACTIONS } from '@dorafactory/pqcauth-sdk/signer-config';
import { SignerChain } from '@dorafactory/pqcauth-sdk/signer-chain';
import { validateExternal,isApprovalSender,PendingApproval,grantKey } from './gateway.js';
import { publicAccount,vaultKey,erase,pruneRecoveryDraft } from './vault.js';
import { registeredKeys,prepare,approve } from './engine.js';
import { Keyring } from './keyring.js';
import { b64 } from '@dorafactory/pqcauth-core/bytes';
const ready=chrome.storage.local.setAccessLevel({accessLevel:'TRUSTED_CONTEXTS'});
const approvals=new PendingApproval(),chain=new SignerChain();let timer,prepared,activeSigning;
const preparing=new Set();
const discard=()=>{erase(prepared?.signing);erase(activeSigning?.signing);prepared=null;};
const keyring=new Keyring(chrome.storage.local,Date.now,discard);
// Timers are best effort in MV3. Every private operation also checks the deadline;
// service-worker suspension discards the in-memory session and locks earlier.
setInterval(()=>keyring.status().catch(()=>keyring.lock()),10000).unref?.();
const fail=message=>{const p=approvals.current;if(!p)return;discard();approvals.finish(p.id,null,message);clearTimeout(timer);if(p.windowId)chrome.windows.remove(p.windowId).catch(()=>{});};
async function approvalContext(message,sender){
  const p=approvals.take(message.id);
  if(!isApprovalSender(sender,chrome.runtime.id,p))throw Error('Untrusted approval context');
  const contexts=await chrome.runtime.getContexts({documentIds:[sender.documentId]});
  if(!contexts.some(c=>c.tabId===p.uiTabId&&c.windowId===p.windowId&&c.documentUrl===sender.url&&c.frameId===0))throw Error('Approval document no longer belongs to this window');
  const tab=await chrome.tabs.get(p.sender.tab.id);
  if(new URL(tab.url||'').origin!==p.sender.origin)throw Error('Requesting page changed');
  return p;
}
async function trustedPage(sender){
  if(sender.id!==chrome.runtime.id||typeof sender.documentId!=='string'||(sender.frameId!==undefined&&sender.frameId!==0))throw Error('Untrusted signer page');
  const allowed=['popup.html','manager.html','approve.html'].map(p=>chrome.runtime.getURL(p));
  if(!allowed.includes(sender.url.split('#')[0]))throw Error('Untrusted signer page');
  const contexts=await chrome.runtime.getContexts({documentIds:[sender.documentId]});
  if(!contexts.some(c=>c.documentUrl===sender.url&&c.frameId===0))throw Error('Signer page is closed');
}
async function handleKeyring(message,sender){
  await trustedPage(sender);
  const {action,args={}}=message;
  if(action==='status')return keyring.status();
  if(action==='setup')return keyring.create(args.password,args.confirm);
  if(action==='unlock')return keyring.unlock(args.password);
  if(action==='lock'){keyring.lock();return keyring.status();}
  if(action==='changePassword')return keyring.changePassword(args.oldPassword,args.password,args.confirm);
  const isRequest=new URL(sender.url).pathname==='/approve.html';
  const p=isRequest?await approvalContext(message,sender):null;
  const owner=p?p.request.args.owner:args.owner;
  if(typeof owner!=='string')throw Error('Account is required');
  const sessionGuard=keyring.capture();
  const guard=async()=>{sessionGuard();if(p){await approvalContext(message,sender);sessionGuard();}};
  await guard();
  if(action==='migrate')return keyring.migrate(owner,args.password,args.recoveryPassword||args.password,guard);
  if(action==='export'){const record=await keyring.exportBackup(owner,args.role);await guard();return record;}
  if(!p)throw Error('Start this operation from Explorer.');
  if(action==='create'){
    if(p.request.method!=='connect')throw Error('Connection request required');
    if((await chain.snapshot(owner)).policy)throw Error('Account is already registered. Import its backup.');
    await guard();return keyring.createAccount(owner,guard);
  }
  if(action==='import'){
    if(p.request.method!=='connect')throw Error('Connection request required');
    const state=await chain.snapshot(owner),keys=await registeredKeys(chain,owner,state.policy);await guard();
    return keyring.importBackup(owner,args.record,args.password,keys,guard);
  }
  if(action==='connect'){
    if(p.request.method!=='connect')throw Error('Connection request required');
    const v=await keyring.account(owner),state=await chain.snapshot(owner),keys=await registeredKeys(chain,owner,state.policy);await guard();
    if(keys&&(keys.signingPublicKey!==v?.signingPublicKey||keys.recoveryPublicKey!==v?.recoveryPublicKey))throw Error('Stored keys do not match the registered account');
    if(!keys&&(!v?.verified.signing||!v?.verified.recovery))throw Error('Save and verify both backups first');
    const pair=await keyring.keys(v.records.signing,null,owner,'signing');
    try{if(b64(pair.publicKey)!==v.signingPublicKey)throw Error('Signing key mismatch');}finally{erase(pair);}
    await guard();const next=pruneRecoveryDraft(v,keys,state.policy?.policy);
    if(next!==v)await chrome.storage.local.set({[vaultKey(owner)]:next});await guard();
    const grant=grantKey(p.sender.origin,owner);await chrome.storage.local.set({[grant]:p.request.args.walletPublicKey});
    try{await guard();}catch(e){await chrome.storage.local.remove(grant);throw e;}
    keyring.touch();approvals.finish(p.id,publicAccount(next));clearTimeout(timer);return true;
  }
  if(action==='discard'){discard();return true;}
  if(action==='prepare'){
    if(p.request.method!=='sign')throw Error('Signature request required');
    if(prepared||preparing.has(p.id))throw Error('An operation is already prepared');
    preparing.add(p.id);
    try {
    const v=await keyring.account(owner);
    const result=await prepare(chain,p.request.args,v,null,()=>{},guard,keyring.keys.bind(keyring));
    try{await guard();if(prepared)throw Error('An operation is already prepared');prepared={...result,requestId:p.id,sessionGuard};keyring.touch();return {plan:result.plan};}catch(e){erase(result.signing);throw e;}
    }finally{preparing.delete(p.id);}
  }
  if(action==='approve'){
    if(p.request.method!=='sign'||prepared?.requestId!==p.id)throw Error('Prepare and review the operation first');
    const current=prepared;prepared=null;activeSigning=current;
    const reviewGuard=async()=>{await guard();current.sessionGuard();const grant=grantKey(p.sender.origin,owner);if((await chrome.storage.local.get(grant))[grant]!==p.request.args.walletPublicKey)throw Error('Website permission was revoked');};
    try{const result=await approve(chain,current,reviewGuard);await reviewGuard();keyring.touch();approvals.finish(p.id,result);clearTimeout(timer);return true;}finally{erase(current.signing);if(activeSigning===current)activeSigning=null;}
  }
  throw Error('Unknown keyring operation');
}
chrome.runtime.onMessageExternal.addListener((message,sender,reply)=>{
  (async()=>{
    await ready;validateExternal(message,sender);
    if(message.method==='ping'){reply({ok:true,result:{version:1,extensionVersion:chrome.runtime.getManifest().version,actions:[...ACTIONS]}});return;}
    const grant=grantKey(sender.origin,message.args.owner),saved=await chrome.storage.local.get([grant,vaultKey(message.args.owner)]);
    if(message.method!=='connect'&&saved[grant]!==message.args.walletPublicKey)throw Error('Connect and approve this account in PQC Signer first');
    if(message.method==='getAccount'){const v=saved[vaultKey(message.args.owner)];if(!v)throw Error('Account key is not saved');reply({ok:true,result:publicAccount(v)});return;}
    const p=approvals.begin(message,sender,reply);timer=setTimeout(()=>fail('Signer request expired'),300000);
    try{const win=await chrome.windows.create({url:chrome.runtime.getURL('approve.html#'+p.id),type:'popup',width:420,height:680,focused:true});
      if(approvals.current!==p){await chrome.windows.remove(win.id).catch(()=>{});return;}
      p.windowId=win.id;p.uiTabId=win.tabs?.[0]?.id;
    }catch(e){fail(e.message);}
  })().catch(e=>reply({ok:false,error:e.message}));return true;
});
chrome.runtime.onMessage.addListener((message,sender,reply)=>{
  (async()=>{
    await ready;
    if(message?.op==='keyring'){reply({ok:true,result:await handleKeyring(message,sender)});return;}
    if(!message||!['context','alive','reject'].includes(message.op))throw Error('Unknown internal operation');
    const p=await approvalContext(message,sender);
    if(message.op==='context'){reply({ok:true,result:{id:p.id,request:p.request,origin:p.sender.origin,expires:p.expires}});return;}
    if(message.op==='alive'){reply({ok:true,result:true});return;}
    fail('Request rejected');reply({ok:true,result:true});
  })().catch(e=>reply({ok:false,error:e.message}));return true;
});
chrome.tabs.onUpdated.addListener((id,change)=>{if(approvals.current?.sender.tab.id===id&&(change.status==='loading'||change.url))fail('Requesting page navigated; request cancelled');});
chrome.tabs.onRemoved.addListener(id=>{const p=approvals.current;if(p&&(p.sender.tab.id===id||p.uiTabId===id))fail('Signer or requesting page closed');});
chrome.windows.onRemoved.addListener(id=>{if(approvals.current?.windowId===id)fail('Signer window closed');});
