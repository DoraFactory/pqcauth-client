import { SIGNER_NETWORK as N } from './signer-config.js';
import { accountNumberOf, algorithmInfo, uint64 } from '@dorafactory/pqcauth-core/protocol';
import { publicBytes } from './signer-protocol.js';
function checkedRoleKey(key,owner,id,role){
  if(!key||key.owner!==owner||key.role!==role||
     key.status!=='KEY_STATUS_LIVE'||uint64(id)===0n||uint64(key.key_id)!==uint64(id))
    throw Error('Registered keys unavailable');
  const algorithm=chainAlgorithm(key.algorithm);
  publicBytes(key.public_key,algorithm.publicKeyBytes);
  return {algorithm:algorithm.id, publicKey:key.public_key};
}
function chainAlgorithm(name) {
  // REST encodes the protobuf enum by name. Never infer the algorithm from key length.
  if(name!=='ALGORITHM_ML_DSA_65'&&name!=='ALGORITHM_SLH_DSA_SHA2_128S')
    throw Error('Unsupported on-chain PQC algorithm. Update PQC Signer and Explorer.');
  return algorithmInfo(name);
}
export function slhEnabled(params) {
  const floor=uint64(params?.params?.slh_verification_gas_floor??'0');
  return floor>=1800n && floor<=10000000n;
}
function checkBlockTime(time) {
  if (!Number.isFinite(time) || Math.abs(Date.now()-time)>120000)
    throw Error('Block time is outside the allowed range. Check your system clock and whether the testnet node is up to date.');
}
export class SignerChain {
  constructor(fetcher=globalThis.fetch.bind(globalThis),base=N.rest,rpc=N.rpc){this.fetcher=fetcher;this.base=base;this.rpc=rpc;}
  async query(path,body,optional=false,height){
    const r=await this.fetcher(this.base+path,{method:body?'POST':'GET',headers:body?{'Content-Type':'application/json'}:height?{'X-Cosmos-Block-Height':height}:{},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(20000),cache:'no-store',redirect:'error'});
    let d;try{d=await r.json();}catch{throw Error(`Testnet returned an unreadable response (${r.status})`);}
    const absent=optional&&r.status===500&&d?.code===2&&d.message==='codespace pqcauth code 5: PQC account policy not found';
    if(!r.ok&&r.status===404&&d?.code===5&&path.startsWith('/cosmos/auth/v1beta1/account_info/'))throw Error('This account has no on-chain record yet. Receive test DORA, then retry.');
    if(!r.ok&&!absent)throw Object.assign(Error(`Testnet query failed (${r.status})`),{status:r.status});
    if(!absent&&(!d||typeof d!=='object'||Array.isArray(d)))throw Error(`Testnet returned an unreadable response (${r.status})`);
    if(height){
      const returned=r.headers.get('x-cosmos-block-height');
      if(absent&&returned===null){
        // gRPC gateways can omit metadata on errors. Registration always writes
        // both keys with the policy, so require an empty key list at this height.
        const list=await this.query(path+'/keys?pagination.limit=1',undefined,false,height);
        if(Array.isArray(list.keys)&&list.keys.length===0&&list.pagination&&
           (list.pagination.next_key===null||list.pagination.next_key===''))return null;
        throw Error('Unable to confirm an unregistered account at the requested block.');
      }
      if(returned!==height)throw Error('Node did not return the requested state height');
    }
    return absent?null:d;
  }
  policy(owner){return this.query(`/doravota/pqcauth/v1/accounts/${owner}`,undefined,true);}
  async policyAtHeight(owner,height){
    // An unregistered policy query is an HTTP 500 on the current gateway.
    // Repeating that expected error triggers Chrome extension request backoff.
    // First use the successful, height-pinned keys endpoint. Registration
    // atomically writes policy plus both role keys, and current keys cannot be
    // removed by revocation/history compaction. Thus an explicitly empty,
    // complete key list proves absence in supported valid chain state.
    // Never infer absence from a failed, malformed, partial or unpinned reply.
    const path=`/doravota/pqcauth/v1/accounts/${owner}`;
    const list=await this.query(path+'/keys?pagination.limit=1',undefined,false,height);
    if(!Array.isArray(list.keys)||list.keys.length>1||!list.pagination||
       !(list.pagination.next_key===null||typeof list.pagination.next_key==='string'))
      throw Error('Invalid PQC key list at the requested block.');
    if(list.keys.length===0){
      if(list.pagination.next_key!==null&&list.pagination.next_key!=='')
        throw Error('Incomplete PQC key list at the requested block.');
      return null;
    }
    // Keys without a readable policy are inconsistent, not an unregistered
    // account. Keep the error instead of offering to create replacement keys.
    if(list.keys[0]?.owner!==owner)throw Error('Invalid PQC key list at the requested block.');
    const result=await this.query(path,undefined,false,height);
    const policy=result?.policy;
    if(policy?.owner!==owner||typeof policy.self_enforced!=='boolean')throw Error('Incomplete PQC account state');
    if(result.active_signing_key)
      checkedRoleKey(result.active_signing_key,owner,policy.current_signing_key_id,'KEY_ROLE_SIGNING');
    else if(uint64(policy.pending_effective_height??'0')<=uint64(height))
      throw Error('Incomplete PQC account state');
    return result;
  }
  async recoveryKeyRecordAtHeight(owner,id,height){
    const keyId=uint64(id);
    if(keyId===0n)throw Error('Registered recovery key unavailable');
    const result=await this.query(`/doravota/pqcauth/v1/accounts/${owner}/keys/${keyId}`,undefined,false,height);
    return checkedRoleKey(result?.key,owner,keyId,'KEY_ROLE_RECOVERY');
  }
  async recoveryKeyAtHeight(owner,id,height){
    const key=await this.recoveryKeyRecordAtHeight(owner,id,height);
    // Older consumers receive only bytes and use the ML verifier unconditionally.
    if(key.algorithm!==1)throw Error('This recovery key requires SLH-DSA support. Update PQC Signer.');
    return key.publicKey;
  }
  async status(){
    const r=await this.fetcher(this.rpc+'/status',{signal:AbortSignal.timeout(10000),cache:'no-store',redirect:'error'});
    if(!r.ok)throw Error(`Testnet RPC status failed (${r.status})`);
    const d=(await r.json()).result;
    if(!d||d.node_info?.network!==N.chainId||d.sync_info?.catching_up!==false)throw Error('Testnet RPC identity or sync state mismatch');
    return {height:d.sync_info.latest_block_height,chain_id:d.node_info.network,time:d.sync_info.latest_block_time};
  }
  async snapshot(owner){
    const nodeIdentity=this.query('/cosmos/base/tendermint/v1beta1/node_info').then(node=>{
      if(node.default_node_info?.network!==N.chainId||node.application_version?.app_name!=='dorad')
        throw Error('Testnet identity, version or freshness mismatch');
    });
    const pinnedState=this.status().then(async h=>{
      const time=Date.parse(h?.time);
      if(h?.chain_id!==N.chainId)
        throw Error('Testnet identity, version or freshness mismatch');
      checkBlockTime(time);
      const height=uint64(h.height),pinned=height.toString();
      if(height===0n||height>0x7fffffffffffffffn)throw Error('Invalid chain account or block height');
      const [params,policy,account]=await Promise.all([
        this.query('/doravota/pqcauth/v1/params',undefined,false,pinned),
        this.policyAtHeight(owner,pinned),
        this.query(`/cosmos/auth/v1beta1/account_info/${owner}`,undefined,false,pinned)
      ]);
      // Registration has only pending IDs until the next block. Keep the
      // pending policy so callers cannot treat it as an unregistered account.
      const recoveryKey=policy?.active_signing_key && slhEnabled(params)
        ? await this.recoveryKeyRecordAtHeight(owner,policy.policy.recovery_key_id,pinned) : null;
      return {height,time,params,policy,account,recoveryKey};
    });
    const [,{height,time,params,policy,account,recoveryKey}]=await Promise.all([nodeIdentity,pinnedState]);
    checkBlockTime(time);
    if(params.params?.network_id!==N.networkId||!emergencyModes.includes(params.effective_emergency_mode))throw Error('Testnet identity, version, freshness or emergency state mismatch');
    if(!['ENFORCEMENT_MODE_OPTIONAL','ENFORCEMENT_MODE_REQUIRED_FOR_REGISTERED','ENFORCEMENT_MODE_REQUIRED'].includes(params.effective_enforcement_mode))throw Error('PQC enforcement is disabled or unknown');
    if(account?.info?.address!==owner)throw Error('Invalid chain account or block height');
    return {height:height.toString(),params,slhEnabled:slhEnabled(params),policy,info:account.info,...(recoveryKey?{recoveryKey}:{})};
  }
}
// The website can request cancellation, but only the pinned on-chain policy
// selects the pending key and version that the current signing key can cancel.
export function cancellationTarget(s){
  const p=s.policy?.policy, active=s.policy?.active_signing_key;
  if(!active || p?.pending_change_kind!=='POLICY_CHANGE_KIND_RECOVER_SIGNING')
    throw Error('No pending signing key recovery to cancel.');
  const id=uint64(p.pending_signing_key_id), version=uint64(p.pending_policy_version);
  const effective=uint64(p.pending_effective_height);
  if(id<=uint64(active.key_id) || version!==uint64(p.policy_version)+1n ||
     effective!==uint64(active.inactive_from_height) || effective<=uint64(s.height)+1n)
    throw Error('Recovery changed or the cancellation window has closed.');
  return {pendingKeyId:String(id),pendingPolicyVersion:String(version),effectiveHeight:String(effective)};
}

