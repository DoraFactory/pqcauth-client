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
export function validatePlan(d) {
  exact(d,['v','kind','owner','walletPublicKey','chainId','networkId','accountNumber','sequence','keyId','policyVersion','timeoutHeight','gasLimit','feeAmount','memo','signingPublicKey','recoveryPublicKey',...(d?.kind==='rotate'?['newKeyId','newSigningPublicKey']:[]),...movementFields(d?.kind).filter(k=>k!=='memo')]);
  intentRequest({kind:d.kind,owner:d.owner,walletPublicKey:d.walletPublicKey,...Object.fromEntries(movementFields(d.kind).map(k=>[k,d[k]]))});
  if(d.v!==1 || d.chainId!==N.chainId || d.networkId!==N.networkId || (!['send','delegate','explorer'].includes(d.kind)&&d.memo!==MEMOS[d.kind])) throw Error('Plan network or memo mismatch');
  for(const field of ['accountNumber','sequence','keyId','policyVersion','timeoutHeight','gasLimit','feeAmount']) {
    if(typeof d[field]!=='string' || d[field].length>30 || !/^(0|[1-9][0-9]*)$/.test(d[field])) throw Error('Invalid numeric field');
    if(field!=='feeAmount') p.uint64(d[field],field);
  }
  if(d.feeAmount.length>30 || BigInt(d.gasLimit)<1n || BigInt(d.gasLimit)>BigInt(N.maxGas) || BigInt(d.feeAmount)!==BigInt(d.gasLimit)*BigInt(N.gasPrice) || BigInt(d.timeoutHeight)<1n || BigInt(d.timeoutHeight)>0x7fffffffffffffffn) throw Error('Fee or validity exceeds limits');
  publicBytes(d.signingPublicKey,1952); publicBytes(d.recoveryPublicKey,1952);
  if(d.signingPublicKey===d.recoveryPublicKey) throw Error('Signing and recovery keys must differ');
  if(d.kind==='rotate'){
    publicBytes(d.newSigningPublicKey,1952);
    if(typeof d.newKeyId!=='string'||p.uint64(d.newKeyId)<=p.uint64(d.keyId)||
       [d.signingPublicKey,d.recoveryPublicKey].includes(d.newSigningPublicKey))throw Error('Invalid replacement signing key');
  }
  if(d.kind==='register' && (d.keyId!=='1'||d.policyVersion!=='0')) throw Error('Invalid registration key version');
  return d;
}
export function unsignedParts(d, proofs = {}) {
  validatePlan(d);
  const messages=d.kind==='explorer'?encodeMessages(d.messages,d.owner):null;
  const message = messages?messages[0]:d.kind==='register' ? p.msgRegisterKey({owner:d.owner,expectedSigningKeyId:1,
    signingPublicKey:publicBytes(d.signingPublicKey,1952), recoveryPublicKey:publicBytes(d.recoveryPublicKey,1952),
    signingKeyProof:proofs.signing ? publicBytes(proofs.signing,3309) : new Uint8Array(3309),
    recoveryKeyProof:proofs.recovery ? publicBytes(proofs.recovery,3309) : new Uint8Array(3309)}) :
    d.kind==='rotate' ? p.msgRotateKey(d.owner,d.newKeyId,publicBytes(d.newSigningPublicKey,1952),publicBytes(proofs.replacement,3309)) :
    d.kind==='delegate' ? p.msgDelegate(d.owner,d.validator,'peaka',d.amount) : d.kind==='send' ? p.msgSend(d.owner,d.recipient,'peaka',d.amount) : d.kind==='transfer' ? p.msgSend(d.owner,d.owner,'peaka','1000000000000000') : p.msgSetProtection(d.owner,d.kind==='enable');
  const auth=p.authInfo({pubkey:publicBytes(d.walletPublicKey,33),sequence:d.sequence,denom:'peaka',feeAmount:d.feeAmount,gasLimit:d.gasLimit});
  return {message,messages:messages||[message],auth,body:p.txBody(messages||[message],d.memo,[],d.timeoutHeight)};
}
export function buildSignedParts(d, proofs) {
  const u=unsignedParts(d,proofs);
  return {...u,body:d.kind==='register'?u.body:p.txBody(u.messages,d.memo,[p.pqcExtension({signer:d.owner,keyId:d.keyId,policyVersion:d.policyVersion,signature:publicBytes(proofs.transaction,3309)})],d.timeoutHeight)};
}
export function rotationProofDocument(d) {
  return p.domainSeparated('doravota/pqcauth/rotate/v1',p.keyProofDocV1({
    networkId:unb64(N.networkId),chainId:N.chainId,owner:d.owner,proposedKeyId:d.newKeyId,
    publicKey:publicBytes(d.newSigningPublicKey,1952),role:1,purpose:'rotate-signing',currentPolicyVersion:d.policyVersion
  }));
}
export function proofDocument(d,role) {
  return p.domainSeparated(p.REGISTER_CONTEXT,p.keyProofDocV1({networkId:unb64(N.networkId),chainId:N.chainId,owner:d.owner,
    proposedKeyId:role==='signing'?1:2,publicKey:publicBytes(role==='signing'?d.signingPublicKey:d.recoveryPublicKey,1952),role:role==='signing'?1:2,purpose:role==='signing'?'register-signing':'register-recovery',currentPolicyVersion:0}));
}
export function transactionDocument(d,proofs={}) {
  const u=unsignedParts(d,proofs);
  return p.domainSeparated(p.TX_CONTEXT,p.pqcSignDocV1({networkId:unb64(N.networkId),chainId:N.chainId,accountNumber:d.accountNumber,sequence:d.sequence,signer:d.owner,keyId:d.keyId,policyVersion:d.policyVersion,bodyWithoutPqcAuth:u.body,authInfo:u.auth}));
}
export function verifySignerResult(request, account, result, algorithm) {
  intentRequest(request);if(account.owner!==request.owner)throw Error('Signer account mismatch');
  exact(result,['plan','proofs','bodyBytes','authInfoBytes']); const d=validatePlan(result.plan);
  if(d.kind==='rotate'&&account.replacementPublicKey&&account.replacementPublicKey!==d.signingPublicKey&&account.replacementPublicKey!==d.newSigningPublicKey)
    throw Error('Replacement signing key changed. Prepare the rotation again.');
    // A verified local replacement may have become active since getAccount.
    // The approval worker independently reconciles it; also require pinned chain state below.
    if(account.replacementPublicKey && account.replacementPublicKey===d.signingPublicKey){
      account={...account,signingPublicKey:account.replacementPublicKey};
    }
  if(['owner','walletPublicKey','kind',...movementFields(request.kind)].some(k=>k==='messages'?canonical(request[k])!==canonical(d[k]):request[k]!==d[k]) || account.signingPublicKey!==d.signingPublicKey || account.recoveryPublicKey!==d.recoveryPublicKey) throw Error('Signer result differs from approved account or intent');
  exact(result.proofs,d.kind==='register'?['signing','recovery']:d.kind==='rotate'?['replacement','transaction']:['transaction']);
  if(d.kind==='rotate'&&!algorithm.verify(publicBytes(result.proofs.replacement,3309),rotationProofDocument(d),publicBytes(d.newSigningPublicKey,1952)))throw Error('Invalid replacement key proof');
  if(d.kind==='register') {
    for(const role of ['signing','recovery']) if(!algorithm.verify(publicBytes(result.proofs[role],3309),proofDocument(d,role),publicBytes(role==='signing'?d.signingPublicKey:d.recoveryPublicKey,1952))) throw Error('Invalid registration proof');
  } else if(!algorithm.verify(publicBytes(result.proofs.transaction,3309),transactionDocument(d,result.proofs),publicBytes(d.signingPublicKey,1952))) throw Error('Invalid PQC transaction signature');
  for(const field of ['bodyBytes','authInfoBytes']) if(typeof result[field]!=='string'||result[field].length>40000)throw Error('Invalid transaction byte envelope');
  const built=buildSignedParts(d,result.proofs);
  if(!bytesEqual(unb64(result.bodyBytes),built.body)||!bytesEqual(unb64(result.authInfoBytes),built.auth)) throw Error('Signer returned modified transaction bytes');
  return built;
}
