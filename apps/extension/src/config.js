export const CONFIG = Object.freeze({
  chainId: 'vota-testnet',
  networkId: '0XSwgkx4YtjVQ27PGAvvRNVehBUCpPYruAazPamiX0M=',
  rest: 'https://vota-testnet-rest.dorafactory.org',
  rpc: 'https://vota-testnet-rpc.dorafactory.org',
  commit: '7cd976b85de27f43fc06cc434299567f30ef23ca',
  keplrId: 'dmkamcknogkgcdfhhbddcghachkejeap',
  bridge: 'http://127.0.0.1:8790/pqc-keplr-bridge',
});
export const CHANNEL = 'dora-pqc-keplr-lab-v1';
export function isBridgeUrl(url) {
  try { const u = new URL(url); return u.origin === new URL(CONFIG.bridge).origin && u.pathname === '/pqc-keplr-bridge' && !u.search; }
  catch { return false; }
}
export function isUiSender(sender, id) {
  return sender.id === id && sender.url === `chrome-extension://${id}/app.html`;
}
export function validateRequest(request) {
  if (!request || !['probe', 'connect', 'getKey', 'signDirect'].includes(request.op)) throw new Error('Unsupported bridge operation');
  if (request.op === 'signDirect') {
    const a = request.args;
    if (!a || a.chainId !== CONFIG.chainId || !/^dora1[0-9a-z]{38}$/.test(a.owner) ||
        !/^(0|[1-9][0-9]*)$/.test(a.accountNumber) || a.accountNumber.length > 20 ||
        ![a.bodyBytes, a.authInfoBytes].every(x => typeof x === 'string' && x.length <= 24000 && /^[A-Za-z0-9+/]+={0,2}$/.test(x))) {
      throw new Error('Signing request format or network mismatch');
    }
  }
  return request;
}
