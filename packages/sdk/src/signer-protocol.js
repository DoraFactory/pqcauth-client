import {validateMessages,encodeMessages,transactionText} from './explorer-messages.js';
import * as p from '@dorafactory/pqcauth-core/protocol';
import { b64, unb64, bytesEqual } from '@dorafactory/pqcauth-core/bytes';
import { assertWalletBinding, decodeAddress } from './wallet.js';
import { SIGNER_NETWORK as N, ACTIONS, MEMOS } from './signer-config.js';
const movementFields = kind => kind==='send'?['recipient','amount','memo']:kind==='delegate'?['validator','amount','memo']:kind==='explorer'?['messages','memo']:[];
export const canonical = value => JSON.stringify(value);
export function exact(value, keys) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(k=>!keys.includes(k)) || keys.some(k=>!Object.hasOwn(value,k))) throw Error('Invalid request fields');
}
export function publicBytes(value, size) {
  if (typeof value !== 'string' || value.length > size * 2) throw Error('Invalid public bytes');
  const bytes = unb64(value);
  if (bytes.length !== size || b64(bytes) !== value) throw Error('Invalid public bytes');
  return bytes;
}
export function walletRequest(r) {
  exact(r, ['owner','walletPublicKey']);
  assertWalletBinding(r.owner, publicBytes(r.walletPublicKey,33)); return r;
}
export function intentRequest(r) {
  exact(r, ['owner','walletPublicKey','kind',...movementFields(r?.kind)]); walletRequest({owner:r.owner,walletPublicKey:r.walletPublicKey});
  if(['send','delegate'].includes(r.kind)){
    if(r.kind==='send')decodeAddress(r.recipient);else decodeAddress(r.validator,'doravaloper');
    if(typeof r.amount!=='string'||!/^[1-9][0-9]{0,77}$/.test(r.amount)||BigInt(r.amount)>=(1n<<256n))throw Error('Invalid transfer amount');
  }
  if(r.kind==='explorer')validateMessages(r.messages,r.owner);
  if (['send','delegate','explorer'].includes(r.kind)) transactionText(r.memo);
  if (!ACTIONS.includes(r.kind)) throw Error('Unsupported transaction intent'); return r;
}
function roleKey(d, role) {
  // The keyring also builds registration proofs from its original v3 ML vault.
  const legacy=d.v===1 || (d.v===3 && d.kind===undefined);
  const field=role+'Algorithm';
  const id=legacy && !Object.hasOwn(d,field) ? 1 : d[field];
  if(id!==1 && id!==2)throw Error('Unsupported PQC algorithm. Update PQC Signer and Explorer.');
  return p.algorithmInfo(id);
}
function keyBytes(d,role) {
  return publicBytes(d[role+'PublicKey'],roleKey(d,role).publicKeyBytes);
}
function proofBytes(d,role,value) {
  return publicBytes(value,roleKey(d,role).signatureBytes);
}
export function validatePlan(d) {
  if(d?.v!==1 && d?.v!==2)throw Error('Unsupported signing plan version. Update PQC Signer and Explorer.');
  const algorithms=d.v===2?['signingAlgorithm','recoveryAlgorithm',...(d.kind==='rotate'?['newSigningAlgorithm']:[])]:[];
  const cancellation=d.kind==='cancelRecovery'?['pendingKeyId','pendingPolicyVersion','effectiveHeight']:[];
  exact(d,[...algorithms,...cancellation,'v','kind','owner','walletPublicKey','chainId','networkId','accountNumber','sequence','keyId','policyVersion','timeoutHeight','gasLimit','feeAmount','memo','signingPublicKey','recoveryPublicKey',...(d?.kind==='rotate'?['newKeyId','newSigningPublicKey']:[]),...movementFields(d?.kind).filter(k=>k!=='memo')]);
  intentRequest({kind:d.kind,owner:d.owner,walletPublicKey:d.walletPublicKey,...Object.fromEntries(movementFields(d.kind).map(k=>[k,d[k]]))});
  if(d.chainId!==N.chainId || d.networkId!==N.networkId || (!['send','delegate','explorer'].includes(d.kind)&&d.memo!==MEMOS[d.kind])) throw Error('Plan network or memo mismatch');
  for(const field of ['accountNumber','sequence','keyId','policyVersion','timeoutHeight','gasLimit','feeAmount',...cancellation]) {
    if(typeof d[field]!=='string' || d[field].length>30 || !/^(0|[1-9][0-9]*)$/.test(d[field])) throw Error('Invalid numeric field');
    if(field!=='feeAmount') p.uint64(d[field],field);
  }
  if(d.feeAmount.length>30 || BigInt(d.gasLimit)<1n || BigInt(d.gasLimit)>BigInt(N.maxGas) || BigInt(d.feeAmount)!==BigInt(d.gasLimit)*BigInt(N.gasPrice) || BigInt(d.timeoutHeight)<1n || BigInt(d.timeoutHeight)>0x7fffffffffffffffn) throw Error('Fee or validity exceeds limits');
  keyBytes(d,'signing'); keyBytes(d,'recovery');
  if(d.signingPublicKey===d.recoveryPublicKey) throw Error('Signing and recovery keys must differ');
  if(d.kind==='rotate'){
    keyBytes(d,'newSigning');
    if(typeof d.newKeyId!=='string'||p.uint64(d.newKeyId)<=p.uint64(d.keyId)||
       [d.signingPublicKey,d.recoveryPublicKey].includes(d.newSigningPublicKey))throw Error('Invalid replacement signing key');
  }
  if(d.kind==='register' && (d.keyId!=='1'||d.policyVersion!=='0')) throw Error('Invalid registration key version');
  if(d.kind==='cancelRecovery' && (BigInt(d.pendingKeyId)<=BigInt(d.keyId) ||
     BigInt(d.pendingPolicyVersion)!==BigInt(d.policyVersion)+1n || BigInt(d.timeoutHeight)>=BigInt(d.effectiveHeight)))
    throw Error('Invalid pending recovery target');
  return d;
}
export function unsignedParts(d, proofs = {}) {
  validatePlan(d);
  const messages=d.kind==='explorer'?encodeMessages(d.messages,d.owner):null;
  const message = messages?messages[0]:d.kind==='register' ? p.msgRegisterKey({owner:d.owner,expectedSigningKeyId:1,
    signingAlgorithm:roleKey(d,'signing').id, recoveryAlgorithm:roleKey(d,'recovery').id,
    signingPublicKey:keyBytes(d,'signing'), recoveryPublicKey:keyBytes(d,'recovery'),
    signingKeyProof:proofs.signing===undefined ? new Uint8Array(roleKey(d,'signing').signatureBytes) : proofBytes(d,'signing',proofs.signing),
    recoveryKeyProof:proofs.recovery===undefined ? new Uint8Array(roleKey(d,'recovery').signatureBytes) : proofBytes(d,'recovery',proofs.recovery)}) :
    d.kind==='rotate' ? p.msgRotateKey(d.owner,d.newKeyId,keyBytes(d,'newSigning'),proofBytes(d,'newSigning',proofs.replacement),roleKey(d,'newSigning').id) :
    d.kind==='cancelRecovery' ? p.msgCancelRecovery(d.owner,d.pendingKeyId,d.pendingPolicyVersion) :
    d.kind==='delegate' ? p.msgDelegate(d.owner,d.validator,'peaka',d.amount) : d.kind==='send' ? p.msgSend(d.owner,d.recipient,'peaka',d.amount) : d.kind==='transfer' ? p.msgSend(d.owner,d.owner,'peaka','1000000000000000') : p.msgSetProtection(d.owner,d.kind==='enable');
  const auth=p.authInfo({pubkey:publicBytes(d.walletPublicKey,33),sequence:d.sequence,denom:'peaka',feeAmount:d.feeAmount,gasLimit:d.gasLimit});
  return {message,messages:messages||[message],auth,body:p.txBody(messages||[message],d.memo,[],d.timeoutHeight)};
}
// Keep simulation and returned transaction envelopes within the same wire limit.
const maxPartBytes=30000;
const maxPartBase64=4*Math.ceil(maxPartBytes/3);
export function buildSignedParts(d, proofs) {
  const u=unsignedParts(d,proofs);
  const body=d.kind==='register'?u.body:p.txBody(u.messages,d.memo,[p.pqcExtension({signer:d.owner,keyId:d.keyId,policyVersion:d.policyVersion,algorithm:roleKey(d,'signing').id,signature:proofBytes(d,'signing',proofs.transaction)})],d.timeoutHeight);
  if(body.length>maxPartBytes||u.auth.length>maxPartBytes)throw Error('Invalid transaction byte envelope');
  return {...u,body};
}
export function rotationDoc(d) {
  return p.keyProofDocV1({networkId:unb64(N.networkId),chainId:N.chainId,owner:d.owner,proposedKeyId:d.newKeyId,
    algorithm:roleKey(d,'newSigning').id,publicKey:keyBytes(d,'newSigning'),role:1,purpose:'rotate-signing',currentPolicyVersion:d.policyVersion});
}
export function rotationProofDocument(d) {
  return p.domainSeparated(p.ROTATE_CONTEXT,rotationDoc(d));
}
export function registerDoc(d,role) {
  if(role!=='signing'&&role!=='recovery')throw Error('Invalid registration key role');
  return p.keyProofDocV1({networkId:unb64(N.networkId),chainId:N.chainId,owner:d.owner,
    proposedKeyId:role==='signing'?1:2,algorithm:roleKey(d,role).id,publicKey:keyBytes(d,role),role:role==='signing'?1:2,
    purpose:'register-'+role,currentPolicyVersion:0});
}
export function proofDocument(d,role) {
  return p.domainSeparated(p.REGISTER_CONTEXT,registerDoc(d,role));
}
export function txDoc(d,proofs) {
  const u=unsignedParts(d,proofs);
  return p.pqcSignDocV1({networkId:unb64(N.networkId),chainId:N.chainId,accountNumber:d.accountNumber,
    sequence:d.sequence,signer:d.owner,keyId:d.keyId,algorithm:roleKey(d,'signing').id,policyVersion:d.policyVersion,bodyWithoutPqcAuth:u.body,authInfo:u.auth});
}
export function transactionDocument(d,proofs={}) {
  return p.domainSeparated(p.TX_CONTEXT,txDoc(d,proofs));
}
export function verifySignerResult(request, account, result, algorithm) {
  intentRequest(request);if(account.owner!==request.owner)throw Error('Signer account mismatch');
  exact(result,['plan','proofs','bodyBytes','authInfoBytes']); const d=validatePlan(result.plan);
  if(d.kind==='rotate'&&account.replacementPublicKey&&account.replacementPublicKey!==d.signingPublicKey&&account.replacementPublicKey!==d.newSigningPublicKey)
    throw Error('Replacement signing key changed. Prepare the rotation again.');
  // A verified local replacement may have become active since getAccount.
  if(account.replacementPublicKey && account.replacementPublicKey===d.signingPublicKey){
    account={...account,signingPublicKey:account.replacementPublicKey,signingAlgorithm:account.replacementAlgorithm};
  }
  if(['owner','walletPublicKey','kind',...movementFields(request.kind)].some(k=>k==='messages'?canonical(request[k])!==canonical(d[k]):request[k]!==d[k]) || account.signingPublicKey!==d.signingPublicKey || account.recoveryPublicKey!==d.recoveryPublicKey) throw Error('Signer result differs from approved account or intent');
  exact(result.proofs,d.kind==='register'?['signing','recovery']:d.kind==='rotate'?['replacement','transaction']:['transaction']);
  // Accounts from protocol v1 carry only ML keys. SLH requires an explicit ID.
  for(const role of ['signing','recovery']){
    const id=account[role+'Algorithm']===undefined?1:account[role+'Algorithm'];
    if(id!==roleKey(d,role).id)throw Error('Signer account algorithm differs from plan');
  }
  if(d.kind==='rotate'&&account.replacementPublicKey===d.newSigningPublicKey &&
     (account.replacementAlgorithm===undefined?1:account.replacementAlgorithm)!==roleKey(d,'newSigning').id)
    throw Error('Replacement signing algorithm changed');
  function verify(role,value,context,doc) {
    const sig=proofBytes(d,role,value), key=keyBytes(d,role);
    // Keep the original verifier argument for existing v1 callers. V2 always
    // dispatches through the fixed protocol implementation for the declared role.
    if(d.v===1 && algorithm)return algorithm.verify(sig,p.domainSeparated(context,doc),key);
    return p.verifyProtocol(roleKey(d,role).id,key,context,doc,sig);
  }
  if(d.kind==='rotate'&&!verify('newSigning',result.proofs.replacement,p.ROTATE_CONTEXT,rotationDoc(d)))throw Error('Invalid replacement key proof');
  if(d.kind==='register'){
    for(const role of ['signing','recovery'])
      if(!verify(role,result.proofs[role],p.REGISTER_CONTEXT,registerDoc(d,role)))throw Error('Invalid registration proof');
  }else if(!verify('signing',result.proofs.transaction,p.TX_CONTEXT,txDoc(d,result.proofs)))throw Error('Invalid PQC transaction signature');
  for(const field of ['bodyBytes','authInfoBytes']) if(typeof result[field]!=='string'||result[field].length>maxPartBase64)throw Error('Invalid transaction byte envelope');
  const built=buildSignedParts(d,result.proofs);
  if(!bytesEqual(unb64(result.bodyBytes),built.body)||!bytesEqual(unb64(result.authInfoBytes),built.auth)) throw Error('Signer returned modified transaction bytes');
  return built;
}
