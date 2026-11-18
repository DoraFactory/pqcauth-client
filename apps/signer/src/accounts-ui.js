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
  let managerOwner=null,aliasDirty=false,backupCheck=null,resumeOwner=null;
  const needsSetup=a=>!!a&&(a.vault.records.signing.v!==3||!a.vault.recoveryPublicKey||a.vault.verified?.signing===false||(a.vault.recoveryIsolation&&a.vault.verified?.recovery===false)||!!a.vault.records.recovery);
  let screen = manager ? 'details' : 'home', statusSource = '';
  const screens = ['home','accounts','details','connections','settings','add'];
  const el = (tag, text, className) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  };
  const label = a => a.name || tr('Account') + ' ' + (accounts.findIndex(item => item.key === a.key) + 1);
  const message = text => { statusSource = text; $('status').textContent = tr(text); };
  const clearPassword = () => { for (const id of ['old-account-password','old-recovery-password','old-signer-password','new-signer-password','confirm-signer-password','export-password']) { const input=$(id); if(input){input.value='';input.type='password';} } passwordAttempted=false; };
  function invalidate() { revision++; clearPassword(); backupCheck=null;$('export-check').hidden=true;message(''); }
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
    $('gate-language').hidden = false;
    $('wallet-network-badge').hidden = true;
    $('accounts-loading').hidden = !accountsLoading;
    $('accounts-error').hidden = !accountsError;
    $('retry-accounts').disabled = accountsLoading;
    for (const name of screens) $('screen-' + name).hidden = unavailable || name !== screen;
    $('wallet-context').hidden = unavailable || !selected || !['home','details','connections'].includes(screen);
    $('back').hidden = !['details','connections','add'].includes(screen);
    // Add-account has its own back control even when the keyring is empty.
    if (screen === 'add' && !unavailable) $('wallet-context').hidden = false;
    $('choose-account').hidden = !selected || screen === 'add';
    $('choose-account').setAttribute('aria-expanded', String(screen === 'accounts'));
    const active = ['details','connections'].includes(screen) ? 'home' : screen === 'add' ? 'accounts' : screen;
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
        invalidate(); selected = a; screen = 'home';
        render(); $('choose-account').focus();
        try { await chrome.storage.local.set({ [selectionKey]: a.key }); } catch { message('Could not save your account selection.'); }
      };
      $('account-list').append(button);
    }
    $('account-no-results').hidden = matches.length !== 0;
  }
  function render() {
    const unlocked=!!gate?.state().unlocked; $('saved-area').hidden=!unlocked;
    renderNavigation();
    renderPasswordChange();
    $('empty').hidden = !!selected; $('account-content').hidden = !selected;
    $('manage').disabled = !selected;
    $('account-total').textContent = String(accounts.length);
    $('signer-version').textContent = 'v' + (chrome.runtime?.getManifest?.().version || '0.1.25');
    picker();
    if (!selected) { if (!accountsLoading && !accountsError && ['details','connections'].includes(screen)) { screen='home';renderNavigation(); } return; }
    $('choose-account').textContent = label(selected) + ' ▾';
    $('account-name').textContent = label(selected);
    $('account-address').textContent = selected.owner;
    $('account-short-address').textContent = shortAddress(selected.owner);
    $('copy-address').title = selected.owner;
    $('details-account-name').textContent = $('connections-account-name').textContent = label(selected);
    $('key-readiness').textContent = tr(selected.vault.records.signing.v !== 3 ? 'Account setup needed' : needsSetup(selected) ? 'Backup verification needed' : 'Signing key saved');
    $('backup-shortcut-label').textContent=tr(needsSetup(selected)?'Continue account setup':'Export backup');
    $('resume-setup').hidden=!needsSetup(selected);
    $('resume-owner').textContent=resumeOwner||'';$('resume-owner').hidden=!resumeOwner;
    $('account-network').textContent = N.chainId;
    $('connection-count').textContent = String(accountGrants(entries, selected.owner).length);
    renderManager();
  }
  function renderManager() {
    const current = selected, token = revision;
    const legacy=current.vault.records.signing.v!==3;
    $('account-conversion').hidden=!legacy; $('old-recovery-wrap').hidden=!current.vault.records.recovery;
    $('backup-panel').parentElement.hidden=legacy;
    if(managerOwner!==current.owner){managerOwner=current.owner;aliasDirty=false;$('backup-panel').open=false;}
    if(!aliasDirty)$('account-alias').value = current.name;
    $('grants').replaceChildren();
    const grants = accountGrants(entries, current.owner);
    for (const grant of grants) {
      const card = el('section', undefined, 'connection-card'), origin = el('code', grant.origin), button = el('button', tr('Disconnect'));
      button.onclick = async () => {
        button.disabled = true;
        try {
          await chrome.storage.local.remove(grant.key);
          if (selected?.key === current.key && !closed) { await refresh(); if (selected?.key === current.key && !closed) message('Website disconnected for this account.'); }
        } catch { if (token === revision) { message('Could not disconnect this website.'); button.disabled = false; } }
      };
      card.append(origin, button); $('grants').append(card);
    }
    $('no-grants').hidden = grants.length !== 0;
    $('backup-actions').replaceChildren();
    $('recovery-note').hidden = false;
    $('recovery-note').textContent=tr(current.vault.records.recovery?'An older recovery key is still saved here. Connect this account from Explorer to verify its backup and remove the local copy.':current.vault.verified?.recovery===false&&current.vault.recoveryIsolation?'Recovery backup is unfinished. Connect this account from Explorer to continue.':'Your recovery backup is not stored here. Keep the file you saved during setup.');
    for (const role of ['signing', 'recovery']) if (current.vault.records[role]) {
      const button = el('button', tr(role === 'signing' ? 'Download signing backup' : 'Download recovery backup'));
      button.onclick = async () => {
        button.disabled = true;
        try {
          const guard = () => { if (closed || token !== revision || selected?.key !== current.key) throw Error('Account changed. Start again.'); };
          const record = await keyringCall('export',{owner:current.owner,role}); guard();
          const file=new Blob([JSON.stringify(record)],{type:'application/json'});
          const digest=await sha256(await file.arrayBuffer());guard();
          const url=URL.createObjectURL(file);
          const a = el('a'); a.href = url; a.download = `pqcauth-${role}-${current.owner}.json`; a.click();
          setTimeout(() => URL.revokeObjectURL(url), 5000);
          backupCheck={owner:current.owner,role,digest,record:null};$('export-file').value='';$('export-password').value='';$('export-check').hidden=false;$('export-password-wrap').hidden=true;$('export-filename').textContent='';
          message('Backup download requested. Select the saved file below and verify that it opens with its password.');
        } catch (e) { if (token === revision && !closed) message(e.message); await gate.refresh(); }
        finally { button.disabled = false; }
      };
      $('backup-actions').append(button);
    }
    $('fingerprints').replaceChildren();
    for (const role of ['signing', 'recovery']) {
      const pub = current.vault[role + 'PublicKey']; if (!pub) continue;
      const row = el('div', undefined, 'fingerprint-row'), value = el('code', '…');
      row.append(el('small', tr(role === 'signing' ? 'Signing key fingerprint' : 'Recovery key fingerprint')), value);
      $('fingerprints').append(row);
      sha256(unb64(pub)).then(hash => { if (token === revision && !closed) value.textContent = hash; }).catch(() => { if (token === revision) value.textContent = tr('Fingerprint unavailable'); });
    }
  }
  async function refresh(background=false) {
    const token = ++loadRevision;
    if(!background){accountsLoading=true;accountsError=false;renderNavigation();}
    try {
      const saved = await chrome.storage.local.get(null);
      if (closed || token !== loadRevision) return;
      const nextAccounts=savedAccounts(saved),next=selectedAccount(nextAccounts,selected?.key||saved[selectionKey]);
      if(selected?.key!==next?.key||JSON.stringify(selected?.vault)!==JSON.stringify(next?.vault))invalidate();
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
    $('change-signer-password').disabled=passwordBusy||pending;
    $('password-request-note').hidden=!pending;
    $('password-backups').disabled=!accounts.length;
    $('change-signer-password').textContent=tr(passwordBusy?'Changing password…':'Change signer password');
  }
  gate=mountKeyring($('keyring-host'),state=>{invalidate();if(!state.unlocked)screen='home';render();refresh();},{wallet:true,onStatus:()=>renderPasswordChange()});
  setupSignerLanguage(document, localStorage, navigator.language, () => {
    const alias = $('account-alias').value, backupOpen = $('backup-panel').open;
    clearPassword(); gate.languageChanged?.(); gate.render(); render();
    $('account-alias').value = alias; $('backup-panel').open = backupOpen; message(statusSource);
  });
  $('choose-account').onclick = () => showScreen('accounts');
  $('retry-accounts').onclick = () => {if(!accountsLoading)return refresh();};
  $('account-search').oninput = picker;
  $('account-picker').onkeydown = event => { if (event.key === 'Escape') { showScreen('home'); $('choose-account').focus(); } };
  for (const name of ['home','accounts','settings']) $('nav-' + name).onclick = () => showScreen(name);
  $('back').onclick = () => showScreen(screen === 'add' ? 'accounts' : 'home');
  $('manage').onclick = () => showScreen('details');
  async function resumeSetup(){
    try{if(await keyringCall('focusRequest',{owner:selected?.owner}))return;resumeOwner=selected?.owner;showScreen('add');message('Select this account in Keplr, then choose Connect PQC Signer in Explorer to resume.');}
    catch(e){message(e.message);}
  }
  $('backup-shortcut').onclick=()=>{if(needsSetup(selected))return resumeSetup();showScreen('details');$('backup-panel').open=true;$('backup-panel').scrollIntoView?.({block:'start'});};
  $('resume-setup').onclick=resumeSetup;
  $('password-backups').onclick=()=>{showScreen('accounts');message('Select each account to export and check a new signing backup. Existing recovery backups still need their original passwords.');};
  $('focus-request').onclick=()=>keyringCall('focusRequest').catch(e=>message(e.message));
  $('account-alias').oninput=()=>{aliasDirty=true;};
  $('connections-shortcut').onclick = () => showScreen('connections');
  $('empty-add').onclick = $('add-account').onclick = () => {resumeOwner=null;$('resume-owner').hidden=true;showScreen('add');};
  $('open-explorer').onclick = async () => {
    $('open-explorer').disabled = true;
    try {
      await openExplorer();
    } catch { message('Could not open Explorer. Open the configured Explorer and connect PQC Signer.'); }
    finally { $('open-explorer').disabled = false; }
  };
  $('copy-address').onclick = async () => {
    const token = revision;
    try { await navigator.clipboard.writeText(selected.owner); if (token === revision) message('Address copied.'); }
    catch { if (token === revision) message('Copy failed. Select and copy the address above.'); }
  };
  {
    $('convert-account').onclick=async()=>{
      const current=selected,token=revision; if(!current)return;
      $('convert-account').disabled=true;message('Converting this account…');
      try{await keyringCall('migrate',{owner:current.owner,password:$('old-account-password').value,recoveryPassword:$('old-recovery-password').value});clearPassword();await refresh();if(selected?.key===current.key)message('This account now uses your signer password.');}
      catch(e){if(token===revision)message(e.message);clearPassword();await gate.refresh();}finally{$('convert-account').disabled=false;}
    };
    $('generate-signer-password').onclick=()=>{$('new-signer-password').value=generateStrongPassword();$('new-signer-password').type='text';$('confirm-signer-password').value='';passwordAttempted=false;renderPasswordChange();$('confirm-signer-password').focus();};
    $('reveal-signer-password').onclick=()=>{const type=$('new-signer-password').type==='password'?'text':'password';for(const id of ['new-signer-password','confirm-signer-password'])$(id).type=type;renderPasswordChange();};
    for(const id of ['old-signer-password','new-signer-password','confirm-signer-password']) {$(id).oninput=()=>{message('');renderPasswordChange();};$(id).onkeydown=e=>{if(e.key==='Enter')$('change-signer-password').click();};}
    $('change-signer-password').onclick=async()=>{
      if(passwordBusy||!gate.state().unlocked)return;
      passwordAttempted=true;renderPasswordChange();
      if(!$('old-signer-password').value){message('Enter your current signer password.');$('old-signer-password').focus();return;}
      if(!assessPassword($('new-signer-password').value).ok){$('new-signer-password').focus();return;}
      if($('new-signer-password').value!==$('confirm-signer-password').value){$('confirm-signer-password').focus();return;}
      const token=revision;passwordBusy=true;renderPasswordChange();
      try{await keyringCall('changePassword',{oldPassword:$('old-signer-password').value,password:$('new-signer-password').value,confirm:$('confirm-signer-password').value});clearPassword();
        await gate.refresh();
        if(!closed){
          if(!gate.state().unlocked)gate.setFeedback('Password changed. Unlock with your new password. Old backups use their original passwords.');
          else if(screen==='settings')message('Signer password changed. Existing backup files still need their original passwords.');
        }}
      catch(e){if(token===revision&&!closed){$('old-signer-password').value='';message(e.message);$('old-signer-password').focus();}}finally{passwordBusy=false;renderPasswordChange();}
    };
    $('save-name').onclick = async () => {
      if (!selected) return;
      const current = selected, token = revision;
      try {
        const draft=$('account-alias').value,name = accountName(draft);
        await chrome.storage.local.set({ [nameKey(current.owner)]: name });
        if(selected?.key===current.key&&$('account-alias').value===draft)aliasDirty=false;
        if (selected?.key === current.key && !closed) { await refresh(); if (selected?.key === current.key && !closed) message('Account name saved on this device.'); }
      } catch (e) { if (token === revision) message(e.message); }
    };
  }
  $('export-select').onclick=()=>{$('export-file').value='';$('export-file').click();};
  $('export-file').onchange=async()=>{
    const file=$('export-file').files[0],check=backupCheck;if(!file||!check)return;
    const selection=Symbol();check.selection=selection;check.record=null;$('export-filename').textContent='';$('export-password').value='';$('export-password-wrap').hidden=true;
    try{
      if(file.size>10000)throw Error('Backup file is too large');
      const bytes=await file.arrayBuffer();
      if(await sha256(bytes)!==check.digest)throw Error('Choose the exact file from this download.');
      const record=JSON.parse(new TextDecoder().decode(bytes));
      if(backupCheck!==check||check.selection!==selection)return;
      if(record.role!==check.role||record.owner!==check.owner||record.chain_id!==N.chainId||record.network_id!==N.networkId)throw Error('Backup format, network, account, or key role mismatch');
      check.record=record;$('export-filename').textContent=file.name;$('export-password-wrap').hidden=false;$('export-password').focus();
    }catch(e){if(backupCheck===check&&check.selection===selection)message(e instanceof SyntaxError?'This is not a valid backup file. Choose the JSON file you downloaded.':e.message);}
  };
  $('export-verify').onclick=async()=>{
    const check=backupCheck;if(!check?.record||!$('export-password').value){message('Select a backup and enter the password used for it.');return;}
    const selection=check.selection;
    $('export-verify').disabled=true;
    try{
      await keyringCall('verifyExport',{owner:check.owner,record:check.record,password:$('export-password').value});
      if(backupCheck===check&&check.selection===selection){$('export-check').hidden=true;backupCheck=null;message('Backup verified. Keep this file and its password separately.');}
    }catch(e){if(backupCheck===check&&check.selection===selection)message(e.message);}
    finally{$('export-password').value='';$('export-verify').disabled=false;}
  };
  window.addEventListener('pagehide', () => { closed = true; invalidate(); });
  // Reread account metadata when setup or a different popup changes storage.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (!closed && area === 'local' && Object.keys(changes).some(k => k.startsWith('vault:') || k.startsWith('grant:') || k.startsWith('ui:account-name:'))) refresh(true);
  });
  refresh();
}
