import { CONFIG, CHANNEL, isBridgeUrl, isUiSender, validateRequest } from './config.js';

chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
chrome.action.onClicked.addListener(async () => {
  const url = chrome.runtime.getURL('app.html');
  const tabs = await chrome.tabs.query({});
  const old = tabs.find(t => t.url === url);
  if (old) { await chrome.tabs.update(old.id, { active: true }); await chrome.windows.update(old.windowId, { focused: true }); }
  else await chrome.tabs.create({ url });
});

let bridgeId;
let busy = false;
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function bridgeTab() {
  if (bridgeId) {
    const t = await chrome.tabs.get(bridgeId).catch(() => null);
    if (t && isBridgeUrl(t.url)) return t;
    bridgeId = undefined;
  }
  const health = await fetch(CONFIG.bridge, { signal: AbortSignal.timeout(3000), redirect: 'error' });
  if (!health.ok || health.headers.get('X-PQC-Bridge') !== '1') throw new Error('Run npm run bridge first (port 8790); it is independent of the original web service.');
  const existing = (await chrome.tabs.query({})).find(t => isBridgeUrl(t.url));
  const tab = existing || await chrome.tabs.create({ url: CONFIG.bridge, active: false });
  bridgeId = tab.id;
  for (let i = 0; i < 50; i++) {
    const current = await chrome.tabs.get(tab.id);
    if (!isBridgeUrl(current.url || current.pendingUrl)) throw new Error('Bridge page URL changed');
    if (current.status === 'complete') return current;
    await delay(100);
  }
  throw new Error('Bridge page load timed out');
}
async function bridge(request) {
  validateRequest(request);
  if (busy) throw new Error('Another Keplr request is pending');
  busy = true;
  try {
    const tab = await bridgeTab();
    // Probe receiver readiness before any operation that can prompt or sign. Never retry signing.
    let ready = false;
    for (let i = 0; i < 25; i++) {
      try { ready = (await chrome.tabs.sendMessage(tab.id, { channel: CHANNEL, ready: true }, { frameId: 0 }))?.ready === true; } catch {}
      if (ready) break;
      await delay(100);
    }
    if (!ready) throw new Error('Bridge script is not ready; refresh the bridge tab and try again');
    const response = await chrome.tabs.sendMessage(tab.id, { channel: CHANNEL, id: crypto.randomUUID(), request }, { frameId: 0 });
    if (!isBridgeUrl((await chrome.tabs.get(tab.id)).url)) throw new Error('Bridge page navigated during the request');
    if (!response?.ok) throw new Error(response?.error || 'The bridge returned no result');
    return response.value;
  } finally { busy = false; }
}
async function directProbe() {
  const started = Date.now();
  let timer;
  try {
    const result = await Promise.race([
      chrome.runtime.sendMessage(CONFIG.keplrId, { type: 'pqcauth-connectivity-probe', nonce: crypto.randomUUID() }),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('External messaging did not respond within 3 seconds')), 3000); }),
    ]);
    return { transport: 'runtime.sendMessage(extensionId)', receivedResponse: true, responseType: typeof result, elapsedMs: Date.now() - started,
      note: 'A message response does not prove signing API support; the supported protocol still needs verification.' };
  } catch (e) {
    return { transport: 'runtime.sendMessage(extensionId)', receivedResponse: false, error: e.message, elapsedMs: Date.now() - started };
  } finally { clearTimeout(timer); }
}
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message?.channel !== CHANNEL) return;
  if (message.event === 'keystorechange' && sender.id === chrome.runtime.id && sender.tab?.id === bridgeId && sender.frameId === 0 && isBridgeUrl(sender.url)) {
    chrome.runtime.sendMessage({ channel: CHANNEL, event: 'accountChanged' }).catch(() => {});
    return;
  }
  if (!isUiSender(sender, chrome.runtime.id)) return;
  const task = message.op === 'directProbe' ? directProbe() : message.op === 'bridge' ? bridge(message.request) : Promise.reject(new Error('Unknown operation'));
  task.then(value => reply({ ok: true, value }), error => reply({ ok: false, error: error.message }));
  return true;
});
