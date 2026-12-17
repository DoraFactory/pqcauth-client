import './legal-ui.js';
import {algorithmName, supportsSlh, readAlgorithm, readCreateAlgorithms, syncCreateRecovery, renderAlgorithmChoices, assertChainAlgorithm} from './algorithm-ui.js';
import { downloadBackup } from './download.js';
import {exportOptions,needsRecoveryPassword,resetExport} from './backup-form.js';
import { acceptsBackup,isExpandedBackup,isPlainBackup } from '@dorafactory/pqcauth-core/backup';
import { setupSignerLanguage } from './language.js';
import { accountName, nameKey, requiredAccountName } from './accounts.js';
import { renderOperationReview } from './review-ui.js';
import { uiText,translate } from '../../playground/i18n.js';
import { SIGNER_NETWORK as N } from '@dorafactory/pqcauth-sdk/signer-config';
import { sha256,unb64 } from '@dorafactory/pqcauth-core/bytes';
import { keyringCall } from './keyring-client.js';
import { sameRole } from './vault.js';
import { mountKeyring } from './keyring-ui.js';
const $=id=>document.getElementById(id),id=location.hash.slice(1);
let ctx,vault,state,onChain,prepared,requestedName='',busy=true,finished=false,stagedBackup=null,restoring=false,creating=false,customRecovery=false,accountChecked=false,loadFailed=false,restoreVerified=false,downloadedRole=null,mismatch=false,downloadDigest=null,replacementFingerprints=null,feedbackError=false,fingerprintValues=null;
const tr=s=>translate(s,document.documentElement.lang);
const send=(op)=>new Promise((resolve,reject)=>chrome.runtime.sendMessage({op,id},r=>chrome.runtime.lastError||!r?.ok?reject(Error(r?.error||'Signer request closed or expired')):resolve(r.result)));
const call=(action,args={})=>keyringCall(action,args,id);
const guard=async()=>{if(finished)throw Error('Request closed');const deadline=await send('alive');if(ctx)Object.assign(ctx,deadline);};
let rotationFile=null;
function clearRotationFile(){
  rotationFile=null;
  $('rotation-file').value='';
  $('rotation-verify-password').value='';$('rotation-verify-password').type='password';
  $('rotation-filename').textContent='';
}
function clearInputs(){
  clearRotationFile();resetExport($,'download');resetExport($,'rotation');
  for(const n of ['password','legacy-password','legacy-recovery-password','legacy-export-password']){
    $(n).value='';$(n).type='password';
  }
}
function discard(){prepared=null;fingerprintValues=null;$('sync-confirm').checked=false;clearInputs();}
function status(message,error=false){
  feedbackError=error;
  $('feedback').className='request-feedback feedback-'+(error?'error':'info');
  uiText('feedback-title',error?'Unable to continue':busy?'Working on your request':'Next step');uiText('status',message);
  $('feedback').hidden=!message;$('status-spinner').hidden=!message||!busy||finished;
}

let observedEpoch, discardTarget;
const gate=mountKeyring($('keyring-host'),s=>{const changedEpoch=observedEpoch!==undefined&&observedEpoch!==s.epoch;observedEpoch=s.epoch;discard();if(changedEpoch||finished)stagedBackup=null;if(!s.unlocked&&vault)vault.recoveryAvailable=false;if((!s.unlocked||changedEpoch)&&restoreVerified){restoreVerified=false;stagedBackup=null;gate.setAccountState(vault?'saved':onChain?'registered':'new');status('Signer locked. Verify the backup again to continue.');}render();},{accountState:'loading',requestId:id,hasTemporaryData:()=>!!restoreVerified||!!vault?.recoveryAvailable});
setupSignerLanguage(document,localStorage,navigator.language,()=>{clearInputs();gate.languageChanged?.();gate.render();render();});
window.addEventListener('pagehide',()=>{finished=true;discard();stagedBackup=null;});
const pulse=setInterval(()=>{if(ctx&&!finished)guard().catch(()=>{finished=true;discard();stagedBackup=null;clearInterval(pulse);status('Request closed or expired. Return to the website to start again.',true);render();});},20000);
// A recovery-only change must not force a legacy account to replace its
// matching signing key. Finish local encryption conversion before syncing.
const matchesDraft=(local,keys)=>!!local?.rotation?.verified && !!keys &&
  local.rotation.publicKey===keys.signingPublicKey && (local.rotation.algorithm??1)===(keys.signingAlgorithm??1);
const recoveryOnly=()=>mismatch && !!vault?.recoveryPublicKey && !!vault.records.signing && !vault.records.recovery &&
  (sameRole(vault,onChain,'signing')||matchesDraft(vault,onChain)) && vault.recoveryPublicKey!==onChain.recoveryPublicKey;
const legacy=()=>!!vault?.records.signing && vault.records.signing.v!==3 &&
  (!mismatch || recoveryOnly());
