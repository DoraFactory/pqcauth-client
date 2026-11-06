import { CONFIG, CHANNEL } from './config.js';
import { validateWallet, b64, unb64, fingerprint, formatDora, unlockBackup, safeRecord, makeProbe, verifyReply, offlinePqcTest } from './core.js';
const $ = id => document.getElementById(id);
let wallet, policy, pair, revision = 0, busy = false, timer, cancelPreview;
const records = [];
const json = value => JSON.stringify(value, null, 2);
const notice = value => { $('notice').textContent = value; };
function record(kind, value) {
  records.push({ at: new Date().toISOString(), kind, ...value });
  if (records.length > 50) records.shift();
  $('log').textContent = json(records);
}
function keyId() { return `pqc-lab-v1:${CONFIG.chainId}:${wallet.bech32Address}`; }
function clearPair() { pair?.secretKey.fill(0); pair = undefined; clearTimeout(timer); $('password').value = ''; }
function disconnect(reason = '已锁定并断开，请重新连接 Keplr。') {
  revision++; clearPair(); wallet = policy = undefined; cancelPreview?.();
  $('address').textContent = '未连接'; $('balance').textContent = ''; $('policy').textContent = '';
  $('vault').textContent = '已锁定。加密备份仍保存在插件内。'; notice(reason); render();
}
function token() {
  const r = revision;
  return () => { if (revision !== r) throw new Error('账户或锁定状态已变化，本次操作已取消'); };
}
function render() {
  for (const id of ['direct','connect','selftest']) $(id).disabled = busy;
  for (const id of ['refresh','import','unlock','classic']) $(id).disabled = busy || !wallet;
  $('hybrid').disabled = busy || !wallet || !pair;
  $('backup').disabled = busy; $('password').disabled = busy;
}
async function run(action) {
  if (busy) return;
  busy = true; render();
  try { await action(); } catch (e) { notice(e.message); record('error', { message: e.message }); }
  finally { busy = false; render(); }
}
async function message(payload) {
  const response = await chrome.runtime.sendMessage({ channel: CHANNEL, ...payload });
  if (!response?.ok) throw new Error(response?.error || '插件后台未响应');
  return response.value;
}
const bridge = (op, args) => message({ op: 'bridge', request: { op, args } });
async function query(path, optionalPolicy = false) {
  const response = await fetch(CONFIG.rest + path, { signal: AbortSignal.timeout(20000), redirect: 'error', cache: 'no-store' });
  const r = await response.json();
  if (optionalPolicy && response.status === 500 && r.code === 2 && r.message === 'codespace pqcauth code 5: PQC account policy not found') return null;
  if (!response.ok) throw new Error(`测试网查询失败：${r.message || response.status}`);
  return r;
}
async function network() {
  const [node, params, block] = await Promise.all([
    query('/cosmos/base/tendermint/v1beta1/node_info'), query('/doravota/pqcauth/v1/params'), query('/cosmos/base/tendermint/v1beta1/blocks/latest')]);
  const h = (block.sdk_block || block.block)?.header;
  if (node.default_node_info?.network !== CONFIG.chainId || node.application_version?.git_commit !== CONFIG.commit ||
      params.params?.network_id !== CONFIG.networkId || h?.chain_id !== CONFIG.chainId || !/^[1-9][0-9]*$/.test(h?.height) ||
      BigInt(h.height) <= 1n || !Number.isFinite(Date.parse(h.time)) || Math.abs(Date.now() - Date.parse(h.time)) > 120000 ||
      params.effective_emergency_mode !== 'EMERGENCY_MODE_NORMAL') throw new Error('测试网身份、版本、新鲜度或 PQC 模式不符合本联调版要求');
  return { height: h.height, version: node.application_version.version };
}
async function refresh() {
  const guard = token(), current = validateWallet(await bridge('getKey')); guard();
  if (!wallet || current.bech32Address !== wallet.bech32Address || current.pubKey !== wallet.pubKey) { disconnect('Keplr 账户已切换，请重新连接。'); return; }
  const [health, p, balance] = await Promise.all([network(), query(`/doravota/pqcauth/v1/accounts/${wallet.bech32Address}`, true), query(`/cosmos/bank/v1beta1/balances/${wallet.bech32Address}`)]); guard();
  policy = p;
  $('balance').textContent = `${formatDora(balance.balances?.find(x => x.denom === 'peaka')?.amount || '0')} 测试 DORA · 区块 ${health.height}`;
  $('policy').textContent = p?.active_signing_key && p.policy.self_enforced ? `PQC 保护已生效 · 日常公钥指纹 ${fingerprint(unb64(p.active_signing_key.public_key)).slice(0, 20)}…` : 'PQC 保护未生效；本联调版不负责注册。';
  if (pair && b64(pair.publicKey) !== p?.active_signing_key?.public_key) { clearPair(); revision++; $('vault').textContent = '链上密钥已变化，已锁定本地密钥。'; }
  record('account-read', { owner: wallet.bech32Address, height: health.height, protected: !!(p?.active_signing_key && p.policy.self_enforced) });
}
async function connect() {
  disconnect('正在连接 Keplr；如弹出连接请求，请确认本地桥接地址。');
  const guard = token();
  const probe = await bridge('probe'); guard();
  $('connection').textContent = `桥接发现 Keplr ${probe.version} · signDirect ${probe.signDirect ? '可用' : '不可用'}\n实际调用来源：${probe.origin}`;
  record('bridge-probe', probe);
  const k = validateWallet(await bridge('connect')); guard(); wallet = k;
  $('address').textContent = k.bech32Address;
  record('connected', { owner: k.bech32Address, algo: k.algo, isNanoLedger: k.isNanoLedger, isKeystone: k.isKeystone });
  await refresh(); guard(); notice('已连接 Keplr，账户与公钥一致。可以导入 PQC 备份或测试 Direct 调用。');
}
async function unlock(importing) {
  const guard = token(); await refresh(); guard();
  if (!policy?.active_signing_key || !policy.policy.self_enforced) throw new Error('请使用已经启用 PQC 保护的测试账户');
  const owner = wallet.bech32Address, destination = keyId();
  let backup;
  if (importing) {
    const file = $('backup').files?.[0];
    if (!file || file.size > 16000) throw new Error('请选择有效的加密 JSON 日常备份（不超过 16 KB）');
    backup = JSON.parse(await file.text()); guard();
  } else backup = (await chrome.storage.local.get(destination))[destination];
  guard();
  const password = $('password').value; $('password').value = '';
  let fresh = await unlockBackup(backup, password, owner, policy.active_signing_key.public_key);
  try {
    guard();
    if (importing) { await chrome.storage.local.set({ [destination]: safeRecord(backup) }); guard(); }
    clearPair(); pair = fresh; fresh = undefined;
    timer = setTimeout(() => { revision++; clearPair(); cancelPreview?.(); $('vault').textContent = '5 分钟解锁时间已到，密钥已锁定。'; render(); }, 300000);
    $('backup').value = '';
    $('vault').textContent = `日常密钥已解锁并匹配链上公钥 · 5 分钟后锁定\n${fingerprint(pair.publicKey)}`;
    record('pqc-unlocked', { owner, publicKeyFingerprint: fingerprint(pair.publicKey) }); notice('PQC 密钥已在插件内核验，可以进行双签联调。');
  } finally { fresh?.secretKey.fill(0); }
}
async function confirmation(text) {
  $('summary').textContent = text;
  return new Promise(resolve => {
    const finish = ok => { $('confirm').close(); cancelPreview = undefined; resolve(ok); };
    cancelPreview = () => finish(false); $('approve').onclick = () => finish(true); $('cancel').onclick = () => finish(false);
    $('confirm').oncancel = e => { e.preventDefault(); finish(false); }; $('confirm').showModal();
  });
}
async function sign(hybrid) {
  await navigator.locks.request('dora-pqc-extension-sign', { ifAvailable: true }, async lock => {
    if (!lock) throw new Error('另一个插件页面正在签名');
    const guard = token(); await refresh(); guard();
    if (!wallet || wallet.isNanoLedger || wallet.isKeystone) throw new Error('此版本仅验证 Keplr 软件账户');
    if (hybrid && !pair) throw new Error('请先解锁匹配的 PQC 密钥');
    const k = { ...wallet }, owner = k.bech32Address;
    const data = await query(`/cosmos/auth/v1beta1/account_info/${owner}`); guard();
    if (!data.info) throw new Error('账户尚未上链');
    if (data.info.pub_key && (data.info.pub_key['@type'] !== '/cosmos.crypto.secp256k1.PubKey' || data.info.pub_key.key !== k.pubKey)) throw new Error('链上经典公钥不匹配');
    if (!(await confirmation(`网络：${CONFIG.chainId}\n账户：${owner}\n模式：${hybrid ? 'PQC + Keplr 双签' : '仅验证 Keplr Direct 接口'}\n\n测试内容：向自己转 0.001 测试 DORA\n交易内费用：0.005 测试 DORA\n超时高度：1（已过期）\n\n不会广播，不会扣款。本次只验证签名调用与本地验签。\n请在 Keplr 保持费用和备注不变。`))) throw new Error('已取消测试');
    guard();
    const probe = makeProbe({ wallet: k, info: data.info, policy, secretKey: hybrid ? pair.secretKey : undefined, nonce: crypto.randomUUID() });
    guard(); notice('已从插件发起 Direct 请求，等待你在 Keplr 中确认或取消…');
    record('sign-requested', { owner, hybrid, pqcVerified: probe.pqcVerified, timeoutHeight: 1, broadcast: false });
    const response = await bridge('signDirect', probe.args); guard();
    const verified = verifyReply(probe.args, response, k);
    const current = validateWallet(await bridge('getKey')); guard();
    if (current.bech32Address !== owner || current.pubKey !== k.pubKey) { disconnect(); throw new Error('签名过程中账户切换，结果已丢弃'); }
    const result = { ...verified, owner, hybrid, pqcVerified: probe.pqcVerified, timeoutHeight: 1 };
    record('sign-verified', result); $('sign-result').textContent = json(result);
    notice(hybrid ? '双签联调通过：PQC 与 Keplr 签名均在插件内验证成功，未广播。' : 'Keplr Direct 联调通过：返回内容一致、签名有效，未广播。');
  });
}
$('direct').onclick = () => run(async () => {
  const result = { pageOrigin: location.origin, injectedProvider: typeof window.keplr !== 'undefined', ...await message({ op: 'directProbe' }) };
  record('direct-probe', result); $('connection').textContent = json(result);
  notice(result.receivedResponse ? '外部消息有响应；尚未证明存在可用签名接口。' : '插件直连未得到 Keplr 响应；可以继续验证最小本地桥接。');
});
$('connect').onclick = () => run(connect);
$('refresh').onclick = () => run(refresh);
$('lock').onclick = () => disconnect();
$('import').onclick = () => run(() => unlock(true));
$('unlock').onclick = () => run(() => unlock(false));
$('classic').onclick = () => run(() => sign(false));
$('hybrid').onclick = () => run(() => sign(true));
$('selftest').onclick = () => run(async () => { const r = offlinePqcTest(); record('offline-pqc-selftest', r); notice('插件内 ML-DSA-65 自检通过，测试密钥已清除。'); });
$('export').onclick = () => {
  const url = URL.createObjectURL(new Blob([json({ version: '0.1.0', chainId: CONFIG.chainId, extensionOrigin: location.origin, records })], { type: 'application/json' }));
  const a = document.createElement('a'); a.href = url; a.download = 'pqc-extension-diagnostics.json'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
};
chrome.runtime.onMessage.addListener(message => { if (message?.channel === CHANNEL && message.event === 'accountChanged') disconnect('Keplr 账户发生变化，PQC 密钥已锁定，请重新连接。'); });
window.addEventListener('pagehide', clearPair);
render();
