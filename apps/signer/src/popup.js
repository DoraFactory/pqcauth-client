import {setupLanguage,translate} from '../../playground/i18n.js';
const $=id=>document.getElementById(id),tr=s=>translate(s,document.documentElement.lang);
setupLanguage(document,localStorage,navigator.language,render);
$('manage').onclick=()=>location.assign('manager.html');
async function render(){
  try{
    const saved=await chrome.storage.local.get(null);
    const accounts=Object.entries(saved).filter(([key,v])=>key.startsWith('vault:')&&v?.owner&&v?.records?.signing).map(([,v])=>v.owner);
    $('accounts').replaceChildren();$('empty').hidden=accounts.length!==0;$('next-step').hidden=!accounts.length;
    for(const owner of accounts){
      const card=document.createElement('div');card.className='popup-account';
      const address=document.createElement('code');address.textContent=owner;address.title=owner;
      const state=document.createElement('small');state.className='key-saved';state.textContent=tr('Key saved in this extension');card.append(state,address);$('accounts').append(card);
    }
  }catch(e){$('status').textContent=e.message;}
}
render();