const ready=()=>!mismatch&&!!vault?.records.signing&&!!vault.signingPublicKey&&!!vault.recoveryPublicKey&&!vault.records.recovery&&(onChain||vault.verified.signing&&vault.verified.recovery);
const backupRole=()=>mismatch||!vault?.verified.signing?'signing':'recovery';
const syncOnly=()=>recoveryOnly() && vault.records.signing.v===3;
const restoreFirst=()=>accountChecked&&!legacy()&&!syncOnly()&&ctx?.request.method==='connect'&&(!!onChain||restoring)&&(!vault||mismatch)&&!restoreVerified&&!gate.state().loading&&!gate.state().recoveryRequired;
const checkingBackup=()=>ctx?.request.method==='connect'&&!!state&&!!vault&&!legacy()&&!ready()&&!importing()&&downloadedRole===backupRole();
const needsFilePassword=()=>!!stagedBackup&&!isPlainBackup(stagedBackup.record);
function importing(){
  if(ctx?.request.method!=='connect')return false;
  if(mismatch)return !legacy()&&!syncOnly();
  return !legacy()&&!ready()&&!!(onChain||restoring||vault)&&!vault?.records[backupRole()]&&!(backupRole()==='recovery'&&vault?.recoveryAvailable);
}
const interruptedRecovery=()=>!!vault?.recoveryIsolation&&!onChain&&!vault.verified.recovery&&!vault.records.recovery&&!vault.recoveryAvailable;
function partialImport(){
  return accountChecked&&ctx?.request.method==='connect'&&!onChain&&!!vault?.records.signing&&vault.verified.signing&&!vault.recoveryPublicKey;
}
function legacyPair(){
  return partialImport()&&!vault.expectedRecoveryHash&&stagedBackup?.record.role==='recovery'&&!stagedBackup.record.peer_sha256;
}
const chosen = id => readAlgorithm($(id), state, document.documentElement.lang);
function draftAlgorithms(prefix) {
  return {signingAlgorithm:chosen(prefix+'-signing'), recoveryAlgorithm:chosen(prefix+'-recovery')};
}
// Keep the full digest as one selectable value, separate from the key role and algorithm.
function fingerprintRow(label, algorithm, digest) {
  const item = document.createElement('div');
  item.className = 'key-print';
  const role = document.createElement('strong');
  role.textContent = tr(label);
  const name = document.createElement('span');
  name.textContent = algorithmName(algorithm,document.documentElement.lang);
  const hash = document.createElement('code');
  hash.textContent = digest;
  item.append(role, name, hash);
  return item;
}

function renderBackupIdentity(target,record,showKey=true) {
  target.replaceChildren();
  target.hidden = !record || (!showKey && !record.expanded);
  if (!record) return;
  if (record.armor) target.textContent = tr('Encrypted SDK key file');
  else if (showKey) target.append(fingerprintRow(
    record.role==='signing'?'Signing key fingerprint':'Recovery key fingerprint',
    record.algorithm,record.public_key_sha256));
  if (record.expanded) {
    const warning = document.createElement('div');
    warning.className = 'native-key-warning';
    warning.textContent = tr('This key also controls its native ML-DSA account.');
    target.append(warning);
  }
}

