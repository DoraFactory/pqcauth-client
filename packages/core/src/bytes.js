// Accept byte views from another browser realm. Compare actual bytes without
// delegating iteration to wallet-returned objects or skipping array holes.
export function bytesEqual(a,b){
  if(!ArrayBuffer.isView(a)||!ArrayBuffer.isView(b)||
     Object.prototype.toString.call(a)!=='[object Uint8Array]'||
     Object.prototype.toString.call(b)!=='[object Uint8Array]'||a.length!==b.length)return false;
  for(let i=0;i<a.length;i++)if(a[i]!==b[i])return false;
  return true;
}
export const b64 = bytes => btoa(String.fromCharCode(...bytes));
export const unb64 = value => Uint8Array.from(atob(value), c => c.charCodeAt(0));
export const hex = bytes => Array.from(bytes, n => n.toString(16).padStart(2, '0')).join('');
export const sha256 = async bytes => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));
export const storageKey = (chain, owner, kind = 'signing') => `pqcauth-test-v2:${chain}:${owner}:${kind}`;
