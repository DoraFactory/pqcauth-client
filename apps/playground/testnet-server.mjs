// Local assets and a fixed upstream proxy. No keys, faucet, CLI, signing, or evidence upload APIs.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), 'dist');
const portalRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '../portal/dist');
const portalAssets = new Map([['/signer/', 'index.html'], ['/signer/index.html', 'index.html'], ['/signer/app.js', 'app.js'], ['/signer/style.css', 'style.css'], ['/signer/base.css', 'base.css']]);
for (const name of ['dora-factory-wordmark.png', 'plex-regular.ttf', 'plex-semibold.ttf', 'space-semibold.ttf']) portalAssets.set('/signer/assets/' + name, 'assets/' + name);
const port = Number(process.env.PQC_TEST_PORT || 8787);
const origin = `http://127.0.0.1:${port}`;
const token = randomBytes(32).toString('hex');
export const CONFIG = Object.freeze({ chain_id: 'vota-testnet', chain_name: 'Dora Vota Long-Term Testnet',
  rpc: 'https://vota-testnet-rpc.dorafactory.org', rest: 'https://vota-testnet-rest.dorafactory.org',
  network_id: '0XSwgkx4YtjVQ27PGAvvRNVehBUCpPYruAazPamiX0M=',
  version: 'v1.1.0', commit: '7cd976b85de27f43fc06cc434299567f30ef23ca',
  denom: 'peaka', gas_price: '10000000000', explorer: 'https://vota-testnet-explorer.dorafactory.org/doravotatestnet' });
const assets = new Map([['/', 'browser.html'], ['/browser.html', 'browser.html'], ['/browser-app.js', 'browser-app.js'],
  ['/pqc-bundle.js', 'pqc-bundle.js'], ['/browser.css', 'browser.css']]);
for (const name of ['dora-factory-wordmark.png', 'plex-regular.ttf', 'plex-semibold.ttf', 'space-semibold.ttf']) assets.set('/assets/' + name, 'assets/' + name);
const readRoutes = [ /^\/cosmos\/base\/tendermint\/v1beta1\/(node_info|blocks\/latest)$/,
  /^\/doravota\/pqcauth\/v1\/params$/,
  /^\/doravota\/pqcauth\/v1\/accounts\/dora1[0-9a-z]{38}(\/keys\/[0-9]+)?$/,
  /^\/doravota\/pqcauth\/v1\/accounts\/dora1[0-9a-z]{38}\/keys\?pagination\.limit=1$/,
  /^\/cosmos\/auth\/v1beta1\/account_info\/dora1[0-9a-z]{38}$/,
  /^\/cosmos\/bank\/v1beta1\/balances\/dora1[0-9a-z]{38}$/,
  /^\/cosmos\/tx\/v1beta1\/txs\/[A-Fa-f0-9]{64}$/ ];
const server = http.createServer(async (req, res) => {
  const send = (status, data, type = 'application/json', stateHeight) => {
    res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
      ...(stateHeight && /^[1-9][0-9]{0,18}$/.test(stateHeight) ? { 'X-Cosmos-Block-Height': stateHeight } : {}),
      'Referrer-Policy': 'no-referrer', 'Cross-Origin-Resource-Policy': 'same-origin',
      'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'" });
    res.end(typeof data === 'string' || Buffer.isBuffer(data) ? data : JSON.stringify(data));
  };
  try {
    const pageNavigation = req.method === 'GET' && ['/', '/browser.html', '/signer/', '/signer/index.html'].includes(req.url) && req.headers['sec-fetch-mode'] === 'navigate';
    if (req.headers.host !== `127.0.0.1:${port}` || (!pageNavigation && (
        (req.headers.origin && req.headers.origin !== origin) || req.headers['sec-fetch-site'] === 'cross-site'))) {
      return send(403, { error: 'Only the local test page can access this service' });
    }
    if (req.method === 'GET' && portalAssets.has(req.url)) {
      const name = portalAssets.get(req.url);
      return send(200, await readFile(path.join(portalRoot, name)), name.endsWith('.js') ? 'text/javascript' : name.endsWith('.css') ? 'text/css' : name.endsWith('.png') ? 'image/png' : name.endsWith('.ttf') ? 'font/ttf' : 'text/html; charset=utf-8');
    }
    if (req.method === 'GET' && assets.has(req.url)) {
      const name = assets.get(req.url);
      return send(200, await readFile(path.join(root, name)), name.endsWith('.js') ? 'text/javascript' :
        name.endsWith('.css') ? 'text/css' : name.endsWith('.png') ? 'image/png' : name.endsWith('.ttf') ? 'font/ttf' : 'text/html; charset=utf-8');
    }
    if (req.method === 'GET' && req.url === '/api/config') return send(200, { ...CONFIG, token });
    // Fixed read-only status endpoint; no arbitrary RPC proxy is exposed.
    if (req.method === 'GET' && req.url === '/api/network-status') {
      const result = await fetch(CONFIG.rpc + '/status', { signal: AbortSignal.timeout(7000), redirect: 'error' });
      return send(result.status, await result.text());
    }
    const upstreamPath = req.url.startsWith('/rest/') ? req.url.slice(5) : '';
    const isRead = req.method === 'GET' && readRoutes.some(pattern => pattern.test(upstreamPath));
    const isWrite = req.method === 'POST' && ['/cosmos/tx/v1beta1/simulate', '/cosmos/tx/v1beta1/txs'].includes(upstreamPath);
    if (!isRead && !isWrite) return send(404, { error: 'Route not available' });
    const stateHeight = req.headers['x-cosmos-block-height'];
    if (stateHeight !== undefined && (!isRead || !/^[1-9][0-9]{0,18}$/.test(stateHeight) || BigInt(stateHeight) > 0x7fffffffffffffffn)) {
      return send(400, { error: 'Invalid query height' });
    }
    let body;
    if (isWrite) {
      if (req.headers.origin !== origin || req.headers['x-pqc-token'] !== token || req.headers['content-type'] !== 'application/json') {
        return send(403, { error: 'Invalid local request' });
      }
      const chunks = []; let size = 0;
      for await (const chunk of req) { size += chunk.length; if (size > 100000) return send(413, { error: 'Request too large' }); chunks.push(chunk); }
      const parsed = JSON.parse(Buffer.concat(chunks).toString());
      if (!/^[A-Za-z0-9+/]+={0,2}$/.test(parsed.tx_bytes || '') ||
          Object.keys(parsed).some(key => !['tx_bytes', 'mode'].includes(key)) ||
          (upstreamPath.endsWith('/txs') && parsed.mode !== 'BROADCAST_MODE_SYNC')) return send(400, { error: 'Invalid transaction envelope' });
      body = JSON.stringify(parsed);
    }
    const result = await fetch(CONFIG.rest + upstreamPath, { method: req.method, body,
      headers: body ? { 'Content-Type': 'application/json' } : stateHeight ? { 'X-Cosmos-Block-Height': stateHeight } : {}, signal: AbortSignal.timeout(20000), redirect: 'error' });
    return send(result.status, await result.text(), 'application/json', result.headers.get('x-cosmos-block-height'));
  } catch (error) { return send(502, { error: `Testnet request failed: ${error.message}` }); }
});
server.listen(port, '127.0.0.1', () => console.log(`PQCAuth long-term testnet page: ${origin}`));
