// Run after building the candidate and deploying the reviewed SDK on the testnet Explorer.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
import {fetchBytes,sha256,verifyExplorer} from './verify-explorer.mjs';
import {readFile} from 'node:fs/promises';
import {STORE_SIGNER_ID} from '../packages/sdk/src/signer-id.js';

const [dashboardId, explorerCheckout, artifact] = process.argv.slice(2);
assert(STORE_SIGNER_ID, 'Create the Chrome Web Store draft and configure its assigned ID before public release.');
assert.match(dashboardId ?? '', /^[a-p]{32}$/, 'Pass the item ID shown in the Chrome Web Store dashboard.');
assert.equal(STORE_SIGNER_ID, dashboardId, 'Store item ID differs from the configured public SDK identity.');
assert(explorerCheckout, 'Pass the Explorer repository path as the second argument.');
const {commit} = JSON.parse(await fetchBytes('/release.json',4096));
assert.match(commit, /^[a-f0-9]{40}$/);
const manifest = JSON.parse(execFileSync('git',['-C',explorerCheckout,'show',commit+':pqcauth-manifest.json'],{encoding:'utf8'}));
const bundle = await readFile(new URL('../apps/portal/dist/explorer.js',import.meta.url));
assert.equal(sha256(bundle), manifest.files['explorer.js'], 'The online Explorer must deploy the reviewed SDK before public release.');
const hashes = await verifyExplorer(artifact ?? join(explorerCheckout,'dist'),commit);
assert.equal(JSON.parse(await fetchBytes('/release.json',4096)).commit,commit,'Explorer changed during verification');
console.log(JSON.stringify({commit,sha256:hashes},null,2));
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
