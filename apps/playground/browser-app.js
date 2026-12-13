import { setupDraft, readSetupDraft, recordSetupCheck, hasSetupCheck } from './setup-draft.js';
import { keyStage } from './view-state.js';
import { uiText, setupLanguage, translate } from './i18n.js';
import { ml_dsa65, Long, pqc, secp256k1 } from './pqc-bundle.js';
import { Session, b64, unb64, bytesEqual, sha256, storageKey, sealSeed, openMlBackup, assertStrongPassword,
  assertSigned, assertWalletBinding, txResult, isExpectedRejection, isMissingPolicy, parseDora, formatDora, submitOnce, transactionTimeout, assessExpiredTransaction } from './client-core.js';

const $ = id => document.getElementById(id);
const session = new Session();
let config, key, signing, recovery, recoveryRecord, signingVerified = false, recoveryVerified = false;
let busy = false, healthy = false, configReady = false, policy = null, idleTimer, dismissPreview;
let statusTimer, statusPollAttempts = 0, initializing = false;
let enforcementMode, activeTransaction = false;
let accountChecked = false;
let lastNotice = '', noticeRevision = 0, notificationsReady = false;
let importing = false, signDownloaded = false, recoveryDownloaded = false, chainFingerprint = null, hasReceipt = false;
const json = value => JSON.stringify(value, null, 2);
const log = (message, detail) => {
  $('log').textContent = `[${new Date().toLocaleTimeString()}] ${message}\n${detail ? json(detail) + '\n' : ''}\n` + $('log').textContent.slice(0, 16000);
};
function resultPopup(message, failed = false) {
  $('notice').hidden = true;
  uiText('operation-result-title', failed ? 'Operation did not complete' : 'Operation update');
  const networkFailure = failed && /\b50[234]\b|timeout|timed out|fetch failed|failed to fetch|networkerror/i.test(message);
  uiText('operation-result-text', networkFailure ? 'The testnet could not be reached. Your saved files have not been deleted. Please try again shortly. If you were submitting a transaction, refresh its status before sending anything again.' : message);
  $('operation-error-details').hidden = !networkFailure;
  $('operation-error-details').open = false;
  $('operation-error-text').textContent = networkFailure ? message : '';
  if (!$('operation-result').open) $('operation-result').showModal();
}
function notice(message) {
  lastNotice = message; noticeRevision++;
  uiText('notice', message);
  if (activeTransaction) { uiText('transaction-progress-detail', message); $('notice').hidden = true; return; }
  $('notice').hidden = !busy;
  if (!busy && notificationsReady) resultPopup(message);
}
const localKey = (owner, kind) => storageKey(config.chain_id, owner, kind);
const binding = (owner, role) => ({ chain_id: config.chain_id, network_id: config.network_id, owner, role });
const setupBinding = owner => ({ chain_id: config.chain_id, network_id: config.network_id, owner });
const setupFor = owner => readSetupDraft(localStorage.getItem(localKey(owner, 'setup-draft-v1')), setupBinding(owner));
const savedSigning = owner => JSON.parse(localStorage.getItem(localKey(owner)) || 'null') || setupFor(owner)?.signing || null;
function persistSetup(owner, signRecord, recRecord, checkedRole, checkedKeys, checkedSigning) {
  const previous = setupFor(owner);
  const draft = setupDraft(signRecord, recRecord, setupBinding(owner), previous);
  if (checkedRole) recordSetupCheck(draft, checkedRole, checkedKeys, ml_dsa65);
  if (checkedSigning) recordSetupCheck(draft, 'signing', checkedSigning, ml_dsa65);
  // A single record commits both encrypted keys together before any optional legacy copy.
  localStorage.setItem(localKey(owner, 'setup-draft-v1'), json(draft));
  return draft;
}
async function resumeSetup() {
  const s = session.capture(), draft = setupFor(s.owner);
  if (!draft) return loadKey(savedSigning(s.owner), 'signing');
  const acct = await getPolicy(s.owner); s.assert();
  if (acct) return loadKey(savedSigning(s.owner), 'signing');
  const password = $('password').value;
  let first, second, accepted = false;
  try {
    for (const role of ['signing', 'recovery']) {
      const seed = await openMlBackup(draft[role], password, binding(s.owner, role));
      let pair;
      try {
        s.assert(); pair = ml_dsa65.keygen(seed);
        if (await sha256(pair.publicKey) !== draft[role].public_key_sha256) throw new Error('Backup public key fingerprint mismatch');
        s.assert();
        if (role === 'signing') first = pair; else second = pair;
      } catch (error) { pair?.secretKey.fill(0); throw error; }
      finally { seed.fill(0); }
    }
    const checks = await Promise.all(['signing', 'recovery'].map(role => hasSetupCheck(draft, role, ml_dsa65))); s.assert();
    const current = savedSigning(s.owner);
    if (current?.public_key_sha256 !== draft.signing.public_key_sha256) throw new Error('A different signing key exists locally; overwrite refused');
    localStorage.setItem(localKey(s.owner), json(draft.signing));
    signing?.secretKey.fill(0); recovery?.secretKey.fill(0);
    signing = first; recovery = second; recoveryRecord = draft.recovery;
    [signingVerified, recoveryVerified] = checks;
    signDownloaded = draft.downloaded.signing; recoveryDownloaded = draft.downloaded.recovery;
    policy = null; accountChecked = true; importing = false; accepted = true;
    if (signingVerified && recoveryVerified) $('password').value = '';
    notice('Your unfinished setup is unlocked. Continue from the next step; no new keys were created.');
  } finally { if (!accepted) { first?.secretKey.fill(0); second?.secretKey.fill(0); } }
}
const pendingFor = owner => JSON.parse(localStorage.getItem(localKey(owner, 'pending')) || 'null');
const pendingPolicy = acct => pqc.uint64(acct?.policy?.pending_effective_height ?? '0', 'pending height') > 0n;
const protectionChange = kind => ['enable-protection', 'disable-protection'].includes(kind);
const changePending = owner => localStorage.getItem(localKey(owner, 'disable')) || localStorage.getItem(localKey(owner, 'enable'));
function clearSecrets({ keepRecoveryBackup = false } = {}) {
  signing?.secretKey.fill(0); recovery?.secretKey.fill(0);
  signing = recovery = null;
  if (!keepRecoveryBackup) recoveryRecord = null;
  signingVerified = recoveryVerified = false;
  importing = signDownloaded = recoveryDownloaded = false;
  $('password').value = ''; $('sign-file').value = ''; $('recovery-file').value = '';
}
function lock(disconnect = false) {
  clearTimeout(statusTimer);
  clearSecrets({ keepRecoveryBackup: !disconnect }); session.change(disconnect ? null : key?.bech32Address);
  dismissPreview?.(false);
  if (disconnect) { key = null; policy = null; chainFingerprint = null; hasReceipt = false; accountChecked = false; uiText('address', 'Not connected'); uiText('balance', '— DORA'); $('account').textContent = 'Reconnect Keplr'; }
  notice(disconnect ? 'Keplr account changed. Reconnect; in-progress signing will not proceed to broadcast.' : 'Keys locked. In-progress signing cancelled; refresh to query already broadcast transactions.');
  render();
}
function touch() { clearTimeout(idleTimer); idleTimer = setTimeout(() => lock(), 5 * 60 * 1000); }
for (const event of ['pointerdown', 'keydown']) document.addEventListener(event, touch);
window.addEventListener('keplr_keystorechange', () => lock(true));
window.addEventListener('storage', event => {
  if (key && event.key?.startsWith(`pqcauth-test-v2:${config.chain_id}:${key.bech32Address}:`)) lock();
});
window.addEventListener('pagehide', clearSecrets);

