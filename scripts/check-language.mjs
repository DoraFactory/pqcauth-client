// Enforce the repository's English-only authoring policy without reading ignored data.
import { execFileSync } from 'node:child_process';
import { readFile, lstat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const files = [...new Set(execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
  { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean))];
const nonEnglishMarker = /[\p{Script=Han}\u3000-\u303f\uff01-\uff60\uffe0-\uffe6]/u;
const decoder = new TextDecoder('utf-8', { fatal: true });
const violations = [];
let checked = 0;
for (const file of files) {
  const absolute = path.join(root, file);
  let stat;
  try { stat = await lstat(absolute); }
  catch (error) { if (error.code === 'ENOENT') continue; throw error; }
  if (!stat.isFile()) continue;
  const bytes = await readFile(absolute);
  if (bytes.includes(0)) continue;
  let text;
  try { text = decoder.decode(bytes); }
  catch { continue; } // Non-UTF-8 binary assets are not authoring text.
  checked++;
  if (file === 'apps/playground/locales/zh-CN.json') {
    const catalog = JSON.parse(text);
    for (const [source, target] of Object.entries(catalog)) {
      if (nonEnglishMarker.test(source) || typeof target !== 'string' || !target) violations.push(`${file}: invalid translation entry`);
    }
    continue;
  }
  if (nonEnglishMarker.test(file)) violations.push(`${file}: non-English filename`);
  text.split('\n').forEach((line, index) => {
    if (nonEnglishMarker.test(line)) violations.push(`${file}:${index + 1}`);
  });
}
if (violations.length) {
  console.error('Use English for repository content. Review these locations:\n' + violations.join('\n'));
  process.exitCode = 1;
} else {
  console.log(`PASS repository language check (${checked} UTF-8 text files; English source with explicit locale catalog exception)`);
}