function renderPrints(target,keys,signing,recovery,replacement) {
  target.replaceChildren(
    fingerprintRow('Signing key fingerprint',keys.signingAlgorithm,signing),
    fingerprintRow('Recovery key fingerprint',keys.recoveryAlgorithm,recovery));
  if(replacement) target.append(fingerprintRow('Replacement signing key fingerprint',
    keys.rotation?.algorithm ?? keys.newSigningAlgorithm,replacement));
}
// Cache only public fingerprints. Ignore stale completions after account or language changes.
let summaryVersion=0;
const keyHashes=new Map();
let displayedKeys;
function keyRow(label, value) {
  const row = document.createElement('div');
  const role = document.createElement('dt');
  const info = document.createElement('dd');
  role.textContent = tr(label);
  info.textContent = value;
  row.append(role, info);
  return row;
}
async function renderSavedKeys(account) {
  const version = ++summaryVersion;
  const entries = [
    ['Signing key', account.signingAlgorithm, account.signingPublicKey],
    ['Recovery key', account.recoveryAlgorithm, account.recoveryPublicKey],
  ];
  if (account.rotation) entries.push(['Replacement signing key', account.rotation.algorithm, account.rotation.publicKey]);
  const keys = entries.filter(([, ,key]) => key);
  const identity = JSON.stringify([ctx.request.args.owner, keys]);
  if (identity !== displayedKeys) {
    $('saved-key-details').open = false;
    $('saved-key-hashes').replaceChildren();
    displayedKeys = identity;
  }
  $('saved-key-roles').replaceChildren(...keys.map(([label, algorithm]) =>
    keyRow(label, algorithmName(algorithm, document.documentElement.lang))));
  const rows = await Promise.all(keys.map(async ([label, ,key]) => {
    if (!keyHashes.has(key)) keyHashes.set(key, Promise.resolve().then(() => sha256(unb64(key))).catch(() => null));
    const hash = await keyHashes.get(key);
    return keyRow(label, hash || tr('Fingerprint unavailable'));
  }));
  if (version === summaryVersion && vault === account) $('saved-key-hashes').replaceChildren(...rows);
}
let verifiedImport;
function render(){
  if(!ctx){if(finished){uiText('title','Request closed');uiText('operation-intent','Return to the website to start a new request.');uiText('reject','Close');$('keyring-host').hidden=true;}return;}
  $('site-origin').textContent=ctx.origin;$('request-network').textContent=N.chainId;$('request-owner').textContent=ctx.request.args.owner;
  $('request-account-name').textContent=requestedName;$('request-account-name').hidden=!requestedName;
  const unlocked=gate.state().unlocked,connecting=ctx.request.method==='connect',convert=legacy();
  const choose=connecting&&accountChecked&&!vault&&!onChain&&!restoring&&!creating&&!restoreVerified&&!gate.state().recoveryRequired;
  const firstRestore=restoreFirst();
  const sync=syncOnly();
  const backup=connecting&&!!state&&!!vault&&!convert&&!ready()&&!importing()&&!sync,checking=checkingBackup();
  uiText('request-kind',connecting?'CONNECTION REQUEST':'SIGNATURE REQUEST');
  uiText('title',!accountChecked?(loadFailed?'Check your account to continue':'Checking your account'):!unlocked&&vault?'Use your existing PQC key':!unlocked?(connecting?'Connect your account':'Review transaction'):convert?'Update this account':!state?'Connect your account':connecting?ready()?'Connect your account':choose?'Set up PQC protection':importing()?'Import your backup':'Save your backups':prepared?'Review your operation':'Review transaction');
  uiText('operation-intent',!accountChecked?(loadFailed?'Account verification did not finish. Retry to continue; no transaction was signed or sent.':'Checking saved keys and on-chain registration. This check does not sign or send a transaction.'):!unlocked&&vault?'An encrypted key is already saved for this account. Continue with that key; no new key will be created.':!unlocked?'Unlock once to manage your accounts. Every signature still needs approval.':convert?'Update the saved key encryption to use your signer password. The key stays the same. Existing backups keep their original passwords.':connecting?ready()?'Share your public account with this website. Each signature still needs your approval.':choose?'First time here? Create a key. Already have a backup? Import it.':importing()?'Select the backup for this account.':'Keep these files so you can restore access if this browser is lost.':'Check the account, operation and network fee before approving.');
  if(interruptedRecovery()&&backupRole()==='recovery'){uiText('title','Resume your recovery backup');uiText('operation-intent','Select the recovery file you saved before this setup was interrupted. Your signing key is unchanged.');}
  if(firstRestore){uiText('title',onChain?'Restore your registered key':'Import your existing key');uiText('operation-intent','Select your signing backup. Only encrypted backups need their original password.');}
  $('recovery-sync').hidden=!sync||!unlocked||finished;
  if(sync){
    uiText('title','Recovery public key changed');
    uiText('sync-label',matchesDraft(vault,onChain)?'I checked both fingerprints against my offline records.':'I checked the new recovery fingerprint against my offline record.');
    uiText('operation-intent',matchesDraft(vault,onChain)?'Your verified replacement is active. Check both fingerprints before updating this device.':'Your signing key still matches. Check the new public key before updating this device. Keep your recovery backup offline.');
    if(unlocked)$('sync-keys').replaceChildren(
      ...(matchesDraft(vault,onChain)?[fingerprintRow('Registered signing key',onChain.signingAlgorithm,replacementFingerprints['registered-key-fingerprints'][0])]:[]),
      fingerprintRow('Saved recovery key',vault.recoveryAlgorithm,replacementFingerprints['local-key-fingerprints'][1]),
      fingerprintRow('Registered recovery key',onChain.recoveryAlgorithm,replacementFingerprints['registered-key-fingerprints'][1]));
  }else if(mismatch&&!convert){
    uiText('title',restoreVerified?'Replace the key on this device?':'Restore the registered signing key');
    uiText('operation-intent',restoreVerified?'Your backup matches the signing key registered on chain.':'The keys on this device differ from the registered keys. Choose the signing backup for this account.');
  }
  if(choose){uiText('title','Set up PQC protection');uiText('operation-intent','Create a new key or restore a backup you already have. You will set or unlock your device password when needed.');}
  if(creating&&unlocked&&!vault){
    uiText('title','Name your account');
    uiText('operation-intent','Choose a name for this account on this device.');
  }
  if(creating&&!unlocked)uiText('operation-intent','Set or unlock your device password, then create PQC keys for this account.');
  renderAlgorithmChoices($, state, vault?.rotation, busy, document.documentElement.lang);
  syncCreateRecovery($, state, customRecovery, busy);
  $('create-algorithms').hidden=!creating||!!vault||restoreVerified;
  $('saved-algorithms').hidden=!accountChecked||!unlocked||!vault||!!prepared||(mismatch&&restoreVerified);
  if (!$('saved-algorithms').hidden) renderSavedKeys(vault);
  else if (displayedKeys !== undefined) {
    ++summaryVersion;
    displayedKeys = undefined;
    $('saved-key-details').open = false;
    $('saved-key-roles').replaceChildren();
    $('saved-key-hashes').replaceChildren();
  }
  renderBackupIdentity($('import-key-info'),stagedBackup?.record);
  renderBackupIdentity($('verified-import-info'),restoreVerified && verifiedImport,!mismatch);
  const registration=!connecting&&ctx.request.args.kind==='register';
  const rotating=!connecting&&ctx.request.args.kind==='rotate';
  const needsRotationFile=rotating&&!vault?.rotation?.verified;
  $('rotation-backup').hidden=!rotating||!unlocked||!accountChecked||finished||convert||!!prepared;
  uiText('rotation-help',vault?.rotation?.verified?'Replacement backup verified.':'Save the new signing backup, then verify the saved file.');
  $('rotation-select').hidden=!vault?.rotation || vault.rotation.verified;
  if(rotationFile && ($('rotation-backup').hidden || $('rotation-select').hidden ||
      rotationFile.publicKey!==vault.rotation.publicKey))clearRotationFile();
  $('rotation-filename').hidden=!rotationFile;
  $('rotation-filename').textContent=rotationFile?.name||'';
  uiText('rotation-select',rotationFile?'Choose another file':'Choose replacement backup to verify');
  $('rotation-verify-wrap').hidden=!rotationFile || isPlainBackup(rotationFile.record);
  $('rotation-verify').hidden=!rotationFile;
  // After download, show verification first and keep re-export optional.
  if (!vault?.rotation || $('rotation-again').hidden || !unlocked) $('rotation-export').open = !vault?.rotation;
  $('rotation-again').hidden = !vault?.rotation;
  if ($('rotation-backup').hidden || vault?.rotation?.publicKey !== discardTarget) discardTarget = null;
  $('discard-confirmation').hidden=!discardTarget;
  $('confirm-discard').disabled=busy;
  $('rotation-discard').hidden=!vault?.rotation || !!discardTarget;
  $('rotation-discard').disabled=busy;
  const unavailableDraft=vault?.rotation?.algorithm===2 && !supportsSlh(state);
  $('rotation-download').disabled=$('rotation-select').disabled=busy||unavailableDraft;
  $('rotation-download').className = vault?.rotation ? '' : 'primary';
  $('rotation-select').className = !rotationFile && vault?.rotation && !vault.rotation.verified ? 'primary' : '';
  $('rotation-verify').disabled=busy||unavailableDraft||!rotationFile||
    (!$('rotation-verify-wrap').hidden && !$('rotation-verify-password').value);
  if(rotating&&unlocked&&accountChecked&&!prepared){
    uiText('title','Rotate signing key');
    uiText('operation-intent',needsRotationFile?'Your current key stays active until the replacement takes effect on chain.':'Fee estimation shares the replacement public key with the node. Its proof stays on this device until approval.');
  }
  uiText('prepare',rotating||registration?'Estimate fee':'Review transaction');
  if(registration&&unlocked&&accountChecked&&!prepared&&!convert){
    uiText('operation-intent','Fee estimation shares both public keys with the node. Their proofs stay on this device until approval.');
  }
  if(finished){uiText('title','Request closed');uiText('operation-intent','Return to the website to start a new request.');}
  uiText('reject',finished?'Close':'Cancel');
  $('keyring-host').hidden=firstRestore||choose||finished;
  $('flow-wrap').hidden=(!unlocked&&!firstRestore&&!choose)||finished||!accountChecked;
  $('interrupted-recovery').hidden=!interruptedRecovery();
  $('partial-import').hidden=!partialImport()||!unlocked;
  $('abandon-import').disabled=busy||!$('confirm-abandon').checked;
  $('legacy-pair').hidden=!legacyPair();
  if(legacyPair())$('pair-fingerprints').replaceChildren(
    fingerprintRow('Signing key fingerprint',vault.signingAlgorithm,vault.records.signing.public_key_sha256),
    fingerprintRow('Recovery key fingerprint',stagedBackup.record.algorithm,stagedBackup.record.public_key_sha256));
  $('restart-draft').disabled=busy||!$('restart-confirm').checked;
  $('recovery-isolation-note').hidden=mismatch||!vault||(!vault.records.recovery&&(!!onChain||!vault.recoveryIsolation));
  uiText('recovery-isolation-note',vault?.records.recovery?'An older recovery key is still saved here. Verify its backup to remove the local copy.':'Only the signing key is kept in this signer. Move the downloaded recovery backup offline or to a separate device.');
  uiText('restore-heading',mismatch?'What changes on this device':'Backup verified');
  uiText('restore-help',mismatch?'This replaces the saved keys for this account and disconnects its websites.':'Your backup is verified. Save this existing signing key encrypted on this device to continue. Unregistered accounts must also import their recovery backup.');
  $('replacement-details').hidden=!mismatch||!restoreVerified;
  if(mismatch&&restoreVerified&&replacementFingerprints){
    for(const [id,hashes] of Object.entries(replacementFingerprints)){
      const pair=id==='local-key-fingerprints'?vault:onChain;
      renderPrints($(id),pair,tr(hashes[0]),tr(hashes[1]),pair.rotation && tr(hashes[2]));
    }
  }
  $('replacement-warning').hidden=!mismatch||!restoreVerified;
  uiText('save-restore',mismatch?'Replace local signing key':'Save restored key');
  $('restore-save').hidden=!restoreVerified||!unlocked;
  $('legacy-conversion').hidden=!convert;$('legacy-recovery-wrap').hidden=!vault?.records.recovery;
  $('setup-choice').hidden=!choose;$('import-backup').hidden=(!importing()&&!checking)||restoreVerified;$('backups').hidden=!backup||checking;
  $('import-select').hidden=checking;$('verify').hidden=!checking;$('backup-back').hidden=!checking;
  $('verification-step').hidden=!checking;
  uiText('backup-password-label',checking?'Re-enter your PQC Signer unlock password':'Password used to encrypt this file');
  $('file-password-help').hidden=!checking||!needsFilePassword();
  uiText('file-password-help','Use the same password you just entered. This checks that the saved file can be decrypted.');
  $('import-description').hidden=checking&&!!stagedBackup;
  uiText('import-description',checking?'Select the file you just downloaded to verify its key.':restoreFirst()&&onChain?.signingAlgorithm===1?'Select a Signer backup or an encrypted ML-DSA-65 key exported by dorad.':'Select a backup file. Encrypted files require their original password.');
  $('password-wrap').hidden=!needsFilePassword();
  $('import-filename').hidden=!stagedBackup;$('import-filename').textContent=stagedBackup?.name||'';
  uiText('import-heading',checking?(backupRole()==='signing'?'Check your signing backup':'Check your recovery backup'):(backupRole()==='signing'?'1. Select your signing backup':'1. Select your recovery backup'));
  uiText('verification-step',backupRole()==='signing'?'Step 2 of 4: verify signing backup':'Step 4 of 4: verify recovery backup');
  renderDownloadOptions();
  uiText('backup-heading',backupRole()==='signing'?'Signing backup':'Recovery backup');
  uiText('backup-purpose',backupRole()==='signing'?'Use this file to restore your everyday signing key.':vault?.records.recovery?'This older recovery key will remain until you verify its backup. After verification, the local private-key record is removed. Keep the file offline or on another device.':'The recovery key is temporary and is not saved by this version. Download and verify this file before closing or locking the signer. Keep it offline or on another device.');
  $('legacy-export-wrap').hidden=backupRole()!=='recovery'||!needsRecoveryPassword(vault?.records.recovery);
  uiText('backup-step',backupRole()==='signing'?'Step 1 of 4: download signing backup':'Step 3 of 4: download recovery backup');
  $('review-card').hidden=!prepared;
  if(prepared){
    renderOperationReview(document,$('explorer-review'),prepared.plan,tr);
    const {signing,recovery,replacement}=fingerprintValues;
    renderPrints($('fingerprints'),prepared.plan,signing,recovery,replacement);
  }
  $('connection-review').hidden=!connecting||!ready()||convert;
  uiText('verify',stagedBackup?'Choose another file':'Choose backup file');
  uiText('import-select',stagedBackup?'Choose another file':'Choose backup file');
  const visible={'create-key':creating&&!vault&&!onChain,'save-restore':restoreVerified,convert:convert,back:!vault&&(creating||restoring||restoreVerified),'import-confirm':(importing()||checking)&&!restoreVerified&&!!stagedBackup,continue:connecting&&ready()&&!convert,prepare:!needsRotationFile&&!connecting&&!prepared&&!convert&&!!state,approve:!!prepared};
  for(const [key,show] of Object.entries(visible)){$(key).hidden=(!unlocked&&!(key==='import-confirm'&&firstRestore)&&key!=='back')||finished||!accountChecked||!show;$(key).disabled=busy;}
  if(rotating && unavailableDraft)$('prepare').disabled=true;
  $('account-naming').hidden = !(connecting && unlocked && accountChecked && !finished && !vault && (creating || restoreVerified));
  const validName = $('account-naming').hidden || updateNameFeedback();
  $('create-key').disabled = busy || !validName;
  $('save-restore').disabled=busy||(!vault&&!validName)||(mismatch&&!$('confirm-replacement').checked);
  $('sync-recovery').hidden=!sync||!unlocked||finished||!accountChecked;
  $('sync-recovery').disabled=busy||!$('sync-confirm').checked;
  $('choose-create').disabled=$('restore').disabled=busy||finished;
  $('convert').disabled=busy||!$('legacy-password').value;
  $('import-confirm').disabled=busy||(needsFilePassword()&&!$('password').value)||(legacyPair()&&!$('confirm-pair').checked);
  uiText('import-confirm',firstRestore||checking?'Verify backup':'Import backup');
  for(const key of ['choose-create','restore','download','verify','import-select','backup-back'])$(key).disabled=busy||finished;
  $('password').disabled=busy||finished;
  $('retry-load').hidden=!loadFailed||finished;$('retry-load').disabled=busy;
  uiText('feedback-title',feedbackError?'Unable to continue':busy?'Working on your request':'Next step');
  uiText('approve',busy&&prepared?(registration?'Checking the registration proofs…':'Checking and signing…'):'Approve signature');
  $('review-card').setAttribute('aria-busy',String(!!prepared&&busy));
  $('reject').disabled=false;$('status-spinner').hidden=!busy||finished||!$('status').textContent;
}
function updateNameFeedback() {
  const input = $('setup-account-name');
  let error = '';
  try { requiredAccountName(input.value); } catch (e) { error = e.message; }
  const show = !!input.value && !!error;
  $('account-naming-error').textContent = show ? tr(error) : '';
  $('account-naming-error').hidden = !show;
  input.setAttribute?.('aria-invalid', String(show));
  input.disabled = busy;
  return !error;
}
$('setup-account-name').oninput = render;
$('create-signing').onchange = () => {
  if (!customRecovery) syncCreateRecovery($, state, false, busy);
  render();
};
$('customize-recovery').onclick = () => {
  if (busy || finished) return;
  customRecovery = !customRecovery;
  const signingValue = $('create-signing').value;
  if (signingValue === '1' || signingValue === '2') $('create-recovery').value = signingValue;
  render();
};
function stepTarget(){if(mismatch&&restoreVerified&&gate.state().unlocked)return 'title';if(!$('account-naming').hidden)return 'setup-account-name';return prepared?'review-card':restoreFirst()?'import-heading':(checkingBackup()||importing())?'import-heading':ready()?'title':backupRole()==='recovery'?'backup-heading':'title';}
async function run(task){
  if(busy||finished||!accountChecked)return;
  const previousStep=stepTarget(),previousRole=backupRole();
  let succeeded=false,focusTarget;
  busy=true;render();
  try{focusTarget=await task();succeeded=true;}
  catch(e){
    stagedBackup=null;$('file').value='';discard();restoreVerified=false;
    gate.setAccountState(vault?'saved':onChain?'registered':'new');
    await call('discard').catch(()=>{});
    try{await guard();status(e.message,true);}
    catch{finished=true;clearInterval(pulse);status('Request closed or expired. Return to the website to start again.',true);}
    await gate.refresh();
    try{vault=await call('accountView');}catch{}
  }
  finally{
    busy=false;render();
    // File selection can return the next control. Chrome ignores focus on disabled buttons.
    if(!succeeded&&feedbackError)$('feedback').focus();
    if(succeeded&&!finished){
      if(focusTarget)focusTarget.focus();
      else if(previousStep!==stepTarget()||previousRole!==backupRole())$(stepTarget()).focus();
    }
  }
}
function renderDownloadOptions(){
  const plain=$('download-plain').open;
  uiText('download-help',plain
    ?'Your password authorizes this download only. The file will not be encrypted.'
    :'Your unlock password encrypts this file. Enter it again in the next step to verify the backup. Changing it later won’t update this file.');
  uiText('download',plain?'Download unencrypted backup':'Download encrypted backup');
}
$('download-plain').ontoggle=renderDownloadOptions;
$('password').oninput=$('legacy-password').oninput=render;
$('password').onkeydown=e=>{if(e.key==='Enter'&&!$('import-confirm').hidden&&!$('import-confirm').disabled)$('import-confirm').click();};
$('choose-create').onclick = () => {
  if (busy || finished || !accountChecked || vault || onChain) return;
  creating = true;
  customRecovery = false;
  clearInputs();
  status('');
  render();
  if (gate.state().unlocked) $('setup-account-name').focus();
};
$('create-key').onclick = () => run(async () => {
  if (!creating || vault || onChain) throw Error('Existing keys must be reused. Creating replacement keys is not allowed.');
  const name = requiredAccountName($('setup-account-name').value);
  const algorithms = readCreateAlgorithms($, customRecovery, state, document.documentElement.lang);
  status([algorithms.signingAlgorithm,algorithms.recoveryAlgorithm].includes(2)?
    'Creating SLH-DSA keys and proof. Keep this window open.':'Creating your signing and recovery keys');
  vault = await call('create', {name, ...algorithms});
  requestedName = name;
  customRecovery = false;
  await guard();
  status('Save the first file, then select it to check that it opens.');
});
$('confirm-abandon').onchange=$('confirm-pair').onchange=render;
$('abandon-import').onclick=()=>run(async()=>{
  if(!partialImport()||!$('confirm-abandon').checked)return;
  await call('abandonPartialImport',{confirm:true,signingPublicKey:vault.signingPublicKey});
  $('confirm-abandon').checked=false;restoring=false;creating=false;customRecovery=false;restoreVerified=false;stagedBackup=null;downloadedRole=null;clearInputs();status('');await loadAccount();
});
$('restart-confirm').onchange=render;
$('restart-draft').onclick=()=>run(async()=>{
  if(!interruptedRecovery()||!$('restart-confirm').checked)throw Error('Confirm restarting this unfinished account first.');
  vault=await call('restartDraft',{...draftAlgorithms('restart'),confirm:true,signingPublicKey:vault.signingPublicKey});await guard();
  downloadedRole=null;stagedBackup=null;clearInputs();$('restart-confirm').checked=false;status('New unfinished keys created. Discard earlier files and save both new backups.');
});
$('restore').onclick=()=>{if(busy||finished||!accountChecked)return;restoring=true;creating=false;customRecovery=false;clearInputs();status('');render();};
$('back').onclick=()=>run(async()=>{await call('discard');restoring=false;creating=false;customRecovery=false;restoreVerified=false;stagedBackup=null;clearInputs();gate.setAccountState(onChain?'registered':'new');status('');});
$('convert').onclick=()=>run(async()=>{status('Converting this account…');vault=await call('migrate',{password:$('legacy-password').value,recoveryPassword:$('legacy-recovery-password').value});clearInputs();await guard();status('This account now uses your signer password.');});
$('download').onclick=()=>run(async()=>{
  if(ready()||importing()||!vault)throw Error('No backup is waiting to be saved.');
  const epoch=gate.state().epoch;
  const role=backupRole(),record=await call('export',{...exportOptions($,'download'),role,password:$('legacy-export-password').value});clearInputs();await guard();
  const file=new Blob([JSON.stringify(record,null,2)],{type:'application/json'});
  const digest=await sha256(await file.arrayBuffer());await guard();
  if(!gate.state().unlocked||gate.state().epoch!==epoch)throw Error('Signer was locked. Start again.');
  downloadBackup(file, `pqcauth-${role}-${vault.owner}.json`);
  downloadDigest=digest;downloadedRole=role;stagedBackup=null;clearInputs();
  status('Download requested. After saving the file, select it here to verify your backup.');
});
$('backup-back').onclick=()=>{if(busy||finished)return;downloadedRole=null;stagedBackup=null;clearInputs();status('');render();};
$('verify').onclick=$('import-select').onclick=()=>{$('file').value='';$('file').click();};
$('file').onchange=()=>run(async()=>{
  const file=$('file').files[0];$('file').value='';if(!file)return;
  const epoch=gate.state().epoch;
  if(!importing()&&!checkingBackup())throw Error('Download the backup before selecting a file to verify.');
  stagedBackup=null;clearInputs();
  if(file.size>10000)throw Error('Backup file is too large');
  let contents;
  if(checkingBackup()){
    const bytes=await file.arrayBuffer();
    if(await sha256(bytes)!==downloadDigest)throw Error('Choose the exact file from this download.');
    contents=new TextDecoder().decode(bytes);
  }else contents=await file.text();
  let record;
  if(contents.startsWith('-----BEGIN TENDERMINT PRIVATE KEY-----')){
    if(!restoreFirst()||!onChain||onChain.signingAlgorithm!==1)throw Error('Registered ML-DSA-65 signing key required');
    record={armor:contents,algorithm:1,role:'signing',public_key_sha256:await sha256(unb64(onChain.signingPublicKey))};
  }else{
    try{record=JSON.parse(contents);}catch{throw Error('This is not a valid backup file. Choose the JSON file you downloaded.');}
    if(Object.hasOwn(record??{},'armor')||!acceptsBackup(record,{owner:ctx.request.args.owner,chain_id:N.chainId,network_id:N.networkId,role:backupRole()}))throw Error('Backup format, network, account, or key role mismatch');
  }
  await guard();
  if(finished||gate.state().epoch!==epoch||(record.role==='recovery'&&!gate.state().unlocked))
    throw Error('Signer was locked. Start again.');
  assertChainAlgorithm(record.algorithm,state,document.documentElement.lang);
  $('confirm-pair').checked=false;stagedBackup={record,name:file.name};
  status(needsFilePassword()?(checkingBackup()?'':'Enter the password used for this backup to continue.'):'File selected. Verify your backup to continue.');
  return $(needsFilePassword()?'password':legacyPair()?'confirm-pair':'import-confirm');
});
$('import-confirm').onclick=()=>run(async()=>{
  const checking=checkingBackup();
  if((!importing()&&!checking)||!stagedBackup||(needsFilePassword()&&!$('password').value))throw Error('Select a backup. Enter its original password if encrypted.');
  if(restoreFirst()){
    status('Checking your backup…');
    await call('verifyRestore',{record:stagedBackup.record,password:$('password').value,replaceMismatch:mismatch,expectedLocalSigning:vault?.signingPublicKey,expectedLocalRecovery:vault?.recoveryPublicKey,expectedRegistered:mismatch?onChain:undefined});await guard();
    const {role,algorithm,public_key_sha256}=stagedBackup.record;
    verifiedImport={role,algorithm,public_key_sha256,expanded:!!stagedBackup.record.armor||isExpandedBackup(stagedBackup.record)};
    $('confirm-replacement').checked=false;$('replacement-details').open=false;clearInputs();stagedBackup=null;restoreVerified=true;gate.setAccountState('restore-verified');
    status(mismatch?'':'Backup verified. Finish device setup to save this key.');return;
  }
  status('Checking your backup…');vault=await call('import',{record:stagedBackup.record,password:$('password').value,confirmLegacyPair:legacyPair()&&$('confirm-pair').checked});clearInputs();stagedBackup=null;await guard();
  downloadedRole=null;
  status(checking?(ready()?'Both backups verified. Connect this account to continue.':'Signing backup verified. Download your recovery backup next.'):(ready()?'Key imported. You can now connect this account.':'Signing key imported. Select your recovery backup next.'));
});
$('confirm-replacement').onchange=render;
$('sync-confirm').onchange=render;
$('sync-recovery').onclick=()=>run(async()=>{
  if(!syncOnly()||!$('sync-confirm').checked)throw Error('Confirm the new recovery public key first.');
  const {signingPublicKey,signingAlgorithm,recoveryPublicKey,recoveryAlgorithm}=vault;
  const policy=state.policy.policy;
  vault=await call('syncRecovery',{confirm:true,previous:{signingPublicKey,signingAlgorithm,recoveryPublicKey,recoveryAlgorithm},
    registered:onChain,policyVersion:policy.policy_version,recoveryKeyId:policy.recovery_key_id});
  await guard();
  mismatch=false;replacementFingerprints=null;$('sync-confirm').checked=false;
  status('Recovery key updated. The old recovery file no longer works for this account. Keep the new backup offline.');
});
$('save-restore').onclick=()=>run(async()=>{
  const name = vault ? undefined : requiredAccountName($('setup-account-name').value);
  status('Saving the verified key on this device…');
  vault = await call('saveRestore', {name, confirmReplacement:mismatch && $('confirm-replacement').checked});
  if (name) requestedName = name;
  mismatch = false;
  await guard();
  restoreVerified=false;gate.setAccountState('saved');status(onChain?'Key imported. You can now connect this account.':'Signing key imported. Select your recovery backup next.');
});
$('continue').onclick=()=>run(async()=>{status('Checking account status…');await call('connect');finished=true;discard();stagedBackup=null;clearInterval(pulse);window.close();});
$('rotation-export').ontoggle=()=>{
  if(!$('rotation-export').open) resetExport($,'rotation');
  else { $('rotation-verify-password').value='';$('rotation-verify-password').type='password'; }
};
$('rotation-download').onclick=()=>run(async()=>{
  clearRotationFile();
  const newSigningAlgorithm=chosen('rotation-target');
  if(newSigningAlgorithm===2)status('Preparing the SLH-DSA signing backup. Keep this window open.');
  const record=await call('rotationBackup', {newSigningAlgorithm,...exportOptions($,'rotation')});await guard();
  downloadBackup(new Blob([JSON.stringify(record)],{type:'application/json'}), `pqcauth-signing-${record.owner}-${record.public_key_sha256.slice(0,12)}.json`);
  vault=await call('accountView');
  $('rotation-export').open=false;
  status(vault.rotation?.verified?'Backup verified.':'Download requested. After saving the file, select it here to verify your backup.');
});
$('rotation-discard').onclick=()=>{
  if(busy || !vault?.rotation)return;
  clearRotationFile();discardTarget=vault.rotation.publicKey;render();$('keep-replacement').focus();
};
$('keep-replacement').onclick=()=>{discardTarget=null;render();$('rotation-discard').focus();};
$('confirm-discard').onclick=()=>run(async()=>{
  const publicKey=discardTarget;
  if(!publicKey || vault?.rotation?.publicKey!==publicKey)return;
  discardTarget=null;
  await call('discardRotation',{confirm:true,publicKey});
  clearInputs();
  vault=await call('accountView');
  status('');
});
$('rotation-select').onclick=()=>{$('rotation-file').value='';$('rotation-file').click();};
$('rotation-file').onchange=()=>run(async()=>{
  const file=$('rotation-file').files[0];if(!file)return;
  clearInputs();
  const epoch=gate.state().epoch,publicKey=vault?.rotation?.publicKey;
  if(file.size>8192)throw Error('Backup file is too large');
  let record;
  try{record=JSON.parse(await file.text());}catch{throw Error('Choose the backup for the replacement signing key.');}
  await guard();
  if(!gate.state().unlocked||gate.state().epoch!==epoch||finished)throw Error('Signer was locked. Start again.');
  if(!publicKey||vault?.rotation?.publicKey!==publicKey||![5,6,7].includes(record?.v)||
      !acceptsBackup(record,{owner:ctx.request.args.owner,chain_id:N.chainId,network_id:N.networkId,role:'signing',
        public_key_sha256:vault.rotation.record.public_key_sha256}))
    throw Error('Choose the backup for the replacement signing key.');
  rotationFile={record,name:file.name,publicKey};
  status(isPlainBackup(record)?'File selected. Verify your backup to continue.':'Enter the password used for this backup to continue.');
  return $(isPlainBackup(record)?'rotation-verify':'rotation-verify-password');
});
$('rotation-verify-password').oninput=render;
$('rotation-verify-password').onkeydown=e=>{
  if(e.key==='Enter'&&!$('rotation-verify').disabled)$('rotation-verify').click();
};
$('rotation-verify').onclick=()=>run(async()=>{
  if(!rotationFile||rotationFile.publicKey!==vault?.rotation?.publicKey)
    throw Error('Choose the backup for the replacement signing key.');
  const {record}=rotationFile,password=$('rotation-verify-password').value;
  if(!isPlainBackup(record)&&!password)throw Error('Enter the password used for this backup to continue.');
  clearInputs();
  await call('verifyRotationBackup',{record,password});await guard();
  vault=await call('accountView');status('');
});
$('prepare').onclick=()=>run(async()=>{
  const kind=ctx.request.args.kind;
  const slowProof=(kind==='rotate'&&vault.rotation?.algorithm===2)||(kind==='register'&&vault.signingAlgorithm===2);
  status(slowProof?'Preparing the SLH-DSA proof and estimating the fee. Keep this window open.':'Checking the account and estimating the network fee…');
  const result=await call('prepare',{allowFeeSimulation:kind==='register'||kind==='rotate'});await guard();
  // Validate and render before exposing any approval control.
  const d=result.plan;
  if(d.v!==1 && d.v!==2)throw Error('Unsupported signing plan version. Update PQC Signer and Explorer.');
  for(const field of ['signingAlgorithm','recoveryAlgorithm',...(d.kind==='rotate'?['newSigningAlgorithm']:[])]){
    if(d.v===2 && d[field]===undefined)throw Error('Missing key algorithm');
    if(d.v===1 && Object.hasOwn(d,field))throw Error('Invalid request fields');
    assertChainAlgorithm(d[field],state,document.documentElement.lang);
  }
  renderOperationReview(document,$('explorer-review'),d,tr);
  const fingerprints={signing:await sha256(unb64(d.signingPublicKey)),recovery:await sha256(unb64(d.recoveryPublicKey))};await guard();
  if(d.kind==='rotate'){fingerprints.replacement=await sha256(unb64(d.newSigningPublicKey));await guard();}
  fingerprintValues=fingerprints;prepared=result;status('');
});
$('approve').onclick=()=>run(async()=>{
  const d=prepared.plan;
  status(d.kind==='register'?'Checking the registration proofs…':
    d.signingAlgorithm===2?'Signing with SLH-DSA-SHA2-128s. Keep this window open for the final checks.':'Checking the latest state and signing');
  await call('approve');finished=true;discard();stagedBackup=null;clearInterval(pulse);window.close();});
