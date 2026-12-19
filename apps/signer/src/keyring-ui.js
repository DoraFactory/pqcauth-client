import { revision, isCurrent } from './legal.js';
import { keyringCall, trackSignerActivity } from './keyring-client.js';
import { translate } from '../../playground/i18n.js';
import { assessPassword, generateStrongPassword } from '@dorafactory/pqcauth-core/password';

export function mountKeyring(host,onChange=()=>{},options={}){
  trackSignerActivity(options.requestId);
  let state={exists:false,unlocked:false,loading:true},busy=false,closed=false,attempted=false,confirmBlurred=false,accountState=options.accountState||'none',loadError=false,feedbackSource='';
  const tr=s=>translate(s,document.documentElement.lang);
  const node=(tag,text)=>{const n=document.createElement(tag);if(text)n.textContent=tr(text);return n;};
  const bar=node('div');bar.className='keyring-bar';
  const badge=node('span'),lock=node('button','Lock signer');lock.type='button';bar.append(badge,lock);
  const panel=node('section');panel.className='keyring-gate';
  const title=node('h2'),help=node('p'),requirements=node('p'),match=node('p'),password=node('input'),confirm=node('input'),feedback=node('p'),strength=node('p');
  const restoreSteps=node('ol');restoreSteps.className='restore-steps';
  const deviceStep=node('li','Set a new password for this device'),backupStep=node('li','Import your backup file');restoreSteps.append(deviceStep,backupStep);
  const oldPasswordHelp=node('p','Use the password from the time of export. Older passwords may be shorter than 15 characters.');oldPasswordHelp.className='restore-password-note';
  password.type=confirm.type='password';password.autocomplete='current-password';confirm.autocomplete='new-password';
  password.id='signer-password';confirm.id='signer-password-confirm';
  const label=node('label','Signer password');label.htmlFor=password.id;
  const confirmLabel=node('label','Confirm password');confirmLabel.htmlFor=confirm.id;
  const generate=node('button','Generate');generate.type='button';generate.className='password-generate';
  const labelRow=node('div');labelRow.className='password-label-row';labelRow.append(label,generate);
  const confirmMatchBadge=node('span');confirmMatchBadge.className='password-matched-badge';confirmMatchBadge.hidden=true;
  const confirmRow=node('div');confirmRow.className='password-label-row';confirmRow.append(confirmLabel,confirmMatchBadge);
  const meterRow=node('div');meterRow.className='password-meter-row';
  const meterBars=node('div');meterBars.className='password-meter';meterBars.setAttribute('aria-hidden','true');
  for(let i=0;i<3;i++)meterBars.append(node('span'));
  const fields=new Map();
  function passwordField(input){
    const wrapper=node('div'),button=node('button');
    wrapper.className='password-field';
    button.type='button';button.className='password-eye';
    button.setAttribute('aria-controls',input.id);
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    const path=document.createElementNS(svg.namespaceURI,'path');
    svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
    svg.append(path);button.append(svg);
    function sync(){
      const hidden=input.type==='password';
      button.disabled=input.disabled;
      button.title=tr(hidden?'Show password':'Hide password');
      button.setAttribute('aria-label',button.title);
      path.setAttribute('d',hidden
        ?'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z'
        :'M3 3l18 18 M9.5 5.3A10 10 0 0 1 12 5c6.5 0 10 7 10 7a19 19 0 0 1-3 4 M6 6.9A18 18 0 0 0 2 12s3.5 7 10 7a10 10 0 0 0 5-1.3 M10 10a3 3 0 0 0 4 4');
    }
    button.onmousedown=e=>e.preventDefault();
    button.onclick=()=>{input.type=input.type==='password'?'text':'password';sync();};
    fields.set(input,sync);
    if(input.parentNode)input.before(wrapper);
    wrapper.append(input,button);
    return wrapper;
  }
  for(const input of document.querySelectorAll('input[type="password"]'))passwordField(input);
  const retry=node('button','Retry');retry.type='button';retry.onclick=()=>refresh();
  const submit=node('button');submit.type='button';submit.className='primary';
  requirements.className='password-requirements';requirements.id='signer-password-requirements';
  strength.id='signer-password-strength';match.id='signer-password-match';match.className='keyring-strength';
  strength.setAttribute('aria-live','polite');match.setAttribute('aria-live','polite');
  password.setAttribute('aria-describedby',requirements.id+' '+strength.id);confirm.setAttribute('aria-describedby',match.id);
  feedback.className='keyring-feedback';feedback.setAttribute('role','status');strength.className='keyring-strength';
  meterRow.append(meterBars,strength);
  const agreement=node('label'),check=node('input'),sentence=node('span');
  const lead=node('span'),terms=node('a'),join=node('span'),privacy=node('a'),end=node('span');
  agreement.className='setup-agreement';
  check.id='setup-consent';check.type='checkbox';check.autocomplete='off';
  terms.href='terms.html';privacy.href='privacy.html';
  for(const a of [terms,privacy]){a.target='_blank';a.rel='noopener noreferrer';}
  sentence.append(lead,terms,join,privacy,end);
  agreement.append(check,sentence);
  let checkedAt=0;
  check.onchange=()=>{checkedAt=check.checked?Date.now():0;render();};
  function renderAgreement(){
    agreement.hidden=blocked()||state.exists;
    check.disabled=busy||agreement.hidden;
    const termsLabel=tr('Terms of Use'),privacyLabel=tr('Privacy Policy');
    const full=tr('I have read and agree to the Terms of Use and Privacy Policy.');
    const tIdx=full.indexOf(termsLabel),pIdx=tIdx>=0?full.indexOf(privacyLabel,tIdx+termsLabel.length):-1;
    if(tIdx>=0&&pIdx>=0){
      lead.textContent=full.slice(0,tIdx);
      terms.textContent=termsLabel;
      join.textContent=full.slice(tIdx+termsLabel.length,pIdx);
      privacy.textContent=privacyLabel;
      end.textContent=full.slice(pIdx+privacyLabel.length);
    } else {
      lead.textContent='I have read and agree to the ';
      terms.textContent=termsLabel;
      join.textContent=' and ';
      privacy.textContent=privacyLabel;
      end.textContent='.';
    }
  }
  panel.append(title,help,restoreSteps,oldPasswordHelp,labelRow,passwordField(password),requirements,meterRow,confirmRow,passwordField(confirm),match,feedback,agreement,submit,retry);host.append(bar,panel);
  // Export and verification forms reset independently of the unlock panel.
  const observer=new MutationObserver(changes=>{
    for(const {target} of changes)fields.get(target)();
  });
  for(const input of fields.keys())observer.observe(input,{attributeFilter:['type','disabled']});
  const recoveryHelp=node('details'),recoverySummary=node('summary','Forgot your password?'),backupPasswordNote=node('p');
  const recoverySteps=node('ol'),openProfile=node('li'),importSigning=node('li'),finishSetup=node('li');
  recoverySteps.append(openProfile,importSigning,finishSetup);
  const recoveryGuide=node('a');recoveryGuide.target='_blank';recoveryGuide.rel='noopener noreferrer';
  recoveryHelp.className='recovery-help';recoveryHelp.append(recoverySummary,backupPasswordNote,recoverySteps,recoveryGuide);panel.append(recoveryHelp);
  const lockWarning=node('div'),lockText=node('p'),lockConfirm=node('button','Lock and stop this step'),lockBack=node('button','Keep working');
  lockWarning.className='request-feedback keyring-lock-warning';lockWarning.hidden=true;lockWarning.append(lockText,lockConfirm,lockBack);host.append(lockWarning);
  lockBack.onclick=()=>{lockWarning.hidden=true;};
  function setFeedback(source){feedbackSource=source;feedback.textContent=tr(source);}
  function clear(){check.checked=false;checkedAt=0;password.value='';confirm.value='';password.type=confirm.type='password';attempted=false;confirmBlurred=false;}
  function blocked(){return state.loading||loadError||state.recoveryRequired||accountState==='loading'||accountState==='error';}
  function render(){
    const waiting=state.loading||accountState==='loading',failed=loadError||accountState==='error',restore=state.recoveryRequired;
    const existing=accountState==='saved'||(!state.exists&&state.hasSavedKeys);
    const restoring=!state.exists&&!existing&&['registered','restore-verified'].includes(accountState)&&!blocked();
    host.setAttribute('data-keyring-state',state.loading?'loading':state.unlocked?'unlocked':state.exists?'locked':'setup');
    bar.hidden=state.loading||!state.exists;panel.hidden=!!state.unlocked;
    badge.textContent=tr(state.unlocked?'Signer unlocked':state.exists?'Signer locked':'First-time setup');lock.hidden=!state.unlocked;
    title.textContent=tr(waiting?'Checking existing keys…':failed?'Unable to check saved keys':restore?'Local keyring unavailable':state.exists?'Unlock your signer':existing?'Keep your existing PQC keys':accountState==='registered'?'Restore your registered key':'Create password');
    help.textContent=tr(waiting?'Checking this account before offering any setup options.':failed?'Saved-key status is unavailable. No new keys will be created.':restore?'The local keyring is missing. Use your original working profile or import your backup in a separate browser profile.':state.exists?'One password unlocks all accounts in this signer.':existing?'Your PQC keys are already saved. Set one signer unlock password, then enter the old key password once to update their encryption. The keys and registered account stay the same.':accountState==='registered'?'This account already has registered PQC keys. Set a local unlock password, then import the matching signing backup. No new PQC key will be created.':'Protects all keys on this device.');
    if(restoring){title.textContent=tr('Set up this device');help.textContent=tr('Your account is already registered, but its signing key is not saved in this extension. First create a password to protect imported keys on this device. No new PQC key will be created.');}
    restoreSteps.hidden=oldPasswordHelp.hidden=!restoring;
    deviceStep.textContent=tr('Set a new password for this device');backupStep.textContent=tr('Import your backup file');
    oldPasswordHelp.textContent=tr('Use the password from the time of export. Older passwords may be shorter than 15 characters.');
    if(restoring&&accountState==='restore-verified'){
      title.textContent=tr('Backup verified. Protect this device.');
      help.textContent=tr('Your signing key was verified. Set a device password to save it here.');
      restoreSteps.hidden=oldPasswordHelp.hidden=true;
    }
    label.textContent=tr(state.exists?'Signer password':restoring?'New device unlock password':'New password');confirmLabel.textContent=tr(restoring?'Confirm new device password':'Confirm password');generate.textContent=tr('Generate');lock.textContent=tr('Lock signer');
    recoveryHelp.hidden=state.unlocked||waiting||failed||(!state.exists&&!restore);
    recoveryGuide.href=document.documentElement.lang==='zh-CN'?'offline-signing-key-recovery-zh.html':'offline-signing-key-recovery.html';
    recoveryGuide.textContent=tr('Only have the recovery key? View the offline CLI recovery guide.');
    recoverySummary.textContent=tr(restore?'How to restore access':'Forgot your password?');
    backupPasswordNote.textContent=tr('Encrypted backups require the password used when they were saved. A new signer password cannot unlock them.');
    openProfile.textContent=tr('Open a new Chrome profile and install PQC Signer there. Keep your current profile intact.');
    importSigning.textContent=tr('In Explorer, connect the same Keplr account. Open PQCAuth, connect PQC Signer and select your signing key file.');
    finishSetup.textContent=tr('Set a new device password when prompted. If the account has not completed PQC registration, also import its recovery key file.');
    lockText.textContent=tr('Locking cancels the open request and clears temporary keys. Save your recovery backup before locking.');
    lockConfirm.textContent=tr('Lock and stop this step');lockBack.textContent=tr('Keep working');
    if(!state.unlocked)lockWarning.hidden=true;
    for(const e of [labelRow,label,password,submit])e.hidden=blocked();
    for(const e of [confirmRow,confirmLabel,confirm,generate,strength,requirements,match,meterRow])e.hidden=blocked()||state.exists;
    retry.hidden=!loadError&&!restore;retry.disabled=busy;retry.textContent=tr('Retry');
    requirements.textContent=tr('15+ chars · letter, number & symbol');
    password.autocomplete=state.exists?'current-password':'new-password';
    submit.textContent=tr(busy?(state.exists?'Unlocking signer…':'Creating signer password…'):(state.exists?'Unlock signer':existing||accountState==='registered'?'Set unlock password':'Create password'));
    if(restoring&&!busy)submit.textContent=tr(accountState==='restore-verified'?'Set device password':'Continue to backup import');
    const assessment=assessPassword(password.value);
    const length=Array.from(password.value).length;
    const hasInput=!!password.value||attempted;
    const invalid=!state.exists&&hasInput&&!assessment.ok;
    const shortMsg=tr('Too short')+' ('+length+'/15)';
    strength.textContent=!state.exists&&hasInput?(length<15?shortMsg:assessment.ok?tr('Strong'):tr(assessment.reason)):'';
    if(invalid&&length>=15&&length<=128)strength.textContent=tr(assessment.reason);
    strength.className='keyring-strength '+(invalid?'validation-error':'validation-ok');
    const level=!hasInput?'0':assessment.ok?'3':length>=15?'error':length>=8?'2':'1';
    meterBars.setAttribute('data-level',level);
    if(!blocked()&&!state.exists){
      meterRow.hidden=!hasInput;
      requirements.hidden=hasInput;
    }
    const typingPrefix=!attempted&&!confirmBlurred&&confirm.value.length>0&&confirm.value.length<password.value.length&&password.value.startsWith(confirm.value);
    const mismatch=!state.exists&&(!!confirm.value||attempted)&&password.value!==confirm.value&&!typingPrefix;
    const matched=!state.exists&&assessment.ok&&!!confirm.value&&password.value===confirm.value;
    confirmMatchBadge.hidden=!matched;
    confirmMatchBadge.textContent=matched?tr('Matched'):'';
    match.textContent=mismatch?tr("Passwords don't match"):'';
    match.className='keyring-strength validation-error';
    password.setAttribute('aria-invalid',String(invalid));confirm.setAttribute('aria-invalid',String(mismatch));
    renderAgreement();
    submit.disabled=busy||blocked()||(!state.exists&&(!check.checked||!checkedAt));
    password.disabled=confirm.disabled=generate.disabled=lock.disabled=busy;
    for(const sync of fields.values())sync();
  }
  async function refresh(){
    try{const next=await keyringCall('status');if(closed)return;
      const changed=loadError||state.loading||next.exists!==state.exists||next.unlocked!==state.unlocked||next.epoch!==state.epoch||next.hasSavedKeys!==state.hasSavedKeys||next.recoveryRequired!==state.recoveryRequired;loadError=false;
      state={...next,loading:false};options.onStatus?.(state);if(changed){clear();setFeedback('');render();onChange(state);}
    }catch(e){if(!closed){state={...state,unlocked:false,loading:false};loadError=true;clear();render();setFeedback(e.message);onChange(state);}}
    return state;
  }
  submit.onclick=async()=>{if(busy||blocked())return;attempted=true;setFeedback('');render();
    if(!password.value){setFeedback('Enter your signer password to continue.');password.focus();return;}
    if(!state.exists&&!assessPassword(password.value).ok){password.focus();return;}
    if(!state.exists&&password.value!==confirm.value){setFeedback('Confirm the same password to continue.');confirm.focus();return;}
    const setup=!state.exists;
    if(setup&&(!check.checked||!checkedAt)){check.focus();return;}
    busy=true;render();
    let value=password.value,confirmation=confirm.value;
    try{
      if(setup){
        const record=await keyringCall('acceptLegal',{agreed:true,checkedAt,revision},options.requestId);
        if(!isCurrent(record))throw Error('Could not save your agreement. Check the box and try again.');
        if(closed||blocked()||state.exists||!check.checked)return;
      }
      await keyringCall(setup?'setup':'unlock',{password:value,confirm:confirmation},options.requestId);
      clear();await refresh();
    }
    catch(e){clear();setFeedback(e.message);}finally{value='';confirmation='';busy=false;render();}
  };
  lockConfirm.onclick=async()=>{try{await keyringCall('lock',{},options.requestId);lockWarning.hidden=true;await refresh();}catch(e){setFeedback(e.message);}};
  lock.onclick=()=>{if(state.pendingRequest||options.hasTemporaryData?.()){lockWarning.hidden=false;lockWarning.scrollIntoView?.({block:'nearest'});}else lockConfirm.click();};
  password.oninput=()=>{setFeedback('');render();};
  confirm.oninput=()=>{confirmBlurred=false;setFeedback('');render();};
  confirm.onblur=()=>{if(confirm.value){confirmBlurred=true;render();}};
  for(const input of [password,confirm])input.onkeydown=e=>{if(e.key==='Enter')submit.click();};
  generate.onclick=()=>{setFeedback('');attempted=false;confirmBlurred=false;password.value=generateStrongPassword();password.type='text';confirm.type='password';confirm.value='';render();confirm.focus();};
  const timer=setInterval(()=>{if(!busy)refresh();},5000);
  window.addEventListener('pagehide',()=>{closed=true;clear();observer.disconnect();clearInterval(timer);});
  render();refresh();
  return {refresh,render,setFeedback,languageChanged(){clear();render();setFeedback(feedbackSource);},state:()=>state,setAccountState(value){accountState=value;render();}};
}