async function api(path, body, height, signal) {
  const response = await fetch(path, { method: body ? 'POST' : 'GET', signal: signal || AbortSignal.timeout(25000),
    headers: body ? { 'Content-Type': 'application/json', 'X-PQC-Token': config.token } : height ? { 'X-Cosmos-Block-Height': height } : {},
    body: body ? JSON.stringify(body) : undefined });
  let data;
  try { data = await response.json(); }
  catch { throw new Error(`The node returned an unreadable response (${response.status}). Please retry.`); }
  return { status: response.status, data, ok: response.ok, height: response.headers.get('x-cosmos-block-height') };
}
async function rest(path, body, signal) {
  const r = await api('/rest' + path, body, undefined, signal);
  if (!r.ok) throw new Error(`Testnet query failed (${r.status}): ${r.data.message || r.data.error || 'Unknown error'}`);
  return r.data;
}
async function getPolicy(owner) {
  const r = await api(`/rest/doravota/pqcauth/v1/accounts/${owner}`);
  if (isMissingPolicy(r.status, r.data)) return null;
  if (!r.ok || !r.data.policy) throw new Error(`Cannot confirm PQC account state (${r.status}): ${r.data.message || r.data.error || 'Unknown error'}. Your files are unchanged. Please retry.`);
  return r.data;
}
async function checkNetwork({ startup = false, signal } = {}) {
  if (startup) {
    // Connectivity only: protocol parameters are checked before any transaction signing.
    const r = await api('/api/network-status', undefined, undefined, signal);
    if (!r.ok || !r.data.result) throw new Error('Testnet status query failed');
    const status = r.data.result, sync = status.sync_info;
    if (status.node_info?.network !== config.chain_id || sync?.catching_up !== false ||
        !Number.isFinite(Date.parse(sync?.latest_block_time)) || Math.abs(Date.now() - Date.parse(sync.latest_block_time)) > 120000) {
      throw new Error('Testnet status query failed');
    }
    const height = pqc.uint64(sync.latest_block_height, 'block height');
    if (height === 0n || height > 0x7fffffffffffffffn) throw new Error('Invalid block height');
    return { height: height.toString() };
  }
  const [node, params, block] = await Promise.all([
    rest('/cosmos/base/tendermint/v1beta1/node_info', undefined, signal), rest('/doravota/pqcauth/v1/params', undefined, signal),
    rest('/cosmos/base/tendermint/v1beta1/blocks/latest', undefined, signal),
  ]);
  const header = (block.sdk_block || block.block)?.header;
  if (node.default_node_info?.network !== config.chain_id || header?.chain_id !== config.chain_id ||
      node.application_version?.git_commit !== config.commit || params.params?.network_id !== config.network_id ||
      !Number.isFinite(Date.parse(header?.time)) || Math.abs(Date.now() - Date.parse(header.time)) > 120000) {
    throw new Error('Node network, version, or block freshness mismatch; operation stopped');
  }
  if (params.effective_emergency_mode !== 'EMERGENCY_MODE_NORMAL') throw new Error('PQCAuth is in emergency mode; transactions on this page are paused');
  enforcementMode = params.effective_enforcement_mode;
  uiText('network', `${config.chain_id} · ${node.application_version.version} · Block ${header.height}`);
  const height = pqc.uint64(header.height, 'block height');
  if (height === 0n || height > 0x7fffffffffffffffn) throw new Error('Invalid block height');
  return { ...params, height: height.toString() };
}
function render() {
  try {
    if (key) { savedSigning(key.bech32Address); setupFor(key.bech32Address); }
  } catch {
    accountChecked = false;
    for (const id of ['generate', 'unlock', 'register', 'hybrid', 'classic', 'enable-protection', 'disable-protection', 'create-recovery', 'sign-file', 'recovery-file']) $(id).disabled = true;
    for (const id of ['registration-card', 'tests-card', 'management-card', 'backup-flow', 'backup-tools', 'password-panel']) $(id).hidden = true;
    $('vault').hidden = false; $('refresh').disabled = busy;
    uiText('vault-title', 'Saved setup needs attention');
    uiText('vault-hint', 'The saved setup could not be read safely. Keep your backup files; do not clear browser data. Refresh to retry.');
    return;
  }
  renderState();
}
function renderState() {
  const connected = !!key, hasKey = connected && !!savedSigning(key.bech32Address);
  const pendingRecord = connected && pendingFor(key.bech32Address), pending = !!pendingRecord;
  $('connect').disabled = busy || !configReady;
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
  const closing = connected && changePending(key.bech32Address);
  $('disable-protection').disabled = busy || pending || !active || !signing || pendingPolicy(policy) || !!closing ||
    (enforcementMode != null && enforcementMode !== 'ENFORCEMENT_MODE_OPTIONAL') || b64(signing.publicKey) !== policy.active_signing_key.public_key;
  $('enable-protection').disabled = busy || pending || !connected || !policy?.active_signing_key ||
    policy.policy.self_enforced !== false || !signing || pendingPolicy(policy) || !!closing ||
    b64(signing.publicKey) !== policy.active_signing_key.public_key;
  const retryHint = statusPollAttempts < 20 ? 'The page refreshes automatically. You can also click Update protection status.' : 'Automatic queries paused. Click Update protection status to retry.';
  let reason;
  if (!connected) reason = 'Connect Keplr first.';
  else if (busy) reason = 'Processing or querying status. Please wait.';
  else if (pending) reason = `Transaction still pending. ${retryHint}`;
  else if (!policy) reason = 'Verify your backups and register PQC protection first.';
  else if (!policy.active_signing_key) reason = `Registration recorded; waiting for protection to activate${policy.policy.pending_effective_height !== '0' ? ` (target block ${policy.policy.pending_effective_height})` : ''}.${retryHint}`;
  else if (localStorage.getItem(localKey(key.bech32Address, 'registration'))) reason = `Protection is active; both on-chain keys still need to be checked. ${retryHint}`;
  else if (!policy.policy.self_enforced) reason = 'Self-enforced protection is disabled; these two protection tests are unavailable.';
  else if (!signing) reason = 'Protection is active. Unlock your signing key above to make a hybrid transfer.';
  else if (b64(signing.publicKey) !== policy.active_signing_key.public_key) {
    reason = 'The unlocked signing key does not match the on-chain key. Lock it and import the correct backup.'; $('hybrid').disabled = true;
  } else reason = 'Protection is active and the signing key is unlocked; ready to test hybrid transfers.';
  uiText('transfer-status', reason);
  uiText('protection-status', !connected ? 'Connect Keplr first.' : !policy ? 'This account is not registered.' :
    closing ? `Protection change included; checking activation on-chain. ${retryHint}` :
    pendingPolicy(policy) ? `Account changes are pending (target block ${policy.policy.pending_effective_height}). Wait and refresh.` :
    !policy.policy.self_enforced ? (!signing ? 'Account self-protection is disabled. Unlock the existing signing key to re-enable it; registration and keys are retained.' :
      b64(signing.publicKey) !== policy.active_signing_key?.public_key ? 'The signing key does not match the chain; import the correct backup.' :
      'Ready to re-enable protection with the existing keys. Requires PQC + Keplr signatures; fees only, no transfer.') :
    enforcementMode != null && enforcementMode !== 'ENFORCEMENT_MODE_OPTIONAL' ? 'This network is not in optional protection mode; disabling is unavailable on this page.' :
    !signing ? 'Protection is enabled. Unlock your signing key above before disabling protection.' :
    b64(signing.publicKey) !== policy.active_signing_key?.public_key ? 'The signing key does not match the chain; import the correct backup.' :
    'Ready to request disabling. Requires PQC + Keplr signatures; fees only, no transfer.');
  $('backup-status').textContent = `Signing key: ${signing ? 'unlocked' : 'locked'} / ${signingVerified ? 'backup re-imported and verified' : 'backup not verified'}; Recovery key: ${recovery ? 'in memory' : 'not loaded'} / ${recoveryVerified ? 'backup re-imported and verified' : 'backup not verified'}`;
  uiText('pending', pending ? `Pending transaction: ${pendingRecord.txhash}. ${pendingRecord.timeoutHeight ? `Valid through block ${pendingRecord.timeoutHeight}. After expiry, refresh to check the receipt and account sequence.` : 'No recorded validity limit; manual investigation may be needed.'} Do not resend. ${retryHint}` : '');
  renderView({ connected, hasKey, pending });
}
function renderView({ connected, hasKey, pending }) {
  const saved = hasKey ? savedSigning(key.bech32Address) : null;
  const matches = chainFingerprint && saved ? chainFingerprint === saved.public_key_sha256 :
    signing && policy?.active_signing_key ? b64(signing.publicKey) === policy.active_signing_key.public_key : null;
  const stage = keyStage({ connected, checked: accountChecked, stored: hasKey, registered: !!policy, signing: !!signing,
    signingVerified, recoveryVerified, importing, matches, awaitingActivation: !!policy && !policy.active_signing_key });
  const show = (id, visible) => { $(id).hidden = !visible; };
  show('welcome', !connected); show('vault', connected);
  show('connect', !connected); show('wallet-menu', connected);
  if (connected) {
    $('wallet-short-address').textContent = `${key.bech32Address.slice(0, 9)}…${key.bech32Address.slice(-6)}`;
    $('wallet-short-address').title = key.bech32Address;
  } else {
    $('wallet-menu').open = false; $('wallet-short-address').textContent = ''; $('wallet-short-address').title = '';
  }
  show('refresh', connected); show('lock', connected && !!(signing || recovery));
  show('registration-card', stage === 'register');
  show('tests-card', connected && accountChecked && !!policy?.policy.self_enforced);
  show('management-card', connected && accountChecked && !!policy?.active_signing_key);
  show('enable-protection', policy?.policy.self_enforced === false);
  show('disable-protection', policy?.policy.self_enforced === true);
  show('receipt-card', connected && (pending || hasReceipt));
  const titles = { checking: 'Checking your account', waiting: 'Waiting for activation', create: 'Create your PQC keys', unlock: 'Unlock your PQC key', resume: 'Continue setting up PQC protection',
    restore: 'Restore your signing key', 'backup-sign': 'Save the file for everyday use',
    'backup-recovery': 'Save the file for account recovery', register: 'Your backups are verified',
    ready: 'Your signing key is ready', mismatch: 'This browser has a different key' };
  const hints = { checking: 'Account status is not confirmed. Refresh to retry; key setup stays paused until the chain responds.', waiting: 'Registration is recorded. Wait for activation and refresh; do not generate or register new keys.', create: 'Create an independent signing key and recovery key. We will guide you through saving and verifying each backup.',
    resume: 'This account is not registered yet. This browser has a key saved from an earlier setup or import. Enter the backup password used then to continue with backup checks and registration.',
    unlock: 'An encrypted signing key was found for this account in this browser. Enter its backup password to unlock it.',
    restore: 'Select the encrypted signing backup for this account and enter its password. Your Keplr mnemonic is never needed.',
    'backup-sign': 'You will need this file when moving to another computer or browser. Your unfinished setup is saved here, but you still need to keep both downloaded files.',
    'backup-recovery': 'The first file passed the check. This second file lets you request a replacement signing key if the first is lost. Keep it separately from the first file.',
    register: 'Both encrypted files were re-imported and verified. You can now review registration.',
    ready: 'The unlocked key matches your registered account. Your recovery key is not needed for daily signing.',
    mismatch: 'The saved key does not match the active on-chain key. Export it before making changes. Use a separate browser profile to import the current backup; this page will not overwrite your saved key.' };
  uiText('vault-title', stage === 'backup-sign' && signDownloaded ? 'Check the file you just saved' :
    stage === 'backup-recovery' && !recoveryRecord ? 'Prepare the second file' :
    stage === 'backup-recovery' && recoveryDownloaded ? 'Check your saved recovery file' : titles[stage] || 'Connect to get started');
  uiText('vault-hint', stage === 'resume' && setupFor(key.bech32Address) ? 'This account is not registered yet. An unfinished setup is saved in this browser. Enter your previous backup password to continue, then finish checking your backups before enabling protection.' : stage === 'backup-recovery' && !recoveryRecord ? 'The second key is no longer available in this page. If you never saved its file, create a new second key below. Your first file stays unchanged.' : hints[stage] || 'Connect Keplr first.');
  uiText('vault-badge', pending ? 'TRANSACTION PENDING' : stage === 'ready' ? 'UNLOCKED' : stage === 'unlock' ? 'PQC KEY LOCKED' : stage === 'resume' ? 'SETUP INCOMPLETE' : 'NEXT STEP');
  uiText('account-state', !connected ? 'Connect to get started' : !accountChecked ? 'Checking your account' : pendingPolicy(policy) ? 'Activation pending' :
    !policy ? 'PQC protection not registered' : policy.policy.self_enforced ? 'PQC protection enabled' : 'PQC protection disabled');
  const verifyingFile = (stage === 'backup-sign' && signDownloaded) ||
    (stage === 'backup-recovery' && (recoveryDownloaded || !recoveryRecord));
  show('password-panel', ['create', 'resume', 'unlock', 'restore'].includes(stage) || verifyingFile);
  uiText('password-label', stage === 'create' ? 'Create a backup password' : 'Backup password');
  uiText('password-hint', stage === 'create' ? 'Use 15–128 characters with an English letter, a number and a symbol. Keep it separate from your backups.' :
    stage === 'resume' ? 'Use your previous backup password to continue. It is not your Keplr password.' :
    verifyingFile ? 'Use the password you set earlier. You do not need to create another password.' :
    'This password encrypts your PQC backup. It is not your Keplr password.');
  show('generate', stage === 'create'); show('unlock', ['resume', 'unlock'].includes(stage));
  uiText('unlock', stage === 'resume' ? 'Continue setup' : 'Unlock signing key');
  show('import-toggle', ['create', 'resume', 'unlock'].includes(stage)); show('import-cancel', importing);
  show('backup-flow', ['restore', 'backup-sign', 'backup-recovery'].includes(stage));
  show('backup-progress', stage !== 'restore');
  uiText('backup-progress', stage === 'backup-recovery' ? 'Backup 2 of 2' : 'Backup 1 of 2');
  uiText('browse-sign', stage === 'backup-sign' ? 'Choose the file you just saved' : 'Choose everyday-use file');
  uiText('browse-recovery', recoveryDownloaded ? 'Choose the file you just saved' : 'Choose recovery file');
  show('retry-sign', stage === 'backup-sign' && signDownloaded);
  show('retry-recovery', stage === 'backup-recovery' && recoveryDownloaded && !!recoveryRecord);
  show('sign-backup', ['restore', 'backup-sign'].includes(stage));
  show('download-sign', stage === 'backup-sign' && !signDownloaded);
  show('sign-choose', stage === 'restore' || (stage === 'backup-sign' && signDownloaded));
  uiText('sign-backup-hint', stage === 'restore' ? 'The file must belong to this network, account and signing role.' : signDownloaded ?
    'Click below and select the file you just downloaded. Look in your Downloads folder for a name containing "signing". This checks that your saved file works; it does not send the file to a server.' :
    'Click below to save the first file to your computer. Its name contains "signing". Keep the password you just set; you will need it to use the file.');
  show('recovery-backup', stage === 'backup-recovery');
  show('download-recovery', stage === 'backup-recovery' && !!recoveryRecord && !recoveryDownloaded);
  show('create-recovery', stage === 'backup-recovery' && !recoveryRecord);
  $('create-recovery').disabled = busy || pending || !accountChecked || !!policy || !signing || !signingVerified;
  show('recovery-choose', stage === 'backup-recovery' && (recoveryDownloaded || !recoveryRecord));
  uiText('recovery-backup-hint', !recoveryRecord ? 'Already saved a file with "recovery" in its name? Choose it here. Otherwise create the second file first. Use the same password as your first file.' : recoveryDownloaded ? 'Choose the second file you saved, with "recovery" in its name. We will check that it works with your backup password.' :
    'Click below to download the second file, with "recovery" in its name. An encrypted copy is temporarily saved here until both backups and on-chain registration are confirmed. Keep your own copy separately.');
  show('backup-tools', hasKey && ['ready', 'register', 'mismatch'].includes(stage));
  show('restore-saved', stage !== 'mismatch');
  for (const id of ['browse-sign', 'browse-recovery', 'import-toggle', 'import-cancel', 'restore-saved']) $(id).disabled = busy || pending;
  $('download-saved').disabled = $('retry-sign').disabled = busy || !hasKey;
  $('retry-recovery').disabled = busy || !recoveryRecord;
}
function scheduleStatusRefresh() {
  clearTimeout(statusTimer);
  if (!key || busy || statusPollAttempts >= 20) return;
  const needsRefresh = pendingFor(key.bech32Address) || localStorage.getItem(localKey(key.bech32Address, 'registration')) ||
    changePending(key.bech32Address) || pendingPolicy(policy);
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
  const initialNoticeRevision = noticeRevision;
  let failed = false;
  busy = true; render();
  try {
    // Chrome Web Locks also serializes transaction/key operations across tabs of this origin.
    const name = `pqcauth:${config.chain_id}:${key?.bech32Address || 'connect'}`;
    await navigator.locks.request(name, { ifAvailable: true }, async lock => {
      if (!lock) throw new Error('Another test page is using this account; wait and retry');
      await action();
    });
  } catch (error) { failed = true; notice(error.message); log('Operation incomplete', { error: error.message }); }
  finally {
    busy = false; render(); scheduleStatusRefresh();
    $('notice').hidden = true;
    if (!background) resultPopup(noticeRevision !== initialNoticeRevision ? lastNotice : 'Account status refreshed.', failed);
  }
}
function chainConfig() {
  const coin = { coinDenom: 'DORA', coinMinimalDenom: 'peaka', coinDecimals: 18 };
  return { chainId: config.chain_id, chainName: config.chain_name, rpc: config.rpc, rest: config.rest,
    bip44: { coinType: 118 }, bech32Config: { bech32PrefixAccAddr: 'dora', bech32PrefixAccPub: 'dorapub',
      bech32PrefixValAddr: 'doravaloper', bech32PrefixValPub: 'doravaloperpub', bech32PrefixConsAddr: 'doravalcons', bech32PrefixConsPub: 'doravalconspub' },
    currencies: [coin], stakeCurrency: coin, feeCurrencies: [{ ...coin, gasPriceStep: { low: 1e10, average: 1e10, high: 2e10 } }], features: [] };
}
async function connect() {
  if (!window.keplr) throw new Error('Keplr not found; open this page in Chrome with Keplr installed');
  clearSecrets(); key = null; policy = null; chainFingerprint = null; hasReceipt = false; accountChecked = false; session.change();
  const revision = session.revision;
  if (!configReady) throw new Error('Local testnet configuration could not be loaded.');
  await window.keplr.experimentalSuggestChain(chainConfig());
  await window.keplr.enable(config.chain_id);
  const selected = await window.keplr.getKey(config.chain_id);
  if (session.revision !== revision) throw new Error('Account changed while connecting; reconnect');
  if (selected.isNanoLedger || selected.algo !== 'secp256k1' || selected.pubKey?.length !== 33 ||
      !/^dora1[0-9a-z]{38}$/.test(selected.bech32Address)) throw new Error('This page supports only Keplr software secp256k1 single-signer accounts');
  assertWalletBinding(selected.bech32Address, selected.pubKey);
  key = { ...selected, pubKey: new Uint8Array(selected.pubKey) }; session.change(key.bech32Address);
  uiText('address', key.bech32Address);
  render();
  await refresh();
}
async function queryTx(hash) {
  const r = await api(`/rest/cosmos/tx/v1beta1/txs/${hash}`);
  if (r.status === 404 && r.data.code === 5) return null;
  if (!r.ok) throw new Error(`Transaction query failed (${r.status}): ${r.data.message || r.data.error}`);
  return txResult(r.data.tx_response, true);
}
function handleResult(result, owner, kind, metadata = {}) {
  // Use local operation metadata, not fields supplied by the RPC response.
  if (kind === 'register' && ['failed', 'rejected'].includes(result.state)) {
    localStorage.removeItem(localKey(owner, 'registration'));
  }
  showResult({ ...result, owner, kind, targetPolicyVersion: metadata.targetPolicyVersion });
}
function showResult(result) {
  hasReceipt = true;
  const label = { pending: 'Pending: inclusion not confirmed', confirmed: 'Included and executed successfully', failed: 'Included, but execution failed', rejected: 'Rejected by the node; not admitted', expired: 'Expired without consuming the account sequence; a new transaction may be prepared' }[result.state];
  const expectation = result.kind === 'classic' ? (isExpectedRejection(result) ? '; missing PQC signature, as expected' : '; expected missing-PQC rejection not yet established') : '';
  notice(label + expectation);
  $('result').textContent = json({ ...result, label });
  $('tx-link').hidden = result.state === 'expired'; $('tx-link').href = `${config.explorer}/tx/${result.txhash}`;
  uiText('tx-link', 'View transaction in the testnet explorer');
  log(label + expectation, result);
  if (protectionChange(result.kind) && result.state === 'confirmed') {
    const enabling = result.kind === 'enable-protection';
    localStorage.setItem(localKey(result.owner, enabling ? 'enable' : 'disable'), json({
      txhash: result.txhash, policyVersion: result.targetPolicyVersion, effectiveHeight: (BigInt(result.height) + 1n).toString(),
    }));
    notice(`${enabling ? 'Enable' : 'Disable'} transaction included; waiting for the next block (${BigInt(result.height) + 1n}) and state verification. Protection is not yet confirmed ${enabling ? 'enabled' : 'disabled'}.`);
  }
}
async function expirySnapshot(owner, height) {
  const [account, state] = await Promise.all([
    api(`/rest/cosmos/auth/v1beta1/account_info/${owner}`, undefined, height),
    api(`/rest/doravota/pqcauth/v1/accounts/${owner}`, undefined, height),
  ]);
  if (!account.ok || !account.data.info || account.height !== height) throw new Error('Cannot verify account state at the expiry-check block; pending transaction retained');
  const missing = isMissingPolicy(state.status, state.data);
  if (!missing && (!state.ok || !state.data.policy || state.height !== height)) throw new Error('Cannot verify PQC policy at the expiry-check block; pending transaction retained');
  return { height, info: account.data.info, policy: missing ? null : state.data };
}
async function reconcileExpiry(pending, s) {
  if (pending.timeoutHeight == null || pending.accountNumber == null || pending.sequence == null || pending.timeoutHeight === '0') {
    notice('This older pending transaction has no recorded validity limit. Keep its hash and investigate chain state; it cannot be cleared automatically.');
    return;
  }
  if (pending.owner !== s.owner || pending.chainId !== config.chain_id || pending.networkId !== config.network_id) {
    throw new Error('Pending transaction account or network mismatch; record retained');
  }
  const network = await checkNetwork(); s.assert();
  if (pqc.uint64(network.height) <= pqc.uint64(pending.timeoutHeight)) return;
  const snapshot = await expirySnapshot(s.owner, network.height); s.assert();
  const decision = assessExpiredTransaction(pending, { height: snapshot.height,
    accountNumber: pqc.accountNumberOf(snapshot.info), sequence: snapshot.info.sequence ?? '0' });
  if (decision !== 'expired-unused') {
    notice('Transaction validity ended, but the account sequence advanced. Execution is unknown; pending record retained. Investigate the original hash before another payment.');
    return;
  }
  if (pending.kind === 'register' && snapshot.policy) throw new Error('Account is now registered; review its keys before resolving the old registration');
  // Persist an audit record before releasing the pending guard. Never sign or resend here.
  const result = { ...pending, state: 'expired', checkedHeight: snapshot.height,
    checkedSequence: String(snapshot.info.sequence) };
  localStorage.setItem(localKey(s.owner, 'last-expired'), json(result));
  if (pending.kind === 'register') localStorage.removeItem(localKey(s.owner, 'registration'));
  localStorage.removeItem(localKey(s.owner, 'pending'));
  showResult(result);
}
async function refresh() {
  accountChecked = false;
  const s = session.capture();
  const pending = pendingFor(s.owner);
  if (pending) {
    const tx = await queryTx(pending.txhash); s.assert();
    if (tx) {
      const result = txResult(tx, true);
      if (result.txhash.toUpperCase() !== pending.txhash.toUpperCase()) throw new Error('Queried transaction hash does not match');
      handleResult({ ...pending, ...result }, s.owner, pending.kind, pending);
      localStorage.removeItem(localKey(s.owner, 'pending'));
    } else await reconcileExpiry(pending, s);
  }
  const [acct, balance] = await Promise.all([getPolicy(s.owner), rest(`/cosmos/bank/v1beta1/balances/${s.owner}`)]);
  const fingerprint = acct?.active_signing_key ? await sha256(unb64(acct.active_signing_key.public_key)) : null;
  const saved = savedSigning(s.owner);
  s.assert(); policy = acct; chainFingerprint = fingerprint; accountChecked = true;
  const amount = balance.balances?.find(coin => coin.denom === 'peaka')?.amount || '0';
  uiText('balance', `${formatDora(amount)} test DORA`);
  $('account').textContent = json({ protection: !acct ? 'Not registered' : pendingPolicy(acct) ? 'Changes pending activation' : acct.policy.self_enforced ? 'Self-protection enabled' : 'Self-protection disabled',
    policy: acct?.policy || null, chain_signing_fingerprint: fingerprint,
    local_signing_fingerprint: saved?.public_key_sha256 || null, matches: fingerprint ? fingerprint === saved?.public_key_sha256 : null });
  const draft = setupFor(s.owner);
  if (draft) {
    if (saved?.public_key_sha256 !== draft.signing.public_key_sha256) throw new Error('A different signing key exists locally; overwrite refused');
    // Repair a legacy signing-copy write interrupted after the atomic draft commit.
    if (!localStorage.getItem(localKey(s.owner))) localStorage.setItem(localKey(s.owner), json(draft.signing));
    if (!acct) {
      recoveryRecord = draft.recovery;
      signDownloaded = draft.downloaded.signing; recoveryDownloaded = draft.downloaded.recovery;
    }
  }
  const expected = JSON.parse(localStorage.getItem(localKey(s.owner, 'registration')) || 'null') ||
    (draft ? { signing: draft.signing.public_key_sha256, recovery: draft.recovery.public_key_sha256 } : null);
  if (expected && acct?.active_signing_key && !pendingPolicy(acct)) {
    const rec = await rest(`/doravota/pqcauth/v1/accounts/${s.owner}/keys/${acct.policy.recovery_key_id}`);
    const recHash = await sha256(unb64(rec.key.public_key)); s.assert();
    if (fingerprint !== expected.signing || recHash !== expected.recovery || !acct.policy.self_enforced ||
        (draft && (fingerprint !== draft.signing.public_key_sha256 || recHash !== draft.recovery.public_key_sha256))) {
      throw new Error('On-chain keys or protection state differ from registration expectations. Stop transacting and keep your backups');
    }
    if (draft) {
      const checks = await Promise.all(['signing', 'recovery'].map(role => hasSetupCheck(draft, role, ml_dsa65))); s.assert();
      if (!checks.every(Boolean)) throw new Error('Saved backup checks could not be verified. The encrypted setup has been retained.');
      localStorage.removeItem(localKey(s.owner, 'setup-draft-v1'));
    }
    recovery?.secretKey.fill(0); recovery = null; recoveryRecord = null; recoveryVerified = false;
    localStorage.removeItem(localKey(s.owner, 'registration'));
    notice('Registration is active; both on-chain keys match local expectations. Recovery private key cleared from page memory.');
    log('Both keys verified after registration', { signing: fingerprint, recovery: recHash });
  }
  for (const action of ['disable', 'enable']) {
    const change = JSON.parse(localStorage.getItem(localKey(s.owner, action)) || 'null');
    if (!change || !acct || pendingPolicy(acct) || pqc.uint64(acct.policy.policy_version) < pqc.uint64(change.policyVersion)) continue;
    const enabled = action === 'enable';
    if (acct.policy.self_enforced !== enabled) throw new Error('Protection change included, but current on-chain protection differs; check subsequent account changes');
    clearSecrets();
    const params = await checkNetwork(); s.assert();
    localStorage.removeItem(localKey(s.owner, action));
    notice(enabled ? 'Verified: PQC self-protection is enabled. Ordinary transactions require PQC + Keplr signatures. Existing keys and backups are retained; page keys are locked.' :
      params.effective_enforcement_mode === 'ENFORCEMENT_MODE_OPTIONAL' ?
      'Verified: PQC self-protection is disabled. Ordinary Keplr transfers are currently allowed. Registration and backups are retained; page keys are locked.' :
      'Account self-protection is disabled, but global enforcement has changed; ordinary transfers may still require PQC.');
    log('On-chain protection change verified', { owner: s.owner, enabled, policy_version: acct.policy.policy_version, txhash: change.txhash });
  }
  render();
}
async function generate() {
  const s = session.capture(), password = $('password').value;
  const existing = await getPolicy(s.owner); s.assert();
  if (existing) throw new Error('This account is registered. Import the matching backup instead of generating replacement keys');
  if (savedSigning(s.owner) || setupFor(s.owner)) throw new Error('This account already has a key; overwrite refused. Unlock it or import a backup');
  assertStrongPassword(password, s.owner);
  const seed = crypto.getRandomValues(new Uint8Array(32)), recSeed = crypto.getRandomValues(new Uint8Array(32));
  let sk, rk;
  try {
    sk = ml_dsa65.keygen(seed); rk = ml_dsa65.keygen(recSeed);
    const [signHash, recHash] = await Promise.all([sha256(sk.publicKey), sha256(rk.publicKey)]); s.assert();
    // Encrypt both before committing any persistent state.
    const encryptedRecovery = await sealSeed(recSeed, password, { ...binding(s.owner, 'recovery'), public_key_sha256: recHash }); s.assert();
    const encryptedSigning = await sealSeed(seed, password, { ...binding(s.owner, 'signing'), public_key_sha256: signHash }); s.assert();
    if (savedSigning(s.owner) || setupFor(s.owner)) throw new Error('Another page saved a key; overwrite refused');
    persistSetup(s.owner, encryptedSigning, encryptedRecovery);
    localStorage.setItem(localKey(s.owner), json(encryptedSigning));
    signing = sk; recovery = rk; recoveryRecord = encryptedRecovery;
    signingVerified = recoveryVerified = signDownloaded = recoveryDownloaded = false;
    notice('Your unfinished setup is saved encrypted in this browser. Save and check both files before turning on protection. You can resume after a refresh with your password.');
    log('Keys generated in the browser', { signing_fingerprint: signHash, recovery_fingerprint: recHash });
  } catch (error) { sk?.secretKey.fill(0); rk?.secretKey.fill(0); throw error; }
  finally { seed.fill(0); recSeed.fill(0); }
}
async function createRecovery() {
  const s = session.capture(), password = $('password').value;
  if (!signing || !signingVerified || recovery || recoveryRecord || setupFor(s.owner)) throw new Error('Check the first file before creating the missing second file.');
  const assertNoPending = () => {
    if (pendingFor(s.owner) || changePending(s.owner) || localStorage.getItem(localKey(s.owner, 'registration'))) {
      throw new Error('A transaction or registration is awaiting verification. Refresh before changing keys.');
    }
  };
  assertNoPending();
  await checkNetwork(); s.assert();
  if (await getPolicy(s.owner)) throw new Error('This account is already registered. Do not create a replacement recovery key here.');
  s.assert(); assertNoPending();
  // Prove the same password opens the existing first file. Never replace that record.
  const saved = savedSigning(s.owner);
  const firstSeed = await openMlBackup(saved, password, binding(s.owner, 'signing'));
  let first;
  try {
    s.assert(); first = ml_dsa65.keygen(firstSeed);
    if (!bytesEqual(first.publicKey, signing.publicKey) || await sha256(first.publicKey) !== saved.public_key_sha256) {
      throw new Error('Backup public key fingerprint mismatch');
    }
    s.assert();
  } finally { firstSeed.fill(0); first?.secretKey.fill(0); }
  const seed = crypto.getRandomValues(new Uint8Array(32));
  let keys, accepted = false;
  try {
    keys = ml_dsa65.keygen(seed);
    const hash = await sha256(keys.publicKey); s.assert();
    const record = await sealSeed(seed, password, { ...binding(s.owner, 'recovery'), public_key_sha256: hash }); s.assert();
    assertNoPending();
    persistSetup(s.owner, saved, record, 'signing', signing);
    recovery = keys; recoveryRecord = record; recoveryDownloaded = recoveryVerified = false; accepted = true;
    notice('The second file is saved encrypted in your unfinished setup. Your first file is unchanged. Download and check the second file to continue.');
  } finally { seed.fill(0); if (!accepted) keys?.secretKey.fill(0); }
}
async function loadKey(record, role, verifyBackup = false) {
  const s = session.capture(), password = $('password').value;
  const seed = await openMlBackup(record, password, binding(s.owner, role));
  let derived, accepted = false;
  try {
    s.assert(); derived = ml_dsa65.keygen(seed);
    const hash = await sha256(derived.publicKey); s.assert();
    if (hash !== record.public_key_sha256) throw new Error('Backup public key fingerprint mismatch');
    // Re-checking a known local setup file needs no node request. Signing still queries the chain.
    const expectedRecord = role === 'signing' ? savedSigning(s.owner) : recoveryRecord;
    const expectedKeys = role === 'signing' ? signing : recovery;
    const localCheck = verifyBackup && accountChecked && !policy && expectedRecord?.public_key_sha256 === hash &&
      expectedKeys && bytesEqual(expectedKeys.publicKey, derived.publicKey);
    const acct = localCheck ? null : await getPolicy(s.owner); s.assert();
    const fingerprint = acct?.active_signing_key ? await sha256(unb64(acct.active_signing_key.public_key)) : null; s.assert();
    if (!acct && role === 'recovery' && recovery && !bytesEqual(recovery.publicKey, derived.publicKey)) throw new Error('This backup differs from the recovery key just generated');
    if (!acct) {
      const first = role === 'signing' ? record : savedSigning(s.owner);
      const second = role === 'recovery' ? record : recoveryRecord || setupFor(s.owner)?.recovery;
      if (first && second) {
        // Validate against current material before persisting any import.
        if (savedSigning(s.owner)?.public_key_sha256 !== first.public_key_sha256 ||
            (role === 'recovery' && (recoveryRecord || setupFor(s.owner)?.recovery)?.public_key_sha256 &&
             (recoveryRecord || setupFor(s.owner).recovery).public_key_sha256 !== record.public_key_sha256)) {
          throw new Error('Backup public key fingerprint mismatch');
        }
        const priorSigning = role === 'recovery' && signingVerified && signing &&
          await sha256(signing.publicKey) === first.public_key_sha256 ? signing : undefined;
        s.assert();
        persistSetup(s.owner, first, second, verifyBackup ? role : undefined, derived, priorSigning);
      }
    }
    if (role === 'signing') {
      const current = savedSigning(s.owner);
      if (current && current.public_key_sha256 !== hash) throw new Error('A different signing key exists locally; overwrite refused');
      if (acct?.active_signing_key && acct.active_signing_key.public_key !== b64(derived.publicKey)) throw new Error('Backup does not match the current on-chain signing key');
      if (!localCheck) localStorage.setItem(localKey(s.owner), json(record));
      signing?.secretKey.fill(0); signing = derived;
      signingVerified ||= verifyBackup;
    } else {
      if (acct) throw new Error('Registered accounts do not need to load recovery private keys on this page; use the CLI for recovery');
      if (recovery && !bytesEqual(recovery.publicKey, derived.publicKey)) throw new Error('This backup differs from the recovery key just generated');
      recovery?.secretKey.fill(0); recovery = derived; recoveryRecord = record; recoveryVerified = verifyBackup;
    }
    accepted = true; policy = acct; accountChecked = true;
    chainFingerprint = fingerprint;
    if (role === 'signing') importing = false;
    if (signingVerified && recoveryVerified) $('password').value = '';
    notice(verifyBackup ? 'The file passed the check. It belongs to this account and works with your password.' : 'Signing key unlocked.');
  } finally { seed.fill(0); if (!accepted) derived?.secretKey.fill(0); }
}
function download(record, role) {
  if (!record) throw new Error('No key available for export');
  const url = URL.createObjectURL(new Blob([json(record)], { type: 'application/json' }));
  const link = document.createElement('a'); link.href = url;
  link.download = `pqcauth-${config.chain_id}-${role}-${key.bech32Address.slice(-8)}.json`; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  if (role === 'signing') signDownloaded = true; else recoveryDownloaded = true;
  const draft = setupFor(key.bech32Address);
  if (draft) { draft.downloaded[role] = true; localStorage.setItem(localKey(key.bech32Address, 'setup-draft-v1'), json(draft)); }
  notice('The browser should now download the file. When it finishes, choose that file below so we can check it works.');
}
async function importFile(input, role) {
  const s = session.capture(), file = input.files?.[0];
  if (!file || file.size > 8192) throw new Error('Select an encrypted backup from this page (up to 8 KB)');
  try {
    const text = await file.text(); s.assert();
    await loadKey(JSON.parse(text), role, true);
  } finally { input.value = ''; } // Allow selecting the same file again after a failed request.
}
function transactionProgress(step, title, detail) {
  uiText('transaction-progress-title', title);
  uiText('transaction-progress-detail', detail);
  for (let i = 1; i <= 5; i++) $(`transaction-step-${i}`).className = i < step ? 'complete' : i === step ? 'current' : '';
  $('notice').hidden = true;
  if (!$('transaction-progress').open) $('transaction-progress').showModal();
}
function operationReview(kind, owner, fee, memo) {
  const titles = { register: 'Enable PQC protection', hybrid: 'Test a protected transfer', classic: 'Test rejection without PQC',
    'disable-protection': 'Turn off PQC protection', 'enable-protection': 'Turn PQC protection back on' };
  const effects = {
    register: 'Register your signing and recovery public keys for this account. Once active, ordinary transactions need both PQC and Keplr signatures. No DORA is transferred; you pay only the network fee.',
    hybrid: 'Send 0.001 test DORA to your own account using both signatures. You also pay the network fee.',
    classic: 'Submit a Keplr-only self-transfer to check that PQC protection rejects it. If it unexpectedly succeeds, 0.001 test DORA goes to your own account and a network fee is charged.',
    'disable-protection': 'After this change activates, ordinary transactions can use Keplr alone. PQC second-factor protection is removed, but your registered keys and backups remain. No DORA is transferred; you pay only the network fee.',
    'enable-protection': 'Use your existing registered keys to require PQC and Keplr signatures again after activation. No DORA is transferred; you pay only the network fee.'
  };
  return { title: titles[kind], effect: effects[kind], owner, network: config.chain_id,
    amount: ['register', 'disable-protection', 'enable-protection'].includes(kind) ? 'No transfer' : '0.001 test DORA to yourself',
    fee: `${formatDora(fee)} test DORA`, memo };
}
function transactionMemo(kind) {
  const source = kind === 'register' ? 'Enable PQC protection; no transfer; network fee only' :
    kind === 'disable-protection' ? 'Turn off PQC protection; no transfer; network fee only' :
    kind === 'enable-protection' ? 'Re-enable PQC protection; no transfer; network fee only' :
    kind === 'hybrid' ? 'PQC + Keplr self-transfer test: 0.001 DORA' : 'Keplr-only rejection test: 0.001 DORA to self';
  return translate(source, document.documentElement?.lang || 'en');
}
function preview(summary, review) {
  if ($('transaction-progress').open) $('transaction-progress').close();
  $('preview-overview').hidden = !review;
  if (review) for (const field of ['title', 'effect', 'owner', 'network', 'amount', 'fee', 'memo']) uiText(`review-${field}`, review[field]);
  $('preview-details').open = false;
  uiText('preview-text', summary);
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
  activeTransaction = true;
  try {
    transactionProgress(1, 'Preparing your transaction', 'Checking the network and account. No signature or transaction has been submitted yet.');
    return await executeTransaction(kind);
  } finally {
    activeTransaction = false;
    if ($('transaction-progress').open) $('transaction-progress').close();
  }
}
async function executeTransaction(kind) {
  if (!['register', 'hybrid', 'classic', 'disable-protection', 'enable-protection'].includes(kind)) throw new Error('Unsupported operation');
  const disabling = kind === 'disable-protection', enabling = kind === 'enable-protection';
  const changing = protectionChange(kind), needsPqc = kind === 'hybrid' || changing;
  const s = session.capture(), wallet = { address: key.bech32Address, pubKey: new Uint8Array(key.pubKey) };
  assertWalletBinding(wallet.address, wallet.pubKey);
  if (pendingFor(s.owner)) throw new Error('A transaction is pending; refresh to query first');
  if (kind !== 'register' && localStorage.getItem(localKey(s.owner, 'registration'))) throw new Error('Refresh and verify both keys after registration first');
  const params = await checkNetwork(); s.assert();
  if (disabling && params.effective_enforcement_mode !== 'ENFORCEMENT_MODE_OPTIONAL') throw new Error('This network is not in optional protection mode; disabling is unavailable on this page');
  if (changePending(s.owner)) throw new Error('A protection change is awaiting verification; refresh first');
  const timeoutHeight = transactionTimeout(params.height);
  const [acct, info] = await Promise.all([getPolicy(s.owner), rest(`/cosmos/auth/v1beta1/account_info/${s.owner}`)]); s.assert();
  if (!info.info) throw new Error('Account is not on-chain yet; send a small amount of test DORA to this address first');
  const { sequence: rawSequence = '0', pub_key: onChainPub } = info.info;
  const accountNumber = pqc.accountNumberOf(info.info);
  const sequence = pqc.uint64(rawSequence, 'sequence').toString();
  if (onChainPub && (onChainPub['@type'] !== '/cosmos.crypto.secp256k1.PubKey' || onChainPub.key !== b64(wallet.pubKey))) throw new Error('On-chain classical public key differs from Keplr');
  const common = { networkId: unb64(config.network_id), chainId: config.chain_id, owner: s.owner, policyVersion: 0 };
  let messages, fingerprints, registrationPreview;
  const amount = parseDora('0.001');
  if (kind === 'register') {
    if (acct || !signing || !recovery || !signingVerified || !recoveryVerified) throw new Error('Account state or backup verification does not meet registration requirements');
    if (bytesEqual(signing.publicKey, recovery.publicKey)) throw new Error('Signing and recovery keys must differ');
    const proof = (keys, id, role, purpose) => {
      const signature = pqc.makeKeyProof(ml_dsa65, { ...common, ...keys, keyId: id, role, purpose });
      const doc = pqc.keyProofDocV1({ ...common, proposedKeyId: id, publicKey: keys.publicKey, role, purpose, currentPolicyVersion: 0 });
      if (!ml_dsa65.verify(signature, pqc.domainSeparated(pqc.REGISTER_CONTEXT, doc), keys.publicKey)) throw new Error('Local key proof verification failed');
      return signature;
    };
    const registration = { owner: s.owner, expectedSigningKeyId: 1, signingPublicKey: signing.publicKey, recoveryPublicKey: recovery.publicKey };
    const placeholder = new Uint8Array(pqc.algorithmInfo(1).signatureBytes);
    registrationPreview = pqc.msgRegisterKey({ ...registration, signingKeyProof: placeholder, recoveryKeyProof: placeholder });
    messages = [pqc.msgRegisterKey({ ...registration,
      signingKeyProof: proof(signing, 1, 1, 'register-signing'),
      recoveryKeyProof: proof(recovery, 2, 2, 'register-recovery') })];
    fingerprints = { signing: await sha256(signing.publicKey), recovery: await sha256(recovery.publicKey) }; s.assert();
  } else {
    if (!acct?.active_signing_key || (enabling ? acct.policy.self_enforced !== false : acct.policy.self_enforced !== true)) throw new Error('Account protection state does not permit this operation; refresh first');
    if (changing && pendingPolicy(acct)) throw new Error('Account changes are pending; wait and refresh');
    if (needsPqc && (!signing || b64(signing.publicKey) !== acct.active_signing_key.public_key)) throw new Error('Unlock the signing key matching the on-chain key first');
    messages = [changing ? pqc.msgSetProtection(s.owner, enabling) : pqc.msgSend(s.owner, s.owner, 'peaka', amount)];
  }
  const targetPolicyVersion = changing ? pqc.uint64(pqc.uint64(acct.policy.policy_version) + 1n, 'next policy version').toString() : undefined;
  const memo = transactionMemo(kind);
  const plainBody = pqc.txBody(messages, memo, [], timeoutHeight);
  // Even the negative test simulates the protected shape; it removes the extension only for the actual negative transaction.
  const simulationBody = acct ? pqc.txBody(messages, memo, [pqc.pqcExtension({ signer: s.owner,
    keyId: acct.active_signing_key.key_id, policyVersion: acct.policy.policy_version, signature: new Uint8Array(3309) })], timeoutHeight) : pqc.txBody([registrationPreview], memo, [], timeoutHeight);
  const makeAuth = gas => pqc.authInfo({ pubkey: wallet.pubKey, sequence, denom: 'peaka',
    gasLimit: gas, feeAmount: gas * BigInt(config.gas_price) });
  const simulate = async gas => {
    const response = await rest('/cosmos/tx/v1beta1/simulate', { tx_bytes: b64(pqc.txRaw(simulationBody, makeAuth(gas), new Uint8Array(64))) });
    s.assert(); const used = response.gas_info?.gas_used;
    if (!/^[1-9][0-9]*$/.test(used || '')) throw new Error('Simulation returned no valid gas usage');
    return BigInt(used);
  };
  transactionProgress(2, 'Estimating the network fee', 'Asking the node to estimate this transaction. No funds are being moved.');
  let gas = (await simulate(2000000n)) * 14n / 10n + 30000n; s.assert();
  if (gas > 2000000n) throw new Error('Simulated fees exceed this test page limit; check chain state');
  uiText('transaction-progress-detail', 'Checking the final fee estimate before asking you to approve.');
  const secondUsed = await simulate(gas); s.assert();
  if (secondUsed > gas) throw new Error('Final fee simulation is unstable; rebuild the transaction');
  const auth = makeAuth(gas), fee = gas * BigInt(config.gas_price);
  const summary = `Network: ${config.chain_id}\nAccount: ${s.owner}\nOperation: ${kind === 'register' ? 'Enable PQCAuth hybrid protection' : disabling ? 'Disable PQC self-protection' : enabling ? 'Re-enable PQC self-protection' : kind === 'hybrid' ? 'PQC + Keplr hybrid self-transfer' : 'Keplr-only rejection test'}\n` +
    (kind === 'register' ? `Signing key SHA-256: \n${fingerprints.signing}\nRecovery key SHA-256: \n${fingerprints.recovery}\n\nOnce registration activates, ordinary Keplr transfers will be rejected; use a PQC client or CLI. Keep both backups and their passwords. Existing Authz / Feegrant grants are not automatically revoked.\n` :
      enabling ? `Signing key ID: ${acct.active_signing_key.key_id}\nSigning public key SHA-256: ${await sha256(signing.publicKey)}\n\nRe-enable protection using the existing registered keys. After H+1 activation, ordinary transactions require PQC + Keplr signatures again. No transfer; transaction fees only. Keep both backups.\n` :
      disabling ? `Signing key ID: ${acct.active_signing_key.key_id}\nSigning public key SHA-256: ${await sha256(signing.publicKey)}\n\nGlobal enforcement is currently OPTIONAL. After disabling takes effect, ordinary transactions can use Keplr alone; this account loses its PQC second-factor protection.\nThe change takes effect in the block after inclusion. Registration, on-chain keys, and local backups are retained. No transfer; transaction fees only.\n` :
      `Recipient: yourself (${s.owner})\nAmount: 0.001 test DORA\n${kind === 'classic' ? 'Only an explicit pqcauth / 11 result passes the rejection test. Unexpected execution still transfers only to yourself.\n' : ''}`) +
    `\nEstimated fee: ${formatDora(fee)} test DORA\nGas limit: ${gas}\nValid through block: ${timeoutHeight}\n\nKeep fees and memo unchanged in Keplr; any modification stops broadcasting.`;
  s.assert();
  transactionProgress(3, 'Review your operation', 'Check what will change and the estimated fee before continuing.');
  if (!(await preview(summary, operationReview(kind, s.owner, fee, memo)))) throw new Error('Operation cancelled'); s.assert();
  let body = plainBody;
  if (needsPqc) {
    const signed = pqc.attachPqcSignature(ml_dsa65, { secretKey: signing.secretKey, networkId: common.networkId,
      chainId: config.chain_id, accountNumber, sequence, signer: s.owner, keyId: acct.active_signing_key.key_id,
      policyVersion: acct.policy.policy_version, messages, memo, auth, timeoutHeight });
    if (!ml_dsa65.verify(signed.signature, pqc.domainSeparated(pqc.TX_CONTEXT, signed.signDoc), signing.publicKey)) throw new Error('Local PQC signature verification failed');
    body = signed.body;
  }
  const expected = { bodyBytes: new Uint8Array(body), authInfoBytes: new Uint8Array(auth), chainId: config.chain_id,
    accountNumber: Long.fromString(accountNumber, true) };
  transactionProgress(4, 'Confirm in Keplr', 'Open the Keplr window or side panel to review and sign. Compare the account, fee and memo with your review. You can reject the request in Keplr.');
  // Separate copies prevent an injected provider from changing the reference used for comparison.
  const returned = await window.keplr.signDirect(config.chain_id, s.owner,
    { ...expected, bodyBytes: new Uint8Array(body), authInfoBytes: new Uint8Array(auth), accountNumber: Long.fromString(accountNumber, true) },
    { preferNoSetFee: true, preferNoSetMemo: true }); s.assert();
  assertSigned(expected, returned, wallet.pubKey);
  const signature = unb64(returned.signature.signature);
  if (!secp256k1.verify(signature, pqc.directSignDoc(body, auth, config.chain_id, accountNumber), wallet.pubKey)) throw new Error('Keplr classical signature verification failed');
  const current = await window.keplr.getKey(config.chain_id); s.assert();
  if (current.bech32Address !== s.owner || !bytesEqual(current.pubKey, wallet.pubKey)) throw new Error('Keplr account changed; broadcast stopped');
  uiText('transaction-progress-title', 'Checking your signed transaction');
  uiText('transaction-progress-detail', 'Your Keplr signature has been received. Checking it and the latest chain state before submitting.');
  const finalNetwork = await checkNetwork(); s.assert();
  if (pqc.uint64(finalNetwork.height) > BigInt(timeoutHeight)) throw new Error('Transaction expired while awaiting signatures; prepare and confirm a new transaction');
  const raw = pqc.txRaw(body, auth, signature), hash = (await sha256(raw)).toUpperCase(); s.assert();
  if (fingerprints) localStorage.setItem(localKey(s.owner, 'registration'), json(fingerprints));
  log('Signing bytes and local signature checks passed; ready to broadcast', { kind, txhash: hash, gas: gas.toString(), fee: fee.toString(), pqc: needsPqc });
  transactionProgress(5, 'Waiting for chain confirmation', 'Submitting your signed transaction and checking its result. Do not submit it again.');
  const meta = { kind, owner: s.owner, created: new Date().toISOString(),
    chainId: config.chain_id, networkId: config.network_id, accountNumber, sequence, timeoutHeight,
    ...(changing ? { targetPolicyVersion } : {}) };
  const result = await submitOnce({ hash, raw, meta,
    guard: s.assert, persist: pending => pending ? localStorage.setItem(localKey(s.owner, 'pending'), json(pending)) : localStorage.removeItem(localKey(s.owner, 'pending')),
    broadcast: async bytes => (await rest('/cosmos/tx/v1beta1/txs', { tx_bytes: b64(bytes), mode: 'BROADCAST_MODE_SYNC' })).tx_response,
    query: queryTx, onUpdate: update => { s.assert(); notice(update.note); } }); s.assert();
  handleResult(result, s.owner, kind, meta);
  uiText('transaction-progress-detail', 'Checking the latest on-chain protection state. An included transaction may still be waiting for activation.');
  await refresh();
}

