import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {verifyExplorer,sha256} from './verify-explorer.mjs';
import {SIGNER_EXPLORER_URL} from '../packages/sdk/src/public-testnet-site.js';

const commit='a'.repeat(40);
const assets={
  'index.html':'<script src="/widget/widget.js"></script><script type="module" crossorigin src="/assets/index-test.js"></script>',
  'assets/index-test.js':'"/:chain/pqcauth";import("./index-page.js");import("./explorer-sdk.js")',
  'assets/index-page.js':'page',
  'assets/explorer-sdk.js':'reviewed sdk',
  'assets/theme.css':'body{}',
  'widget/widget.js':'import {run} from "./main-widget.js";run()',
  'widget/main-widget.js':'export function run(){}',
  'loader.css':'html{}',
};

async function fixture(t) {
  const root=await mkdtemp(join(tmpdir(),'release-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  for(const dir of ['assets','widget']) await mkdir(join(root,dir));
  await writeFile(join(root,'release.json'),JSON.stringify({commit}));
  for(const [name,bytes] of Object.entries(assets))await writeFile(join(root,name),bytes);
  const live={...assets};
  const get=async(url,options)=>{
    assert.equal(options.redirect,'error');
    assert.equal(url.origin,new URL(SIGNER_EXPLORER_URL).origin);
    const value=live[url.href===SIGNER_EXPLORER_URL?'index.html':url.pathname.slice(1)];
    return value instanceof Response ? value : new Response(value);
  };
  return {root,live,get};
}

test('live PQC page, SDK, widget and split assets match the reviewed Vite build',async t=>{
  const {root,get}=await fixture(t);
  const hashes=await verifyExplorer(root,commit,get);
  assert.deepEqual(hashes,Object.fromEntries(Object.entries(assets).map(([k,v])=>[k,sha256(v)])));
});
test('stale or substituted deployment fails even when the release commit matches',async t=>{
  const {root,live,get}=await fixture(t);
  for(const name of Object.keys(assets)){
    live[name]='x'.repeat(assets[name].length);
    await assert.rejects(verifyExplorer(root,commit,get),/Deployed bytes differ/);
    live[name]=assets[name];
  }
});
test('wrong artifact revision, redirect, missing and oversized response fail closed',async t=>{
  const {root,live,get}=await fixture(t);
  await assert.rejects(verifyExplorer(root,'b'.repeat(40),get),/commit mismatch/);
  for(const status of [302,404,502]){
    live['index.html']=new Response('',{status});
    await assert.rejects(verifyExplorer(root,commit,get),/Unable to verify/);
  }
  live['index.html']=assets['index.html']+'!';
  await assert.rejects(verifyExplorer(root,commit,get),/response size/);
});
for(const name of ['assets/explorer-sdk.js','assets/index-page.js','widget/main-widget.js']) test('missing import fails: '+name,async t=>{
  const {root,get}=await fixture(t);
  await rm(join(root,name));
  await assert.rejects(verifyExplorer(root,commit,get),/Missing import/);
});
