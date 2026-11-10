import { setupLanguage,uiText,translate } from '../../playground/i18n.js';
import { SignerChain } from '@dorafactory/pqcauth-sdk/signer-chain';
import { SIGNER_NETWORK as N } from '@dorafactory/pqcauth-sdk/signer-config';
import { b64,sha256,unb64 } from '@dorafactory/pqcauth-core/bytes';
import { formatDora } from '@dorafactory/pqcauth-sdk';
import { generateVault,verifyBackup,importBackup,vaultKey,unlock,erase } from './vault.js';
import { registeredKeys,prepare,approve } from './engine.js';
const $=id=>document.getElementById(id),chain=new SignerChain(),id=location.hash.slice(1);
let ctx,vault,state,onChain,prepared,busy=true,restoring=false,finished=false;
const tr=s=>translate(s,document.documentElement.lang),status=s=>uiText('status',s);
setupLanguage(document,localStorage,navigator.language,()=>render());
const send=(op,extra={})=>new Promise((resolve,reject)=>chrome.runtime.sendMessage({op,id,...extra},r=>chrome.runtime.lastError||!r?.ok?reject(Error(r?.error||'Signer request closed or expired')):resolve(r.result)));
const guard=async()=>{if(finished)throw Error('Request closed');await send('alive');};
const discard=()=>{erase(prepared?.signing);prepared=null;$('password').value='';};
window.addEventListener('pagehide',()=>{finished=true;discard();});
const pulse=setInterval(()=>{if(ctx&&!finished)guard().catch(()=>{finished=true;discard();status('Request closed or expired. Return to the website to start again.');render();});},20000);
function render(){
  if(!ctx)return;
  $('context').textContent=ctx.origin+'\n'+N.chainId+'\n'+ctx.request.args.owner;
  for(const b of document.querySelectorAll('button:not([data-language])'))b.disabled=busy||finished;
  $('reject').disabled=finished;
  const connecting=ctx.request.method==='connect';
  const labels={register:'Enable PQC protection',transfer:'Test a dual-signature transfer',disable:'Turn off protection',enable:'Re-enable protection'};
  uiText('operation-intent',connecting?'The website will receive public account details only. Every signature requires a separate approval.':labels[ctx.request.args.kind]);
  $('setup').hidden=!connecting;$('prepare').hidden=connecting||!!prepared;
  $('approve').hidden=!prepared;$('review-card').hidden=!prepared;
  $('new').hidden=!!vault||restoring||!!onChain;
  $('backups').hidden=!connecting||(!vault&&!restoring&&!onChain)||ready();
  $('password-wrap').hidden=!!prepared||finished;
  $('continue').hidden=!connecting||!ready();
  if(connecting){
    uiText('title',ready()?'Approve this account connection':'Set up your PQC signer');
    const role=backupRole();
    uiText('backup-step',role==='signing'?'Step 1 of 2: save and check your signing backup.':'Step 2 of 2: save and check your recovery backup.');
    if(onChain&&!vault?.records.signing)uiText('backup-step','Import the signing backup for your registered account.');
    $('download').hidden=!vault?.records[role];
  }else uiText('title',prepared?'Review your operation':'Unlock your PQC key');
}
function ready(){return !!vault?.records.signing&&!!vault.signingPublicKey&&!!vault.recoveryPublicKey&&(onChain?true:!!vault.verified.signing&&!!vault.verified.recovery);}
function backupRole(){return !vault?.verified.signing?'signing':'recovery';}
async function updateVault(change){
  return navigator.locks.request(vaultKey(ctx.request.args.owner),async()=>{
    await guard();const current=(await chrome.storage.local.get(vaultKey(ctx.request.args.owner)))[vaultKey(ctx.request.args.owner)]||null;
    const next=await change(current);await guard();
    await chrome.storage.local.set({[vaultKey(ctx.request.args.owner)]:next});vault=next;return next;
  });
}
async function run(task){if(busy||finished)return;busy=true;render();try{await task();}catch(e){discard();status(e.message);}finally{busy=false;render();}}
$('generate').onclick=()=>run(async()=>{
  status('Creating and encrypting your two backups');
  if((await chain.snapshot(ctx.request.args.owner)).policy)throw Error('Account is already registered. Import its backup.');
  await updateVault(async current=>{if(current)throw Error('Keys already exist; overwrite refused');return generateVault(ctx.request.args.owner,$('password').value);});
  status('Save the first file, then select it to check that it opens.');
});
$('restore').onclick=()=>{restoring=true;render();};
$('download').onclick=()=>run(async()=>{
  const role=backupRole(),record=vault.records[role];
  const keys=await unlock(record,$('password').value,vault.owner,role);erase(keys);await guard();
  const url=URL.createObjectURL(new Blob([JSON.stringify(record,null,2)],{type:'application/json'}));
  const a=document.createElement('a');a.href=url;a.download=`pqcauth-${role}-${vault.owner}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),5000);
  status('Select the file you just saved to check that it can be restored.');
});
$('verify').onclick=()=>{$('file').value='';$('file').click();};
$('file').onchange=()=>run(async()=>{
  const file=$('file').files[0];if(!file)return;if(file.size>10000)throw Error('Backup file is too large');
  const record=JSON.parse(await file.text()),role=backupRole();
  status('Checking your backup file');
  await updateVault(async current=>current?.records[role]?verifyBackup(current,record,$('password').value,role):importBackup(current,record,$('password').value,ctx.request.args.owner,role,onChain));
  $('file').value='';status(ready()?'Your backup is ready. Approve the connection to continue.':'First backup checked. Save and check the recovery file next.');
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
  const descriptions={register:'Enable protection for this account. Future transactions require PQC and Keplr signatures. No transfer; network fee only.',transfer:'Transfer 0.001 test DORA to your own account.',disable:'Turn off PQC protection. After activation, Keplr alone can authorize ordinary transactions. Keys and registration are retained.',enable:'Re-enable PQC protection using the registered keys. No transfer; network fee only.'};
  $('review').textContent=tr(descriptions[d.kind])+'\n\n'+tr('Network fee')+': '+formatDora(d.feeAmount)+' DORA\n'+tr('Valid through block')+': '+d.timeoutHeight+'\n\n'+tr('After this approval, confirm the same operation in Keplr.');
  $('fingerprints').textContent='Signing SHA-256: '+await sha256(unb64(d.signingPublicKey))+'\nRecovery SHA-256: '+await sha256(unb64(d.recoveryPublicKey));
  status('Review the operation and fee before approving.');
});
$('approve').onclick=()=>run(async()=>{status('Checking the latest state and signing');const result=await approve(chain,prepared,guard);await send('finish',{result});finished=true;discard();clearInterval(pulse);window.close();});
$('reject').onclick=async()=>{finished=true;discard();await send('reject').catch(()=>{});window.close();};
(async()=>{
  try{
    for(let i=0;i<10;i++){try{ctx=await send('context');break;}catch(e){if(i===9)throw e;await new Promise(r=>setTimeout(r,100));}}
    render();status('Checking the network and account');
    state=await chain.snapshot(ctx.request.args.owner);await guard();onChain=await registeredKeys(chain,ctx.request.args.owner,state.policy);await guard();
    vault=(await chrome.storage.local.get(vaultKey(ctx.request.args.owner)))[vaultKey(ctx.request.args.owner)]||null;
    if(onChain&&vault&&(onChain.signingPublicKey!==vault.signingPublicKey||onChain.recoveryPublicKey!==vault.recoveryPublicKey))throw Error('Saved keys differ from the chain. Use the matching signer account.');
    if(vault&&pruneRecoveryDraft(vault,onChain,state.policy?.policy)!==vault)await updateVault(async v=>pruneRecoveryDraft(v,onChain,state.policy?.policy));
    if(ctx.request.method==='sign'&&!vault)throw Error('Connect and import or create your PQC key first');
    busy=false;status('');render();
  }catch(e){finished=true;discard();status(e.message);render();$('reject').disabled=false;}
})();
