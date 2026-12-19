import {normalizeMessages} from './explorer-messages.js';
// Testnet Explorer coordinator. The website never receives PQC secret material.
import Long from 'long';
import { secp256k1 } from '@noble/curves/secp256k1.js';
import * as p from '@dorafactory/pqcauth-core/protocol';
import { b64, unb64, bytesEqual, sha256, storageKey } from '@dorafactory/pqcauth-core/bytes';
import { assertWalletBinding, assertSigned, submitOnce, txResult, transactionTimeout, assessExpiredTransaction } from './index.js';
import { PqcSignerClient } from './signer-client.js';
import { verifySignerResult, intentRequest } from './signer-protocol.js';
import { SignerChain, assertPlanState, requiresPqc, cancellationTarget, assertOperationAllowed } from './signer-chain.js';
import { SIGNER_NETWORK as N } from './signer-config.js';
export { SIGNER_NETWORK, SIGNER_ORIGINS } from './signer-config.js';
export { SignerChain } from './signer-chain.js';
export { requiresPqc } from './signer-chain.js';
export { formatDora } from './index.js';

function sameHash(a,b){
  return typeof a==='string' && typeof b==='string' && /^[0-9a-f]{64}$/i.test(a) && a.toUpperCase()===b.toUpperCase();
}
function canonicalJson(value){
  if(typeof value==='bigint')return JSON.stringify(value.toString());
  if(value instanceof Uint8Array)return JSON.stringify(b64(value));
  if(Array.isArray(value))return '['+value.map(v=>canonicalJson(v===undefined?null:v)).join(',')+']';
  if(value&&typeof value==='object'){
    const keys=Object.keys(value).filter(k=>value[k]!==undefined).sort();
    return '{'+keys.map(k=>JSON.stringify(k)+':'+canonicalJson(value[k])).join(',')+'}';
  }
  return JSON.stringify(value);
}
const SHA256_K=new Uint32Array([
  0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
  0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
  0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
  0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
  0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
  0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
  0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
  0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2,
]);
function sha256HexSync(bytes){
  const bitLen=bytes.length*8;
  const padded=new Uint8Array(((bytes.length+9+63)&~63));
  padded.set(bytes);padded[bytes.length]=0x80;
  const view=new DataView(padded.buffer);
  view.setUint32(padded.length-8,Math.floor(bitLen/0x100000000),false);
  view.setUint32(padded.length-4,bitLen>>>0,false);
  const h=new Uint32Array([0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19]);
  const w=new Uint32Array(64);
  for(let off=0;off<padded.length;off+=64){
    for(let i=0;i<16;i++)w[i]=view.getUint32(off+i*4,false);
    for(let i=16;i<64;i++){
      const s0=((w[i-15]>>>7)|(w[i-15]<<25))^((w[i-15]>>>18)|(w[i-15]<<14))^(w[i-15]>>>3);
      const s1=((w[i-2]>>>17)|(w[i-2]<<15))^((w[i-2]>>>19)|(w[i-2]<<13))^(w[i-2]>>>10);
      w[i]=(w[i-16]+s0+w[i-7]+s1)>>>0;
    }
    let [a,b,c,d,e,f,g,hh]=h;
    for(let i=0;i<64;i++){
      const S1=((e>>>6)|(e<<26))^((e>>>11)|(e<<21))^((e>>>25)|(e<<7));
      const ch=(e&f)^(~e&g);
      const t1=(hh+S1+ch+SHA256_K[i]+w[i])>>>0;
      const S0=((a>>>2)|(a<<30))^((a>>>13)|(a<<19))^((a>>>22)|(a<<10));
      const maj=(a&b)^(a&c)^(b&c);
      const t2=(S0+maj)>>>0;
      hh=g;g=f;f=e;e=(d+t1)>>>0;d=c;c=b;b=a;a=(t1+t2)>>>0;
    }
    h[0]=(h[0]+a)>>>0;h[1]=(h[1]+b)>>>0;h[2]=(h[2]+c)>>>0;h[3]=(h[3]+d)>>>0;
    h[4]=(h[4]+e)>>>0;h[5]=(h[5]+f)>>>0;h[6]=(h[6]+g)>>>0;h[7]=(h[7]+hh)>>>0;
  }
  return Array.from(h,x=>x.toString(16).padStart(8,'0')).join('').toUpperCase();
}
function requestDigest(transaction){
  const canonical=canonicalJson({messages:transaction?.messages??[],memo:transaction?.memo??''});
  return sha256HexSync(new TextEncoder().encode(canonical));
}

