import Long from 'long';
import { CHANNEL, CONFIG, isBridgeUrl, validateRequest } from './config.js';
const b64 = b => btoa(String.fromCharCode(...b));
const bytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const packKey = k => ({ name: k.name, bech32Address: k.bech32Address, pubKey: b64(k.pubKey), algo: k.algo,
  isNanoLedger: !!k.isNanoLedger, isKeystone: !!k.isKeystone });
let busy = false;
async function provider() {
  for (let i = 0; i < 40; i++) {
    if (window.keplr) return window.keplr;
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('Keplr was not found on the bridge page; check extension availability and site permissions');
}
async function run(request) {
  validateRequest(request);
  const k = await provider();
  if (request.op === 'probe') return { provider: !!k, version: k.version, mode: k.mode, signDirect: typeof k.signDirect === 'function', origin: location.origin };
  if (request.op === 'connect') await k.enable(CONFIG.chainId);
  const current = await k.getKey(CONFIG.chainId);
  if (request.op !== 'signDirect') return packKey(current);
  const a = request.args;
  if (current.bech32Address !== a.owner) throw new Error('Keplr account mismatch; reconnect');
  if (current.algo !== 'secp256k1' || current.isNanoLedger || current.isKeystone) throw new Error('This lab supports only Keplr software secp256k1 accounts');
  const result = await k.signDirect(CONFIG.chainId, a.owner, { bodyBytes: bytes(a.bodyBytes), authInfoBytes: bytes(a.authInfoBytes),
    chainId: CONFIG.chainId, accountNumber: Long.fromString(a.accountNumber, true) }, { preferNoSetFee: true, preferNoSetMemo: true });
  return { signed: { bodyBytes: b64(result.signed.bodyBytes), authInfoBytes: b64(result.signed.authInfoBytes),
    chainId: result.signed.chainId, accountNumber: result.signed.accountNumber.toString() }, signature: result.signature };
}
if (window.top === window && isBridgeUrl(location.href)) window.addEventListener('message', async event => {
  const d = event.data;
  if (event.source !== window || event.origin !== location.origin || d?.channel !== CHANNEL || d.kind !== 'request' || typeof d.id !== 'string') return;
  let response;
  if (busy) response = { ok: false, error: 'Keplr is processing another request' };
  else {
    busy = true;
    try { response = { ok: true, value: await run(d.request) }; }
    catch (e) { response = { ok: false, error: e.message || String(e) }; }
    finally { busy = false; }
  }
  window.postMessage({ channel: CHANNEL, kind: 'result', id: d.id, response }, location.origin);
});
