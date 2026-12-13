export function keyringCall(action,args={},id){
  return new Promise((resolve,reject)=>chrome.runtime.sendMessage({op:'keyring',action,args,...(id?{id}:{})},reply=>{
    if(chrome.runtime.lastError||!reply?.ok)reject(Error(reply?.error||'Signer is unavailable. Reopen the extension.'));
    else resolve(reply.result);
  }));
}

// Real interaction renews idle time; status polling and synthetic events do not.
export function trackSignerActivity(id){
  let last=0;
  const activity=event=>{
    if(!event.isTrusted||document.visibilityState!=='visible'||Date.now()-last<10000)return;
    last=Date.now();keyringCall('activity',{},id).catch(()=>{});
  };
  const events=['pointerdown','keydown','input','change'];
  for(const name of events)document.addEventListener(name,activity,{capture:true,passive:true});
  window.addEventListener('pagehide',()=>{for(const name of events)document.removeEventListener(name,activity,true);},{once:true});
}
