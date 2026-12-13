// Run after building the candidate and deploying the reviewed SDK on the testnet Explorer.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {STORE_SIGNER_ID} from '../packages/sdk/src/signer-id.js';
import {SIGNER_EXPLORER_URL} from '../packages/sdk/src/public-testnet-site.js';

const [dashboardId, explorerCheckout] = process.argv.slice(2);
assert(STORE_SIGNER_ID, 'Create the Chrome Web Store draft and configure its assigned ID before public release.');
assert.match(dashboardId ?? '', /^[a-p]{32}$/, 'Pass the item ID shown in the Chrome Web Store dashboard.');
assert.equal(STORE_SIGNER_ID, dashboardId, 'Store item ID differs from the configured public SDK identity.');
assert(explorerCheckout, 'Pass the Explorer repository path as the second argument.');
const release = await fetch(new URL('/release.json', SIGNER_EXPLORER_URL), {cache:'no-store',signal:AbortSignal.timeout(15000)});
assert(release.ok, 'Unable to verify the public Explorer deployment');
const {commit} = await release.json();
assert.match(commit, /^[a-f0-9]{40}$/);
const manifest = JSON.parse(execFileSync('git',['-C',explorerCheckout,'show',commit+':pqcauth-manifest.json'],{encoding:'utf8'}));
const bundle = await readFile(new URL('../apps/portal/dist/explorer.js',import.meta.url));
assert.equal(createHash('sha256').update(bundle).digest('hex'), manifest.files['explorer.js'], 'The online Explorer must deploy the reviewed SDK before public release.');
const storeManifest = JSON.parse(await readFile(new URL('../apps/signer/dist-store/manifest.json',import.meta.url)));
assert(!Object.hasOwn(storeManifest,'key'), 'Use the store build.');
globalThis.chrome={runtime:{sendMessage(id,request,reply){
  assert.equal(id,dashboardId);
  assert.equal(request.method,'ping');
  reply({ok:true,result:true});
}}};
const {ExplorerCoordinator}=await import('../apps/portal/dist/explorer.js');
await new ExplorerCoordinator({}).signer.request('ping');
console.log('Store candidate '+storeManifest.version+' and live Explorer '+commit+' target '+dashboardId+'.');
