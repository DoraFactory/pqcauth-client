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
function disconnect(reason = 'Locked and disconnected. Reconnect Keplr.') {
  revision++; clearPair(); wallet = policy = undefined; cancelPreview?.();
  $('address').textContent = 'Not connected'; $('balance').textContent = ''; $('policy').textContent = '';
  $('vault').textContent = 'Locked. The encrypted backup remains in the extension.'; notice(reason); render();
}
function token() {
  const r = revision;
  return () => { if (revision !== r) throw new Error('Account or lock state changed; operation cancelled'); };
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
  if (!response?.ok) throw new Error(response?.error || 'Extension worker did not respond');
  return response.value;
}
const bridge = (op, args) => message({ op: 'bridge', request: { op, args } });
async function query(path, optionalPolicy = false) {
  const response = await fetch(CONFIG.rest + path, { signal: AbortSignal.timeout(20000), redirect: 'error', cache: 'no-store' });
  const r = await response.json();
  if (optionalPolicy && response.status === 500 && r.code === 2 && r.message === 'codespace pqcauth code 5: PQC account policy not found') return null;
  if (!response.ok) throw new Error(`Testnet query failed: ${r.message || response.status}`);
  return r;
}
async function network() {
  const [node, params, block] = await Promise.all([
    query('/cosmos/base/tendermint/v1beta1/node_info'), query('/doravota/pqcauth/v1/params'), query('/cosmos/base/tendermint/v1beta1/blocks/latest')]);
  const h = (block.sdk_block || block.block)?.header;
  if (node.default_node_info?.network !== CONFIG.chainId || node.application_version?.git_commit !== CONFIG.commit ||
      params.params?.network_id !== CONFIG.networkId || h?.chain_id !== CONFIG.chainId || !/^[1-9][0-9]*$/.test(h?.height) ||
      BigInt(h.height) <= 1n || !Number.isFinite(Date.parse(h.time)) || Math.abs(Date.now() - Date.parse(h.time)) > 120000 ||
      params.effective_emergency_mode !== 'EMERGENCY_MODE_NORMAL') throw new Error('Testnet identity, version, freshness, or PQC mode does not meet the requirements of this lab');
  return { height: h.height, version: node.application_version.version };
}
async function refresh() {
  const guard = token(), current = validateWallet(await bridge('getKey')); guard();
  if (!wallet || current.bech32Address !== wallet.bech32Address || current.pubKey !== wallet.pubKey) { disconnect('Keplr account changed. Reconnect.'); return; }
  const [health, p, balance] = await Promise.all([network(), query(`/doravota/pqcauth/v1/accounts/${wallet.bech32Address}`, true), query(`/cosmos/bank/v1beta1/balances/${wallet.bech32Address}`)]); guard();
  policy = p;
  $('balance').textContent = `${formatDora(balance.balances?.find(x => x.denom === 'peaka')?.amount || '0')} test DORA · Block ${health.height}`;
  $('policy').textContent = p?.active_signing_key && p.policy.self_enforced ? `PQC protection active · Signing public key fingerprint ${fingerprint(unb64(p.active_signing_key.public_key)).slice(0, 20)}…` : 'PQC protection is not active; this lab does not perform registration.';
  if (pair && b64(pair.publicKey) !== p?.active_signing_key?.public_key) { clearPair(); revision++; $('vault').textContent = 'On-chain key changed; local key locked.'; }
  record('account-read', { owner: wallet.bech32Address, height: health.height, protected: !!(p?.active_signing_key && p.policy.self_enforced) });
}
async function connect() {
  disconnect('Connecting to Keplr; verify the local bridge address in any connection prompt.');
  const guard = token();
  const probe = await bridge('probe'); guard();
  $('connection').textContent = `Bridge detected Keplr ${probe.version} · signDirect ${probe.signDirect ? 'available' : 'unavailable'}\nActual requesting origin: ${probe.origin}`;
  record('bridge-probe', probe);
  const k = validateWallet(await bridge('connect')); guard(); wallet = k;
  $('address').textContent = k.bech32Address;
  record('connected', { owner: k.bech32Address, algo: k.algo, isNanoLedger: k.isNanoLedger, isKeystone: k.isKeystone });
  await refresh(); guard(); notice('Connected to Keplr; account and public key match. Import a PQC backup or test Direct signing.');
}
async function unlock(importing) {
  const guard = token(); await refresh(); guard();
  if (!policy?.active_signing_key || !policy.policy.self_enforced) throw new Error('Use a test account with active PQC protection');
  const owner = wallet.bech32Address, destination = keyId();
  let backup;
  if (importing) {
    const file = $('backup').files?.[0];
    if (!file || file.size > 16000) throw new Error('Select a valid encrypted JSON signing backup (up to 16 KB)');
    backup = JSON.parse(await file.text()); guard();
  } else backup = (await chrome.storage.local.get(destination))[destination];
  guard();
  const password = $('password').value; $('password').value = '';
  let fresh = await unlockBackup(backup, password, owner, policy.active_signing_key.public_key);
  try {
    guard();
    if (importing) { await chrome.storage.local.set({ [destination]: safeRecord(backup) }); guard(); }
    clearPair(); pair = fresh; fresh = undefined;
    timer = setTimeout(() => { revision++; clearPair(); cancelPreview?.(); $('vault').textContent = 'The 5-minute unlock period ended; key locked.'; render(); }, 300000);
    $('backup').value = '';
    $('vault').textContent = `Signing key unlocked and matched to the on-chain public key · Locks in 5 minutes\n${fingerprint(pair.publicKey)}`;
    record('pqc-unlocked', { owner, publicKeyFingerprint: fingerprint(pair.publicKey) }); notice('PQC key verified inside the extension; ready for hybrid-signature testing.');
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
    if (!lock) throw new Error('Another extension page is signing');
    const guard = token(); await refresh(); guard();
    if (!wallet || wallet.isNanoLedger || wallet.isKeystone) throw new Error('This version supports only Keplr software accounts');
    if (hybrid && !pair) throw new Error('Unlock the matching PQC key first');
    const k = { ...wallet }, owner = k.bech32Address;
    const data = await query(`/cosmos/auth/v1beta1/account_info/${owner}`); guard();
    if (!data.info) throw new Error('Account is not on-chain yet');
    if (data.info.pub_key && (data.info.pub_key['@type'] !== '/cosmos.crypto.secp256k1.PubKey' || data.info.pub_key.key !== k.pubKey)) throw new Error('On-chain classical public key mismatch');
    if (!(await confirmation(`Network: ${CONFIG.chainId}\nAccount: ${owner}\nMode: ${hybrid ? 'PQC + Keplr hybrid signing' : 'Keplr Direct API test only'}\n\nTest: send 0.001 test DORA to yourself\nTransaction fee field: 0.005 test DORA\nTimeout height: 1 (expired)\n\nNo broadcasting or funds deducted. This test only checks signing and local verification.\nKeep the fee and memo unchanged in Keplr.`))) throw new Error('Test cancelled');
    guard();
    const probe = makeProbe({ wallet: k, info: data.info, policy, secretKey: hybrid ? pair.secretKey : undefined, nonce: crypto.randomUUID() });
    guard(); notice('Direct request sent from the extension; approve or cancel in Keplr…');
    record('sign-requested', { owner, hybrid, pqcVerified: probe.pqcVerified, timeoutHeight: 1, broadcast: false });
    const response = await bridge('signDirect', probe.args); guard();
    const verified = verifyReply(probe.args, response, k);
    const current = validateWallet(await bridge('getKey')); guard();
    if (current.bech32Address !== owner || current.pubKey !== k.pubKey) { disconnect(); throw new Error('Account changed during signing; result discarded'); }
    const result = { ...verified, owner, hybrid, pqcVerified: probe.pqcVerified, timeoutHeight: 1 };
    record('sign-verified', result); $('sign-result').textContent = json(result);
    notice(hybrid ? 'Hybrid-signature test passed: PQC and Keplr signatures verified inside the extension. Not broadcast.' : 'Keplr Direct test passed: returned contents match and the signature is valid. Not broadcast.');
  });
}
$('direct').onclick = () => run(async () => {
  const result = { pageOrigin: location.origin, injectedProvider: typeof window.keplr !== 'undefined', ...await message({ op: 'directProbe' }) };
  record('direct-probe', result); $('connection').textContent = json(result);
  notice(result.receivedResponse ? 'External messaging responded; a usable signing API has not been established.' : 'Keplr did not respond to the direct extension probe; try the minimal local bridge.');
});
$('connect').onclick = () => run(connect);
$('refresh').onclick = () => run(refresh);
$('lock').onclick = () => disconnect();
$('import').onclick = () => run(() => unlock(true));
$('unlock').onclick = () => run(() => unlock(false));
$('classic').onclick = () => run(() => sign(false));
$('hybrid').onclick = () => run(() => sign(true));
$('selftest').onclick = () => run(async () => { const r = offlinePqcTest(); record('offline-pqc-selftest', r); notice('ML-DSA-65 self-test passed inside the extension; test key cleared.'); });
$('export').onclick = () => {
  const url = URL.createObjectURL(new Blob([json({ version: '0.1.0', chainId: CONFIG.chainId, extensionOrigin: location.origin, records })], { type: 'application/json' }));
  const a = document.createElement('a'); a.href = url; a.download = 'pqc-extension-diagnostics.json'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
};
chrome.runtime.onMessage.addListener(message => { if (message?.channel === CHANNEL && message.event === 'accountChanged') disconnect('Keplr account changed; PQC key locked. Reconnect.'); });
window.addEventListener('pagehide', clearPair);
render();
