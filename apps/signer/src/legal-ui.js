import { consentKey, documents, isCurrent, revision } from './legal.js';
import { keyringCall } from './keyring-client.js';
import { translate } from '../../playground/i18n.js';

function mountLegal() {
  const local = chrome.storage.local;
  const dialog = document.createElement('dialog');
  dialog.className = 'legal-review';
  dialog.setAttribute('aria-labelledby','legal-heading');
  document.body.append(dialog);
  const labels = new Map();
  const element = (tag, parent, label, cls) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (label) labels.set(node,label);
    parent.append(node);
    return node;
  };
  const button = (parent,text,cls) => {
    const node=element('button',parent,text,cls);
    node.type='button';
    return node;
  };
  const link = (parent,key,label) => {
    const node=element('a',parent,label);
    node.href=key+'.html';
    node.target='_blank';
    node.rel='noopener noreferrer';
    return node;
  };
  const brand=element('div',dialog,null,'legal-brand');
  const mark=element('img',brand);
  mark.src='assets/icons/signer.svg';mark.alt='';
  element('strong',brand,'PQC Signer');
  const heading=element('h2',dialog);
  heading.id='legal-heading';heading.tabIndex=-1;heading.autofocus=true;
  const description=element('p',dialog);
  function addLinks(parent){
    const links=element('div',parent,null,'legal-docs');
    for(const [key,text] of [['terms','Terms of Use'],['privacy','Privacy Policy']]){
      const a=link(links,key,text);
      const version=element('small',links);
      version.textContent=documents[key].version;
      version.id=parent.className+'-'+key+'-version';
      a.setAttribute('aria-describedby',version.id);
    }
  }
  addLinks(dialog);
  const row=element('label',dialog,null,'legal-check');
  const box=element('input',row);
  box.type='checkbox';box.autocomplete='off';
  element('span',row,'I have read and agree to the Terms of Use and Privacy Policy.');
  const note=element('p',dialog,'The document versions and your acceptance time are saved on this device.','legal-note');
  note.setAttribute('role','status');
  const confirm=button(dialog,'Agree and continue','primary');
  const later=button(dialog,'Not now','legal-later');
  let checkedAt=0, busy=false, current=false, record, changed=false, generation=0;
  let history;
  const settings=document.getElementById('device-settings-title')?.closest('section');
  if(settings){
    const panel=document.createElement('section');
    panel.className='legal-settings';
    settings.after(panel);
    element('h2',panel,'Legal');
    addLinks(panel);
    history=element('p',panel);
    const review=button(panel,'Review and agree','legal-review-link');
    review.onclick=()=>open();
  }
  function render(){
    const lang=document.documentElement.lang;
    const tr=text=>translate(text,lang);
    labels.set(heading,changed?'Updated terms and privacy policy':'Before you get started');
    labels.set(description,changed?'The documents have changed. Please review the latest versions before creating or importing keys.':'Review both documents before creating or importing keys in PQC Signer.');
    for(const [node,text] of labels)node.textContent=tr(text);
    if(history){
      history.nextElementSibling.hidden=current;
      history.textContent=current?tr('Accepted on this device')+' · '+new Date(record.acceptedAt).toLocaleString(lang):
        tr(changed?'Review required':'No acceptance recorded');
    }
    confirm.disabled=busy||!box.checked;
    box.disabled=later.disabled=busy;
  }
  function open(){
    if(current||dialog.open)return;
    box.checked=false;checkedAt=0;
    labels.set(note,'The document versions and your acceptance time are saved on this device.');
    render();dialog.showModal();
  }
  function update(value){
    record=value;current=isCurrent(value);changed=!!value&&!current;
    if(current&&dialog.open)dialog.close();
    render();
  }
  box.onchange=()=>{checkedAt=box.checked?Date.now():0;render();};
  later.onclick=()=>dialog.close();
  dialog.oncancel=e=>{if(busy)e.preventDefault();};
  dialog.onclose=()=>{if(!dialog.open){box.checked=false;checkedAt=0;}};
  confirm.onclick=async()=>{
    if(!box.checked||!checkedAt||busy)return;
    busy=true;render();
    try {
      const result=await keyringCall('acceptLegal',{agreed:true,revision,checkedAt},location.hash.slice(1));
      if(!isCurrent(result))throw Error();
      update(result);
    } catch {
      checkedAt=0;box.checked=false;
      labels.set(note,'Could not save your agreement. Check the box and try again.');
    } finally {busy=false;render();}
  };
  // Dismissing the notice never prevents unlocking or exporting existing keys.
  document.addEventListener('click',e=>{
    if(current||!e.target.closest('button'))return;
    if(e.target.closest('#choose-create,#restore,#create-key,#restart-draft,#save-restore,#import-confirm,#convert,#convert-account,#rotation-download,#keyring-host[data-keyring-state="setup"] .keyring-gate button.primary')){
      e.preventDefault();e.stopImmediatePropagation();open();
    }
  },true);
  new MutationObserver(render).observe(document.documentElement,{attributeFilter:['lang']});
  chrome.storage.onChanged.addListener((changes,area)=>{
    if(area!=='local'||!Object.hasOwn(changes,consentKey))return;
    generation++;update(changes[consentKey].newValue);
    if(!current)open();
  });
  const start=generation;
  local.get(consentKey).then(values=>{
    if(start!==generation)return;
    update(values[consentKey]);
    if(!current)open();
  }).catch(()=>{if(start===generation)open();});
}
mountLegal();
