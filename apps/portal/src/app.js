import {b64} from '@dorafactory/pqcauth-core/bytes';
import {Session,assertWalletBinding} from '@dorafactory/pqcauth-sdk';
import {ExplorerCoordinator,assertSignerCapabilities,supportsCurrentSigner} from '@dorafactory/pqcauth-sdk/explorer';
import {PqcSignerClient} from '@dorafactory/pqcauth-sdk/signer-client';
import {SignerChain,assertOperationAllowed} from '@dorafactory/pqcauth-sdk/signer-chain';
import {SIGNER_NETWORK as N} from '@dorafactory/pqcauth-sdk/signer-config';
import {setupLanguage,uiText,translate} from '../../playground/i18n.js';
const $=id=>document.getElementById(id),session=new Session(),signer=new PqcSignerClient();
let wallet,account,snapshot,busy=false,configPromise;
const config=()=>configPromise||(configPromise=fetch('/api/config',{signal:AbortSignal.timeout(8000)}).then(r=>{if(!r.ok)throw Error('Local testnet service unavailable');return r.json();}).catch(e=>{configPromise=null;throw e;}));
const chain=new SignerChain(async(url,options)=>{
  // Keep the fixed RPC status query on the existing same-origin proxy.
  // The local portal deliberately permits only connect-src 'self'.
  if(url===N.rpc+'/status')url='/api/network-status';
  if(options.method==='POST'){const c=await config();options={...options,headers:{...options.headers,'X-Pqc-Token':c.token}};}
  return fetch(url,options);
},'/rest');
const client=new ExplorerCoordinator({
  signer,chain,storage:localStorage,locks:navigator.locks,keplr:()=>window.keplr,
  capture(owner){
    const s=session.capture();
    if(s.owner!==owner)throw Error('Keplr account changed');
    return s.assert;
  },
  receipt:showReceipt,
  progress(step){
    if(step==='pqc')progress('Confirm in PQC Signer','Unlock your PQC key in the extension. It will estimate the fee and show the operation for your approval.');
    if(step==='keplr')progress('Confirm in Keplr','Review the same account, fee and memo in Keplr. Keep the fee and memo unchanged.');
    if(step==='verifying')progress('Checking before submission','Checking that the approved transaction is still valid.');
    if(step==='submitting')progress('Waiting for chain confirmation','Submitting once and checking the result. Do not repeat the operation.');
  },
});
setupLanguage(document,localStorage,navigator.language,()=>render());
function progress(title,detail){uiText('progress-title',title);uiText('progress-detail',detail);if(!$('progress').open)$('progress').showModal();}
$('close').onclick=()=>{$('progress').close();};
function render(){
  $('wallet').hidden=!!wallet;$('disconnect').hidden=!wallet;$('refresh').hidden=!wallet;
  $('wallet-account').hidden=!wallet;$('wallet-account').textContent=wallet?wallet.bech32Address.slice(0,10)+'...'+wallet.bech32Address.slice(-6):'';
  $('address').textContent=wallet?.bech32Address||'';
  uiText('account-title',wallet?'Your account':'Connect your account to begin');
  $('connect-signer').hidden=!wallet;
  const pending=wallet&&client.pending(wallet.bech32Address);
  const mode=snapshot?.params.effective_emergency_mode;
  const paused=mode==='EMERGENCY_MODE_PAUSE_PQC_TRANSACTIONS';
  const keysPaused=mode==='EMERGENCY_MODE_PAUSE_NEW_KEYS';
  const globallyRequired=['ENFORCEMENT_MODE_REQUIRED','ENFORCEMENT_MODE_REQUIRED_FOR_REGISTERED'].includes(snapshot?.params.effective_enforcement_mode);
  const policy=snapshot?.policy?.policy,changing=policy&&BigInt(policy.pending_effective_height||0)>0n;
  for(const kind of ['register','transfer','disable','enable','rotate']){
    const available=kind==='rotate'?!!policy:kind==='register'?!policy:kind==='enable'?policy?.self_enforced===false:policy?.self_enforced===true;
    $(kind).hidden=!available||(kind==='disable'&&snapshot?.params.effective_enforcement_mode!=='ENFORCEMENT_MODE_OPTIONAL');$(kind).disabled=busy||!!pending||!!changing||paused||(keysPaused&&['register','rotate'].includes(kind));
  }
  const recovering=changing && policy.pending_change_kind==='POLICY_CHANGE_KIND_RECOVER_SIGNING';
  let allowed=false,windowInfo=null;
  if(recovering&&BigInt(policy.pending_effective_height)>BigInt(snapshot.height)+1n){
    try{
      allowed=client.canCancelPastPending(wallet.bech32Address,snapshot);
      if(!allowed)windowInfo=client.cancellationWindow(wallet.bech32Address,snapshot);
    }catch{ /* Require a fresh valid snapshot. */ }
  }
  $('operations').hidden=!wallet||!snapshot||(!account&&!recovering)||(!!pending&&!recovering);
  $('cancelRecovery').hidden=!recovering;
  $('cancelRecovery').disabled=busy||!allowed;
  for(const id of ['wallet','connect-signer','refresh'])$(id).disabled=busy;
  uiText('state',!wallet?'':!snapshot?'Account status has not been checked yet.':!policy?'PQC protection is not registered.':changing?'Protection change is awaiting activation. Refresh shortly.':policy.self_enforced||globallyRequired?'PQC protection is active.':'PQC protection is off. Registered keys are retained.');
  uiText('network-algorithms',!snapshot?'':snapshot.slhEnabled?'Available on this chain: ML-DSA-65 and SLH-DSA-SHA2-128s.':'SLH-DSA is not enabled on this chain. ML-DSA-65 is available.');
  $('setup-note').hidden=!snapshot||!!policy;
  uiText('cancel-window',windowInfo?
    (windowInfo.overlap?'':'There is no time to cancel after expiry. Check the original receipt now.\n')+
    `Without a receipt, the earliest review is at block ${windowInfo.reviewHeight}. Cancellation must be included by block ${windowInfo.lastInclusionHeight}.`:'');
  renderHistory();
  uiText('operation-help',recovering&&pending&&allowed?'An expired transaction is still unresolved. Cancellation needs a new approval. The old transaction will not be sent again.':recovering?'Use your current signing key to cancel before the replacement takes effect.':!policy?'Confirm registration in PQC Signer, then in Keplr.':policy.self_enforced?'Test a transfer of 0.001 DORA to yourself, or manage your protection.':'Re-enable protection with your existing keys.');
}
async function run(task){if(busy)return;busy=true;try{render();await task();}catch(e){
  if(e.code==='SIGNER_UPDATE_REQUIRED')$('update').hidden=false;
  progress(e.code==='SIGNER_UPDATE_REQUIRED'?'Update PQC Signer':'Operation stopped',e.message);
}finally{busy=false;render();}}
const walletArgs=()=>({owner:wallet.bech32Address,walletPublicKey:b64(wallet.pubKey)});
async function refresh(){
  const s=session.capture();
  const next=await client.refresh(s.owner);s.assert();
  snapshot=next;render();
}
function showReceipt(r){$('receipt').hidden=false;uiText('result',r.state==='expired-unused'?'Transaction expired without using the account sequence. You may prepare a new transaction.':r.state==='confirmed'?'Transaction confirmed.':r.state==='rejected'?'Node rejected this transaction.':r.state==='failed'?'Transaction failed on-chain.':'Transaction outcome is still pending.');$('hash').textContent=r.txhash;uiText('receipt-help',r.state==='pending'?'Refresh to query the existing transaction. It will not be sent again.':r.state==='confirmed'?'Refresh to verify the latest protection state.':'');}
function renderHistory(){
  let records=[];
  try{if(wallet)records=client.unresolved(wallet.bech32Address);}
  catch{uiText('state','Invalid unresolved transaction record');}
  const list=$('history-list');
  $('history').hidden=!records.length;
  list.replaceChildren();
  for(const record of records){
    const hash=document.createElement('code'),button=document.createElement('button');
    hash.textContent=record.txhash;
    button.textContent=translate('Check result',document.documentElement.lang);
    button.disabled=busy;
    button.onclick=()=>run(async()=>{
      const s=session.capture();
      if(s.owner!==record.owner)return;
      let result;
      try{result=await client.settleArchived(s.owner,record.txhash);}
      catch{s.assert();progress('Check result','Could not verify the receipt. The record was retained.');return;}
      s.assert();
      if(!result){progress('Check result','No receipt yet. The transaction hash is saved. Do not resend.');return;}
      progress(result.state==='confirmed'?'Transaction confirmed.':'Transaction failed on-chain.',result.txhash);
    });
    list.append(hash,button);
  }
}
function chainConfig(){const coin={coinDenom:'DORA',coinMinimalDenom:'peaka',coinDecimals:18};return {chainId:N.chainId,chainName:'Dora Vota Long-Term Testnet',rpc:N.rpc,rest:N.rest,bip44:{coinType:118},bech32Config:{bech32PrefixAccAddr:'dora',bech32PrefixAccPub:'dorapub',bech32PrefixValAddr:'doravaloper',bech32PrefixValPub:'doravaloperpub',bech32PrefixConsAddr:'doravalcons',bech32PrefixConsPub:'doravalconspub'},currencies:[coin],stakeCurrency:coin,feeCurrencies:[{...coin,gasPriceStep:{low:1e10,average:1e10,high:2e10}}],features:[]};}
$('wallet').onclick=()=>run(async()=>{
  if(!window.keplr)throw Error('Open this page in Chrome with Keplr installed.');
  progress('Connect Keplr','Approve the account connection in Keplr.');
  const revision=session.revision;await window.keplr.experimentalSuggestChain(chainConfig());await window.keplr.enable(N.chainId);
  const k=await window.keplr.getKey(N.chainId);if(session.revision!==revision)throw Error('Account changed; connect again');assertWalletBinding(k.bech32Address,k.pubKey);
  if(k.algo!=='secp256k1'||k.isNanoLedger)throw Error('This test currently supports software secp256k1 Keplr accounts.');
  wallet={...k,pubKey:new Uint8Array(k.pubKey)};session.change(k.bech32Address);render();
  progress('Checking account status','Your wallet is connected. Checking registration on the testnet.');await refresh();$('progress').close();
});
$('disconnect').onclick=()=>{session.change();wallet=account=snapshot=null;$('receipt').hidden=true;$('update').hidden=true;render();};
window.addEventListener('pagehide',()=>$('disconnect').click());
window.addEventListener('keplr_keystorechange',()=>{$('disconnect').click();progress('Account changed','Connect the selected Keplr account again.');});
$('refresh').onclick=()=>run(async()=>{progress('Checking account status','Reading the latest chain state.');await refresh();$('progress').close();});
$('connect-signer').onclick=()=>run(async()=>{
  const s=session.capture();progress('Connect PQC Signer','Open the PQC Signer window. Create or import your PQC key there, then approve the connection.');
  let capabilities;try{capabilities=await signer.request('ping');}catch(e){$('install').hidden=false;throw e;}
  s.assert();
  $('install').hidden=true;
  $('update').hidden=supportsCurrentSigner(capabilities);
  const state=await chain.snapshot(s.owner);s.assert();
  assertSignerCapabilities(capabilities,state,'connect');
  const a=await signer.connect(walletArgs());s.assert();account=a;await refresh();$('progress').close();
});
for(const kind of ['register','transfer','disable','enable','rotate','cancelRecovery'])$(kind).onclick=()=>run(async()=>{
  const s=session.capture();
  // Only the portal has a fixed self-transfer. All management requests,
  // including cancellation with a previous pending hash, use the shared SDK.
  const receipt=kind==='transfer'?await client.withAccount(s.owner,async guard=>{
    const state=await chain.snapshot(s.owner);guard();
    assertOperationAllowed(state,kind);
    const identity=await client.identity(s.owner,guard);
    return client.hybrid({...identity,kind},guard,undefined,state);
  },s.assert):await client.manage(kind,s.owner,s.assert);
  s.assert();
  progress(receipt.state==='confirmed'?'Transaction confirmed.':'Transaction result',receipt.state==='confirmed'?'The transaction is included. Refresh to verify protection activation.':receipt.state==='pending'?'Confirmation is pending. Refresh its result; do not send it again.':receipt.raw_log||receipt.state);
  snapshot=null;render();
});
render();
