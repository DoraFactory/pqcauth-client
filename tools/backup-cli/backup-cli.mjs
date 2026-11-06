// Offline escape hatch for the encrypted web backups. Never connects to a node.
import { readFile, writeFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import { openSeed } from '@dorafactory/pqcauth-core/backup';
import { sha256 } from '@dorafactory/pqcauth-core/bytes';

export async function exportLegacyKey(record, password, destination) {
  const seed = await openSeed(record, password, { chain_id: 'vota-testnet',
    network_id: '0XSwgkx4YtjVQ27PGAvvRNVehBUCpPYruAazPamiX0M=', owner: record.owner, role: record.role });
  let keys;
  try {
    keys = ml_dsa65.keygen(seed);
    if (await sha256(keys.publicKey) !== record.public_key_sha256 || keys.secretKey.length !== 4032) throw new Error('密钥指纹或长度不匹配');
    await writeFile(destination, keys.secretKey, { mode: 0o600, flag: 'wx' });
  } finally { seed.fill(0); keys?.secretKey.fill(0); }
}
function hiddenPassword() {
  if (!process.stdin.isTTY) throw new Error('请在交互式终端运行；密码不接受命令行参数或环境变量');
  process.stdout.write('备份密码（不显示）：');
  process.stdin.setRawMode(true); process.stdin.resume(); process.stdin.setEncoding('utf8');
  return new Promise((resolve, reject) => {
    let value = '';
    const finish = (error) => {
      process.stdin.removeListener('data', onData); process.stdin.setRawMode(false); process.stdin.pause();
      process.stdout.write('\n'); error ? reject(error) : resolve(value);
    };
    const onData = data => {
      for (const char of data) {
        if (char === '\u0003') return finish(new Error('已取消'));
        if (char === '\r' || char === '\n') return finish();
        if (char === '\u007f' || char === '\b') value = value.slice(0, -1);
        else if (char >= ' ') value += char;
      }
    };
    process.stdin.on('data', onData);
  });
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const [source, destination] = process.argv.slice(2);
    if (!source || !destination || process.argv.length !== 4) throw new Error('用法：node backup-cli.mjs 加密备份.json 新建输出.key');
    if ((await stat(source)).size > 8192) throw new Error('备份文件过大');
    const record = JSON.parse(await readFile(source, 'utf8'));
    console.log(`离线导出 ${record.role} 密钥。输出是权限 0600 的明文二进制私钥，仅供 CLI 应急使用。`);
    console.log(`账户：${record.owner}\n公钥指纹：${record.public_key_sha256}`);
    await exportLegacyKey(record, await hiddenPassword(), destination);
    console.log('已写入新的 4032 字节私钥文件；未连接网络，也未覆盖已有文件。使用后请妥善处置明文文件。');
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
