import {renderExplorerReview} from './review-ui.js';
import {reviewMessages} from '@dorafactory/pqcauth-sdk/explorer-messages';
import { setupLanguage,uiText,translate } from '../../playground/i18n.js';
import { assessPassword, assertStrongPassword, generateStrongPassword } from '@dorafactory/pqcauth-core/password';
import { SignerChain } from '@dorafactory/pqcauth-sdk/signer-chain';
import { SIGNER_NETWORK as N } from '@dorafactory/pqcauth-sdk/signer-config';
import { b64,sha256,unb64 } from '@dorafactory/pqcauth-core/bytes';
import { formatDora } from '@dorafactory/pqcauth-sdk';
import { generateVault,verifyBackup,importBackup,vaultKey,unlock,erase,pruneRecoveryDraft } from './vault.js';
import { registeredKeys,prepare,approve } from './engine.js';
const $=id=>document.getElementById(id),chain=new SignerChain(),id=location.hash.slice(1);
let ctx,vault,state,onChain,prepared,busy=true,restoring=false,finished=false,stagedBackup=null,setupMode=null;
const tr=s=>translate(s,document.documentElement.lang);
function status(message,severity="info"){
  $('feedback').className='request-feedback feedback-'+severity;
  uiText('feedback-title',severity==='error'?'Unable to continue':busy?'Working on your request':'Next step');
  uiText('status',message);
  $('feedback').hidden=!message;
  if(message&&severity==='error')$('feedback').scrollIntoView?.({block:'nearest',behavior:'smooth'});
  $('status-spinner').hidden=!message||!busy||finished;
}
setupLanguage(document,localStorage,navigator.language,()=>render());
const send=(op,extra={})=>new Promise((resolve,reject)=>chrome.runtime.sendMessage({op,id,...extra},r=>chrome.runtime.lastError||!r?.ok?reject(Error(r?.error||'Signer request closed or expired')):resolve(r.result)));
const guard=async()=>{if(finished)throw Error('Request closed');await send('alive');};
const discard=()=>{erase(prepared?.signing);prepared=null;$('password').value='';$('password-confirm').value='';$('password').type='password';if(finished)stagedBackup=null;};
window.addEventListener('pagehide',()=>{finished=true;discard();});
const pulse=setInterval(()=>{if(ctx&&!finished)guard().catch(()=>{finished=true;discard();status('Request closed or expired. Return to the website to start again.');render();});},20000);
function render(){
  if(!ctx)return;
  uiText('feedback-title',$('feedback').className?.includes('feedback-error')?'Unable to continue':busy&&!finished?'Working on your request':'Next step');
  $('site-origin').textContent=ctx.origin;
  $('request-network').textContent=N.chainId;
  $('request-owner').textContent=ctx.request.args.owner;
  $('status-spinner').hidden=!busy||finished||!$('status').textContent;
  for(const b of document.querySelectorAll('button:not([data-language])'))b.disabled=busy||finished;
  $('reject').disabled=finished;
  const connecting=ctx.request.method==='connect';
  const labels={register:'Enable PQC protection',send:'Send DORA',delegate:'Stake DORA',explorer:'Review Explorer transaction',transfer:'Test a dual-signature transfer',disable:'Turn off protection',enable:'Re-enable protection'};
  uiText('request-kind',connecting?'CONNECTION REQUEST':'SIGNATURE REQUEST');
  uiText('operation-intent',connecting?'Share your public account with this website. Each signature still needs your approval.':labels[ctx.request.args.kind]);
  const importing=needsImport(),choosing=choosingSetup(),creating=creatingNew();
  const backingUp=connecting&&!!state&&!ready()&&!importing&&!choosing&&!creating&&!finished;
  $('setup-choice').hidden=!choosing;
  $('site-context').hidden=creating||backingUp;
  $('back').hidden=!connecting||!!vault||!!onChain||!setupMode||finished;
  $('reject').hidden=!$('back').hidden;
  $('generate').hidden=!creating;
  $('setup-progress').hidden=!connecting||!state||!!onChain||finished;
  $('request-kind').hidden=!$('setup-progress').hidden;
  uiText('setup-progress',choosing?'1 / 3 · Choose a setup method':creating||importing?'2 / 3 · Prepare your key':'3 / 3 · Back up and connect');
  $('import-backup').hidden=!importing;
  uiText('import-heading',backupRole()==='signing'?'1. Select your signing backup':'1. Select your recovery backup');
  $('import-filename').textContent=stagedBackup?.name||'';
  $('import-filename').hidden=!stagedBackup;
  $('import-confirm').hidden=!importing||!stagedBackup;
  $('import-confirm').disabled=busy||finished||!stagedBackup||!$('password').value;
  $('setup').hidden=!backingUp;$('prepare').hidden=connecting||!!prepared;
  $('approve').hidden=!prepared;$('review-card').hidden=!prepared;
  if(prepared?.plan.kind==='explorer')renderExplorerReview(document,$('explorer-review'),prepared.plan,tr);
  $('backups').hidden=!connecting||(!vault&&!restoring&&!onChain)||ready();
  $('password-wrap').hidden=!!prepared||finished||!state||choosing||(importing&&!stagedBackup)||(backingUp&&!!$('password').value);
  const savedKey=!!vault?.records.signing;
  uiText('password-label',importing?'2. Enter the backup password':savedKey?'Unlock password':onChain||restoring?'Backup password':'Unlock password');
  uiText('password-help',importing?'Enter the original password for this file. You are not setting a new password.':savedKey?'Your key is saved here. Enter your password to connect.':onChain||restoring?'Use the password you set when saving this backup.':'Use 20–128 characters. A generated password is recommended.');
  $('continue').hidden=!connecting||!ready();
  $('password-tools').hidden=!creatingNew();
  if(!creatingNew()){$('password').type='password';$('password-confirm').value='';}
  passwordGuidance();
  if(connecting){
    uiText('title',!state?'Connect your account':finished?'Connection unavailable':choosing?'Set up PQC protection':creating?'Set your unlock password':importing?'Import your backup':ready()?'Connect your account':'Save your backups');
    uiText('operation-intent',choosing?'First time here? Create a key. Already have a backup? Import it.':creating?'This password unlocks your PQC key. Your Keplr password stays separate.':backingUp?'Keep these files so you can restore access if this browser is lost.':ready()&&!onChain?'Your backups are ready. Connect, then return to the website to enable protection.':importing?'Restore your existing key using its encrypted backup.':'Share your public account with this website. Each signature still needs your approval.');
    uiText('continue',savedKey&&onChain?'Unlock and connect':'Connect account');
    const role=backupRole();
    uiText('backup-heading',role==='signing'?'Signing backup':'Recovery backup');
    uiText('backup-purpose',role==='signing'?'Use this file to restore your everyday signing key.':'Keep this file separately. It lets you replace a lost signing key.');
    uiText('backup-step',role==='signing'?'Step 1 of 2: save and check your signing backup.':'Step 2 of 2: save and check your recovery backup.');
    if(onChain&&!vault?.records.signing)uiText('backup-step','Import the signing backup for your registered account.');
    $('download').hidden=!vault?.records[role];
  }else uiText('title',prepared?'Review your operation':'Unlock your PQC key');
}
function needsImport(){return ctx?.request.method==='connect'&&!!state&&!finished&&!ready()&&!!(onChain||restoring||vault)&&!vault?.records[backupRole()];}
function choosingSetup(){return ctx?.request.method==='connect'&&!!state&&!vault&&!onChain&&!setupMode&&!finished;}
function creatingNew(){return ctx?.request.method==='connect'&&!!state&&!vault&&!onChain&&setupMode==='create'&&!finished;}
function chooseMode(mode){if(busy||finished||vault||onChain)return;discard();stagedBackup=null;setupMode=mode;restoring=mode==='import';status('');render();}
$('choose-create').onclick=()=>chooseMode('create');
$('back').onclick=()=>chooseMode(null);
function passwordGuidance(){
  if(!creatingNew())return;
  const password=$('password').value;
  $('password-strength').hidden=!password;
  const strength=assessPassword(password,ctx.request.args.owner);
  uiText('password-strength',password?strength.reason:'Generate a password, or enter one from your password manager.');
  uiText('password-show',$('password').type==='text'?'Hide password':'Show password');
  $('generate').disabled=busy||!strength.ok||password!==$('password-confirm').value;
}
$('password').oninput=()=>{passwordGuidance();$('import-confirm').disabled=busy||finished||!stagedBackup||!$('password').value;};
$('password-confirm').oninput=passwordGuidance;
$('password-show').onclick=()=>{if(!creatingNew()||busy)return;$('password').type=$('password').type==='text'?'password':'text';passwordGuidance();};
$('password-generate').onclick=()=>{
  if(!creatingNew()||busy)return;
  $('password').value=generateStrongPassword();$('password').type='text';$('password-confirm').value='';
  status('');passwordGuidance();
};
function ready(){return !!vault?.records.signing&&!!vault.signingPublicKey&&!!vault.recoveryPublicKey&&(onChain?true:!!vault.verified.signing&&!!vault.verified.recovery);}
function backupRole(){return !vault?.verified.signing?'signing':'recovery';}
async function updateVault(change){
  return navigator.locks.request(vaultKey(ctx.request.args.owner),async()=>{
    await guard();const current=(await chrome.storage.local.get(vaultKey(ctx.request.args.owner)))[vaultKey(ctx.request.args.owner)]||null;
    const next=await change(current);await guard();
    await chrome.storage.local.set({[vaultKey(ctx.request.args.owner)]:next});vault=next;return next;
  });
}
async function run(task){if(busy||finished)return;busy=true;render();try{await task();}catch(e){discard();status(e.message,"error");}finally{busy=false;render();}}
$('generate').onclick=()=>run(async()=>{
  if(!creatingNew())throw Error('Choose to create a new key first.');
  assertStrongPassword($('password').value,ctx.request.args.owner);
  if($('password').value!==$('password-confirm').value)throw Error('Passwords do not match. Enter the same password again.');
  status('Creating and encrypting your two backups');
  if((await chain.snapshot(ctx.request.args.owner)).policy)throw Error('Account is already registered. Import its backup.');
  await updateVault(async current=>{if(current)throw Error('Keys already exist; overwrite refused');return generateVault(ctx.request.args.owner,$('password').value);});
  status('Save the first file, then select it to check that it opens.');
});
$('restore').onclick=()=>chooseMode('import');
$('download').onclick=()=>run(async()=>{
  const role=backupRole(),record=vault.records[role];
  const keys=await unlock(record,$('password').value,vault.owner,role);erase(keys);await guard();
  const url=URL.createObjectURL(new Blob([JSON.stringify(record,null,2)],{type:'application/json'}));
  const a=document.createElement('a');a.href=url;a.download=`pqcauth-${role}-${vault.owner}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),5000);
  status('Select the file you just saved to check that it can be restored.');
});
$('verify').onclick=()=>{$('file').value='';$('file').click();};
$('import-select').onclick=$('verify').onclick;
$('file').onchange=()=>run(async()=>{
  const file=$('file').files[0];if(!file)return;
  const importing=needsImport();
  if(importing){stagedBackup=null;discard();status('');}
  if(file.size>10000)throw Error('Backup file is too large');
  const record=JSON.parse(await file.text()),role=backupRole();
  if(importing){
    await guard();
    if(record?.v!==2||record.kdf!=='PBKDF2-SHA256-600000'||record.owner!==ctx.request.args.owner||record.chain_id!==N.chainId||record.network_id!==N.networkId||record.role!==role)throw Error('Backup format, network, account, or key role mismatch');
    stagedBackup={record,name:file.name};$('file').value='';
    render();$('password').focus();return;
  }
  status('Checking your backup file');
  await updateVault(async current=>current?.records[role]?verifyBackup(current,record,$('password').value,role):importBackup(current,record,$('password').value,ctx.request.args.owner,role,onChain));
  $('file').value='';status(ready()?'Your backup is ready. Approve the connection to continue.':'First backup checked. Save and check the recovery file next.');
});
$('import-confirm').onclick=()=>run(async()=>{
  if(!needsImport()||!stagedBackup||!$('password').value)throw Error('Select a backup and enter its original password.');
  status('Decrypting and checking your backup…');
  const {record}=stagedBackup,role=backupRole();
  await updateVault(current=>importBackup(current,record,$('password').value,ctx.request.args.owner,role,onChain));
  stagedBackup=null;
  status(ready()?'Key imported. You can now connect this account.':'Signing key imported. Select your recovery backup next.');
});
$('continue').onclick=()=>run(async()=>{
  await guard();const current=await chain.snapshot(ctx.request.args.owner),keys=await registeredKeys(chain,ctx.request.args.owner,current.policy);
  if(keys&&(keys.signingPublicKey!==vault.signingPublicKey||keys.recoveryPublicKey!==vault.recoveryPublicKey))throw Error('Stored keys do not match the registered account');
  if(!keys&&(!vault.verified.signing||!vault.verified.recovery))throw Error('Save and verify both backups first');
  const signing=await unlock(vault.records.signing,$('password').value,vault.owner,'signing');
  try{if(b64(signing.publicKey)!==vault.signingPublicKey)throw Error('Signing key mismatch');}finally{erase(signing);}
  // Recovery drafts are removed only after independently matching both registered keys.
  if(keys&&current.policy.policy.self_enforced&&BigInt(current.policy.policy.pending_effective_height||0)===0n&&vault.verified.signing&&vault.verified.recovery&&vault.records.recovery)await updateVault(async v=>({...v,records:{signing:v.records.signing}}));
  await send('finish');finished=true;discard();clearInterval(pulse);window.close();
});
$('prepare').onclick=()=>run(async()=>{
  prepared=await prepare(chain,ctx.request.args,vault,$('password').value,status,guard);$('password').value='';
  const d=prepared.plan;
  const descriptions={explorer:d.kind==='explorer'?reviewMessages(d.messages,d.owner,tr)+(d.memo?'\n\n'+tr('Memo')+': '+d.memo:''):'',register:'Enable protection for this account. Future transactions require PQC and Keplr signatures. No transfer; network fee only.',transfer:'Transfer 0.001 test DORA to your own account.',disable:'Turn off PQC protection. After activation, Keplr alone can authorize ordinary transactions. Keys and registration are retained.',enable:'Re-enable PQC protection using the registered keys. No transfer; network fee only.'};
  const movement=['send','delegate'].includes(d.kind);
  $('movement-review').hidden=!movement;
  if(movement){
    uiText('movement-label',d.kind==='delegate'?'Stake DORA':'Send DORA');
    $('movement-amount').textContent=formatDora(d.amount)+' DORA';
    uiText('destination-label',d.kind==='delegate'?'Validator address':'Recipient');
    $('destination-address').textContent=d.kind==='delegate'?d.validator:d.recipient;
    $('movement-fee').textContent=formatDora(d.feeAmount)+' DORA';
  }
  $('explorer-review').hidden=d.kind!=='explorer';
  $('review').hidden=d.kind==='explorer';
  $('review').textContent=(movement?(d.memo?tr('Memo')+': '+d.memo+'\n':''):(d.kind==='explorer'?descriptions.explorer:tr(descriptions[d.kind]))+'\n\n'+tr('Network fee')+': '+formatDora(d.feeAmount)+' DORA\n')+tr('Valid through block')+': '+d.timeoutHeight+'\n\n'+tr('After this approval, confirm the same operation in Keplr.');
  $('fingerprints').textContent='Signing SHA-256: '+await sha256(unb64(d.signingPublicKey))+'\nRecovery SHA-256: '+await sha256(unb64(d.recoveryPublicKey));
  status('');
});
$('approve').onclick=()=>run(async()=>{status('Checking the latest state and signing');const result=await approve(chain,prepared,guard);await send('finish',{result});finished=true;discard();clearInterval(pulse);window.close();});
$('reject').onclick=async()=>{finished=true;discard();await send('reject').catch(()=>{});window.close();};
(async()=>{
  try{
    for(let i=0;i<10;i++){try{ctx=await send('context');break;}catch(e){if(i===9)throw e;await new Promise(r=>setTimeout(r,100));}}
    render();status('Checking account status…');
    state=await chain.snapshot(ctx.request.args.owner);await guard();onChain=await registeredKeys(chain,ctx.request.args.owner,state.policy);await guard();
    vault=(await chrome.storage.local.get(vaultKey(ctx.request.args.owner)))[vaultKey(ctx.request.args.owner)]||null;
    if(onChain&&vault&&(onChain.signingPublicKey!==vault.signingPublicKey||onChain.recoveryPublicKey!==vault.recoveryPublicKey))throw Error('Saved keys differ from the chain. Use the matching signer account.');
    if(vault&&pruneRecoveryDraft(vault,onChain,state.policy?.policy)!==vault)await updateVault(async v=>pruneRecoveryDraft(v,onChain,state.policy?.policy));
    if(ctx.request.method==='sign'&&!vault)throw Error('Connect and import or create your PQC key first');
    busy=false;status('');render();
  }catch(e){finished=true;discard();status(e.message,"error");render();$('reject').disabled=false;}
})();
