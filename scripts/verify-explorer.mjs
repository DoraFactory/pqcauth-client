import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,readdir} from 'node:fs/promises';
import {join,posix} from 'node:path';
import {SIGNER_EXPLORER_URL} from '../packages/sdk/src/public-testnet-site.js';

export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

// All requested URLs come from the trusted build, never from downloaded JS or markup.
export async function fetchBytes(path, limit, fetcher=fetch) {
  const url = new URL(path, SIGNER_EXPLORER_URL);
  assert.equal(url.origin, new URL(SIGNER_EXPLORER_URL).origin);
  const response = await fetcher(url, {cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)});
  assert.equal(response.status, 200, 'Unable to verify '+path);
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    assert(size <= limit, 'Unexpected response size for '+path);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

// Compare final Vite output, not the pre-bundle SDK hash from pqcauth-manifest.json.
// The trusted artifact is downloaded independently from the reviewed Explorer CI run.
export async function verifyExplorer(dist, commit, fetcher=fetch) {
  const local = path => readFile(join(dist,path));
  assert.equal(JSON.parse(await local('release.json')).commit, commit, 'Explorer artifact commit mismatch');
  const hashes = {};
  const imports = new Set();
  async function check(path, remote='/'+path) {
    const expected = await local(path);
    assert(expected.length, 'Empty build asset '+path);
    const bytes = await fetchBytes(remote,expected.length,fetcher);
    hashes[path] = sha256(bytes);
    assert.equal(hashes[path], sha256(expected), 'Deployed bytes differ for '+path);
    if(path.endsWith('.js')) {
      // Inspect static and lazy imports even if a split file is missing locally.
      const localImports = /\b(?:from\s*|import\s*(?:\(\s*)?)["'](\.\.?\/[\w./-]+\.js)["']/g;
      for(const [,name] of expected.toString().matchAll(localImports))
        imports.add(posix.join(posix.dirname(path),name));
    }
    return expected;
  }
  const html = await check('index.html',new URL(SIGNER_EXPLORER_URL).pathname);
  const entry = html.toString().match(/<script\b[^>]*\bsrc="\/(assets\/index-[\w-]+\.js)"/)?.[1];
  assert(entry && html.includes('/widget/widget.js'), 'Missing Explorer entry or widget');
  await check('loader.css');
  const main = (await check(entry)).toString();
  assert(main.includes('/:chain/pqcauth') && [...imports].some(name=>name.startsWith('assets/explorer-')),
    'Explorer entry does not include PQCAuth and its lazy SDK');
  for (const dir of ['assets','widget']) {
    const paths = (await readdir(join(dist,dir))).filter(name=>/\.(js|css)$/.test(name))
      .map(name=>dir+'/'+name).filter(path=>path!==entry);
    for(let i=0;i<paths.length;i+=4) await Promise.all(paths.slice(i,i+4).map(path=>check(path)));
  }
  assert(hashes['widget/widget.js'], 'Missing widget in build');
  for(const name of imports) assert(hashes[name], 'Missing import in build: '+name);
  return hashes;
}