export function supportsCurrentSigner(capabilities){
  return capabilities?.version===1 && capabilities.cancelRecoveryDuringPause===true &&
    capabilities.exportRequiresPassword===true &&
    Array.isArray(capabilities.actions) && capabilities.actions.includes('cancelRecovery') &&
    Array.isArray(capabilities.algorithms) && [1,2].every(id=>capabilities.algorithms.includes(id)) &&
    Array.isArray(capabilities.backupVersions) && Array.isArray(capabilities.encryptedBackupVersions) &&
    [7,9].every(v=>capabilities.backupVersions.includes(v)&&capabilities.encryptedBackupVersions.includes(v));
}

export function assertSignerCapabilities(capabilities,state,kind){
  // Only new setup and replacement backups require the current export policy.
  // An existing signer may still be able to cancel a time-sensitive recovery.
  if((kind==='register'||kind==='rotate'||(kind==='connect'&&!state?.policy?.active_signing_key)) &&
     !supportsCurrentSigner(capabilities)){
    const error=Error('Update PQC Signer and reload this page before creating, registering or rotating keys. The installed version lacks the required backup protections.');
    error.code='SIGNER_UPDATE_REQUIRED';
    throw error;
  }
  if((state?.policy?.active_signing_key?.algorithm==='ALGORITHM_SLH_DSA_SHA2_128S' || state?.recoveryKey?.algorithm===2) &&
     !(Array.isArray(capabilities?.algorithms) && capabilities.algorithms.includes(2))){
    const error=Error('This account uses SLH-DSA-SHA2-128s. Update PQC Signer before approving a transaction.');
    error.code='SIGNER_UPDATE_REQUIRED';
    throw error;
  }
  if(kind==='cancelRecovery' && state?.params?.effective_emergency_mode!=='EMERGENCY_MODE_NORMAL' &&
     capabilities?.cancelRecoveryDuringPause!==true){
    const error=Error('Update PQC Signer to cancel recovery while the network is paused.');
    error.code='SIGNER_UPDATE_REQUIRED';throw error;
  }
  // Earlier builds report only protocol version 1 and reject delegation fields.
  if(['delegate','explorer','rotate','cancelRecovery'].includes(kind)&&(capabilities?.version!==1||!Array.isArray(capabilities.actions)||!capabilities.actions.includes(kind))){
    const e=Error('Reload Dora PQC Signer in Chrome Extensions, then refresh Explorer. The running signer does not support this transaction type yet.');
    e.code='SIGNER_UPDATE_REQUIRED';throw e;
  }
}

