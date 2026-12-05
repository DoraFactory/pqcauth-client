import { SIGNER_CHANNEL, SIGNER_IDLE_MS, SIGNER_SETUP_MAX_MS } from '@dorafactory/pqcauth-sdk/signer-config';
import { SIGNER_ORIGINS } from '@dorafactory/pqcauth-sdk/signer-config';
import { exact, walletRequest, intentRequest } from '@dorafactory/pqcauth-sdk/signer-protocol';
export function validateExternal(message,sender){
  if(sender.id||!SIGNER_ORIGINS.includes(sender.origin)||!Number.isInteger(sender.tab?.id)||sender.frameId!==0||typeof sender.documentId!=='string'||!sender.documentId||
     (sender.documentLifecycle!==undefined&&sender.documentLifecycle!=='active'))throw Error('Only the approved top-level test page can connect');
  const url=new URL(sender.url);if(url.origin!==sender.origin)throw Error('Unapproved website');
  if(JSON.stringify(message).length>32768)throw Error('Request too large');
  exact(message,['channel','method','args']);if(message.channel!==SIGNER_CHANNEL)throw Error('Unknown channel');
  if(['connect','startConnect','getAccount'].includes(message.method))walletRequest(message.args);
  else if(message.method==='connectionStatus'){
    exact(message.args,['requestId']);
    if(typeof message.args.requestId!=='string'||!/^[a-f0-9-]{36}$/.test(message.args.requestId))throw Error('Invalid connection request ID');
  }
  else if(message.method==='sign')intentRequest(message.args);
  else if(message.method==='ping')exact(message.args,[]);
  else throw Error('Unsupported signer method');
  return message;
}
export function isApprovalSender(sender,extensionId,pending){
  return !!pending&&sender.id===extensionId&&(sender.documentLifecycle===undefined||sender.documentLifecycle==='active')&&typeof sender.documentId==='string'&&!!sender.documentId&&(!sender.tab||(sender.tab.id===pending.uiTabId&&sender.tab.windowId===pending.windowId))&&(sender.frameId===undefined||sender.frameId===0)&&sender.url===`chrome-extension://${extensionId}/approve.html#${pending.id}`&&Date.now()<pending.expires;
}
export const grantKey=(origin,owner)=>'grant:'+origin+':'+owner;
export class PendingApproval {
  current=null;
  begin(request,sender,reply){
    if(this.current)throw Error('Another approval is open. Complete or close it first.');
    const id=crypto.randomUUID(),now=Date.now();this.current={id,request,sender,reply,expires:now+SIGNER_IDLE_MS,maxExpires:now+(request.method==='connect'?SIGNER_SETUP_MAX_MS:SIGNER_IDLE_MS)};return this.current;
  }
  take(id){if(!this.current||this.current.id!==id||Date.now()>=this.current.expires)throw Error('Request closed or expired');return this.current;}
  cancel(id,error){
    const p=this.current;
    if(!p||p.id!==id)return;
    this.current=null;
    p.reply({ok:false,error});
  }
  finish(id,result,error){if(error)return this.cancel(id,error);const p=this.take(id);this.current=null;p.reply({ok:true,result});return p;}
}
