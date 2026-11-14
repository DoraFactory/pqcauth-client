import { accountName, nameKey } from './accounts.js';
import { renderExplorerReview } from './review-ui.js';
import { setupLanguage,uiText,translate } from '../../playground/i18n.js';
import { SignerChain } from '@dorafactory/pqcauth-sdk/signer-chain';
import { SIGNER_NETWORK as N } from '@dorafactory/pqcauth-sdk/signer-config';
import { sha256,unb64 } from '@dorafactory/pqcauth-core/bytes';
import { formatDora } from '@dorafactory/pqcauth-sdk';
import { vaultKey } from './vault.js';
import { registeredKeys } from './engine.js';
import { keyringCall } from './keyring-client.js';
import { mountKeyring } from './keyring-ui.js';
const $=id=>document.getElementById(id),chain=new SignerChain(),id=location.hash.slice(1);
let ctx,vault,state,onChain,prepared,requestedName='',busy=true,finished=false,stagedBackup=null,restoring=false,accountChecked=false,loadFailed=false;
const tr=s=>translate(s,document.documentElement.lang);
const send=(op)=>new Promise((resolve,reject)=>chrome.runtime.sendMessage({op,id},r=>chrome.runtime.lastError||!r?.ok?reject(Error(r?.error||'Signer request closed or expired')):resolve(r.result)));
const call=(action,args={})=>keyringCall(action,args,id);
const guard=async()=>{if(finished)throw Error('Request closed');await send('alive');};
function clearInputs(){for(const n of ['password','legacy-password','legacy-recovery-password'])$(n).value='';}
function discard(){prepared=null;clearInputs();}
function status(message,error=false){
  $('feedback').className='request-feedback feedback-'+(error?'error':'info');
  uiText('feedback-title',error?'Unable to continue':busy?'Working on your request':'Next step');uiText('status',message);
  $('feedback').hidden=!message;$('status-spinner').hidden=!message||!busy||finished;
}
const gate=mountKeyring($('keyring-host'),s=>{discard();render();},{accountState:'loading'});
setupLanguage(document,localStorage,navigator.language,()=>{clearInputs();gate.render();render();});
window.addEventListener('pagehide',()=>{finished=true;discard();stagedBackup=null;});
const pulse=setInterval(()=>{if(ctx&&!finished)guard().catch(()=>{finished=true;discard();status('Request closed or expired. Return to the website to start again.',true);render();});},20000);
const legacy=()=>!!vault?.records.signing&&vault.records.signing.v!==3;
const ready=()=>!!vault?.records.signing&&!!vault.signingPublicKey&&!!vault.recoveryPublicKey&&(onChain||vault.verified.signing&&vault.verified.recovery);
const backupRole=()=>!vault?.verified.signing?'signing':'recovery';
const importing=()=>ctx?.request.method==='connect'&&!legacy()&&!ready()&&!!(onChain||restoring||vault)&&!vault?.records[backupRole()];
function render(){
  if(!ctx)return;
  $('site-origin').textContent=ctx.origin;$('request-network').textContent=N.chainId;$('request-owner').textContent=ctx.request.args.owner;
  $('request-account-name').textContent=requestedName;$('request-account-name').hidden=!requestedName;
  const unlocked=gate.state().unlocked,connecting=ctx.request.method==='connect',convert=legacy();
  const choose=connecting&&accountChecked&&!vault&&!onChain&&!restoring;
  const backup=connecting&&!!state&&!!vault&&!convert&&!ready()&&!importing();
  uiText('request-kind',connecting?'CONNECTION REQUEST':'SIGNATURE REQUEST');
  uiText('title',!accountChecked?(loadFailed?'Check your account to continue':'Checking your account'):!unlocked&&vault?'Use your existing PQC key':!unlocked?(connecting?'Connect your account':'Review transaction'):convert?'Update this account':!state?'Connect your account':connecting?ready()?'Connect your account':choose?'Set up PQC protection':importing()?'Import your backup':'Save your backups':prepared?'Review your operation':'Review transaction');
  uiText('operation-intent',!accountChecked?'Checking saved keys and on-chain registration. This check does not sign or send a transaction.':!unlocked&&vault?'An encrypted key is already saved for this account. Continue with that key; no new key will be created.':!unlocked?'Unlock once to manage your accounts. Every signature still needs approval.':convert?'Convert the saved key to your signer password. Existing backups keep their original passwords.':connecting?ready()?'Share your public account with this website. Each signature still needs your approval.':choose?'First time here? Create a key. Already have a backup? Import it.':importing()?'Restore your existing key using its encrypted backup.':'Keep these files so you can restore access if this browser is lost.':'Check the account, operation and network fee before approving.');
  $('flow-wrap').hidden=!unlocked||finished||!accountChecked;
  $('legacy-conversion').hidden=!convert;$('legacy-recovery-wrap').hidden=!vault?.records.recovery;
  $('setup-choice').hidden=!choose;$('import-backup').hidden=!importing();$('backups').hidden=!backup;
  $('password-wrap').hidden=!stagedBackup;$('import-filename').hidden=!stagedBackup;$('import-filename').textContent=stagedBackup?.name||'';
  uiText('import-heading',backupRole()==='signing'?'1. Select your signing backup':'1. Select your recovery backup');
  uiText('backup-heading',backupRole()==='signing'?'Signing backup':'Recovery backup');
  uiText('backup-purpose',backupRole()==='signing'?'Use this file to restore your everyday signing key.':'Keep this file separately. It lets you replace a lost signing key.');
  uiText('backup-step',backupRole()==='signing'?'Step 1 of 2: save and check your signing backup.':'Step 2 of 2: save and check your recovery backup.');
  $('review-card').hidden=!prepared;
  if(prepared?.plan.kind==='explorer')renderExplorerReview(document,$('explorer-review'),prepared.plan,tr);
  const visible={convert:convert,back:restoring&&!vault&&!onChain,'import-confirm':importing()&&!!stagedBackup,continue:connecting&&ready()&&!convert,prepare:!connecting&&!prepared&&!convert&&!!state,approve:!!prepared};
  for(const [key,show] of Object.entries(visible)){$(key).hidden=!unlocked||finished||!accountChecked||!show;$(key).disabled=busy;}
  $('convert').disabled=busy||!$('legacy-password').value;
  $('import-confirm').disabled=busy||!$('password').value;
  for(const key of ['choose-create','restore','download','verify','import-select'])$(key).disabled=busy||finished;
  $('retry-load').hidden=!loadFailed||finished;$('retry-load').disabled=busy;
  $('reject').disabled=false;$('status-spinner').hidden=!busy||finished||!$('status').textContent;
}
async function run(task){if(busy||finished||!accountChecked)return;busy=true;render();try{await task();}catch(e){discard();await call('discard').catch(()=>{});status(e.message,true);await gate.refresh();}finally{busy=false;render();}}
$('password').oninput=$('legacy-password').oninput=render;
$('choose-create').onclick=()=>run(async()=>{if(!accountChecked||vault||onChain)throw Error('Existing keys must be reused. Creating replacement keys is not allowed.');status('Creating and encrypting your two backups');vault=await call('create');await guard();status('Save the first file, then select it to check that it opens.');});
$('restore').onclick=()=>{restoring=true;clearInputs();status('');render();};
$('back').onclick=()=>{restoring=false;stagedBackup=null;clearInputs();status('');render();};
$('convert').onclick=()=>run(async()=>{status('Converting this account…');vault=await call('migrate',{password:$('legacy-password').value,recoveryPassword:$('legacy-recovery-password').value});clearInputs();await guard();status('This account now uses your signer password.');});
$('download').onclick=()=>run(async()=>{
  const role=backupRole(),record=await call('export',{role});await guard();
  const url=URL.createObjectURL(new Blob([JSON.stringify(record,null,2)],{type:'application/json'}));
  const a=document.createElement('a');a.href=url;a.download=`pqcauth-${role}-${vault.owner}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),5000);
  status('Select the file you just saved to check that it can be restored.');
});
$('verify').onclick=$('import-select').onclick=()=>{$('file').value='';$('file').click();};
$('file').onchange=()=>run(async()=>{
  const file=$('file').files[0];if(!file)return;
  const restore=importing();if(restore){stagedBackup=null;clearInputs();}
  if(file.size>10000)throw Error('Backup file is too large');
  const record=JSON.parse(await file.text());await guard();
  if(record?.v!==2||record.kdf!=='PBKDF2-SHA256-600000'||record.owner!==ctx.request.args.owner||record.chain_id!==N.chainId||record.network_id!==N.networkId||record.role!==backupRole())throw Error('Backup format, network, account, or key role mismatch');
  if(restore){stagedBackup={record,name:file.name};$('file').value='';render();$('password').focus();return;}
  status('Checking your backup file');vault=await call('import',{record});await guard();$('file').value='';
  status(ready()?'Your backup is ready. Approve the connection to continue.':'First backup checked. Save and check the recovery file next.');
});
$('import-confirm').onclick=()=>run(async()=>{
  if(!importing()||!stagedBackup||!$('password').value)throw Error('Select a backup and enter its original password.');
  status('Decrypting and checking your backup…');vault=await call('import',{record:stagedBackup.record,password:$('password').value});clearInputs();stagedBackup=null;await guard();
  status(ready()?'Key imported. You can now connect this account.':'Signing key imported. Select your recovery backup next.');
});
$('continue').onclick=()=>run(async()=>{status('Checking account status…');await call('connect');finished=true;discard();clearInterval(pulse);window.close();});
$('prepare').onclick=()=>run(async()=>{
  status('Checking the account and estimating the network fee…');prepared=await call('prepare');await guard();const d=prepared.plan;
  const movement=['send','delegate'].includes(d.kind);$('movement-review').hidden=!movement;
  if(movement){uiText('movement-label',d.kind==='delegate'?'Stake DORA':'Send DORA');$('movement-amount').textContent=formatDora(d.amount)+' DORA';uiText('destination-label',d.kind==='delegate'?'Validator address':'Recipient');$('destination-address').textContent=d.kind==='delegate'?d.validator:d.recipient;$('movement-fee').textContent=formatDora(d.feeAmount)+' DORA';}
  $('explorer-review').hidden=d.kind!=='explorer';$('review').hidden=d.kind==='explorer';
  const descriptions={register:'Enable protection for this account. Future transactions require PQC and Keplr signatures. No transfer; network fee only.',transfer:'Transfer 0.001 test DORA to your own account.',disable:'Turn off PQC protection; no transfer; network fee only.',enable:'Re-enable PQC protection; no transfer; network fee only.'};
  $('review').textContent=(movement?'':tr(descriptions[d.kind]||'Review your operation')+'\n\n')+(d.memo?tr('Memo')+': '+d.memo+'\n':'')+tr('Network fee')+': '+formatDora(d.feeAmount)+' DORA\n'+tr('Valid through block')+': '+d.timeoutHeight+'\n\n'+tr('After this approval, confirm the same operation in Keplr.');
  $('fingerprints').textContent='Signing SHA-256: '+await sha256(unb64(d.signingPublicKey))+'\nRecovery SHA-256: '+await sha256(unb64(d.recoveryPublicKey));status('');
});
$('approve').onclick=()=>run(async()=>{status('Checking the latest state and signing');await call('approve');finished=true;discard();clearInterval(pulse);window.close();});
$('reject').onclick=async()=>{finished=true;discard();await send('reject').catch(()=>{});window.close();};
async function loadAccount(){
  busy=true;loadFailed=false;accountChecked=false;state=onChain=null;discard();stagedBackup=null;
  gate.setAccountState('loading');render();status('Checking account status…');
  try{
    if(!ctx)for(let i=0;i<10;i++){try{ctx=await send('context');break;}catch(e){if(i===9)throw e;await new Promise(r=>setTimeout(r,100));}}
    await guard();
    vault=(await chrome.storage.local.get(vaultKey(ctx.request.args.owner)))[vaultKey(ctx.request.args.owner)]||null;
    gate.setAccountState(vault?'saved':'loading');render();
    try{const key=nameKey(ctx.request.args.owner);requestedName=accountName((await chrome.storage.local.get(key))[key]||'');render();}catch{}
    const next=await chain.snapshot(ctx.request.args.owner);await guard();
    const keys=await registeredKeys(chain,ctx.request.args.owner,next.policy);await guard();
    vault=(await chrome.storage.local.get(vaultKey(ctx.request.args.owner)))[vaultKey(ctx.request.args.owner)]||null;
    if(keys&&vault&&(keys.signingPublicKey!==vault.signingPublicKey||keys.recoveryPublicKey!==vault.recoveryPublicKey))throw Error('Saved keys differ from the chain. Use the matching signer account.');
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