export function transferIntent(transaction, identity) {
  if(transaction.chainId!==N.chainId||transaction.signerAddress!==identity.owner)throw Error('Transaction account or network mismatch');
  if(transaction.fee?.granter||transaction.fee?.payer)throw Error('PQC fee grants and fee payers are not supported yet');
  const messages=normalizeMessages(transaction.messages,identity.owner),[m]=messages,v=m.value;
  if(messages.length===1&&m.typeUrl==='/cosmos.staking.v1beta1.MsgDelegate')return intentRequest({...identity,kind:'delegate',validator:v.validatorAddress,amount:v.amount.amount,memo:transaction.memo||''});
  if(messages.length===1&&m.typeUrl==='/cosmos.bank.v1beta1.MsgSend'&&v.amount.length===1&&v.amount[0].denom==='peaka')return intentRequest({...identity,kind:'send',recipient:v.toAddress,amount:v.amount[0].amount,memo:transaction.memo||''});
  return intentRequest({...identity,kind:'explorer',messages,memo:transaction.memo||''});
}
export function routeTransaction(transaction,state) {
  // Lifecycle operations have mandatory proofs even when ordinary transfers do not.
  if(transaction.messages.some(m=>m.typeUrl.startsWith('/doravota.pqcauth.')))throw Error('Manage protection from the PQCAuth tab');
  if(!requiresPqc(state))return 'classic';
  if(!state.policy)throw Error('This network requires PQC protection. Register in the PQCAuth tab first.');
  return 'hybrid';
}
export class ExplorerCoordinator {
  constructor({chain=new SignerChain(),signer=new PqcSignerClient(),keplr=()=>globalThis.keplr,storage=globalThis.localStorage,locks=globalThis.navigator?.locks,capture,progress=()=>{},receipt=()=>{}}){
    Object.assign(this,{chain,signer,keplr,storage,locks,capture,progress,receipt});
  }
  async checkSigner(){return supportsCurrentSigner(await this.signer.request('ping'));}
  pendingKey(owner){return storageKey(N.chainId,owner,'pending');}
  pending(owner){return JSON.parse(this.storage.getItem(this.pendingKey(owner))||'null');}
  persist(owner,result){result?this.storage.setItem(this.pendingKey(owner),JSON.stringify(result)):this.storage.removeItem(this.pendingKey(owner));}
  historyKey(owner){return storageKey(N.chainId,owner,'unresolved');}
  unresolved(owner){
    const records=JSON.parse(this.storage.getItem(this.historyKey(owner))||'[]');
    if(!Array.isArray(records)||records.some(r=>r?.owner!==owner || r.chainId!==N.chainId ||
       r.networkId!==N.networkId || r.state!=='pending' || typeof r.txhash!=='string' || !/^[0-9a-f]{64}$/i.test(r.txhash)))
      throw Error('Invalid unresolved transaction record');
    return records;
  }
  // Query only. A matching included receipt closes this archive entry, never
  // the live transaction, even if a different tab submits during the query.
  async settleArchived(owner,hash,assertActive=()=>{}){
    const accountGuard=this.capture(owner);
    const guard=()=>{accountGuard();assertActive();};
    guard();
    if(!this.locks)throw Error('Use a browser with account-lock support');
    if(!this.unresolved(owner).some(r=>sameHash(r.txhash,hash)))return null;
    let response;
    try { response=await this.chain.query('/cosmos/tx/v1beta1/txs/'+hash.toUpperCase()); }
    catch(e){
      guard();
      if(e?.status===404)return null;
      throw e;
    }
    guard();
    if(!response?.tx_response)return null;
    const result=txResult(response.tx_response,true);
    if(!sameHash(result.txhash,hash))throw Error('Receipt hash mismatch');
    return this.locks.request('pqcauth:'+N.chainId+':'+owner,{},()=>{
      guard();
      const records=this.unresolved(owner);
      if(!records.some(r=>sameHash(r.txhash,hash)))return null;
      const rest=records.filter(r=>!sameHash(r.txhash,hash));
      if(rest.length)this.storage.setItem(this.historyKey(owner),JSON.stringify(rest));
      else this.storage.removeItem(this.historyKey(owner));
      return result;
    });
  }
  // Only a fresh cancellation can replace an expired journal entry whose
  // sequence was consumed. This does not imply the old transaction succeeded.
  canCancelPastPending(owner,state){
    const r=this.pending(owner);
    if(!r)return true;
    if(r.owner!==owner || r.chainId!==N.chainId || r.networkId!==N.networkId ||
       r.state!=='pending' || !/^[0-9a-f]{64}$/i.test(r.txhash) ||
       state.policy?.policy?.owner!==owner || state.info.address!==owner)return false;
    cancellationTarget(state);
    return assessExpiredTransaction(r,{height:state.height,accountNumber:p.accountNumberOf(state.info),sequence:state.info.sequence??'0'})==='review';
  }
  // Informational only. Without a receipt the first usable snapshot is AFTER
  // timeout, and the next block must still precede activation.
  cancellationWindow(owner,state){
    const r=this.pending(owner);
    if(!r?.timeoutHeight||r.owner!==owner||r.chainId!==N.chainId||r.networkId!==N.networkId||
       state.policy?.policy?.owner!==owner||state.info?.address!==owner)return null;
    const timeout=p.uint64(r.timeoutHeight);
    if(!timeout||timeout<p.uint64(state.height))return null;
    const reviewHeight=timeout+1n;
    const lastInclusionHeight=BigInt(cancellationTarget(state).effectiveHeight)-1n;
    return {reviewHeight:String(reviewHeight),lastInclusionHeight:String(lastInclusionHeight),overlap:reviewHeight<lastInclusionHeight};
  }
  async finishReceipt(owner,hash,result,guard){
    if(!this.locks)throw Error('Use a browser with account-lock support');
    return this.locks.request('pqcauth:'+N.chainId+':'+owner,{},()=>{
      guard();
      const current=this.pending(owner);
      if(!sameHash(current?.txhash,hash))return current;
      this.persist(owner,null);this.receipt(result);return result;
    });
  }
  async reconcile(owner,state,guard=()=>{}){
    const r=this.pending(owner);if(!r)return null;
    if(r.owner!==owner||r.chainId!==N.chainId||r.networkId!==N.networkId||! /^[0-9a-f]{64}$/i.test(r.txhash))throw Error('Invalid pending transaction record');
    let found;try{found=(await this.chain.query('/cosmos/tx/v1beta1/txs/'+r.txhash.toUpperCase())).tx_response;}catch{}
    guard();
    if(found){const final=txResult(found,true);if(!sameHash(final.txhash,r.txhash))throw Error('Receipt hash mismatch');return this.finishReceipt(owner,r.txhash,final,guard);}
    const expired=assessExpiredTransaction(r,{height:state.height,accountNumber:p.accountNumberOf(state.info),sequence:state.info.sequence??'0'});
    if(expired==='expired-unused'){return this.finishReceipt(owner,r.txhash,{...r,state:'expired-unused'},guard);}
    if(sameHash(this.pending(owner)?.txhash,r.txhash))this.receipt(r);return this.pending(owner);
  }
  async includedReceipt(hash){
    const result=txResult((await this.chain.query('/cosmos/tx/v1beta1/txs/'+hash.toUpperCase())).tx_response,true);
    if(!sameHash(result.txhash,hash))throw Error('Receipt hash mismatch');
    return result;
  }
  async settle(owner,hash){
    const guard=this.capture(owner),pending=this.pending(owner);
    if(!pending||!sameHash(pending.txhash,hash))return null;
    const result=await this.includedReceipt(hash);
    return this.finishReceipt(owner,hash,result,guard);
  }
  // Already inside the account lock. Never report a previous receipt through
  // the new request's hash, progress or completion callbacks.
  async stopForPrevious(owner,prior,guard,currentRequestDigest){
    if(prior.owner!==owner||prior.chainId!==N.chainId||prior.networkId!==N.networkId||
       typeof prior.txhash!=='string'||!/^[0-9a-f]{64}$/i.test(prior.txhash))throw Error('Invalid pending transaction record');
    let receipt;
    try{receipt=await this.includedReceipt(prior.txhash);}catch{/* Unavailable or invalid receipt. Keep the journal. */}
    guard();
    if(receipt&&sameHash(this.pending(owner)?.txhash,prior.txhash))this.persist(owner,null);
    const state=receipt?.state??'pending';
    // An ordinary classic transaction cleanly accepted by the node that is now
    // confirmed on chain should not block a different follow-up transaction if
    // the dialog closed before settlement ran.
    if(state==='confirmed'&&prior.kind==='classic'&&prior.broadcastAccepted===true&&
       typeof prior.requestDigest==='string'&&typeof currentRequestDigest==='string'&&
       prior.requestDigest!==currentRequestDigest){
      return;
    }
    const message=state==='pending'?'is still pending':'was '+state;
    throw Object.assign(Error('Previous transaction '+message+'. This transaction was not sent. Review the previous hash before continuing: '+prior.txhash),
      {code:'PREVIOUS_TRANSACTION',previousState:state,previousTxhash:prior.txhash});
  }
  async feeMode(owner){
    const guard=this.capture(owner),state=await this.chain.snapshot(owner);guard();
    return requiresPqc(state)?'signer':'manual';
  }
  async refresh(owner){const guard=this.capture(owner),state=await this.chain.snapshot(owner);guard();await this.reconcile(owner,state,guard);guard();return state;}
  async identity(owner,guard){
    const k=await this.keplr()?.getKey(N.chainId);guard();
    if(!k||k.bech32Address!==owner||k.algo!=='secp256k1'||k.isNanoLedger)throw Error('Select the connected software Keplr account before continuing');
    assertWalletBinding(owner,k.pubKey);return {owner,walletPublicKey:b64(k.pubKey)};
  }
  async connect(owner, onStage = () => {}) {
    const guard = this.capture(owner);
    this.progress('connect');
    onStage('keplr');
    const identity = await this.identity(owner, guard);
    onStage('detect');
    const capabilities=await this.signer.request('ping');
    guard();
    const state=await this.chain.snapshot(owner);
    guard();
    assertSignerCapabilities(capabilities,state,'connect');
    onStage('signer');
    const account = await this.signer.connect(identity);
    guard();
    return account;
  }
  async withAccount(owner,work,assertActive=()=>{},cancel=false,currentRequestDigest){
    if(!this.locks)throw Error('Use a browser with account-lock support');
    const accountGuard=this.capture(owner);
    const guard=()=>{accountGuard();assertActive();};
    guard();
    return this.locks.request('pqcauth:'+N.chainId+':'+owner,{ifAvailable:true},async lock=>{
      if(!lock)throw Error('Another tab is preparing a transaction for this account');guard();
      const prior=!cancel&&this.pending(owner);
      if(prior)await this.stopForPrevious(owner,prior,guard,currentRequestDigest);
      return work(guard);
    });
  }
  async manage(kind,owner,assertActive=()=>{}){
    if(!['register','enable','disable','rotate','cancelRecovery'].includes(kind))throw Error('Unsupported management operation');
    return this.withAccount(owner,async guard=>{
      const state=await this.chain.snapshot(owner);
      guard();
      assertOperationAllowed(state,kind);
      if(kind==='cancelRecovery'){
        cancellationTarget(state);
        if(!this.canCancelPastPending(owner,state))throw Error('A transaction is pending. Check its result before sending again.');
      }
      const intent={...await this.identity(owner,guard),kind};
      return this.hybrid(intent,guard,undefined,state);
    },assertActive,kind==='cancelRecovery');
  }
  async execute({transaction:input,wallet,manualFeesEdited=false,assertActive=()=>{},onBroadcast=()=>{}},classic){
    assertActive();
    if(input.chainId!==N.chainId)return classic();
    // Freeze the request before any await; the widget can continue rendering independently.
    const transaction=structuredClone(input),owner=transaction.signerAddress;
    const digest=requestDigest(transaction);
    return this.withAccount(owner,async guard=>{
      this.progress('checking');const state=await this.chain.snapshot(owner);guard();
      if(routeTransaction(transaction,state)==='hybrid'){
        if(manualFeesEdited)throw Error('Protection is active. Reopen the form to review the signer fee.');
        if(wallet!=='Keplr')throw Error('Protected accounts currently require Keplr and PQC Signer');
        // Validate support before asking the user to connect the plugin.
        const key=await this.identity(owner,guard),intent=transferIntent(transaction,key);
        const r=await this.hybrid(intent,guard,onBroadcast,state);
        return {tx_response:r};
      }
      let attempted=false,deadline;
      const checkpoint=async(stage,details)=>{
        guard();this.progress(stage==='broadcast'?'submitting':'classic');
        const latest=await this.chain.snapshot(owner);guard();
        if(routeTransaction(transaction,latest)!=='classic'||String(latest.info.sequence??'0')!==String(transaction.signerData.sequence)||p.accountNumberOf(latest.info)!==String(transaction.signerData.accountNumber))throw Error('Account state changed. Prepare the transaction again.');
        if(stage==='sign'){deadline=transactionTimeout(latest.height);return deadline;}
        if(stage==='broadcast'){
          if(!deadline||details?.timeoutHeight!==deadline||details.sequence!==String(transaction.signerData.sequence)||
             !/^[0-9a-f]{64}$/i.test(details.hash)||BigInt(latest.height)>=BigInt(deadline))
            throw Error('Signed transaction validity changed. Prepare the transaction again.');
          if(attempted)throw Error('Repeated broadcast refused');
          onBroadcast(details.hash);guard();
          this.persist(owner,{owner,chainId:N.chainId,networkId:N.networkId,kind:'classic',accountNumber:p.accountNumberOf(latest.info),sequence:details.sequence,timeoutHeight:deadline,txhash:details.hash,state:'pending',requestDigest:digest});attempted=true;guard();
        }
      };
      try{
        const response=await classic(checkpoint);guard();
        const r=txResult(response.tx_response);
        const current=this.pending(owner);
        if(!sameHash(r.txhash,current?.txhash))throw Error('Broadcast hash mismatch');
        if(r.state==='rejected')this.persist(owner,null);
        else this.persist(owner,{...current,broadcastAccepted:true});
        this.receipt(r);this.progress(r.state);return {...response,tx_response:r};
      }catch(e){
        if(e.code==='BROADCAST_NOT_ATTEMPTED') { if(attempted)this.persist(owner,null); throw e; }
        if(e.txResponse&&attempted){const r=txResult(e.txResponse);if(r.state==='rejected'&&sameHash(r.txhash,this.pending(owner)?.txhash)){this.persist(owner,null);this.receipt(r);}}
        if(attempted&&this.pending(owner)){
          const pending=this.pending(owner);this.receipt(pending);this.progress('pending');
          // The widget receives a hash for polling, not a claim of inclusion.
          return {tx_response:pending,broadcastUnknown:true};
        }
        throw e;
      }
    },assertActive,false,digest);
  }
  async hybrid(intent,guard,onBroadcast=()=>{},state){
    const previous=this.pending(intent.owner);
    this.progress('checkingSigner');
    const capabilities=await this.signer.request('ping');guard();
    assertSignerCapabilities(capabilities,state,intent.kind);
    let account;
    try{account=await this.signer.getAccount({owner:intent.owner,walletPublicKey:intent.walletPublicKey});}
    catch(e){
      // Only a missing website grant leads to connection; all other failures stop.
      if(!e.message.includes('Connect and approve this account'))throw e;
      guard();
      this.progress('connect');
      account=await this.signer.connect({owner:intent.owner,walletPublicKey:intent.walletPublicKey});
    }
    guard();this.progress('pqc');
    const result=await this.signer.sign(intent);guard();
    const built=verifySignerResult(intent,account,result),d=result.plan;
    this.progress('verifying');assertPlanState(d,await this.chain.snapshot(intent.owner));guard();
    const expected={bodyBytes:new Uint8Array(built.body),authInfoBytes:new Uint8Array(built.auth),chainId:N.chainId,accountNumber:Long.fromString(d.accountNumber,true)};
    this.progress('keplr');
    const signed=await this.keplr().signDirect(N.chainId,intent.owner,{...expected,bodyBytes:new Uint8Array(built.body),authInfoBytes:new Uint8Array(built.auth),accountNumber:Long.fromString(d.accountNumber,true)},{preferNoSetFee:true,preferNoSetMemo:true});guard();
    assertSigned(expected,signed,unb64(intent.walletPublicKey));const sig=unb64(signed.signature.signature);
    if(!secp256k1.verify(sig,p.directSignDoc(built.body,built.auth,N.chainId,d.accountNumber),unb64(intent.walletPublicKey)))throw Error('Invalid Keplr signature');
    const current=await this.identity(intent.owner,guard);if(current.walletPublicKey!==intent.walletPublicKey)throw Error('Keplr account changed');
    this.progress('verifying');
    const latest=await this.chain.snapshot(intent.owner);guard();assertPlanState(d,latest);
    const raw=p.txRaw(built.body,built.auth,sig),hash=(await sha256(raw)).toUpperCase();guard();
    this.progress('submitting');
    const meta={owner:intent.owner,chainId:N.chainId,networkId:N.networkId,kind:intent.kind,accountNumber:d.accountNumber,sequence:d.sequence,timeoutHeight:d.timeoutHeight};
    if(previous){
      if(intent.kind!=='cancelRecovery'||!sameHash(this.pending(intent.owner)?.txhash,previous.txhash)||
         !this.canCancelPastPending(intent.owner,latest))throw Error('Pending transaction changed. Refresh and retry.');
      // Preserve the original hash even if the cancellation is rejected.
      const history=this.unresolved(intent.owner);
      if(!history.some(r=>sameHash(r.txhash,previous.txhash)))
        this.storage.setItem(this.historyKey(intent.owner),JSON.stringify([...history,previous]));
    }
    onBroadcast(hash);guard();
    const r=await submitOnce({hash,raw,meta,guard,persist:value=>this.persist(intent.owner,value),broadcast:async bytes=>(await this.chain.query('/cosmos/tx/v1beta1/txs',{tx_bytes:b64(bytes),mode:'BROADCAST_MODE_SYNC'})).tx_response,query:async h=>(await this.chain.query('/cosmos/tx/v1beta1/txs/'+h)).tx_response});
    this.receipt(r);this.progress(r.state);return r;
  }
}
