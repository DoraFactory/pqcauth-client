import { SIGNER_EXPLORER_URL, SIGNER_ORIGINS } from '@dorafactory/pqcauth-sdk/signer-config';

// Release configuration owns the target. Never navigate to an arbitrary stored URL.
export async function openExplorer(rotationOwner){
  const target=new URL(SIGNER_EXPLORER_URL);
  if(rotationOwner)target.searchParams.set('rotateFor',rotationOwner);
  if(!SIGNER_ORIGINS.includes(target.origin))throw Error('Explorer is not configured for this signer release.');
  const tabs=await chrome.tabs.query({url:target.origin+'/*'});
  const tab=tabs.find(t=>t.url===target.href)||tabs.find(t=>{try{return new URL(t.url).origin===target.origin;}catch{return false;}});
  if(tab){
    await chrome.tabs.update(tab.id,{active:true,...(tab.url!==target.href?{url:target.href}:{})});
    await chrome.windows.update(tab.windowId,{focused:true});
  }else await chrome.tabs.create({url:target.href});
}
