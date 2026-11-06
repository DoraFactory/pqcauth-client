import { build } from 'esbuild';
import { mkdir, copyFile, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
process.chdir(root);
await rm('dist', { recursive: true, force: true });
await mkdir('dist', { recursive: true });
for (const file of ['manifest.json', 'app.html', 'app.css']) await copyFile(file, `dist/${file}`);
await build({ entryPoints: ['src/app.js', 'src/worker.js', 'src/relay.js', 'src/keplr-page.js'], outdir: 'dist', bundle: true,
  format: 'iife', target: 'chrome120', legalComments: 'eof', sourcemap: false });
console.log(`Load unpacked: ${root}/dist`);
