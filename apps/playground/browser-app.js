import { ml_dsa65, Long, pqc, secp256k1 } from './pqc-bundle.js';
import { Session, b64, unb64, bytesEqual, sha256, storageKey, sealSeed, openSeed, saveNewSeed,
  assertSigned, txResult, isExpectedRejection, isMissingPolicy, parseDora, formatDora, submitOnce } from './client-core.js';

const $ = id => document.getElementById(id);
const session = new Session();
let config, key, signing, recovery, recoveryRecord, signingVerified = false, recoveryVerified = false;
let busy = false, healthy = false, policy = null, idleTimer, dismissPreview;
let statusTimer, statusPollAttempts = 0;
const json = value => JSON.stringify(value, null, 2);
const log = (message, detail) => {
  $('log').textContent = `[${new Date().toLocaleTimeString()}] ${message}\n${detail ? json(detail) + '\n' : ''}\n` + $('log').textContent.slice(0, 16000);
};
const notice = message => { $('notice').textContent = message; };
const localKey = (owner, kind) => storageKey(config.chain_id, owner, kind);
const binding = (owner, role) => ({ chain_id: config.chain_id, network_id: config.network_id, owner, role });
const pendingFor = owner => JSON.parse(localStorage.getItem(localKey(owner, 'pending')) || 'null');
function clearSecrets() {
  signing?.secretKey.fill(0); recovery?.secretKey.fill(0);
  signing = recovery = recoveryRecord = null; signingVerified = recoveryVerified = false;
  $('password').value = ''; $('sign-file').value = ''; $('recovery-file').value = '';
}
function lock(disconnect = false) {
  clearTimeout(statusTimer);
  clearSecrets(); session.change(disconnect ? null : key?.bech32Address);
  dismissPreview?.(false);
  if (disconnect) { key = null; policy = null; $('address').textContent = '未连接'; $('account').textContent = '请重新连接 Keplr'; }
  notice(disconnect ? 'Keplr 账户已变化，请重新连接。进行中的签名不会继续广播。' : '密钥已锁定。进行中的签名已取消；已广播交易仍可刷新查询。');
  render();
}
function touch() { clearTimeout(idleTimer); idleTimer = setTimeout(() => lock(), 5 * 60 * 1000); }
for (const event of ['pointerdown', 'keydown']) document.addEventListener(event, touch);
window.addEventListener('keplr_keystorechange', () => lock(true));
window.addEventListener('storage', event => {
  if (key && event.key?.startsWith(`pqcauth-test-v2:${config.chain_id}:${key.bech32Address}:`)) lock();
});
window.addEventListener('pagehide', clearSecrets);