const closeRequest=async()=>{finished=true;stagedBackup=null;discard();await send('reject').catch(()=>{});window.close();};
$('reject').onclick=()=>{if(!finished&&(restoreVerified||vault&&!ready()&&!syncOnly())){$('cancel-warning').hidden=false;$('cancel-warning').scrollIntoView?.({block:'nearest'});}else closeRequest();};
$('cancel-confirm').onclick=closeRequest;
$('cancel-back').onclick=()=>{$('cancel-warning').hidden=true;};
$('keep-working').onclick=async()=>{try{await call('activity');await guard();await gate.refresh();}catch(e){status(e.message,true);}updateDeadline();};
function updateDeadline(){
  const notice=$('request-deadline'),pending=gate.state().pendingRequest;
  // A status poll and the approval heartbeat may arrive in either order.
  const expires=Math.max(ctx?.expires||0,pending?.id===id?pending.expires:0);
  const remaining=expires-Date.now();
  notice.hidden=!ctx||!expires||finished||remaining>60000;
  if(notice.hidden)return;
  const connection=ctx.request.method==='connect';
  const canExtend=remaining>0&&connection&&ctx.maxExpires>expires;
  const title=remaining<=0?'Request expired':connection?'Connection request expires in less than a minute':'Signature request expires in less than a minute';
  const help=remaining<=0?'Return to Explorer to start a new request.':canExtend?'Need more time? Extend this request to continue setting up your signer.':connection?'This setup session has reached its time limit. If it closes, reconnect from Explorer.':'If you need more time to review, let this request expire and start again from Explorer.';
  if(notice.dataset.title!==title){uiText('request-time-left',title);notice.dataset.title=title;}
  if(notice.dataset.help!==help){uiText('request-time-help',help);notice.dataset.help=help;}
  $('keep-working').hidden=!canExtend;
}
const deadlineTimer=setInterval(updateDeadline,1000);
window.addEventListener('pagehide',()=>clearInterval(deadlineTimer),{once:true});
async function loadAccount(){
  busy=true;loadFailed=false;accountChecked=false;mismatch=false;customRecovery=false;state=onChain=null;discard();stagedBackup=null;
  restoreVerified=false;downloadedRole=null;gate.setAccountState('loading');render();status('Checking account status…');
  try{
    if(!ctx)for(let i=0;i<10;i++){try{ctx=await send('context');break;}catch(e){if(i===9)throw e;await new Promise(r=>setTimeout(r,100));}}
    await guard();
    vault=await call('accountView');
    gate.setAccountState(vault?'saved':'loading');render();
    try{const key=nameKey(ctx.request.args.owner);requestedName=accountName((await chrome.storage.local.get(key))[key]||'');render();}catch{}
    const {state:next,keys}=await call('reviewAccount');await guard();
    vault=await call('accountView');
    for(const pair of [keys,vault]){
      if(!pair)continue;
      algorithmName(pair.signingAlgorithm);
      algorithmName(pair.recoveryAlgorithm);
      if(pair.rotation)algorithmName(pair.rotation.algorithm);
    }
    const different=!!(keys&&vault&&(keys.signingPublicKey!==vault.signingPublicKey||keys.recoveryPublicKey!==vault.recoveryPublicKey||algorithmName(keys.signingAlgorithm)!==algorithmName(vault.signingAlgorithm)||algorithmName(keys.recoveryAlgorithm)!==algorithmName(vault.recoveryAlgorithm)));
    if(ctx.request.args.kind==='rotate' && (!keys||BigInt(next.policy.policy.pending_effective_height??0)!==0n))throw Error('A registered account with no pending change is required.');
    if(different&&ctx.request.method!=='connect')throw Error(sameRole(vault,keys,'signing')||matchesDraft(vault,keys)?
      'Recovery public key changed. Reconnect this account to review it.':'Saved keys differ from the chain. Reconnect this account and restore its registered signing backup.');
    if(different&&vault.recoveryAvailable)throw Error('A temporary recovery key is still present. Restore the registered account in a separate browser profile.');
    if(different){
      const fingerprints=pair=>Promise.all([pair.signingPublicKey,pair.recoveryPublicKey,...(pair.rotation?[pair.rotation.publicKey]:[])].map(async key=>{
        try{return key?await sha256(unb64(key)):'Fingerprint unavailable';}catch{return 'Fingerprint unavailable';}
      }));
      replacementFingerprints={'local-key-fingerprints':await fingerprints(vault),'registered-key-fingerprints':await fingerprints(keys)};
      if((sameRole(vault,keys,'signing')||matchesDraft(vault,keys))&&vault.recoveryPublicKey&&
        Object.values(replacementFingerprints).some(row=>!/^[0-9a-f]{64}$/.test(row[1])))throw Error('Fingerprint unavailable');
      await guard();
    }
    mismatch=different;
    if(ctx.request.method==='sign'&&!vault)throw Error('Connect and import or create your PQC key first');
    state=next;onChain=keys;accountChecked=true;
    gate.setAccountState(vault?'saved':onChain?'registered':'new');status('');
  }catch(e){
    discard();gate.setAccountState('error');
    try{await guard();loadFailed=true;status(e.message,true);}catch{finished=true;clearInterval(pulse);status('Request closed or expired. Return to the website to start again.',true);}
  }finally{busy=false;render();}
}
$('retry-load').onclick=()=>{if(!busy&&!finished)return loadAccount();};
loadAccount();
