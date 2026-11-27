import { build } from 'esbuild';
import { copyFile, cp, mkdir, chmod, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { SIGNER_EXPLORER_URL, SIGNER_ORIGINS } from '@dorafactory/pqcauth-sdk/signer-config';
import { SIGNER_NETWORK } from '@dorafactory/pqcauth-sdk/signer-config';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const publicTestnet = new URL(SIGNER_EXPLORER_URL).protocol === 'https:';
const store = process.argv.includes('--store');
if (store && !publicTestnet) throw Error('The store package requires the public testnet configuration.');
const outdir = store ? 'dist-store' : publicTestnet ? 'dist' : 'dist-local';
const conditions = publicTestnet ? [] : ['local-development'];
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });

const manifest = JSON.parse(await readFile('manifest.json', 'utf8'));
// Chrome host patterns cover the host; the worker also checks the exact origin and port.
const matches = [...new Set(SIGNER_ORIGINS.map(origin => {
  const { protocol, hostname } = new URL(origin);
  return protocol + '//' + hostname + '/*';
}))];
if (store) delete manifest.key;
manifest.externally_connectable.matches = matches;
manifest.host_permissions = [SIGNER_NETWORK.rest + '/*', ...matches, SIGNER_NETWORK.rpc + '/*'];
await writeFile(outdir + '/manifest.json', JSON.stringify(manifest, null, 2) + '\n');

for (const file of ['approve.html', 'manager.html', 'popup.html', 'style.css', 'extension-ui.css', 'typography.css', 'wallet-ui.css', 'product-ui.css']) {
  await copyFile(file, outdir + '/' + file);
}
const guide = await readFile('../../docs/offline-signing-key-recovery.md', 'utf8');
const translations = JSON.parse(await readFile('../playground/locales/zh-CN.json', 'utf8'));
await writeFile(outdir + '/offline-signing-key-recovery.txt', guide);
await writeFile(outdir + '/offline-signing-key-recovery-zh.txt', guide.split('\n').map(line => translations[line] ?? line).join('\n'));
for (const dir of ['fonts', 'icons']) {
  await cp('assets/' + dir, outdir + '/assets/' + dir, {
    recursive: true,
    filter: path => !path.endsWith('/README.md') && !path.endsWith('/provenance.json'),
  });
}
await build({
  entryPoints: { worker: 'src/worker.js', approve: 'src/approve.js', manager: 'src/manager.js', popup: 'src/popup.js' },
  outdir, conditions, bundle: true, format: 'esm', target: 'chrome120', legalComments: 'eof',
});
if (store) {
  for (const file of await readdir(outdir, {recursive:true, withFileTypes:true})) {
    if (file.isFile()) await chmod(file.parentPath + '/' + file.name, 0o644);
  }
}
// Keep installations loaded from the original public build directory up to date.
if (publicTestnet && !store) {
  await rm('dist-testnet', { recursive: true, force: true });
  await cp(outdir, 'dist-testnet', { recursive: true });
}
console.log('Signer built: ' + root + outdir + ' (' + SIGNER_EXPLORER_URL + ')');
