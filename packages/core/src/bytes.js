export const bytesEqual = (a, b) => a?.length === b?.length && a?.every((v, i) => v === b[i]);
export const b64 = bytes => btoa(String.fromCharCode(...bytes));
export const unb64 = value => Uint8Array.from(atob(value), c => c.charCodeAt(0));
export const hex = bytes => Array.from(bytes, n => n.toString(16).padStart(2, '0')).join('');
export const sha256 = async bytes => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));
export const storageKey = (chain, owner, kind = 'signing') => `pqcauth-test-v2:${chain}:${owner}:${kind}`;
