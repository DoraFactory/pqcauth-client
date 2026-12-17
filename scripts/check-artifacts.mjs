// Offline migration checks: packaged assets, shared-code boundaries and local HTTP allowlist.
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import net from 'node:net';
import { createHash } from 'node:crypto';
import { UNPACKED_SIGNER_ID, STORE_SIGNER_ID } from '../packages/sdk/src/signer-id.js';
import { once } from 'node:events';
const root = new URL('../', import.meta.url);
const read = p => readFile(new URL(p, root), 'utf8');
const signerVersion = JSON.parse(await read('apps/signer/package.json')).version;
const sourceManifest = JSON.parse(await read('apps/signer/manifest.json'));
if (process.env.GITHUB_REF_TYPE === 'tag' && /^v\d+\./.test(process.env.GITHUB_REF_NAME)) {
  assert.equal(process.env.GITHUB_REF_NAME, 'v' + signerVersion);
}
const signerManifest = JSON.parse(await read('apps/signer/dist/manifest.json'));
assert.equal(signerManifest.manifest_version, 3);
const localManifest = JSON.parse(await read('apps/signer/dist-local/manifest.json'));
assert.deepEqual(localManifest.externally_connectable.matches, ['http://127.0.0.1/*']);
assert.equal(signerManifest.content_scripts, undefined);
assert.equal(signerManifest.web_accessible_resources, undefined);
// Shipped recovery instructions must work for either key role and language.
for (const dist of ['dist', 'dist-local', 'dist-store']) {
  const manifest = JSON.parse(await read('apps/signer/' + dist + '/manifest.json'));
  assert.equal(manifest.version, signerManifest.version);
  assert.equal(manifest.version, sourceManifest.version);
  assert.equal(manifest.version_name, sourceManifest.version_name);
  assert.equal(manifest.version_name ?? manifest.version, signerVersion);
  for (const page of ['approve', 'manager', 'popup']) {
    const html = await read('apps/signer/' + dist + '/' + page + '.html');
    assert.match(html, /Current signer password \(required for every export\)/);
    assert.doesNotMatch(html, /Keep the file you saved during setup/);
    if (page === 'approve') {
      assert.match(html, /id="rotation-verify-password"/);
      assert.match(html, /Password used at export/);
    }
  }
  for (const page of ['terms', 'privacy']) {
    const html = await read('apps/signer/' + dist + '/' + page + '.html');
    assert.match(html, /<h1>Dora PQC Signer/);
    assert.match(html, /href="terms.html"/);
    assert.match(html, /href="privacy.html"/);
    assert.doesNotMatch(html, /<script|<iframe|href="https?:|src="https?:|\.md\)/i);
    assert.equal(html, await read('apps/signer/dist-store/' + page + '.html'));
  }
  assert((await read('apps/signer/' + dist + '/legal.css')).length > 0);
  let expected;
  for (const suffix of ['', '-zh']) {
    const html = await read('apps/signer/' + dist + '/offline-signing-key-recovery' + suffix + '.html');
    assert.match(html, /ML-DSA-65/);
    assert.match(html, /SLH-DSA-SHA2-128s/);
    assert.doesNotMatch(html, /--legacy-key-file|v1\.1\.1/);
    const commands = Array.from(html.matchAll(/<code>([\s\S]*?)<\/code>/g), m => m[1]);
    assert.match(commands.join('\n'), /pqc-key generate .*--algorithm NEW_ALG/);
    assert.match(commands.join('\n'), /sign-recovery-bundle .*--pqc-key-file --expect-new-signing-key-sha256/);
    if (expected) assert.deepEqual(commands, expected);
    expected = commands;
  }
}
for (const name of ['worker.js', 'approve.js', 'manager.js']) {
  const js = await read('apps/signer/dist/' + name);
  assert(!/from\s*['"]@dorafactory\//.test(js));
  assert(!js.includes('8790'), 'New signer must not depend on the Keplr bridge');
}
const publicManifest = JSON.parse(await read('apps/signer/dist-testnet/manifest.json'));
const explorer = 'https://vota-testnet-explorer.dorafactory.org';
assert.deepEqual(publicManifest.externally_connectable, { matches: [explorer + '/*'] });
assert.deepEqual(publicManifest.host_permissions.toSorted(), [
  explorer + '/*', 'https://vota-testnet-rest.dorafactory.org/*', 'https://vota-testnet-rpc.dorafactory.org/*',
].toSorted());
assert.deepEqual(signerManifest, publicManifest);
assert.deepEqual(publicManifest.permissions, ['storage']);
assert.equal(publicManifest.optional_permissions, undefined);
assert.equal(publicManifest.optional_host_permissions, undefined);
const signerId = createHash('sha256').update(Buffer.from(publicManifest.key, 'base64')).digest('hex')
  .slice(0, 32).replace(/[0-9a-f]/g, digit => String.fromCharCode(97 + parseInt(digit, 16)));
assert.equal(signerId, UNPACKED_SIGNER_ID, 'Unpacked identity must match the manifest key');
if (STORE_SIGNER_ID !== null) assert.match(STORE_SIGNER_ID, /^[a-p]{32}$/);
const portalHtml = await read('apps/portal/dist/index.html');
for (const id of ['update', 'history', 'history-list', 'cancelRecovery', 'cancel-window', 'network-algorithms', 'setup-note']) {
  assert(portalHtml.includes('id="' + id + '"'), 'Missing Portal element: ' + id);
}
const sdk = await import('../apps/portal/dist/explorer.js');
globalThis.chrome = {runtime: {sendMessage(id, request, reply) {
  assert.equal(id, STORE_SIGNER_ID ?? UNPACKED_SIGNER_ID);
  assert.equal(request.method, 'ping'); reply({ok:true,result:true});
}}};
try { await new sdk.ExplorerCoordinator({}).signer.request('ping'); } finally { delete globalThis.chrome; }
for (const entry of ['popup', 'manager', 'worker']) {
  const bundled = await read('apps/signer/dist/' + entry + '.js');
  assert.equal(bundled, await read('apps/signer/dist-testnet/' + entry + '.js'));
  assert(bundled.includes(explorer), entry + ' missing public Explorer origin');
  if (entry !== 'worker') {
    const route = '/doravotatestnet/pqcauth';
    const local = await read('apps/signer/dist-local/' + entry + '.js');
    assert(!bundled.includes('http://127.0.0.1:5173' + route), entry + ' contains local navigation in public build');
    assert(local.includes('http://127.0.0.1:5173' + route), entry + ' missing local navigation in development build');
  }
}
const {key:unpackedKey,...expectedStoreManifest}=signerManifest;
assert(unpackedKey);
assert.deepEqual((await readdir(new URL('apps/signer/dist-store/assets/', root))).sort(), ['fonts', 'icons']);
assert.deepEqual(JSON.parse(await read('apps/signer/dist-store/manifest.json')),expectedStoreManifest);
for(const entry of ['worker','approve','manager','popup']){
  const storeBundle=await read('apps/signer/dist-store/'+entry+'.js');
  assert.equal(storeBundle,await read('apps/signer/dist/'+entry+'.js'));
  assert.doesNotMatch(storeBundle, /clipboard\.read|sendBeacon\(|sentry\.io|google-analytics\.com/i);
  assert(!storeBundle.includes('127.0.0.1'),entry+' contains a loopback address in the public release');
}
// Every signer surface must ship the shared design and offline font assets.
for (const entry of ['popup', 'manager', 'approve']) {
  const html = await read('apps/signer/dist/' + entry + '.html');
  for (const [, asset] of html.matchAll(/href="([^"]+\.css)"/g)) {
    assert((await read('apps/signer/dist/' + asset)).length > 0, entry + ' missing ' + asset);
  }
  assert(html.includes('href="product-ui.css"'), entry + ' missing shared product styles');
  const js = await read('apps/signer/dist/' + entry + '.js');
  assert(!js.includes('synthetic-no-key') && !js.includes('previewCase'), entry + ' must not ship visual fixtures');
}
const localPortal = await read('apps/portal/dist/app.js');
assert(!localPortal.includes('PBKDF2-SHA256-600000'), 'Portal must not bundle backup decryption');
assert(localPortal.includes('http://127.0.0.1:8787'), 'Development portal must use the local signer configuration');
assert(localPortal.includes(UNPACKED_SIGNER_ID), 'Development portal must target the unpacked signer');
if (STORE_SIGNER_ID && STORE_SIGNER_ID !== UNPACKED_SIGNER_ID) {
  assert(!localPortal.includes(STORE_SIGNER_ID), 'Store identity must stay out of the development portal');
}
const manifest = JSON.parse(await read('apps/extension/dist/manifest.json'));
assert.equal(manifest.manifest_version, 3);
for (const name of ['app.js', manifest.background.service_worker, ...manifest.content_scripts.flatMap(x => x.js)]) {
  const js = await read('apps/extension/dist/' + name);
  assert(js.length > 100);
  assert(!/from\s*['"]@dorafactory\//.test(js), `Unbundled workspace import in ${name}`);
}
for (const file of ['browser-app.js', 'pqc-bundle.js']) {
  const js = await read('apps/playground/dist/' + file);
  assert(!/from\s*['"]@dorafactory\//.test(js));
}
assert(!(await read('packages/sdk/src/index.js')).includes('core/backup'), 'SDK must not depend on the vault');
assert((await read('apps/extension/src/core.js')).includes('@dorafactory/pqcauth-core/protocol'));
assert((await read('apps/playground/browser-entry.js')).includes('@dorafactory/pqcauth-core/protocol'));
// Allocate a temporary loopback port; never touch the user's running 8787/8790 services.
const reservation = net.createServer(); reservation.listen(0, '127.0.0.1'); await once(reservation, 'listening');
const port = reservation.address().port; await new Promise(resolve => reservation.close(resolve));
// Replace upstream fetch only in this test process: exercise proxy headers without chain requests.
const stub = `globalThis.fetch = async (_url, options) => new Response(JSON.stringify({
  requestedUrl: _url, requestedHeight: options.headers?.['X-Cosmos-Block-Height'] ?? null
}), { headers: { 'x-cosmos-block-height': options.headers?.['X-Cosmos-Block-Height'] ?? '100' } });
await import('./apps/playground/testnet-server.mjs');`;
const child = spawn(process.execPath, ['--input-type=module', '-e', stub], {
  cwd: root, env: { ...process.env, PQC_TEST_PORT: String(port) }, stdio: ['ignore','pipe','pipe'],
});
let errors = ''; child.stderr.on('data', chunk => { errors += chunk; });
try {
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { cleanup(); reject(new Error('Local server startup timeout')); }, 10000);
    const cleanup = () => { clearTimeout(timer); child.off('error', fail); child.off('exit', failExit); child.stdout.off('data', ready); };
    const fail = error => { cleanup(); reject(error); };
    const failExit = code => fail(new Error(`Local server exited ${code}: ${errors}`));
    const ready = () => { cleanup(); resolve(); };
    child.on('error', fail); child.on('exit', failExit); child.stdout.on('data', ready);
  });
  const origin = `http://127.0.0.1:${port}`;
  for (const route of ['/', '/browser-app.js', '/pqc-bundle.js', '/browser.css', '/signer/', '/signer/app.js', '/signer/style.css', '/signer/assets/dora-factory-wordmark.png']) {
    const response = await fetch(origin + route);
    assert.equal(response.status, 200, route); assert(response.headers.get('content-security-policy'));
    assert((await response.text()).length > 0);
  }
  for (const [name, type] of [['dora-factory-wordmark.png', 'image/png'], ['plex-regular.ttf', 'font/ttf'], ['plex-semibold.ttf', 'font/ttf'], ['space-semibold.ttf', 'font/ttf']]) {
    const response = await fetch(origin + '/assets/' + name);
    assert.equal(response.status, 200); assert.equal(response.headers.get('content-type'), type);
    assert(response.headers.get('content-security-policy').includes("font-src 'self'"));
    assert((await response.arrayBuffer()).byteLength > 1000);
  }
  for (const route of ['/package.json', '/../../LICENSE', '/helper.py', '/client-core.js', '/rest/private']) {
    assert.equal((await fetch(origin + route)).status, 404, route);
  }
  assert.equal((await fetch(origin + '/api/config', { headers: { Origin: 'https://evil.invalid' } })).status, 403);
  const status = await fetch(origin + '/api/network-status');
  assert.equal(status.status, 200);
  assert.equal((await status.json()).requestedUrl, 'https://vota-testnet-rpc.dorafactory.org/status');
  assert.equal((await fetch(origin + '/api/network-status?url=https://evil.invalid')).status, 404);
  assert.equal((await fetch(origin + '/api/network-status', { method: 'POST' })).status, 404);
  const accountRoute = '/rest/cosmos/auth/v1beta1/account_info/dora1rnl0x4c644dlzct5a8fej29drft3va5njyvp52';
  const pinned = await fetch(origin + accountRoute, { headers: { 'X-Cosmos-Block-Height': '123' } });
  assert.equal(pinned.status, 200); assert.equal(pinned.headers.get('x-cosmos-block-height'), '123');
  assert.equal((await pinned.json()).requestedHeight, '123');
  const keysRoute = '/rest/doravota/pqcauth/v1/accounts/dora1rnl0x4c644dlzct5a8fej29drft3va5njyvp52/keys?pagination.limit=1';
  const keys = await fetch(origin + keysRoute, { headers: { 'X-Cosmos-Block-Height': '123' } });
  assert.equal(keys.status, 200); assert.equal(keys.headers.get('x-cosmos-block-height'), '123');
  const keysResult = await keys.json();
  assert.equal(keysResult.requestedHeight, '123');
  assert.equal(keysResult.requestedUrl, 'https://vota-testnet-rest.dorafactory.org' + keysRoute.slice(5));
  for (const suffix of ['&pagination.offset=1', '&url=https://evil.invalid', '0']) {
    assert.equal((await fetch(origin + keysRoute + suffix)).status, 404);
  }
  assert.equal((await fetch(origin + keysRoute, { method: 'POST' })).status, 404);
  for (const height of ['0', '-1', '01', '9223372036854775808', 'not-a-height']) {
    assert.equal((await fetch(origin + accountRoute, { headers: { 'X-Cosmos-Block-Height': height } })).status, 400);
  }
  assert.equal((await fetch(origin + '/rest/cosmos/tx/v1beta1/txs', {
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: '{}',
  })).status, 403);
  console.log('PASS packaged applications, shared imports and loopback HTTP boundaries (no chain requests)');
} finally {
  if (child.exitCode === null && child.signalCode === null) { const stopped = once(child, 'exit'); child.kill(); await stopped; }
}
