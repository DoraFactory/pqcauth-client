export function keyringCall(action,args={},id){
  return new Promise((resolve,reject)=>chrome.runtime.sendMessage({op:'keyring',action,args,...(id?{id}:{})},reply=>{
    if(chrome.runtime.lastError||!reply?.ok)reject(Error(reply?.error||'Signer is unavailable. Reopen the extension.'));
    else resolve(reply.result);
  }));
}