async function initializeNetwork({ background = false } = {}) {
  if (initializing || busy) return;
  initializing = true; healthy = false;
  $('connect').disabled = !configReady;
  $('network-status').hidden = true;
  $('retry-network').hidden = false; $('retry-network').disabled = true;
  const controller = new AbortController();
  const deadline = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await api('/api/config', undefined, undefined, controller.signal);
    if (!response.ok || !response.data.chain_id) throw new Error('Local testnet configuration could not be loaded.');
    if (!window.isSecureContext || !navigator.locks) throw new Error('Open the local playground in a secure Chrome window.');
    config = response.data; configReady = true;
    // Wallet access needs only local chain configuration; node checks are advisory until a transaction.
    render();
    await checkNetwork({ startup: true, signal: controller.signal });
    if (controller.signal.aborted) throw new Error('Testnet check timed out after 8 seconds. Click Retry network check.');
    healthy = true; $('retry-network').hidden = true; $('network-status').hidden = true;
    if (!background) notice(window.keplr ? 'Testnet connection is healthy. Connect Keplr.' : 'Testnet connection is healthy. Open this page in Chrome with Keplr installed.');
    touch();
  } catch (error) {
    $('network-status').hidden = false;
    uiText('network', 'Network temporarily unavailable.');
    const message = controller.signal.aborted ? 'Testnet check timed out after 8 seconds. Click Retry network check.' : error.message;
    if (!background || !configReady) resultPopup(message, true);
    log('Initialization failed', { error: message });
  } finally {
    clearTimeout(deadline);
    initializing = false; $('retry-network').disabled = false;
    render(); notificationsReady = true;
  }
}

