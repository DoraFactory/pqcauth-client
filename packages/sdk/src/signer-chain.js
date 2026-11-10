import { SIGNER_NETWORK as N } from './signer-config.js';
import { uint64 } from '@dorafactory/pqcauth-core/protocol';
export class SignerChain {
  constructor(fetcher=globalThis.fetch,base=N.rest){this.fetcher=fetcher;this.base=base;}
  async query(path,body,optional=false,height){
    const r=await this.fetcher(this.base+path,{method:body?'POST':'GET',headers:body?{'Content-Type':'application/json'}:height?{'X-Cosmos-Block-Height':height}:{},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(20000),cache:'no-store',redirect:'error'});
    let d;try{d=await r.json();}catch{throw Error(`Testnet returned an unreadable response (${r.status})`);}
    if(optional&&r.status===500&&d.code===2&&d.message==='codespace pqcauth code 5: PQC account policy not found')return null;
    if(!r.ok)throw Error(`Testnet query failed (${r.status})`);
    if(height&&r.headers.get('x-cosmos-block-height')!==height)throw Error('Node did not return the requested state height');return d;
  }
  policy(owner){return this.query(`/doravota/pqcauth/v1/accounts/${owner}`,undefined,true);}
  async snapshot(owner){
    const [node,block]=await Promise.all([this.query('/cosmos/base/tendermint/v1beta1/node_info'),this.query('/cosmos/base/tendermint/v1beta1/blocks/latest')]);
    const h=(block.sdk_block||block.block)?.header;
    if(node.default_node_info?.network!==N.chainId||node.application_version?.git_commit!==N.commit||h?.chain_id!==N.chainId||!Number.isFinite(Date.parse(h?.time))||Math.abs(Date.now()-Date.parse(h.time))>120000)throw Error('Testnet identity, version or freshness mismatch');
    const pinned=uint64(h.height).toString();
    const [params,policy,account]=await Promise.all([this.query('/doravota/pqcauth/v1/params',undefined,false,pinned),this.query(`/doravota/pqcauth/v1/accounts/${owner}`,undefined,true,pinned),this.query(`/cosmos/auth/v1beta1/account_info/${owner}`,undefined,false,pinned)]);
    if(node.default_node_info?.network!==N.chainId||node.application_version?.git_commit!==N.commit||params.params?.network_id!==N.networkId||h?.chain_id!==N.chainId||!Number.isFinite(Date.parse(h?.time))||Math.abs(Date.now()-Date.parse(h.time))>120000||params.effective_emergency_mode!=='EMERGENCY_MODE_NORMAL')throw Error('Testnet identity, version, freshness or emergency state mismatch');
    if(!['ENFORCEMENT_MODE_OPTIONAL','ENFORCEMENT_MODE_REQUIRED_FOR_REGISTERED','ENFORCEMENT_MODE_REQUIRED'].includes(params.effective_enforcement_mode))throw Error('PQC enforcement is disabled or unknown');
    const height=uint64(h.height);if(height===0n||height>0x7fffffffffffffffn||!account.info)throw Error('Invalid chain account or block height');
    return {height:height.toString(),params,policy,info:account.info};
  }
}
export function assertPlanState(d,s){
  if(uint64(s.info.account_number).toString()!==d.accountNumber||uint64(s.info.sequence??'0').toString()!==d.sequence)throw Error('Account sequence changed; rebuild transaction');
  if(s.info.pub_key&&(s.info.pub_key['@type']!=='/cosmos.crypto.secp256k1.PubKey'||s.info.pub_key.key!==d.walletPublicKey))throw Error('Classical public key mismatch');
  const height=uint64(s.height),expiry=uint64(d.timeoutHeight);
  if(expiry<=height||expiry>height+120n)throw Error('Transaction expired or validity is too long');
  if(d.kind==='register'){if(s.policy)throw Error('Account is already registered');return;}
  const p=s.policy;
  if(!p?.active_signing_key||p.active_signing_key.public_key!==d.signingPublicKey||uint64(p.active_signing_key.key_id).toString()!==d.keyId||uint64(p.policy.policy_version).toString()!==d.policyVersion||uint64(p.policy.pending_effective_height??'0')!==0n)throw Error('PQC policy or signing key changed');
  if(d.kind==='enable'?p.policy.self_enforced!==false:p.policy.self_enforced!==true)throw Error('Protection state does not permit this operation');
  if(d.kind==='disable'&&s.params.effective_enforcement_mode!=='ENFORCEMENT_MODE_OPTIONAL')throw Error('Network does not allow disabling protection');
}
