import { ACTIONS } from '@dorafactory/pqcauth-sdk/signer-config';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import { validateExternal,isApprovalSender,PendingApproval,grantKey } from './gateway.js';
import { publicAccount,vaultKey } from './vault.js';
import { verifySignerResult } from '@dorafactory/pqcauth-sdk/signer-protocol';
const ready=chrome.storage.local.setAccessLevel({accessLevel:'TRUSTED_CONTEXTS'});
const approvals=new PendingApproval();let timer;
const fail=message=>{const p=approvals.current;if(!p)return;approvals.finish(p.id,null,message);clearTimeout(timer);if(p.windowId)chrome.windows.remove(p.windowId).catch(()=>{});};
chrome.runtime.onMessageExternal.addListener((message,sender,reply)=>{
  (async()=>{
    await ready;validateExternal(message,sender);
    if(message.method==='ping'){reply({ok:true,result:{version:1,extensionVersion:chrome.runtime.getManifest().version,actions:[...ACTIONS]}});return;}
    const grant=grantKey(sender.origin,message.args.owner);
    const saved=await chrome.storage.local.get([grant,vaultKey(message.args.owner)]);
    if(message.method!=='connect'&&saved[grant]!==message.args.walletPublicKey)throw Error('Connect and approve this account in PQC Signer first');
    if(message.method==='getAccount'){
      const v=saved[vaultKey(message.args.owner)];if(!v)throw Error('Account key is not saved');
      reply({ok:true,result:publicAccount(v)});return;
    }
    const p=approvals.begin(message,sender,reply);
    timer=setTimeout(()=>fail('Signer request expired'),300000);
    try{
      const win=await chrome.windows.create({url:chrome.runtime.getURL('approve.html#'+p.id),type:'popup',width:420,height:680,focused:true});
      if(approvals.current!==p){await chrome.windows.remove(win.id).catch(()=>{});return;}
      p.windowId=win.id;p.uiTabId=win.tabs?.[0]?.id;
    }catch(e){fail(e.message);}
  })().catch(e=>reply({ok:false,error:e.message}));
  return true;
});
chrome.runtime.onMessage.addListener((message,sender,reply)=>{
  (async()=>{
    await ready;
    if(!message||!['context','alive','finish','reject'].includes(message.op))throw Error('Unknown internal operation');
    const p=approvals.take(message.id);
    if(!isApprovalSender(sender,chrome.runtime.id,p))throw Error('Untrusted approval context');
    // Extension pages may omit sender.tab; bind the browser document to our approval window.
    const contexts=await chrome.runtime.getContexts({documentIds:[sender.documentId]});
    if(!contexts.some(c=>c.tabId===p.uiTabId&&c.windowId===p.windowId&&c.documentUrl===sender.url&&c.frameId===0))throw Error('Approval document no longer belongs to this window');
    // A real tab must still exist. Navigation and closure also cancel via events below.
    const tab=await chrome.tabs.get(p.sender.tab.id);
    if(new URL(tab.url||'').origin!==p.sender.origin)throw Error('Requesting page changed');
    if(message.op==='context'){reply({ok:true,result:{id:p.id,request:p.request,origin:p.sender.origin,expires:p.expires}});return;}
    if(message.op==='alive'){reply({ok:true,result:true});return;}
    if(message.op==='reject'){fail('Request rejected');reply({ok:true,result:true});return;}
    const v=(await chrome.storage.local.get(vaultKey(p.request.args.owner)))[vaultKey(p.request.args.owner)];
    if(!v?.signingPublicKey||!v?.recoveryPublicKey)throw Error('Complete key setup first');
    let result;
    if(p.request.method==='connect'){
      result=publicAccount(v);
      const key=grantKey(p.sender.origin,v.owner);
      await chrome.storage.local.set({[key]:p.request.args.walletPublicKey});
      if(approvals.current!==p){await chrome.storage.local.remove(key);throw Error('Connection request closed');}
    }else{
      const grant=grantKey(p.sender.origin,v.owner);
      if((await chrome.storage.local.get(grant))[grant]!==p.request.args.walletPublicKey)throw Error('Website permission was revoked');
      if(p.request.args.kind==='register'&&!publicAccount(v).backupReady)throw Error('Both backups must be verified before registration');
      verifySignerResult(p.request.args,publicAccount(v),message.result,ml_dsa65);result=message.result;
    }
    // Any asynchronous check may have raced with closing/navigation.
    approvals.take(p.id);approvals.finish(p.id,result);clearTimeout(timer);reply({ok:true,result:true});
  })().catch(e=>reply({ok:false,error:e.message}));
  return true;
});
chrome.tabs.onUpdated.addListener((id,change)=>{if(approvals.current?.sender.tab.id===id&&(change.status==='loading'||change.url))fail('Requesting page navigated; request cancelled');});
chrome.tabs.onRemoved.addListener(id=>{const p=approvals.current;if(p&&(p.sender.tab.id===id||p.uiTabId===id))fail('Signer or requesting page closed');});
chrome.windows.onRemoved.addListener(id=>{if(approvals.current?.windowId===id)fail('Signer window closed');});
