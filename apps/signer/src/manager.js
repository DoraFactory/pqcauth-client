import {setupLanguage,translate} from '../../playground/i18n.js';
import {unlock,erase} from './vault.js';
const tr=s=>translate(s,document.documentElement.lang);
setupLanguage(document,localStorage,navigator.language,render);
document.getElementById('back').onclick=()=>location.assign('popup.html');
async function render(){
  const entries=await chrome.storage.local.get(null);
  const accounts=document.getElementById('accounts'),grants=document.getElementById('grants');accounts.replaceChildren();grants.replaceChildren();
  for(const [key,v] of Object.entries(entries)){
    if(key.startsWith('vault:')){
      const card=document.createElement('section'),address=document.createElement('code'),text=document.createElement('p');address.textContent=v.owner;text.textContent=tr('Encrypted key saved');card.append(address,text);
      const backup=document.createElement('details'),summary=document.createElement('summary');summary.textContent=tr('Export backup');backup.append(summary);card.append(backup);
      const hint=document.createElement('p');hint.textContent=tr('Enter your backup password to download an encrypted copy.');backup.append(hint);
      // Export only after explicit password entry in the extension's own page.
      const password=document.createElement('input');password.type='password';password.autocomplete='off';password.placeholder=tr('Backup password');password.setAttribute('aria-label',tr('Backup password'));backup.append(password);
      for(const role of ['signing','recovery'])if(v.records[role]){
        const button=document.createElement('button');button.textContent=tr(role==='signing'?'Download signing backup':'Download recovery backup');
        button.onclick=async()=>{button.disabled=true;try{const keys=await unlock(v.records[role],password.value,v.owner,role);erase(keys);const url=URL.createObjectURL(new Blob([JSON.stringify(v.records[role])],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download=`pqcauth-${role}-${v.owner}.json`;a.click();document.getElementById('status').textContent=tr('Backup download requested. Keep the file and password separately.');setTimeout(()=>URL.revokeObjectURL(url),5000);}catch(e){document.getElementById('status').textContent=e.message;}finally{password.value='';button.disabled=false;}};backup.append(button);
      }accounts.append(card);
    }else if(key.startsWith('grant:')){
      const card=document.createElement('section'),label=document.createElement('code'),button=document.createElement('button');const grant=key.slice(6),separator=grant.indexOf(':dora');label.textContent=separator<0?grant:grant.slice(0,separator)+'\n'+grant.slice(separator+1);button.textContent=tr('Disconnect');button.onclick=async()=>{await chrome.storage.local.remove(key);await render();};card.append(label,button);grants.append(card);
    }
  }
  if(!accounts.children.length){const empty=document.createElement('div');empty.className='manager-empty';empty.textContent=tr('No keys saved yet. Create or import a key in the extension when Explorer requests a connection.');accounts.append(empty);}
  if(!grants.children.length){const empty=document.createElement('div');empty.className='manager-empty';empty.textContent=tr('No websites connected.');grants.append(empty);}
}
render();