document.addEventListener('click', event => {
  const menu = $('wallet-menu');
  if (menu.open && !menu.contains(event.target)) menu.open = false;
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') $('wallet-menu').open = false;
});
$('transaction-progress').oncancel = event => event.preventDefault();
$('retry-network').onclick = () => initializeNetwork();
$('operation-result-close').onclick = () => $('operation-result').close();
$('create-recovery').onclick = () => run(createRecovery);
$('connect').onclick = () => run(connect);
$('lock').onclick = () => lock();
$('refresh').onclick = () => run(refresh);
$('refresh-transfer').onclick = () => run(refresh);
$('generate').onclick = () => run(generate);
$('unlock').onclick = () => run(resumeSetup);
$('download-sign').onclick = () => run(() => download(savedSigning(key.bech32Address), 'signing'));
$('download-recovery').onclick = () => run(() => download(recoveryRecord, 'recovery'));
$('download-saved').onclick = $('retry-sign').onclick = $('download-sign').onclick;
$('retry-recovery').onclick = $('download-recovery').onclick;
$('import-toggle').onclick = $('restore-saved').onclick = () => { importing = true; render(); };
$('import-cancel').onclick = () => { importing = false; render(); };
$('browse-sign').onclick = () => $('sign-file').click();
$('browse-recovery').onclick = () => $('recovery-file').click();
$('sign-file').onchange = () => run(() => importFile($('sign-file'), 'signing'));
$('recovery-file').onchange = () => run(() => importFile($('recovery-file'), 'recovery'));
for (const kind of ['register', 'hybrid', 'classic', 'disable-protection', 'enable-protection']) $(kind).onclick = () => run(() => transaction(kind));
(async () => {
  setupLanguage(document, localStorage, navigator.language, () => { if (config) render(); });
  await initializeNetwork({ background: true });
})();