async function api(path, body) {
  const response = await fetch(path, { method: body ? 'POST' : 'GET', signal: AbortSignal.timeout(25000),
    headers: body ? { 'Content-Type': 'application/json', 'X-PQC-Token': config.token } : {},
    body: body ? JSON.stringify(body) : undefined });
  const data = await response.json();
  return { status: response.status, data, ok: response.ok };
}
async function rest(path, body) {
  const r = await api('/rest' + path, body);
  if (!r.ok) throw new Error(`测试网查询失败 (${r.status})：${r.data.message || r.data.error || '未知错误'}`);
  return r.data;
}
async function getPolicy(owner) {
  const r = await api(`/rest/doravota/pqcauth/v1/accounts/${owner}`);
  if (isMissingPolicy(r.status, r.data)) return null;
  if (!r.ok || !r.data.policy) throw new Error(`无法确认 PQC 账户状态：${r.data.message || r.status}`);
  return r.data;
}
async function checkNetwork() {
  const [node, params, block] = await Promise.all([
    rest('/cosmos/base/tendermint/v1beta1/node_info'), rest('/doravota/pqcauth/v1/params'),
    rest('/cosmos/base/tendermint/v1beta1/blocks/latest'),
  ]);
  const header = (block.sdk_block || block.block)?.header;
  if (node.default_node_info?.network !== config.chain_id || header?.chain_id !== config.chain_id ||
      node.application_version?.git_commit !== config.commit || params.params?.network_id !== config.network_id ||
      !Number.isFinite(Date.parse(header?.time)) || Math.abs(Date.now() - Date.parse(header.time)) > 120000) {
    throw new Error('节点网络、版本或区块新鲜度不匹配，已停止操作');
  }
  if (params.effective_emergency_mode !== 'EMERGENCY_MODE_NORMAL') throw new Error('PQCAuth 当前处于应急模式，暂停本页面交易');
  $('network').textContent = `${config.chain_id} · ${node.application_version.version} · 区块 ${header.height}`;
  return params;
}
function render() {
  const connected = !!key, hasKey = connected && !!localStorage.getItem(localKey(key.bech32Address));
  const pending = connected && !!pendingFor(key.bech32Address);
  $('connect').disabled = busy || !healthy;
  $('lock').disabled = !connected;
  $('refresh').disabled = busy || !connected;
  $('refresh-transfer').disabled = busy || !connected;
  $('generate').disabled = busy || !connected || !!policy || hasKey || pending;
  $('unlock').disabled = busy || !hasKey;
  for (const id of ['password', 'sign-file', 'recovery-file']) $(id).disabled = busy || !connected;
  $('download-sign').disabled = busy || !hasKey;
  $('download-recovery').disabled = busy || !recoveryRecord;
  $('register').disabled = busy || !connected || !!policy || pending || !signing || !recovery || !signingVerified || !recoveryVerified;
  const active = policy?.active_signing_key && policy.policy.self_enforced &&
    !localStorage.getItem(localKey(key.bech32Address, 'registration'));
  $('hybrid').disabled = busy || pending || !active || !signing;
  $('classic').disabled = busy || pending || !active;
  const retryHint = statusPollAttempts < 20 ? '页面会自动更新，也可以点击“更新保护状态”。' : '自动查询已暂停，请点击“更新保护状态”重试。';
  let reason;
  if (!connected) reason = '请先连接 Keplr。';
  else if (busy) reason = '正在处理或查询状态，请稍候。';
  else if (pending) reason = `交易尚待确认。${retryHint}`;
  else if (!policy) reason = '请先完成备份核验并注册 PQC 保护。';
  else if (!policy.active_signing_key) reason = `注册已记录，等待保护生效${policy.policy.pending_effective_height !== '0' ? `（目标区块 ${policy.policy.pending_effective_height}）` : ''}。${retryHint}`;
  else if (localStorage.getItem(localKey(key.bech32Address, 'registration'))) reason = `保护已生效，仍需核对链上两把密钥。${retryHint}`;
  else if (!policy.policy.self_enforced) reason = '此账户当前未开启自我保护，暂不能进行这两项保护测试。';
  else if (!signing) reason = '保护已生效。双签前请在第 02 步输入备份密码，点击“解锁已有日常密钥”；无需重新注册或加载恢复密钥。';
  else if (b64(signing.publicKey) !== policy.active_signing_key.public_key) {
    reason = '当前解锁的日常密钥与链上不一致，请锁定后导入正确备份。'; $('hybrid').disabled = true;
  } else reason = '保护已生效，日常密钥已解锁，可以测试双签转账。';
  $('transfer-status').textContent = reason;
  $('backup-status').textContent = `日常密钥：${signing ? '已解锁' : '已锁定'} / ${signingVerified ? '备份已重新导入核验' : '备份未核验'}；恢复密钥：${recovery ? '在内存中' : '未加载'} / ${recoveryVerified ? '备份已重新导入核验' : '备份未核验'}`;
  $('pending').textContent = pending ? `有待确认交易：${pendingFor(key.bech32Address).txhash}。请刷新查询，不要重复发送。` : '';
}
function scheduleStatusRefresh() {
  clearTimeout(statusTimer);
  if (!key || busy || statusPollAttempts >= 20) return;
  const needsRefresh = pendingFor(key.bech32Address) || localStorage.getItem(localKey(key.bech32Address, 'registration')) ||
    (policy && !policy.active_signing_key && policy.policy.pending_effective_height !== '0');
  if (!needsRefresh) return;
  const s = session.capture();
  statusTimer = setTimeout(async () => {
    try {
      s.assert();
      if (busy) return; // The active operation schedules the next check when it finishes.
      statusPollAttempts++;
      await run(refresh, { background: true });
    } catch { /* A changed account/lock invalidates the old poll. */ }
  }, 3000);
}
async function run(action, { background = false } = {}) {
  if (busy) return;
  if (!background) { touch(); statusPollAttempts = 0; }
  busy = true; render();
  try {
    // Chrome Web Locks also serializes transaction/key operations across tabs of this origin.
    const name = `pqcauth:${config.chain_id}:${key?.bech32Address || 'connect'}`;
    await navigator.locks.request(name, { ifAvailable: true }, async lock => {
      if (!lock) throw new Error('另一个测试页面正在操作此账户，请等待后重试');
      await action();
    });
  } catch (error) { notice(error.message); log('操作未完成', { error: error.message }); }
  finally { busy = false; render(); scheduleStatusRefresh(); }
}
function chainConfig() {
  const coin = { coinDenom: 'DORA', coinMinimalDenom: 'peaka', coinDecimals: 18 };
  return { chainId: config.chain_id, chainName: config.chain_name, rpc: config.rpc, rest: config.rest,
    bip44: { coinType: 118 }, bech32Config: { bech32PrefixAccAddr: 'dora', bech32PrefixAccPub: 'dorapub',
      bech32PrefixValAddr: 'doravaloper', bech32PrefixValPub: 'doravaloperpub', bech32PrefixConsAddr: 'doravalcons', bech32PrefixConsPub: 'doravalconspub' },
    currencies: [coin], stakeCurrency: coin, feeCurrencies: [{ ...coin, gasPriceStep: { low: 1e10, average: 1e10, high: 2e10 } }], features: [] };
}
async function connect() {
  if (!window.keplr) throw new Error('未检测到 Keplr，请在安装了 Keplr 的 Chrome 浏览器中打开此网址');
  clearSecrets(); key = null; policy = null; session.change();
  const revision = session.revision;
  await checkNetwork();
  await window.keplr.experimentalSuggestChain(chainConfig());
  await window.keplr.enable(config.chain_id);
  const selected = await window.keplr.getKey(config.chain_id);
  if (session.revision !== revision) throw new Error('连接过程中账户已变化，请重新连接');
  if (selected.isNanoLedger || selected.algo !== 'secp256k1' || selected.pubKey?.length !== 33 ||
      !/^dora1[0-9a-z]{38}$/.test(selected.bech32Address)) throw new Error('本页面仅支持 Keplr 的 secp256k1 软件单签账户');
  key = selected; session.change(key.bech32Address);
  $('address').textContent = key.bech32Address;
  notice('已连接。请使用专门的测试账户，并确保有测试 DORA 支付费用。');
  await refresh();
}
async function queryTx(hash) {
  const r = await api(`/rest/cosmos/tx/v1beta1/txs/${hash}`);
  if (r.status === 404 && r.data.code === 5) return null;
  if (!r.ok) throw new Error(`交易查询失败 (${r.status})：${r.data.message || r.data.error}`);
  return r.data.tx_response;
}
function showResult(result) {
  const label = { pending: '待确认：尚未确认入块', confirmed: '已入块，执行成功', failed: '已入块，但执行失败', rejected: '节点拒绝，未进入待确认队列' }[result.state];
  const expectation = result.kind === 'classic' ? (isExpectedRejection(result) ? '；缺少 PQC 签名，符合预期' : '；尚未获得预期的 PQC 缺失拒绝结果') : '';
  notice(label + expectation);
  $('result').textContent = json({ ...result, label });
  $('tx-link').hidden = false; $('tx-link').href = `${config.explorer}/tx/${result.txhash}`;
  $('tx-link').textContent = '在测试网浏览器查看交易';
  log(label + expectation, result);
}
async function refresh() {
  const s = session.capture();
  const pending = pendingFor(s.owner);
  if (pending) {
    const tx = await queryTx(pending.txhash); s.assert();
    if (tx) {
      const result = txResult(tx, true);
      if (result.txhash.toUpperCase() !== pending.txhash.toUpperCase()) throw new Error('查询交易哈希不一致');
      localStorage.removeItem(localKey(s.owner, 'pending')); showResult({ ...pending, ...result });
    }
  }
  const [acct, balance] = await Promise.all([getPolicy(s.owner), rest(`/cosmos/bank/v1beta1/balances/${s.owner}`)]);
  const fingerprint = acct?.active_signing_key ? await sha256(unb64(acct.active_signing_key.public_key)) : null;
  const saved = JSON.parse(localStorage.getItem(localKey(s.owner)) || 'null');
  s.assert(); policy = acct;
  const amount = balance.balances?.find(coin => coin.denom === 'peaka')?.amount || '0';
  $('balance').textContent = `${formatDora(amount)} 测试 DORA`;
  $('account').textContent = json({ protection: !acct ? '未注册' : acct.active_signing_key ? '已生效' : '等待生效',
    policy: acct?.policy || null, chain_signing_fingerprint: fingerprint,
    local_signing_fingerprint: saved?.public_key_sha256 || null, matches: fingerprint ? fingerprint === saved?.public_key_sha256 : null });
  const expected = JSON.parse(localStorage.getItem(localKey(s.owner, 'registration')) || 'null');
  if (expected && acct?.active_signing_key) {
    const rec = await rest(`/doravota/pqcauth/v1/accounts/${s.owner}/keys/${acct.policy.recovery_key_id}`);
    const recHash = await sha256(unb64(rec.key.public_key)); s.assert();
    if (fingerprint !== expected.signing || recHash !== expected.recovery || !acct.policy.self_enforced) {
      throw new Error('链上密钥或保护状态与本次注册预期不一致，请停止交易并保留备份');
    }
    recovery?.secretKey.fill(0); recovery = null; recoveryRecord = null; recoveryVerified = false;
    localStorage.removeItem(localKey(s.owner, 'registration'));
    notice('注册已生效，两把链上密钥均与本地预期一致。恢复私钥已从页面内存清除。');
    log('注册后双密钥核验通过', { signing: fingerprint, recovery: recHash });
  }
  render();
}
async function generate() {
  const s = session.capture(), password = $('password').value;
  const existing = await getPolicy(s.owner); s.assert();
  if (existing) throw new Error('此账户已注册，请导入对应备份，不要生成替代密钥');
  if (password.length < 12) throw new Error('备份密码至少 12 位');
  const seed = crypto.getRandomValues(new Uint8Array(32)), recSeed = crypto.getRandomValues(new Uint8Array(32));
  let sk, rk;
  try {
    sk = ml_dsa65.keygen(seed); rk = ml_dsa65.keygen(recSeed);
    const [signHash, recHash] = await Promise.all([sha256(sk.publicKey), sha256(rk.publicKey)]); s.assert();
    // Encrypt both before committing any persistent state.
    const encryptedRecovery = await sealSeed(recSeed, password, { ...binding(s.owner, 'recovery'), public_key_sha256: recHash }); s.assert();
    await saveNewSeed({ session, storage: localStorage, chain: config.chain_id, seed, password,
      binding: { ...binding(s.owner, 'signing'), public_key_sha256: signHash } }); s.assert();
    signing = sk; recovery = rk; recoveryRecord = encryptedRecovery;
    signingVerified = recoveryVerified = false;
    notice('已生成两把独立密钥。请分别下载加密备份，再选择两个文件重新导入核验，之后才能注册。');
    log('密钥已在浏览器生成', { signing_fingerprint: signHash, recovery_fingerprint: recHash });
  } catch (error) { sk?.secretKey.fill(0); rk?.secretKey.fill(0); throw error; }
  finally { seed.fill(0); recSeed.fill(0); }
}
async function loadKey(record, role, verifyBackup = false) {
  const s = session.capture(), password = $('password').value;
  const seed = await openSeed(record, password, binding(s.owner, role));
  let derived, accepted = false;
  try {
    s.assert(); derived = ml_dsa65.keygen(seed);
    const hash = await sha256(derived.publicKey); s.assert();
    if (hash !== record.public_key_sha256) throw new Error('备份公钥指纹不匹配');
    const acct = await getPolicy(s.owner); s.assert();
    if (role === 'signing') {
      const current = JSON.parse(localStorage.getItem(localKey(s.owner)) || 'null');
      if (current && current.public_key_sha256 !== hash) throw new Error('本地已有不同签名密钥，禁止覆盖');
      if (acct?.active_signing_key && acct.active_signing_key.public_key !== b64(derived.publicKey)) throw new Error('备份与链上当前签名密钥不一致');
      localStorage.setItem(localKey(s.owner), json(record)); signing?.secretKey.fill(0); signing = derived;
      signingVerified ||= verifyBackup;
    } else {
      if (acct) throw new Error('已注册账户无需在此页面加载恢复私钥；恢复操作请使用 CLI');
      if (recovery && !bytesEqual(recovery.publicKey, derived.publicKey)) throw new Error('此备份与刚生成的恢复密钥不同');
      recovery?.secretKey.fill(0); recovery = derived; recoveryRecord = record; recoveryVerified = verifyBackup;
    }
    accepted = true; policy = acct;
    notice(verifyBackup ? '加密备份已解密并核对公钥指纹。' : '日常签名密钥已解锁。');
  } finally { seed.fill(0); if (!accepted) derived?.secretKey.fill(0); }
}
function download(record, role) {
  if (!record) throw new Error('没有可导出的密钥');
  const url = URL.createObjectURL(new Blob([json(record)], { type: 'application/json' }));
  const link = document.createElement('a'); link.href = url;
  link.download = `pqcauth-${config.chain_id}-${role}-${key.bech32Address.slice(-8)}.json`; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  notice('已请求下载。请妥善保存密码，并选择下载的文件重新导入核验。恢复备份请另外离线保存。');
}
async function importFile(input, role) {
  const s = session.capture(), file = input.files?.[0];
  if (!file || file.size > 8192) throw new Error('请选择不超过 8 KB 的本页面加密备份');
  const text = await file.text(); s.assert();
  await loadKey(JSON.parse(text), role, true); input.value = '';
}
function preview(summary) {
  $('preview-text').textContent = summary;
  $('confirm-check').checked = false; $('approve').disabled = true;
  $('confirm-check').onchange = () => { $('approve').disabled = !$('confirm-check').checked; };
  return new Promise(resolve => {
    const finish = value => { $('preview').close(); dismissPreview = null; resolve(value); };
    dismissPreview = finish; $('approve').onclick = () => finish(true); $('cancel').onclick = () => finish(false);
    $('preview').oncancel = event => { event.preventDefault(); finish(false); };
    $('preview').showModal();
  });
}
async function transaction(kind) {
  const s = session.capture(), wallet = { address: key.bech32Address, pubKey: new Uint8Array(key.pubKey) };
  if (pendingFor(s.owner)) throw new Error('有待确认交易，请先刷新查询');
  if (kind !== 'register' && localStorage.getItem(localKey(s.owner, 'registration'))) throw new Error('请先刷新并完成注册后的双密钥核验');
  await checkNetwork(); s.assert();
  const [acct, info] = await Promise.all([getPolicy(s.owner), rest(`/cosmos/auth/v1beta1/account_info/${s.owner}`)]); s.assert();
  if (!info.info) throw new Error('账户尚未上链，请先向此地址转入少量测试 DORA');
  const { account_number: accountNumber, sequence = '0', pub_key: onChainPub } = info.info;
  if (onChainPub && (onChainPub['@type'] !== '/cosmos.crypto.secp256k1.PubKey' || onChainPub.key !== b64(wallet.pubKey))) throw new Error('链上经典公钥与 Keplr 不一致');
  const common = { networkId: unb64(config.network_id), chainId: config.chain_id, owner: s.owner, policyVersion: 0 };
  let messages, fingerprints;
  const amount = parseDora('0.001');
  if (kind === 'register') {
    if (acct || !signing || !recovery || !signingVerified || !recoveryVerified) throw new Error('账户状态或备份核验不满足注册条件');
    if (bytesEqual(signing.publicKey, recovery.publicKey)) throw new Error('日常密钥和恢复密钥必须不同');
    const proof = (keys, id, role, purpose) => {
      const signature = pqc.makeKeyProof(ml_dsa65, { ...common, ...keys, keyId: id, role, purpose });
      const doc = pqc.keyProofDocV1({ ...common, proposedKeyId: id, publicKey: keys.publicKey, role, purpose, currentPolicyVersion: 0 });
      if (!ml_dsa65.verify(signature, pqc.domainSeparated(pqc.REGISTER_CONTEXT, doc), keys.publicKey)) throw new Error('本地密钥证明校验失败');
      return signature;
    };
    messages = [pqc.msgRegisterKey({ owner: s.owner, expectedSigningKeyId: 1, signingPublicKey: signing.publicKey,
      signingKeyProof: proof(signing, 1, 1, 'register-signing'), recoveryPublicKey: recovery.publicKey,
      recoveryKeyProof: proof(recovery, 2, 2, 'register-recovery') })];
    fingerprints = { signing: await sha256(signing.publicKey), recovery: await sha256(recovery.publicKey) }; s.assert();
  } else {
    if (!acct?.active_signing_key || !acct.policy.self_enforced) throw new Error('PQC 保护尚未生效，请稍后刷新');
    if (kind === 'hybrid' && (!signing || b64(signing.publicKey) !== acct.active_signing_key.public_key)) throw new Error('请先解锁与链上匹配的签名密钥');
    messages = [pqc.msgSend(s.owner, s.owner, 'peaka', amount)];
  }
  const memo = kind === 'register' ? 'PQCAuth test registration' : 'PQCAuth self-transfer test';
  const plainBody = pqc.txBody(messages, memo);
  // Even the negative test simulates the protected shape; it removes the extension only for the actual negative transaction.
  const simulationBody = acct ? pqc.txBody(messages, memo, [pqc.pqcExtension({ signer: s.owner,
    keyId: acct.active_signing_key.key_id, policyVersion: acct.policy.policy_version, signature: new Uint8Array(3309) })]) : plainBody;
  const makeAuth = gas => pqc.authInfo({ pubkey: wallet.pubKey, sequence, denom: 'peaka',
    gasLimit: gas, feeAmount: gas * BigInt(config.gas_price) });
  const simulate = async gas => {
    const response = await rest('/cosmos/tx/v1beta1/simulate', { tx_bytes: b64(pqc.txRaw(simulationBody, makeAuth(gas), new Uint8Array(64))) });
    s.assert(); const used = response.gas_info?.gas_used;
    if (!/^[1-9][0-9]*$/.test(used || '')) throw new Error('模拟未返回有效 gas');
    return BigInt(used);
  };
  let gas = (await simulate(2000000n)) * 14n / 10n + 30000n; s.assert();
  if (gas > 2000000n) throw new Error('模拟费用超出测试页上限，请检查链状态');
  const secondUsed = await simulate(gas); s.assert();
  if (secondUsed > gas) throw new Error('最终费用模拟不稳定，请重新构造交易');
  const auth = makeAuth(gas), fee = gas * BigInt(config.gas_price);
  const summary = `网络：${config.chain_id}\n账户：${s.owner}\n操作：${kind === 'register' ? '启用 PQCAuth 双签保护' : kind === 'hybrid' ? 'PQC + Keplr 双签自转账' : '仅 Keplr 签名的拒绝测试'}\n` +
    (kind === 'register' ? `日常密钥 SHA-256：\n${fingerprints.signing}\n恢复密钥 SHA-256：\n${fingerprints.recovery}\n\n注册生效后，普通 Keplr 转账会被拒绝，需通过 PQC 客户端或 CLI 操作。两份备份及其密码都必须保留。现有 Authz / Feegrant 授权不会因此自动撤销。\n` :
      `收款人：你自己（${s.owner}）\n金额：0.001 测试 DORA\n${kind === 'classic' ? '只有明确返回 pqcauth / 11 才算拒绝测试通过。若意外执行成功，仍只会转给自己。\n' : ''}`) +
    `\n预计支付费用：${formatDora(fee)} 测试 DORA\nGas 上限：${gas}\n\n请在 Keplr 中保持费用与备注不变；任何修改都会停止广播。`;
  if (!(await preview(summary))) throw new Error('你已取消本次操作'); s.assert();
  let body = plainBody;
  if (kind === 'hybrid') {
    const signed = pqc.attachPqcSignature(ml_dsa65, { secretKey: signing.secretKey, networkId: common.networkId,
      chainId: config.chain_id, accountNumber, sequence, signer: s.owner, keyId: acct.active_signing_key.key_id,
      policyVersion: acct.policy.policy_version, messages, memo, auth });
    if (!ml_dsa65.verify(signed.signature, pqc.domainSeparated(pqc.TX_CONTEXT, signed.signDoc), signing.publicKey)) throw new Error('本地 PQC 签名校验失败');
    body = signed.body;
  }
  const expected = { bodyBytes: new Uint8Array(body), authInfoBytes: new Uint8Array(auth), chainId: config.chain_id,
    accountNumber: Long.fromString(accountNumber, true) };
  notice('等待你在 Keplr 中确认签名…');
  // Separate copies prevent an injected provider from changing the reference used for comparison.
  const returned = await window.keplr.signDirect(config.chain_id, s.owner,
    { ...expected, bodyBytes: new Uint8Array(body), authInfoBytes: new Uint8Array(auth), accountNumber: Long.fromString(accountNumber, true) },
    { preferNoSetFee: true, preferNoSetMemo: true }); s.assert();
  assertSigned(expected, returned, wallet.pubKey);
  const signature = unb64(returned.signature.signature);
  if (!secp256k1.verify(signature, pqc.directSignDoc(body, auth, config.chain_id, accountNumber), wallet.pubKey)) throw new Error('Keplr 经典签名校验失败');
  const current = await window.keplr.getKey(config.chain_id); s.assert();
  if (current.bech32Address !== s.owner || !bytesEqual(current.pubKey, wallet.pubKey)) throw new Error('Keplr 当前账户已切换，停止广播');
  const raw = pqc.txRaw(body, auth, signature), hash = (await sha256(raw)).toUpperCase(); s.assert();
  if (fingerprints) localStorage.setItem(localKey(s.owner, 'registration'), json(fingerprints));
  log('签名字节及本地验签通过，即将广播', { kind, txhash: hash, gas: gas.toString(), fee: fee.toString(), pqc: kind === 'hybrid' });
  notice('正在发送并等待入块确认，请勿重复操作…');
  const result = await submitOnce({ hash, raw, meta: { kind, owner: s.owner, created: new Date().toISOString() },
    guard: s.assert, persist: pending => pending ? localStorage.setItem(localKey(s.owner, 'pending'), json(pending)) : localStorage.removeItem(localKey(s.owner, 'pending')),
    broadcast: async bytes => (await rest('/cosmos/tx/v1beta1/txs', { tx_bytes: b64(bytes), mode: 'BROADCAST_MODE_SYNC' })).tx_response,
    query: queryTx, onUpdate: update => { s.assert(); notice(update.note); } }); s.assert();
  showResult(result); await refresh();
}