const emergencyModes=['EMERGENCY_MODE_NORMAL','EMERGENCY_MODE_PAUSE_NEW_KEYS','EMERGENCY_MODE_PAUSE_PQC_TRANSACTIONS'];
// Reading an account is safe during either pause. The chain still requires
// the active signing factor for cancellation and rejects new key operations.
export function assertOperationAllowed(state,kind){
  const mode=state.params?.effective_emergency_mode;
  if(!emergencyModes.includes(mode))throw Error('Unknown emergency mode. Refresh the account.');
  if(kind==='cancelRecovery')return;
  if(mode==='EMERGENCY_MODE_PAUSE_PQC_TRANSACTIONS')throw Error('PQC transactions are paused. You can still cancel a pending recovery.');
  if(mode==='EMERGENCY_MODE_PAUSE_NEW_KEYS' && ['register','rotate'].includes(kind))
    throw Error('New PQC keys are paused. Try again after the pause ends.');
}

export function assertPlanState(d,s){
  assertOperationAllowed(s,d.kind);
  if(accountNumberOf(s.info)!==d.accountNumber||uint64(s.info.sequence??'0').toString()!==d.sequence)throw Error('Account sequence changed; rebuild transaction');
  if(s.info.pub_key&&(s.info.pub_key['@type']!=='/cosmos.crypto.secp256k1.PubKey'||s.info.pub_key.key!==d.walletPublicKey))throw Error('Classical public key mismatch');
  const height=uint64(s.height),expiry=uint64(d.timeoutHeight);
  if(expiry<=height||expiry>height+120n)throw Error('Transaction expired or validity is too long');
  if(d.v===2 && [d.signingAlgorithm,d.recoveryAlgorithm,d.newSigningAlgorithm].includes(2) && !slhEnabled(s.params))
    throw Error('SLH-DSA-SHA2-128s is not enabled at this block.');
  if(d.kind==='register'){
    if(s.policy===null)return;
    if(!s.policy?.policy)throw Error('Incomplete PQC account state');
    throw Error('Account is already registered');
  }
  const p=s.policy;
  if(!p?.active_signing_key||p.active_signing_key.public_key!==d.signingPublicKey||uint64(p.active_signing_key.key_id).toString()!==d.keyId||uint64(p.policy.policy_version).toString()!==d.policyVersion)throw Error('PQC policy or signing key changed');
  if(d.kind!=='cancelRecovery' && uint64(p.policy.pending_effective_height??'0')!==0n)throw Error('PQC policy or signing key changed');
  if(chainAlgorithm(p.active_signing_key.algorithm).id!==(d.v===1?1:d.signingAlgorithm))throw Error('PQC signing algorithm changed');
  if((s.recoveryKey || slhEnabled(s.params)) &&
     (s.recoveryKey?.publicKey!==d.recoveryPublicKey || s.recoveryKey?.algorithm!==(d.v===1?1:d.recoveryAlgorithm)))
    throw Error('PQC recovery key or algorithm changed');
  if(d.kind==='cancelRecovery'){
    const target=cancellationTarget(s);
    if(target.pendingKeyId!==d.pendingKeyId || target.pendingPolicyVersion!==d.pendingPolicyVersion ||
       target.effectiveHeight!==d.effectiveHeight || expiry>=uint64(target.effectiveHeight))
      throw Error('Pending recovery changed. Review the current request again.');
    return;
  }
  if(d.kind==='rotate'){
    const next=uint64(p.next_key_id,'next_key_id');
    if(next<=uint64(p.active_signing_key.key_id)||next<=uint64(p.policy.recovery_key_id)||next.toString()!==d.newKeyId)
      throw Error('Replacement key ID changed. Prepare the rotation again.');
    return;
  }
  if(['send','delegate','explorer'].includes(d.kind)? !requiresPqc(s) : d.kind==='enable'?p.policy.self_enforced!==false:p.policy.self_enforced!==true)throw Error('Protection state does not permit this operation');
  if(d.kind==='disable'&&s.params.effective_enforcement_mode!=='ENFORCEMENT_MODE_OPTIONAL')throw Error('Network does not allow disabling protection');
}

// Mirrors v1.1.0 classic-account enforcement; absence is distinct from query failure.
export function requiresPqc(s) {
  const mode=s.params?.effective_enforcement_mode;
  if(!['ENFORCEMENT_MODE_OPTIONAL','ENFORCEMENT_MODE_REQUIRED_FOR_REGISTERED','ENFORCEMENT_MODE_REQUIRED'].includes(mode))throw Error('Unknown or disabled enforcement mode');
  if(s.policy!==null && typeof s.policy?.policy?.self_enforced!=='boolean')throw Error('Incomplete PQC account state');
  if(s.policy && uint64(s.policy.policy.pending_effective_height??'0')!==0n)throw Error('Protection is changing. Refresh after activation.');
  if(s.policy && !s.policy.active_signing_key)throw Error('Incomplete PQC account state');
  const required=!!s.policy?.policy.self_enforced || mode==='ENFORCEMENT_MODE_REQUIRED' || (mode==='ENFORCEMENT_MODE_REQUIRED_FOR_REGISTERED'&&!!s.policy);
  if(required)assertOperationAllowed(s,'send');
  return required;
}
