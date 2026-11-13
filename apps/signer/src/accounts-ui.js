import { keyringCall } from './keyring-client.js';
import { mountKeyring } from './keyring-ui.js';
import { generateStrongPassword } from '@dorafactory/pqcauth-core/password';
import { setupLanguage, translate } from '../../playground/i18n.js';
import { SIGNER_NETWORK as N } from '@dorafactory/pqcauth-sdk/signer-config';
import { sha256, unb64 } from '@dorafactory/pqcauth-core/bytes';
import { selectionKey, nameKey, shortAddress, accountName, savedAccounts, accountGrants, selectedAccount } from './accounts.js';

export function startAccounts(manager = false) {
  const $ = id => document.getElementById(id), tr = s => translate(s, document.documentElement.lang);
  let accounts = [], entries = {}, selected = null, revision = 0, closed = false, gate;
  const el = (tag, text, className) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  };
  const label = a => a.name || tr('Account') + ' · ' + a.owner.slice(-6);
  const message = text => { $('status').textContent = tr(text); };
  const clearPassword = () => { for (const id of ['old-account-password','old-recovery-password','old-signer-password','new-signer-password','confirm-signer-password']) { const input=$(id); if(input){input.value='';input.type='password';} } };
  function invalidate() { revision++; clearPassword(); message(''); }
  function picker() {
    const query = $('account-search').value.trim().toLocaleLowerCase();
    const matches = accounts.filter(a => (a.name + ' ' + a.owner).toLocaleLowerCase().includes(query));
    $('account-list').replaceChildren();
    for (const a of matches) {
      const button = el('button', undefined, 'account-option'); button.type = 'button';
      button.setAttribute('aria-pressed', String(selected?.key === a.key));
      const text = el('span'); text.append(el('strong', label(a)), el('small', shortAddress(a.owner)));
      button.append(text, el('span', selected?.key === a.key ? '✓' : '›', 'account-tick'));
      button.onclick = async () => {
        invalidate(); selected = a; $('account-picker').hidden = true; $('choose-account').setAttribute('aria-expanded', 'false');
        render(); $('choose-account').focus();
        try { await chrome.storage.local.set({ [selectionKey]: a.key }); } catch { message('Could not save your account selection.'); }
      };
      $('account-list').append(button);
    }
    $('account-no-results').hidden = matches.length !== 0;
  }
  function render() {
    const unlocked=!!gate?.state().unlocked; $('saved-area').hidden=!unlocked;
    if($('manage')){$('manage').hidden=!unlocked;$('manage').parentElement.hidden=!unlocked;}
    $('empty').hidden = !!selected; $('account-content').hidden = !selected;
    $('choose-account').hidden = !selected; $('manage') && ($('manage').disabled = !selected);
    if (!selected) return;
    $('choose-account').textContent = label(selected) + ' · ' + shortAddress(selected.owner) + ' ▾';
    $('account-name').textContent = label(selected);
    $('account-address').textContent = selected.owner;
    $('account-network').textContent = N.chainId;
    $('connection-count').textContent = String(accountGrants(entries, selected.owner).length);
    picker();
    if (manager) renderManager();
  }
  function renderManager() {
    const current = selected, token = revision;
    const legacy=current.vault.records.signing.v!==3;
    $('account-conversion').hidden=!legacy; $('old-recovery-wrap').hidden=!current.vault.records.recovery;
    $('backup-panel').parentElement.hidden=legacy;
    $('account-alias').value = current.name;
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
    $('backup-panel').open = false; clearPassword();
    $('recovery-note').hidden = !!current.vault.records.recovery;
    for (const role of ['signing', 'recovery']) if (current.vault.records[role]) {
      const button = el('button', tr(role === 'signing' ? 'Download signing backup' : 'Download recovery backup'));
      button.onclick = async () => {
        button.disabled = true;
        try {
          const guard = () => { if (closed || token !== revision || selected?.key !== current.key) throw Error('Account changed. Start again.'); };
          const record = await keyringCall('export',{owner:current.owner,role}); guard();
          const url = URL.createObjectURL(new Blob([JSON.stringify(record)], { type: 'application/json' }));
          const a = el('a'); a.href = url; a.download = `pqcauth-${role}-${current.owner}.json`; a.click();
          setTimeout(() => URL.revokeObjectURL(url), 5000);
          message('Backup download requested. Keep the file and password separately.');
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
  async function refresh() {
    invalidate(); const token = revision;
    try {
      const saved = await chrome.storage.local.get(null);
      if (closed || token !== revision) return;
      entries = saved; accounts = savedAccounts(saved); selected = selectedAccount(accounts, selected?.key || saved[selectionKey]); render();
    } catch { if (token === revision) message('Could not load saved accounts. Reopen the extension.'); }
  }
  gate=mountKeyring($('keyring-host'),()=>{invalidate();render();refresh();});
  setupLanguage(document, localStorage, navigator.language, () => { invalidate(); gate.render(); render(); });
  $('choose-account').onclick = () => {
    const open = $('account-picker').hidden; $('account-picker').hidden = !open;
    $('choose-account').setAttribute('aria-expanded', String(open));
    if (open) { $('account-search').value = ''; picker(); $('account-search').focus(); }
  };
  $('account-search').oninput = picker;
  $('account-picker').onkeydown = event => { if (event.key === 'Escape') { $('account-picker').hidden = true; $('choose-account').setAttribute('aria-expanded', 'false'); $('choose-account').focus(); } };
  $('copy-address').onclick = async () => {
    const token = revision;
    try { await navigator.clipboard.writeText(selected.owner); if (token === revision) message('Address copied.'); }
    catch { if (token === revision) message('Copy failed. Select and copy the address above.'); }
  };
  $('add-account').onclick = () => { $('add-help').hidden = !$('add-help').hidden; $('add-account').setAttribute('aria-expanded', String(!$('add-help').hidden)); };
  if (manager) {
    $('convert-account').onclick=async()=>{
      const current=selected,token=revision; if(!current)return;
      $('convert-account').disabled=true;message('Converting this account…');
      try{await keyringCall('migrate',{owner:current.owner,password:$('old-account-password').value,recoveryPassword:$('old-recovery-password').value});clearPassword();await refresh();if(selected?.key===current.key)message('This account now uses your signer password.');}
      catch(e){if(token===revision)message(e.message);clearPassword();await gate.refresh();}finally{$('convert-account').disabled=false;}
    };
    $('generate-signer-password').onclick=()=>{$('new-signer-password').value=generateStrongPassword();$('new-signer-password').type='text';$('confirm-signer-password').value='';};
    $('change-signer-password').onclick=async()=>{
      $('change-signer-password').disabled=true;
      try{await keyringCall('changePassword',{oldPassword:$('old-signer-password').value,password:$('new-signer-password').value,confirm:$('confirm-signer-password').value});clearPassword();await gate.refresh();message('Signer password changed. Existing backup files still need their original passwords.');}
      catch(e){clearPassword();message(e.message);}finally{$('change-signer-password').disabled=false;}
    };
    $('back').onclick = () => { invalidate(); location.assign('popup.html'); };
    $('save-name').onclick = async () => {
      if (!selected) return;
      const current = selected, token = revision;
      try {
        const name = accountName($('account-alias').value);
        await chrome.storage.local.set({ [nameKey(current.owner)]: name });
        if (selected?.key === current.key && !closed) { await refresh(); if (selected?.key === current.key && !closed) message('Account name saved on this device.'); }
      } catch (e) { if (token === revision) message(e.message); }
    };
  } else $('manage').onclick = () => { invalidate(); location.assign('manager.html'); };
  window.addEventListener('pagehide', () => { closed = true; invalidate(); });
  // Reread account metadata when setup or a different popup changes storage.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (!closed && area === 'local' && Object.keys(changes).some(k => k.startsWith('vault:') || k.startsWith('grant:') || k.startsWith('ui:account-name:'))) refresh();
  });
  refresh();
}