$('connect').onclick = () => run(connect);
$('lock').onclick = () => lock();
$('refresh').onclick = () => run(refresh);
$('refresh-transfer').onclick = () => run(refresh);
$('generate').onclick = () => run(generate);
$('unlock').onclick = () => run(() => loadKey(JSON.parse(localStorage.getItem(localKey(key.bech32Address))), 'signing'));
$('download-sign').onclick = () => run(() => download(JSON.parse(localStorage.getItem(localKey(key.bech32Address))), 'signing'));
$('download-recovery').onclick = () => run(() => download(recoveryRecord, 'recovery'));
$('sign-file').onchange = () => run(() => importFile($('sign-file'), 'signing'));
$('recovery-file').onchange = () => run(() => importFile($('recovery-file'), 'recovery'));
for (const kind of ['register', 'hybrid', 'classic']) $(kind).onclick = () => run(() => transaction(kind));
(async () => {
  try {
    config = (await api('/api/config')).data;
    if (!window.isSecureContext || !navigator.locks) throw new Error('请在 Chrome 中用 http://127.0.0.1:8787 打开');
    await checkNetwork(); healthy = true;
    notice(window.keplr ? '测试网连接正常，可以连接 Keplr。' : '测试网连接正常。请在安装了 Keplr 的 Chrome 中打开此页面。');
    touch(); render();
  } catch (error) { notice(error.message); log('初始化失败', { error: error.message }); }
})();
