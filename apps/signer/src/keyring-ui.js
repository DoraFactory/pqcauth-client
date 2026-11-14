import { keyringCall } from './keyring-client.js';
import { translate } from '../../playground/i18n.js';
import { assessPassword, generateStrongPassword } from '@dorafactory/pqcauth-core/password';

export function mountKeyring(host,onChange=()=>{},options={}){
  let state={exists:false,unlocked:false,loading:true},busy=false,closed=false,attempted=false,accountState=options.accountState||'none',loadError=false;
  const tr=s=>translate(s,document.documentElement.lang);
  const node=(tag,text)=>{const n=document.createElement(tag);if(text)n.textContent=tr(text);return n;};
  const bar=node('div');bar.className='keyring-bar';
  const badge=node('span'),lock=node('button','Lock signer');lock.type='button';bar.append(badge,lock);
  const panel=node('section');panel.className='keyring-gate';
  const symbol=node('div',options.wallet?'':'◇');symbol.className='keyring-symbol';symbol.setAttribute('aria-hidden','true');
  const title=node('h2'),help=node('p'),requirements=node('p'),match=node('p'),password=node('input'),confirm=node('input'),feedback=node('p'),strength=node('p');
  password.type=confirm.type='password';password.autocomplete='current-password';confirm.autocomplete='new-password';
  password.id='signer-password';confirm.id='signer-password-confirm';
  const label=node('label','Signer password');label.htmlFor=password.id;
  const confirmLabel=node('label','Confirm signer password');confirmLabel.htmlFor=confirm.id;
  const generate=node('button','Generate strong password');generate.type='button';
  const reveal=node('button','Show password');reveal.type='button';reveal.className='password-reveal';
  const tools=node('div');tools.className='password-actions';tools.append(generate,reveal);
  const retry=node('button','Retry');retry.type='button';retry.onclick=()=>refresh();
  const submit=node('button');submit.type='button';submit.className='primary';
  requirements.className='password-requirements';requirements.id='signer-password-requirements';
  strength.id='signer-password-strength';match.id='signer-password-match';match.className='keyring-strength';
  strength.setAttribute('aria-live','polite');match.setAttribute('aria-live','polite');
  password.setAttribute('aria-describedby',requirements.id+' '+strength.id);confirm.setAttribute('aria-describedby',match.id);
  feedback.className='keyring-feedback';feedback.setAttribute('role','status');strength.className='keyring-strength';
  panel.append(symbol,title,help,label,password,requirements,tools,strength,confirmLabel,confirm,match,feedback,submit,retry);host.append(bar,panel);
  function clear(){password.value='';confirm.value='';password.type=confirm.type='password';attempted=false;}
  function blocked(){return state.loading||loadError||state.recoveryRequired||accountState==='loading'||accountState==='error';}
  function render(){
    const waiting=state.loading||accountState==='loading',failed=loadError||accountState==='error',restore=state.recoveryRequired;
    const existing=accountState==='saved'||(!state.exists&&state.hasSavedKeys);
    host.setAttribute('data-keyring-state',state.loading?'loading':state.unlocked?'unlocked':state.exists?'locked':'setup');
    bar.hidden=state.loading||!state.exists;panel.hidden=!!state.unlocked;
    badge.textContent=tr(state.unlocked?'Signer unlocked':state.exists?'Signer locked':'First-time setup');lock.hidden=!state.unlocked;
    title.textContent=tr(waiting?'Checking existing keys…':failed?'Unable to check saved keys':restore?'Existing keys need recovery':state.exists?'Unlock your signer':existing?'Keep your existing PQC keys':accountState==='registered'?'Restore your registered key':'Create signer password');
    help.textContent=tr(waiting?'Checking this account before offering any setup options.':failed?'Saved-key status is unavailable. No new keys will be created.':restore?'Encrypted keys are present, but their signer keyring is missing. Reopen the original extension profile or restore from your encrypted backups. Do not create replacement keys.':state.exists?'One password unlocks all accounts in this signer.':existing?'Your PQC keys are already saved. Set one signer unlock password, then enter the old key password once to update their encryption. The keys and registered account stay the same.':accountState==='registered'?'This account already has registered PQC keys. Set a local unlock password, then import the matching signing backup. No new PQC key will be created.':'One password protects all PQC keys on this device.');
    label.textContent=tr(state.exists?'Signer password':'New signer password');confirmLabel.textContent=tr('Confirm signer password');generate.textContent=tr('Generate strong password');lock.textContent=tr('Lock signer');
    for(const e of [label,password,submit])e.hidden=blocked();
    for(const e of [confirmLabel,confirm,generate,strength,requirements,match])e.hidden=blocked()||state.exists;
    tools.hidden=blocked();retry.hidden=!loadError;retry.textContent=tr('Retry');
    requirements.textContent=tr('15–128 characters, including an English letter, a number and a symbol.');
    reveal.textContent=tr(password.type==='password'?'Show password':'Hide password');
    password.autocomplete=state.exists?'current-password':'new-password';
    submit.textContent=tr(busy?(state.exists?'Unlocking signer…':'Creating signer password…'):(state.exists?'Unlock signer':existing||accountState==='registered'?'Set unlock password':'Create password'));
    const assessment=assessPassword(password.value);
    const length=Array.from(password.value).length;
    const invalid=!state.exists&&(!!password.value||attempted)&&!assessment.ok;
    strength.textContent=!state.exists&&(password.value||attempted)?tr(length<15?'Too short: '+length+'/15 characters.':assessment.reason):'';
    strength.className='keyring-strength '+(invalid?'validation-error':'validation-ok');
    const mismatch=!state.exists&&(!!confirm.value||attempted)&&password.value!==confirm.value;
    match.textContent=mismatch?tr('Passwords do not match. Enter the same password again.'):'';
    match.className='keyring-strength validation-error';
    password.setAttribute('aria-invalid',String(invalid));confirm.setAttribute('aria-invalid',String(mismatch));
    submit.disabled=busy||blocked();
    password.disabled=confirm.disabled=generate.disabled=reveal.disabled=lock.disabled=busy;
  }
  async function refresh(){
    try{const next=await keyringCall('status');if(closed)return;
      const changed=loadError||state.loading||next.exists!==state.exists||next.unlocked!==state.unlocked||next.epoch!==state.epoch||next.hasSavedKeys!==state.hasSavedKeys||next.recoveryRequired!==state.recoveryRequired;loadError=false;
      state={...next,loading:false};if(changed){clear();feedback.textContent='';render();onChange(state);}
    }catch(e){if(!closed){state={...state,unlocked:false,loading:false};loadError=true;clear();render();feedback.textContent=tr(e.message);onChange(state);}}
    return state;
  }
  submit.onclick=async()=>{if(busy||blocked())return;attempted=true;feedback.textContent='';render();
    if(!password.value){feedback.textContent=tr('Enter your signer password to continue.');password.focus();return;}
    if(!state.exists&&!assessPassword(password.value).ok){feedback.textContent=tr('Password requirements are not met. Check the highlighted field.');password.focus();return;}
    if(!state.exists&&password.value!==confirm.value){feedback.textContent=tr('Confirm the same password to continue.');confirm.focus();return;}
    busy=true;render();
    let value=password.value,confirmation=confirm.value;
    try{await keyringCall(state.exists?'unlock':'setup',{password:value,confirm:confirmation});clear();await refresh();}
    catch(e){clear();feedback.textContent=tr(e.message);}finally{value='';confirmation='';busy=false;render();}
  };
  lock.onclick=async()=>{try{await keyringCall('lock');await refresh();}catch(e){feedback.textContent=tr(e.message);}};
  password.oninput=confirm.oninput=()=>{feedback.textContent='';render();};
  reveal.onclick=()=>{password.type=confirm.type=password.type==='password'?'text':'password';render();};
  for(const input of [password,confirm])input.onkeydown=e=>{if(e.key==='Enter')submit.click();};
  generate.onclick=()=>{feedback.textContent='';attempted=false;password.value=generateStrongPassword();password.type=confirm.type='text';confirm.value='';render();confirm.focus();};
  const timer=setInterval(()=>{if(!busy)refresh();},5000);
  window.addEventListener('pagehide',()=>{closed=true;clear();clearInterval(timer);});
  render();refresh();
  return {refresh,render,state:()=>state,setAccountState(value){accountState=value;render();}};
}
