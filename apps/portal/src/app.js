import Long from 'long';
import {ml_dsa65} from '@noble/post-quantum/ml-dsa.js';
import {secp256k1} from '@noble/curves/secp256k1.js';
import * as p from '@dorafactory/pqcauth-core/protocol';
import {b64,unb64,bytesEqual,sha256,storageKey} from '@dorafactory/pqcauth-core/bytes';
import {Session,assertWalletBinding,assertSigned,submitOnce,txResult,assessExpiredTransaction} from '@dorafactory/pqcauth-sdk';
import {assertSignerCapabilities} from '@dorafactory/pqcauth-sdk/explorer';
import {PqcSignerClient} from '@dorafactory/pqcauth-sdk/signer-client';
import {verifySignerResult} from '@dorafactory/pqcauth-sdk/signer-protocol';
import {SignerChain,assertPlanState} from '@dorafactory/pqcauth-sdk/signer-chain';
import {SIGNER_NETWORK as N} from '@dorafactory/pqcauth-sdk/signer-config';
import {setupLanguage,uiText} from '../../playground/i18n.js';
const $=id=>document.getElementById(id),session=new Session(),signer=new PqcSignerClient();
let wallet,account,snapshot,busy=false,configPromise;
const pendingKey=owner=>storageKey(N.chainId,owner,'pending');
const pending=()=>wallet?JSON.parse(localStorage.getItem(pendingKey(wallet.bech32Address))||'null'):null;
const config=()=>configPromise||(configPromise=fetch('/api/config',{signal:AbortSignal.timeout(8000)}).then(r=>{if(!r.ok)throw Error('Local testnet service unavailable');return r.json();}).catch(e=>{configPromise=null;throw e;}));
const chain=new SignerChain(async(url,options)=>{
  // Keep the fixed RPC status query on the existing same-origin proxy.
  // The local portal deliberately permits only connect-src 'self'.
  if(url===N.rpc+'/status')url='/api/network-status';
  if(options.method==='POST'){const c=await config();options={...options,headers:{...options.headers,'X-Pqc-Token':c.token}};}
  return fetch(url,options);
},'/rest');
setupLanguage(document,localStorage,navigator.language,()=>render());
function progress(title,detail){uiText('progress-title',title);uiText('progress-detail',detail);if(!$('progress').open)$('progress').showModal();}
$('close').onclick=()=>{$('progress').close();};
function render(){
  $('wallet').hidden=!!wallet;$('disconnect').hidden=!wallet;$('refresh').hidden=!wallet;
  $('wallet-account').hidden=!wallet;$('wallet-account').textContent=wallet?wallet.bech32Address.slice(0,10)+'...'+wallet.bech32Address.slice(-6):'';
  $('address').textContent=wallet?.bech32Address||'';
  uiText('account-title',wallet?'Your account':'Connect your account to begin');
  $('connect-signer').hidden=!wallet;
  $('operations').hidden=!wallet||!account||!snapshot||!!pending();
  const globallyRequired=['ENFORCEMENT_MODE_REQUIRED','ENFORCEMENT_MODE_REQUIRED_FOR_REGISTERED'].includes(snapshot?.params.effective_enforcement_mode);
  const policy=snapshot?.policy?.policy,changing=policy&&BigInt(policy.pending_effective_height||0)>0n;
  for(const kind of ['register','transfer','disable','enable','rotate']){
    const available=kind==='rotate'?!!policy:kind==='register'?!policy:kind==='enable'?policy?.self_enforced===false:policy?.self_enforced===true;
    $(kind).hidden=!available||(kind==='disable'&&snapshot?.params.effective_enforcement_mode!=='ENFORCEMENT_MODE_OPTIONAL');$(kind).disabled=busy||!!changing;
  }
  const recovering=changing && policy.pending_change_kind==='POLICY_CHANGE_KIND_RECOVER_SIGNING';
  $('cancelRecovery').hidden=!recovering;
  $('cancelRecovery').disabled=busy||!recovering||BigInt(policy.pending_effective_height)<=BigInt(snapshot.height)+1n;
  for(const id of ['wallet','connect-signer','refresh'])$(id).disabled=busy;
  uiText('state',!wallet?'':!snapshot?'Account status has not been checked yet.':!policy?'PQC protection is not registered.':changing?'Protection change is awaiting activation. Refresh shortly.':policy.self_enforced||globallyRequired?'PQC protection is active.':'PQC protection is off. Registered keys are retained.');
  uiText('operation-help',recovering?'Use your current signing key to cancel before the replacement takes effect.':!policy?'Confirm registration in PQC Signer, then in Keplr.':policy.self_enforced?'Test a transfer of 0.001 DORA to yourself, or manage your protection.':'Re-enable protection with your existing keys.');
}
async function run(task){if(busy)return;busy=true;render();try{await task();}catch(e){progress('Operation stopped',e.message);}finally{busy=false;render();}}
const walletArgs=()=>({owner:wallet.bech32Address,walletPublicKey:b64(wallet.pubKey)});
async function refresh(){const s=session.capture();const next=await chain.snapshot(s.owner);s.assert();snapshot=next;await navigator.locks.request('pqcauth:'+N.chainId+':'+s.owner,async()=>{s.assert();await reconcile(s);});s.assert();render();}
function showReceipt(r){$('receipt').hidden=false;uiText('result',r.state==='confirmed'?'Transaction confirmed.':r.state==='rejected'?'Node rejected this transaction.':r.state==='failed'?'Transaction failed on-chain.':'Transaction outcome is still pending.');$('hash').textContent=r.txhash;uiText('receipt-help',r.state==='pending'?'Refresh to query the existing transaction. It will not be sent again.':r.state==='confirmed'?'Refresh to verify the latest protection state.':'');}
async function reconcile(s){
  const record=pending();if(!record)return;
  if(record.owner!==s.owner||record.chainId!==N.chainId||record.networkId!==N.networkId)throw Error('Pending transaction belongs to another account or network');
  let response;try{response=await chain.query('/cosmos/tx/v1beta1/txs/'+record.txhash);}catch{}
  s.assert();
  if(response?.tx_response){const final=txResult(response.tx_response,true);if(final.txhash.toUpperCase()!==record.txhash.toUpperCase())throw Error('Transaction hash mismatch');localStorage.removeItem(pendingKey(s.owner));showReceipt(final);return;}
  const outcome=assessExpiredTransaction(record,{height:snapshot.height,accountNumber:snapshot.info.account_number,sequence:snapshot.info.sequence??'0'});
  if(outcome==='expired-unused'){localStorage.removeItem(pendingKey(s.owner));showReceipt(record);uiText('result','Transaction expired without using the account sequence. You may prepare a new transaction.');}
  else showReceipt(record);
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
$('disconnect').onclick=()=>{session.change();wallet=account=snapshot=null;render();};
window.addEventListener('keplr_keystorechange',()=>{$('disconnect').click();progress('Account changed','Connect the selected Keplr account again.');});
$('refresh').onclick=()=>run(async()=>{progress('Checking account status','Reading the latest chain state.');await refresh();$('progress').close();});
$('connect-signer').onclick=()=>run(async()=>{
  const s=session.capture();progress('Connect PQC Signer','Open the PQC Signer window. Create or import your PQC key there, then approve the connection.');
  let capabilities;try{capabilities=await signer.request('ping');}catch(e){$('install').hidden=false;throw e;}
  const state=await chain.snapshot(s.owner);s.assert();assertSignerCapabilities(capabilities,state);
  $('install').hidden=true;const a=await signer.connect(walletArgs());s.assert();account=a;await refresh();$('progress').close();
});
for(const kind of ['register','transfer','disable','enable','rotate','cancelRecovery'])$(kind).onclick=()=>run(()=>navigator.locks.request('pqcauth:'+N.chainId+':'+session.owner,{ifAvailable:true},async lock=>{
  if(!lock)throw Error('Another tab is preparing a transaction for this account.');
  const s=session.capture(),w={...wallet,pubKey:new Uint8Array(wallet.pubKey)};
  if(pending())throw Error('A transaction is pending. Refresh its result first.');
  const intent={...walletArgs(),kind};progress('Confirm in PQC Signer','Unlock your PQC key in the extension. It will estimate the fee and show the operation for your approval.');
  const capabilities=await signer.request('ping'),state=await chain.snapshot(s.owner);s.assert();
  assertSignerCapabilities(capabilities,state,kind);
  const a=await signer.getAccount(walletArgs());s.assert();
  const result=await signer.sign(intent);s.assert();
  const built=verifySignerResult(intent,a,result,ml_dsa65),d=result.plan;
  progress('Checking your PQC signature','Verifying the approved transaction and current account state.');
  assertPlanState(d,await chain.snapshot(s.owner));s.assert();
  const expected={bodyBytes:new Uint8Array(built.body),authInfoBytes:new Uint8Array(built.auth),chainId:N.chainId,accountNumber:Long.fromString(d.accountNumber,true)};
  progress('Confirm in Keplr','Review the same account, fee and memo in Keplr. Keep the fee and memo unchanged.');
  const signed=await window.keplr.signDirect(N.chainId,s.owner,{...expected,bodyBytes:new Uint8Array(built.body),authInfoBytes:new Uint8Array(built.auth),accountNumber:Long.fromString(d.accountNumber,true)},{preferNoSetFee:true,preferNoSetMemo:true});s.assert();
  assertSigned(expected,signed,w.pubKey);const signature=unb64(signed.signature.signature);
  if(!secp256k1.verify(signature,p.directSignDoc(built.body,built.auth,N.chainId,d.accountNumber),w.pubKey))throw Error('Invalid Keplr signature');
  const current=await window.keplr.getKey(N.chainId);s.assert();if(current.bech32Address!==s.owner||!bytesEqual(current.pubKey,w.pubKey))throw Error('Keplr account changed');
  progress('Checking before submission','Checking that the approved transaction is still valid.');assertPlanState(d,await chain.snapshot(s.owner));s.assert();
  const raw=p.txRaw(built.body,built.auth,signature),hash=(await sha256(raw)).toUpperCase();s.assert();
  progress('Waiting for chain confirmation','Submitting once and checking the result. Do not repeat the operation.');
  const meta={owner:s.owner,chainId:N.chainId,networkId:N.networkId,kind,accountNumber:d.accountNumber,sequence:d.sequence,timeoutHeight:d.timeoutHeight};
  const receipt=await submitOnce({hash,raw,meta,guard:s.assert,persist:r=>r?localStorage.setItem(pendingKey(s.owner),JSON.stringify(r)):localStorage.removeItem(pendingKey(s.owner)),broadcast:async bytes=>(await chain.query('/cosmos/tx/v1beta1/txs',{tx_bytes:b64(bytes),mode:'BROADCAST_MODE_SYNC'})).tx_response,query:async h=>(await chain.query('/cosmos/tx/v1beta1/txs/'+h)).tx_response});
  showReceipt(receipt);progress(receipt.state==='confirmed'?'Transaction confirmed.':'Transaction result',receipt.state==='confirmed'?'The transaction is included. Refresh to verify protection activation.':receipt.state==='pending'?'Confirmation is pending. Refresh its result; do not send it again.':receipt.raw_log||receipt.state);
  snapshot=null;render();
}));
render();
