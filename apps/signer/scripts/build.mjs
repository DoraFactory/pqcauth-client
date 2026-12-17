import {buildLegalPages} from './legal-pages.mjs';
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
await buildLegalPages(outdir);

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
// Both offline guides use the same commands and the existing translations.
const escapeText = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const [intro, ...steps] = guide.trim().split(/\n\s*\n(?=\d+\. )/);
const [heading, ...introduction] = intro.split(/\n\s*\n/);
function renderStep(step, translate) {
  const [first, ...blocks] = step.split(/\n\s*\n/);
  // Use the source to select a colour and keep the translated first sentence as the heading.
  const mode = first.match(/^\d+\. (Online|Offline), /)[1].toLowerCase();
  const [, number, device, action, detail] = translate(first).match(/^(\d+\.) (\w+|\p{Script=Han}{2})(.*?(?:\.(?= |$)|\u3002))\s*(.*)$/u);
  const body = blocks.map(block => {
    if (/^ {4}/.test(block)) {
      const commands = block.split('\n').map(line => line.trimStart()).join('\n');
      return '<pre><code>' + escapeText(commands) + '</code></pre>';
    }
    return '<p>' + escapeText(translate(block)) + '</p>';
  });
  return `<section class="${mode}">
    <h2><span class="number">${number}</span> <span><strong>${escapeText(device)}</strong>${escapeText(action)}</span></h2>
    <p>${escapeText(detail)}</p>
    ${body.join('\n')}
  </section>`;
}
for (const language of ['en', 'zh-CN']) {
  const translate = line => language === 'zh-CN' ? translations[line] ?? line : line;
  const title = escapeText(translate(heading).replace(/^# /, ''));
  const file = 'offline-signing-key-recovery' + (language === 'zh-CN' ? '-zh' : '');
  await writeFile(outdir + '/' + file + '.html', `<!doctype html>
<html lang="${language}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title}</title>
  <link rel="stylesheet" href="typography.css">
  <link rel="stylesheet" href="recovery-guide.css">
</head>
<body>
  <header><img src="assets/icons/signer.svg" alt="" width="34" height="34"><div>PQC Signer<small>Dora Factory</small></div></header>
  <main>
    <h1>${title}</h1>
    ${introduction.map(text => '<p>' + escapeText(translate(text)) + '</p>').join('\n')}
    ${steps.map(step => renderStep(step, translate)).join('\n')}
  </main>
</body>
</html>\n`);
}
await copyFile('recovery-guide.css', outdir + '/recovery-guide.css');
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
