import {algorithmName} from './algorithm-ui.js';
import { downloadBackup } from './download.js';
import {exportOptions,needsRecoveryPassword,resetExport} from './backup-form.js';
import { setupSignerLanguage } from './language.js';
import { keyringCall } from './keyring-client.js';
import { openExplorer } from './explorer-link.js';
import { mountKeyring } from './keyring-ui.js';
import { assessPassword, generateStrongPassword } from '@dorafactory/pqcauth-core/password';
import { translate } from '../../playground/i18n.js';
import { SIGNER_NETWORK as N } from '@dorafactory/pqcauth-sdk/signer-config';
import { sha256, unb64 } from '@dorafactory/pqcauth-core/bytes';
import { selectionKey, nameKey, shortAddress, accountName, savedAccounts, accountGrants, selectedAccount } from './accounts.js';

export function startAccounts(manager = false) {
  const $ = id => document.getElementById(id), tr = s => translate(s, document.documentElement.lang);
  let accounts = [], entries = {}, selected = null, revision = 0, closed = false, gate, accountsLoading = true, accountsError = false, loadRevision = 0, passwordBusy = false, passwordAttempted = false;
  let pickerReturn='home',editingName=false,backupCheck=null,resumeOwner=null;
  let removeTarget = null, removing = false;
  const needsSetup=a=>!!a&&(a.vault.records.signing.v!==3||!a.vault.recoveryPublicKey||a.vault.verified?.signing===false||(a.vault.recoveryIsolation&&a.vault.verified?.recovery===false)||!!a.vault.records.recovery);
  let backupOwner = manager && location.hash?.startsWith('#backup:') ? location.hash.slice(8) : '';
  let screen = manager ? 'details' : 'home', statusSource = '', statusError = false;
  const accountPages = ['details', 'backup', 'connections'];
  const screens = ['home', 'accounts', 'settings', 'add', ...accountPages];
  const el = (tag, text, className) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  };
  const label = a => a.name || tr('Account') + ' ' + (accounts.findIndex(item => item.key === a.key) + 1);
  const message = (text, error = false) => { statusSource = text; statusError = error; $('status').textContent = tr(text); $('status').setAttribute('data-tone', error ? 'error' : 'info'); };
  const clearPassword = () => { resetExport($,'download');$('export-password').value='';for (const id of ['old-account-password','old-recovery-password','old-signer-password','new-signer-password','confirm-signer-password','legacy-export-password']) { const input=$(id); if(input){input.value='';input.type='password';} } passwordAttempted=false; };
  let rotationCheck, exportRevision=0;
  function invalidate(activatedVault) {
    if (!activatedVault) exportRevision++;
    const keepExport = activatedVault && screen === 'backup' && (!backupCheck || (
      backupCheck.owner === selected.owner && backupCheck.role === 'signing' &&
      backupCheck.fingerprint && backupCheck.fingerprint === activatedVault.records.signing.public_key_sha256
    ));
    rotationCheck = null;
    removeTarget = null;
    if ($('remove-dialog').open) $('remove-dialog').close();
    revision++; editingName=false; clearPassword();
    if (!keepExport) { backupCheck=null; $('export-check').hidden=true; message(''); }
  }
  function showScreen(next, focus = true) {
    invalidate(); screen = screens.includes(next) ? next : 'home';
    $('wallet-main').scrollTop = 0;
    render();
    if (focus) {
      if (screen === 'accounts') { $('account-search').value = ''; picker(); $('account-search').focus(); }
      else $('screen-' + screen).querySelector?.('h1')?.focus();
    }
  }
  function renderNavigation() {
    const unlocked = !!gate?.state().unlocked;
    const unavailable = accountsLoading || accountsError;
    $('wallet-footer').hidden = !unlocked;
    const language = document.documentElement.lang;
    $('current-language').lang = language;
    $('current-language').textContent = language === 'zh-CN' ? tr('Simplified Chinese') : 'English';
    $('wallet-network-badge').hidden = true;
    $('accounts-loading').hidden = !accountsLoading;
    $('accounts-error').hidden = !accountsError;
    $('retry-accounts').disabled = accountsLoading;
    for (const name of screens) $('screen-' + name).hidden = unavailable || name !== screen;
    $('wallet-context').hidden = unavailable || !selected || !['settings',...accountPages].includes(screen);
    $('back').hidden = ![...accountPages,'add'].includes(screen);
    // Add-account has its own back control even when the keyring is empty.
    if (screen === 'add' && !unavailable) $('wallet-context').hidden = false;
    $('choose-account').hidden = !selected || screen === 'add' || screen === 'home';
    $('choose-account').setAttribute('aria-expanded', String(screen === 'accounts'));
    const active = accountPages.includes(screen) ? 'settings' : screen === 'add' ? 'accounts' : screen;
    for (const name of ['home','accounts','settings']) { $('nav-' + name).setAttribute('aria-current', name === active ? 'page' : 'false'); $('nav-' + name).disabled=unavailable; }
  }
  function picker() {
    const query = $('account-search').value.trim().toLocaleLowerCase();
    const matches = accounts.filter(a => (label(a) + ' ' + a.owner).toLocaleLowerCase().includes(query));
    $('account-list').replaceChildren();
    for (const a of matches) {
      const button = el('button', undefined, 'account-option'); button.type = 'button';
      button.setAttribute('aria-pressed', String(selected?.key === a.key));
      const text = el('span'); text.append(el('strong', label(a)), el('small', shortAddress(a.owner)));
      button.append(text, el('span', selected?.key === a.key ? '✓' : '›', 'account-tick'));
      button.onclick = async () => {
        invalidate(); selected = a; screen = pickerReturn;
        render(); $('choose-account').focus();
        try { await chrome.storage.local.set({ [selectionKey]: a.key }); } catch { message('Could not save your account selection.', true); }
      };
      $('account-list').append(button);
    }
    $('account-no-results').hidden = matches.length !== 0;
    $('account-no-results').textContent = tr(accounts.length ? 'No matching accounts.' : 'No accounts added yet. Connect an account from Explorer to get started.');
  }
  function render() {
    const unlocked=!!gate?.state().unlocked; $('saved-area').hidden=!unlocked;
    renderNavigation();
    renderPasswordChange();
    $('empty').hidden = !!selected; $('account-content').hidden = !selected;
    $('manage').disabled = !selected;
    $('account-settings').hidden = !selected;
    $('account-total').textContent = String(accounts.length);
    $('add-title').textContent = tr(resumeOwner ? 'Continue account setup' : 'Add account');
    $('add-instructions').hidden = $('add-description').hidden = $('add-caption').hidden = !!resumeOwner;
    $('add-subtitle').hidden = !!resumeOwner;
    $('add-subtitle').textContent = tr('Connect a Keplr account');
    $('resume-instructions').hidden = !resumeOwner;
    const manifest = chrome.runtime?.getManifest?.();
    const version = manifest?.version_name || manifest?.version;
    $('signer-version').textContent = version ? 'v' + version : '';
    picker();
    if (!selected) { if (!accountsLoading && !accountsError && accountPages.includes(screen)) { screen='home';renderNavigation(); } return; }
    $('choose-account').textContent = label(selected) + ' ▾';
    $('account-name').textContent = label(selected);
    $('account-address').textContent = selected.owner;
    $('account-short-address').textContent = shortAddress(selected.owner);
    $('copy-address').title = selected.owner;
    $('details-account-name').textContent = $('connections-account-name').textContent = label(selected);
    $('key-readiness').textContent = tr(selected.vault.records.signing.v !== 3 ? 'Account setup needed' : needsSetup(selected) ? 'Backup verification needed' : 'Signing key saved');
    $('key-readiness').parentElement.setAttribute('data-state', needsSetup(selected) ? 'incomplete' : 'saved');
    $('sync-rotation').hidden=!selected.vault.rotation?.verified;
    $('rotate-shortcut').disabled=$('home-rotate').disabled=selected.vault.records.signing.v!==3 || needsSetup(selected);
    $('settings-owner').textContent = shortAddress(selected.owner);
    $('home-resume').hidden = !needsSetup(selected);
    $('resume-setup').hidden=!needsSetup(selected);
    $('resume-owner').textContent=resumeOwner||'';$('resume-owner').hidden=!resumeOwner;
    $('account-network').textContent = N.chainId;
    const grantCount = accountGrants(entries, selected.owner).length;
    $('connection-count').textContent = String(grantCount);
    $('home-connection-count').textContent = grantCount ? ' · ' + grantCount : '';
    renderManager();
  }
  function renderManager() {
    const current = selected, token = revision;
    const legacy=current.vault.records.signing.v!==3;
    $('account-conversion').hidden=!legacy; $('old-recovery-wrap').hidden=!current.vault.records.recovery;
    $('backup-panel').hidden = legacy;
    const draft = current.vault.rotation;
    $('backup-rotation').hidden = !draft;
    if (draft) $('backup-rotation-note').textContent = tr(draft.verified
      ? 'Replacement backup verified. Open the rotation request in Explorer to finish or discard it.'
      : 'Replacement backup not verified. You can export the signing key saved on this device.');

    $('alias-editor').hidden = !editingName;
    $('edit-name').hidden = editingName;
    $('edit-name').setAttribute('aria-expanded', String(editingName));
    if (!editingName) $('account-alias').value = current.name;
    $('grants').replaceChildren();
    const grants = accountGrants(entries, current.owner);
    for (const grant of grants) {
      const card = el('section', undefined, 'connection-card'), origin = el('code', grant.origin), button = el('button', tr('Disconnect'));
      button.onclick = async () => {
        button.disabled = true;
        try {
          await chrome.storage.local.remove(grant.key);
          if (selected?.key === current.key && !closed) { await refresh(); if (selected?.key === current.key && !closed) message('Website disconnected for this account.'); }
        } catch { if (token === revision) { message('Could not disconnect this website.', true); button.disabled = false; } }
      };
      card.append(origin, button); $('grants').append(card);
    }
    $('no-grants').hidden = grants.length !== 0;
    $('backup-actions').replaceChildren();
    $('recovery-note').hidden = false;
    $('recovery-note').textContent=tr(current.vault.records.recovery?'An older recovery key is still saved here. Connect this account from Explorer to verify its backup and remove the local copy.':current.vault.verified?.recovery===false&&current.vault.recoveryIsolation?'Recovery backup is unfinished. Connect this account from Explorer to continue.':'Keep the offline backup matching the current on-chain recovery fingerprint. Earlier files may be obsolete.');
    $('legacy-export-wrap').hidden=!needsRecoveryPassword(current.vault.records.recovery);
    for (const role of ['signing', 'recovery']) if (current.vault.records[role]) {
      const button = el('button', tr(role === 'signing' ? 'Download signing backup' : 'Download recovery backup'), role === 'signing' ? 'primary' : '');
      button.disabled = role === 'signing' && !!draft?.verified;
      if (button.disabled) button.setAttribute('aria-describedby', 'backup-rotation-note');
      button.onclick = async () => {
        const exportToken=++exportRevision;
        button.disabled = true;
        try {
          const guard = () => { if (closed || exportToken !== exportRevision || selected?.key !== current.key) throw Error('Account changed. Start again.'); };
          const record = await keyringCall('export',{...exportOptions($,'download'),owner:current.owner,role,password:role==='recovery'?$('legacy-export-password').value:undefined}); guard();
          const file=new Blob([JSON.stringify(record)],{type:'application/json'});
          const digest=await sha256(await file.arrayBuffer());guard();
          downloadBackup(file, `pqcauth-${role}-${current.owner}.json`);
          $('export-password').value='';$('export-password-wrap').hidden=true;backupCheck={owner:current.owner,role,digest,algorithm:current.vault[role+'Algorithm'],fingerprint:record.public_key_sha256,record:null};$('export-file').value='';$('export-check').hidden=false;$('export-verify').hidden=true;$('export-filename').textContent='';
          message('Select the downloaded file to verify its key.');
        } catch (e) { if (exportToken === exportRevision && !closed) message(e.message, true); await gate.refresh(); }
        finally { $('legacy-export-password').value='';button.disabled = false; }
      };
      $('backup-actions').append(button);
    }
    if (screen === 'details') renderFingerprints(current, token);
    if (['details','backup'].includes(screen) && current.vault.rotation?.verified && rotationCheck!==current.vault.rotation.publicKey){
      rotationCheck=current.vault.rotation.publicKey;
      keyringCall('syncRotation',{owner:current.owner}).catch(error=>{
        if(!closed && revision===token)message(error.message, true);
      });
    }
  }
  function renderFingerprints(current, token) {
    $('fingerprints').replaceChildren();
    const entries=[
      ['Signing key fingerprint',current.vault.signingPublicKey,current.vault.signingAlgorithm],
      ['Recovery key fingerprint',current.vault.recoveryPublicKey,current.vault.recoveryAlgorithm],
    ];
    if(current.vault.rotation)entries.push([current.vault.rotation.verified
      ? 'Verified replacement key fingerprint' : 'Unverified replacement key fingerprint',current.vault.rotation.publicKey,current.vault.rotation.algorithm]);
    for (const [label,pub,algorithm] of entries) {
      const row = el('div', undefined, 'fingerprint-row');
      const header = el('div', undefined, 'profile-line');
      const value = el('code', pub ? '…' : tr('Fingerprint unavailable'));
      const copy = el('button', tr('Copy'));
      copy.type = 'button';
      copy.hidden = true;
      const name = algorithmName(algorithm,document.documentElement.lang);
      const title = tr(label) + ' · ' + name;
      copy.setAttribute('aria-label', tr('Copy') + ' · ' + title);
      const info = el('div', undefined, 'key-role');
      info.append(el('strong', tr(label)), el('span', name));
      header.append(info, copy);
      row.append(header, value);
      $('fingerprints').append(row);
      if (!pub) continue;
      Promise.resolve().then(() => sha256(unb64(pub))).then(hash => {
        if (token !== revision || closed) return;
        value.textContent = hash;
        copy.hidden = false;
        copy.onclick = async () => {
          try {
            await navigator.clipboard.writeText(hash);
            if (token === revision && !closed) message('Fingerprint copied.');
          } catch {
            if (token === revision && !closed) message('Select the fingerprint to copy it manually.');
          }
        };
      }).catch(() => { value.textContent = tr('Fingerprint unavailable'); });
    }
  }
  async function refresh(background=false) {
    const token = ++loadRevision;
    if(!background){accountsLoading=true;accountsError=false;renderNavigation();}
    try {
      const saved = await chrome.storage.local.get(null);
      if (closed || token !== loadRevision) return;
      const nextAccounts=savedAccounts(saved);
      let next=selectedAccount(nextAccounts,selected?.key||saved[selectionKey]);
      if (backupOwner && gate?.state().unlocked) {
        const requested = nextAccounts.find(account => account.owner === backupOwner);
        if (requested) next = requested;
        screen = requested ? 'backup' : 'accounts';
        backupOwner = '';
      }
      if(selected?.key!==next?.key||JSON.stringify(selected?.vault)!==JSON.stringify(next?.vault)){
        const activated=selected?.key===next?.key && selected?.vault.rotation?.verified &&
          !next?.vault.rotation && next?.vault.signingPublicKey===selected.vault.rotation.publicKey &&
          next.vault.recoveryPublicKey===selected.vault.recoveryPublicKey;
        invalidate(activated ? next.vault : undefined);
      }
      entries=saved;accounts=nextAccounts;selected=next;accountsLoading=false;accountsError=false;render();
    } catch { if (!closed && token === loadRevision) { accountsLoading=false;accountsError=true;render(); } }
  }
  function renderPasswordChange() {
    const password=$('new-signer-password'), confirmation=$('confirm-signer-password');
    const assessment=assessPassword(password.value);
    const invalid=(!!password.value||passwordAttempted)&&!assessment.ok;
    const mismatch=(!!confirmation.value||passwordAttempted)&&password.value!==confirmation.value;
    $('change-password-rules').textContent=invalid?tr(assessment.reason):'';
    $('change-password-match').textContent=mismatch?tr('Passwords do not match. Enter the same password again.'):'';
    password.setAttribute('aria-invalid',String(invalid));confirmation.setAttribute('aria-invalid',String(mismatch));
    $('reveal-signer-password').textContent=tr(password.type==='text'?'Hide password':'Show password');
    for(const id of ['old-signer-password','new-signer-password','confirm-signer-password','generate-signer-password','reveal-signer-password','change-signer-password'])$(id).disabled=passwordBusy;
    const pending=!!gate?.state().pendingRequest;
    $('pending-approval').hidden = !pending;
    if (!pending) $('show-approval-error').textContent = '';
    $('change-signer-password').disabled=passwordBusy||pending;
    $('password-request-note').hidden=!pending;
    $('change-signer-password').textContent=tr(passwordBusy?'Changing password…':'Change signer password');
  }
  gate=mountKeyring($('keyring-host'),state=>{invalidate();if(!state.unlocked)screen='home';render();refresh();},{wallet:true,onStatus:()=>renderPasswordChange()});
  setupSignerLanguage(document, localStorage, navigator.language, () => {
    clearPassword(); gate.languageChanged?.(); gate.render(); render();
    message(statusSource, statusError);
  });
  function openLanguageSettings() {
    const dialog = $('language-dialog');
    dialog.showModal();
    dialog.querySelector('[aria-pressed="true"]')?.focus();
  }
  $('open-language-settings').onclick = openLanguageSettings;
  $('close-language-settings').onclick = () => $('language-dialog').close();
  $('choose-account').onclick = () => { pickerReturn = screen; showScreen('accounts'); };
  $('retry-accounts').onclick = () => {if(!accountsLoading)return refresh();};
  $('account-search').oninput = picker;
  $('account-picker').onkeydown = event => { if (event.key === 'Escape') { showScreen(pickerReturn); $('choose-account').focus(); } };
  for (const name of ['home','accounts','settings']) $('nav-' + name).onclick = () => { pickerReturn = 'home'; showScreen(name); };
  $('back').onclick = () => showScreen(screen === 'add' ? 'accounts' : 'settings');
  $('manage').onclick = () => showScreen('details');
  async function resumeSetup(){
    try{if(await keyringCall('focusRequest',{owner:selected?.owner}))return;resumeOwner=selected?.owner;showScreen('add');}
    catch(e){message(e.message, true);}
  }
  $('home-backup').onclick = $('backup-shortcut').onclick = async () => {
    if (manager) return showScreen('backup');
    if (!selected) return;
    try {
      await chrome.tabs.create({url: chrome.runtime.getURL('manager.html#backup:' + selected.owner), active: true});
    } catch {
      message('Could not open backup management. Try again.', true);
    }
  };
  $('home-resume').onclick = $('resume-setup').onclick = resumeSetup;
  $('focus-request').onclick = $('show-approval').onclick = async () => {
    try {
      await keyringCall('focusRequest');
      await gate.refresh();
    } catch (error) {
      $('show-approval-error').textContent = tr(error.message);
    }
  };
  $('edit-name').onclick = () => {
    message('');
    editingName = true;
    renderManager();
    $('account-alias').focus();
    $('account-alias').select?.();
  };
  $('cancel-name').onclick = () => {
    message('');
    editingName = false;
    renderManager();
    $('edit-name').focus();
  };
  $('account-alias').onkeydown = event => {
    if (event.key === 'Escape') $('cancel-name').click();
    if (event.key === 'Enter' && !event.isComposing) $('save-name').click();
  };
  $('remove-shortcut').onclick = () => {
    if (!selected || removing || !gate.state().unlocked) return;
    removeTarget = selected;
    $('remove-name').textContent = label(selected);
    $('remove-address').textContent = selected.owner;
    $('remove-error').textContent = '';
    $('remove-dialog').showModal();
  };
  $('cancel-remove').onclick = () => $('remove-dialog').close();
  $('remove-dialog').oncancel = event => { if (removing) event.preventDefault(); };
  $('remove-dialog').onclose = () => { removeTarget = null; };
  $('confirm-remove').onclick = async () => {
    const target = removeTarget;
    if (!target || target.key !== selected?.key || removing || !gate.state().unlocked) return;
    removing = true;
    $('cancel-remove').disabled = $('confirm-remove').disabled = true;
    try {
      await keyringCall('removeAccount', {owner:target.owner, signingPublicKey:target.vault.signingPublicKey, confirm:true});
      if (!closed) {
        await refresh(true);
        if (!closed && gate.state().unlocked) {
          showScreen(accounts.length ? 'settings' : 'home');
          message('Account removed from this device.');
        }
      }
    } catch (e) {
      if (target === removeTarget) $('remove-error').textContent = tr(e.message);
    } finally {
      removing = false;
      $('cancel-remove').disabled = $('confirm-remove').disabled = false;
    }
  };
  $('home-connections').onclick = $('connections-shortcut').onclick = () => showScreen('connections');
  $('empty-add').onclick = $('add-account').onclick = () => {resumeOwner=null;$('resume-owner').hidden=true;showScreen('add');};
  $('home-rotate').onclick=$('manage-backup-rotation').onclick=$('rotate-shortcut').onclick=async()=>{
    try{if(selected)await openExplorer(selected.owner);}catch(e){message(e.message, true);}
  };
  $('sync-rotation').onclick=async()=>{
    const owner=selected?.owner;if(!owner)return;
    try{
      const active=await keyringCall('syncRotation',{owner});
      if(selected?.owner===owner){await refresh(true);if(selected?.owner===owner)message(active?'Replacement signing key is active.':'The current signing key is still active.');}
    }catch(e){if(selected?.owner===owner)message(e.message, true);}
  };
  $('home-open-explorer').onclick = $('open-explorer').onclick = async event => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      await openExplorer();
    } catch { message('Could not open Explorer. Open the configured Explorer and connect PQC Signer.', true); }
    finally { button.disabled = false; }
  };
  $('copy-address').onclick = async () => {
    const token = revision;
    try { await navigator.clipboard.writeText(selected.owner); if (token === revision) message('Address copied.'); }
    catch { if (token === revision) message('Copy failed. Select and copy the address above.', true); }
  };
  {
    $('convert-account').onclick=async()=>{
      const current=selected,token=revision; if(!current)return;
      $('convert-account').disabled=true;message('Updating key encryption…');
      try{await keyringCall('migrate',{owner:current.owner,password:$('old-account-password').value,recoveryPassword:$('old-recovery-password').value});clearPassword();await refresh();if(selected?.key===current.key)message('This account now uses your signer password.');}
      catch(e){if(token===revision)message(e.message, true);clearPassword();await gate.refresh();}finally{$('convert-account').disabled=false;}
    };
    $('generate-signer-password').onclick=()=>{$('new-signer-password').value=generateStrongPassword();$('new-signer-password').type='text';$('confirm-signer-password').value='';passwordAttempted=false;renderPasswordChange();$('confirm-signer-password').focus();};
    $('reveal-signer-password').onclick=()=>{const type=$('new-signer-password').type==='password'?'text':'password';for(const id of ['new-signer-password','confirm-signer-password'])$(id).type=type;renderPasswordChange();};
    for(const id of ['old-signer-password','new-signer-password','confirm-signer-password']) {$(id).oninput=()=>{message('');renderPasswordChange();};$(id).onkeydown=e=>{if(e.key==='Enter')$('change-signer-password').click();};}
    $('change-signer-password').onclick=async()=>{
      if(passwordBusy||!gate.state().unlocked)return;
      passwordAttempted=true;renderPasswordChange();
      if(!$('old-signer-password').value){message('Enter your current signer password.', true);$('old-signer-password').focus();return;}
      if(!assessPassword($('new-signer-password').value).ok){$('new-signer-password').focus();return;}
      if($('new-signer-password').value!==$('confirm-signer-password').value){$('confirm-signer-password').focus();return;}
      const token=revision;passwordBusy=true;renderPasswordChange();
      try{await keyringCall('changePassword',{oldPassword:$('old-signer-password').value,password:$('new-signer-password').value,confirm:$('confirm-signer-password').value});clearPassword();
        await gate.refresh();
        if(!closed){
          if(!gate.state().unlocked)gate.setFeedback('Password changed. Unlock with your new password.');
          else if(screen==='settings')message('Signer password changed.');
        }}
      catch(e){if(token===revision&&!closed){$('old-signer-password').value='';message(e.message, true);$('old-signer-password').focus();}}finally{passwordBusy=false;renderPasswordChange();}
    };
    $('save-name').onclick = async () => {
      if (!selected) return;
      const current = selected, token = revision;
      try {
        const draft=$('account-alias').value,name = accountName(draft);
        await chrome.storage.local.set({ [nameKey(current.owner)]: name });
        if(token === revision && $('account-alias').value === draft) editingName = false;
        if (token === revision && !closed) { await refresh(true); if (token === revision && !closed) { message('Account name saved on this device.'); if (!editingName) $('edit-name').focus(); } }
      } catch (e) { if (token === revision) message(e.message, true); }
    };
  }
  $('export-select').onclick=()=>{$('export-file').value='';$('export-file').click();};
  $('export-file').onchange=async()=>{
    const file=$('export-file').files[0],check=backupCheck;if(!file||!check)return;
    const selection=Symbol();check.selection=selection;check.record=null;
    $('export-verify').hidden=true;$('export-filename').textContent='';
    $('export-password').value='';$('export-password-wrap').hidden=true;
    message('');
    try{
      if(file.size>10000)throw Error('Backup file is too large');
      const bytes=await file.arrayBuffer();
      if(await sha256(bytes)!==check.digest)throw Error('Choose the exact file from this download.');
      const record=JSON.parse(new TextDecoder().decode(bytes));
      if(backupCheck!==check||check.selection!==selection)return;
      if(record.role!==check.role||record.owner!==check.owner||record.chain_id!==N.chainId||record.network_id!==N.networkId)throw Error('Backup format, network, account, or key role mismatch');
      const lang=document.documentElement.lang;
      if(algorithmName(record.algorithm,lang)!==algorithmName(check.algorithm,lang)){
        throw Error('Backup algorithm does not match the account key');
      }
      check.record=record;$('export-filename').textContent=file.name;
      $('export-password-wrap').hidden=!record.ct;$('export-verify').hidden=false;
      $(record.ct?'export-password':'export-verify').focus();
    }catch(e){if(backupCheck===check&&check.selection===selection)message(e instanceof SyntaxError?'This is not a valid backup file. Choose the JSON file you downloaded.':e.message, true);}
  };
  $('export-verify').onclick=async()=>{
    const check=backupCheck;if(!check?.record){message('Choose backup file');return;}
    const selection=check.selection;
    $('export-verify').disabled=true;
    try{
      const password=$('export-password').value;$('export-password').value='';
      await keyringCall('verifyExport',{owner:check.owner,record:check.record,password});
      if(backupCheck===check&&check.selection===selection){$('export-check').hidden=true;backupCheck=null;message('Backup verified.');}
    }catch(e){if(backupCheck===check&&check.selection===selection)message(e.message, true);}
    finally{$('export-verify').disabled=false;}
  };
  window.addEventListener('pagehide', () => { closed = true; invalidate(); });
  // Reread account metadata when setup or a different popup changes storage.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (!closed && area === 'local' && Object.keys(changes).some(k => k.startsWith('vault:') || k.startsWith('grant:') || k.startsWith('ui:account-name:'))) refresh(true);
  });
  refresh();
}
