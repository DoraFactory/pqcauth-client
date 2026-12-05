// Synthetic adapter only. No real keys, persistent storage, network or transaction execution.
const previewParams=new URLSearchParams(location.search);
const previewCase=new URLSearchParams(location.search).get('case')||'home';
const previewPublic=btoa(String.fromCharCode(...new Uint8Array(32).fill(7)));
const previewRegistered=['restore','restore-verified','connect','sign','locked','legacy'].includes(previewCase)||previewCase.startsWith('rotate');
const previewOwner='dora150rtrmj2f8vl9tem8qpfw36ylw5jg9j2se0yw0',previewListeners=[];
const previewMakeVault=(owner=previewOwner)=>({v:3,owner,signingAlgorithm:1,recoveryAlgorithm:1,signingPublicKey:previewPublic,recoveryPublicKey:previewPublic,recoveryIsolation:1,records:{signing:{v:3}},verified:{signing:true,recovery:true}});
let previewVault=['new','restore','empty','setup','status-error','loading','restore-verified'].includes(previewCase)?null:previewMakeVault();
if(previewCase==='backup'){previewVault.verified={signing:false,recovery:false};previewVault.recoveryAvailable=true;}
if(previewCase==='backup-complete')previewVault.verified={signing:true,recovery:true};
if(previewCase==='recovery-backup'){previewVault.verified={signing:true,recovery:false};previewVault.recoveryAvailable=true;}
if(previewCase==='interrupted'){previewVault.verified={signing:true,recovery:false};previewVault.recoveryAvailable=false;}
if(previewCase==='old-recovery'){previewVault.records.recovery={v:3};delete previewVault.recoveryIsolation;}
if(previewCase==='legacy')previewVault.records.signing.v=2;
if(['rotate-downloaded','rotate-verified'].includes(previewCase))previewVault.rotation={algorithm:1,publicKey:previewPublic,verified:previewCase==='rotate-verified'};
let previewStatus={exists:!['setup','restore','restore-verified'].includes(previewCase),unlocked:!['setup','restore','restore-verified','locked','status-error','recovery-required'].includes(previewCase),epoch:0,hasSavedKeys:!!previewVault,recoveryRequired:previewCase==='recovery-required'};
const previewSaved=previewVault?{['vault:vota-testnet:'+previewOwner]:previewVault,['ui:account-name:vota-testnet:'+previewOwner]:'Personal account',['grant:http://127.0.0.1:5173:'+previewOwner]:true}:{};
if(['home','accounts-error'].includes(previewCase)){const second='dora1second-synthetic-account-preview';previewSaved['vault:vota-testnet:'+second]=previewMakeVault(second);previewSaved['ui:account-name:vota-testnet:'+second]='Staking account';}
const previewPlan={v:1,kind:'explorer',owner:previewOwner,feeAmount:'2890790000000000',timeoutHeight:'15837183',memo:'Synthetic review only',signingPublicKey:previewPublic,recoveryPublicKey:previewPublic,messages:[{typeUrl:'/cosmos.staking.v1beta1.MsgDelegate',value:{delegatorAddress:previewOwner,validatorAddress:'doravaloper16yazemxnx6kk9gcv9wpujk6e27v78ttsjraq0z',amount:{denom:'peaka',amount:'11000000000000000000'}}}]};
const vector=previewParams.get('message');
if(vector!==null)previewPlan.messages=vector==='all'?previewVectors:[previewVectors[Number(vector)]];
const op=previewParams.get('operation');
if(previewCase.startsWith('rotate'))Object.assign(previewPlan,{kind:'rotate',newSigningPublicKey:previewPublic});
if(op&&['send','delegate','register','enable','disable','transfer'].includes(op))Object.assign(previewPlan,{kind:op,recipient:previewOwner,validator:'doravaloper16yazemxnx6kk9gcv9wpujk6e27v78ttsjraq0z',amount:'11000000000000000000'});
if(previewParams.get('stress')){
 previewSaved['ui:account-name:vota-testnet:'+previewOwner]='Very long account name for audit';
 previewPlan.memo='Long memo for layout verification. '.repeat(12);
}
const previewNotify=changes=>previewListeners.forEach(fn=>fn(changes,'local'));
globalThis.chrome={runtime:{getManifest:()=>({version:'audit-preview'}),sendMessage(m,cb){try{let result=true;
if(m.op==='context')result={origin:previewParams.get('stress')?'https://a-very-long-subdomain-for-layout.example.test':'http://127.0.0.1:5173',request:{method:previewCase==='sign'||previewCase.startsWith('rotate')?'sign':'connect',args:{owner:previewOwner,...(previewCase.startsWith('rotate')?{kind:'rotate'}:{})}}};
else if(m.op==='alive'){if(previewCase==='expired')throw Error('Signer request expired');}
else if(m.action==='reviewAccount'){
  if(previewCase==='network-error')throw Error('Network request timed out. Please retry.');
  if(previewCase==='loading')return;
  result={state:{height:'100',policy:previewRegistered?{policy:{pending_effective_height:'0'}}:null},keys:previewRegistered?{signingAlgorithm:1,recoveryAlgorithm:1,signingPublicKey:previewPublic,recoveryPublicKey:previewPublic}:null};
}
else if(m.action==='accountView')result=structuredClone(previewVault);
else if(m.action==='focusRequest')result=false;
else if(m.action==='status'){if(previewCase==='status-error')throw Error('Storage unavailable');result=previewStatus;}
else if(m.action==='lock'){previewStatus={...previewStatus,unlocked:false,epoch:previewStatus.epoch+1};}
else if(m.action==='unlock'){throw Error('Synthetic preview: unlock is disabled');}
else if(m.action==='setup'||m.action==='changePassword'||m.action==='approve'||m.action==='connect')throw Error('Synthetic preview: credential and signing operations are disabled');
else if(m.action==='removeAccount'){
  const owner=m.args.owner,key='vault:vota-testnet:'+owner;
  if(!previewStatus.unlocked||!m.args.confirm||previewSaved[key]?.signingPublicKey!==m.args.signingPublicKey)throw Error('Synthetic account mismatch');
  for(const entry of Object.keys(previewSaved)){
    if(entry===key||entry==='ui:account-name:vota-testnet:'+owner||(entry.startsWith('grant:')&&entry.endsWith(':'+owner)))delete previewSaved[entry];
  }
  previewNotify({[key]:{}});
}
else if(m.action==='prepare')result={plan:previewPlan};
else if(m.action==='export')result={v:5,format:'ML-DSA-65-plaintext-seed',seed:btoa(String.fromCharCode(...new Uint8Array(32))),public_key_sha256:'0'.repeat(64),peer_sha256:'0'.repeat(64),owner:previewOwner,role:m.args.role,chain_id:'vota-testnet',network_id:'0XSwgkx4YtjVQ27PGAvvRNVehBUCpPYruAazPamiX0M='};
else if(m.action==='import' && m.args.record.v===5&&m.args.record.public_key_sha256==='0'.repeat(64) && ['backup','recovery-backup'].includes(previewCase)){
previewVault.verified[m.args.record.role]=true;if(m.args.record.role==='recovery'){previewVault.recoveryAvailable=false;delete previewVault.records.recovery;}result=structuredClone(previewVault);
}else if(m.action==='verifyRestore'&&m.args.password==='synthetic-backup-password')result=true;
else if(m.action==='import'||m.action==='verifyRestore')throw Error('Wrong backup password');
cb({ok:true,result});}catch(e){cb({ok:false,error:e.message});}}},storage:{local:{async get(k){if(previewCase==='loading'&&k===null)return new Promise(()=>{});if(k==='ui:language')return {[k]:localStorage.getItem('audit-shared-language')};if(previewCase==='accounts-error'&&k===null)throw Error('Storage unavailable');return k===null?structuredClone(previewSaved):{[k]:previewSaved[k]};},async set(v){if(v['ui:language'])localStorage.setItem('audit-shared-language',v['ui:language']);Object.assign(previewSaved,v);previewNotify(Object.fromEntries(Object.keys(v).map(k=>[k,{newValue:v[k]}])));},async remove(k){delete previewSaved[k];previewNotify({[k]:{}});}},onChanged:{addListener:fn=>previewListeners.push(fn),removeListener:fn=>{const i=previewListeners.indexOf(fn);if(i>=0)previewListeners.splice(i,1);}}},tabs:{query:async()=>[],create:async()=>{throw Error('Synthetic preview: external navigation is disabled');}}};

window.addEventListener('storage',event=>{if(event.key==='audit-shared-language')previewNotify({'ui:language':{newValue:event.newValue}});});
