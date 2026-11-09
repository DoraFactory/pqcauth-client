import { build } from 'esbuild';
import { mkdir, copyFile, rm, cp } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
process.chdir(root);
await rm('dist', { recursive: true, force: true });
await mkdir('dist', { recursive: true });
for (const file of ['browser.html', 'browser.css']) await copyFile(file, `dist/${file}`);
await cp('assets', 'dist/assets', { recursive: true });
await build({ entryPoints: { 'pqc-bundle': 'browser-entry.js', 'browser-app': 'browser-app.js' },
  outdir: 'dist', bundle: true, format: 'esm', target: 'es2022', external: ['./pqc-bundle.js'], legalComments: 'eof' });
console.log(`Playground built: ${root}/dist`);
