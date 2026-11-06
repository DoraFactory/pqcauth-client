import { CHANNEL, isBridgeUrl, validateRequest } from './config.js';
if (window.top === window && isBridgeUrl(location.href)) {
  chrome.runtime.onMessage.addListener((message, sender, reply) => {
    if (sender.id !== chrome.runtime.id || message?.channel !== CHANNEL) return;
    if (message.ready) { reply({ ready: true }); return; }
    try { validateRequest(message.request); } catch (e) { reply({ ok: false, error: e.message }); return; }
    const id = message.id;
    const cleanup = () => { clearTimeout(timer); window.removeEventListener('message', receive); };
    const receive = event => {
      const d = event.data;
      if (event.source !== window || event.origin !== location.origin || d?.channel !== CHANNEL || d.kind !== 'result' || d.id !== id) return;
      cleanup(); reply(d.response);
    };
    const timer = setTimeout(() => { cleanup(); reply({ ok: false, error: 'Keplr 请求超时，请先关闭未完成的 Keplr 确认窗口；不会自动重试。' }); }, 120000);
    window.addEventListener('message', receive);
    window.postMessage({ channel: CHANNEL, kind: 'request', id, request: message.request }, location.origin);
    return true;
  });
  window.addEventListener('keplr_keystorechange', () => {
    chrome.runtime.sendMessage({ channel: CHANNEL, event: 'keystorechange' }).catch(() => {});
  });
}
