import { acceptConsent, isCurrent, readConsent } from './legal.js';
import { ACTIONS, SIGNER_IDLE_MS, SIGNER_SETUP_MAX_MS } from '@dorafactory/pqcauth-sdk/signer-config';
import { SignerChain, assertOperationAllowed } from '@dorafactory/pqcauth-sdk/signer-chain';
import { validateExternal,isApprovalSender,PendingApproval,grantKey } from './gateway.js';
import { publicAccount,vaultKey,erase,roleAlgorithm,selectedAlgorithm,sameKeys } from './vault.js';
import { readReviewAccount,prepare,approve,requireEnabled } from './engine.js';
import { requiredAccountName } from './accounts.js';
import { Keyring } from './keyring.js';
import { RestoreSession } from './restore.js';
import { b64 } from '@dorafactory/pqcauth-core/bytes';
const ready=chrome.storage.local.setAccessLevel({accessLevel:'TRUSTED_CONTEXTS'});
const approvals=new PendingApproval(),chain=new SignerChain();let timer,prepared,activeSigning;
let passwordChanging=false, reviewGeneration=0;
const removingAccounts = new Set();
const admittingTabs = new Map();
const preparing=new Set(),restoreSession=new RestoreSession();
const REVIEW_REUSE_MS=30000;
const discard=()=>{reviewGeneration++;if(approvals.current)delete approvals.current.preview;restoreSession.clear();erase(prepared?.signing);erase(activeSigning?.signing);prepared=null;};
const keyring=new Keyring(chrome.storage.local,Date.now,discard);
// Timers are best effort in MV3. Every private operation also checks the deadline;
// service-worker suspension discards the in-memory session and locks earlier.
setInterval(()=>keyring.status().catch(()=>keyring.lock()),10000).unref?.();
const fail=message=>{const p=approvals.current;if(!p)return;keyring.clearRecovery(p.request.args.owner);discard();clearTimeout(timer);if(p.inTab)chrome.tabs.remove(p.uiTabId).catch(()=>{});else if(p.windowId)chrome.windows.remove(p.windowId).catch(()=>{});approvals.cancel(p.id,message);};
function scheduleExpiry(p){clearTimeout(timer);timer=setTimeout(()=>{if(approvals.current===p)fail('Signer request expired');},Math.max(0,p.expires-Date.now()));}
async function signerStatus(){
  if(approvals.current&&Date.now()>=approvals.current.expires)fail('Signer request expired');
  const status=await keyring.status(),p=approvals.current;
  return {...status,pendingRequest:p?{id:p.id,owner:p.request.args.owner,method:p.request.method,expires:p.expires,maxExpires:p.maxExpires}:null};
}
async function approvalContext(message,sender){
  const p=approvals.take(message.id);
  if(!isApprovalSender(sender,chrome.runtime.id,p))throw Error('Untrusted approval context');
  const contexts=await chrome.runtime.getContexts({documentIds:[sender.documentId]});
  if(!contexts.some(c=>c.tabId===p.uiTabId&&c.windowId===p.windowId&&c.documentUrl===sender.url&&c.frameId===0))throw Error('Approval document no longer belongs to this window');
  const tab=await chrome.tabs.get(p.sender.tab.id);
  if(!tab.url)throw Error('Allow PQC Signer to access the Explorer site in Chrome, then reopen the request.');
  if(new URL(tab.url).origin!==p.sender.origin)throw Error('Requesting page changed');
  if(approvals.current!==p||Date.now()>=p.expires)throw Error('Request closed or expired');
  return p;
}
async function trustedPage(sender){
  if(sender.id!==chrome.runtime.id||typeof sender.url!=='string'||(sender.documentLifecycle!==undefined&&sender.documentLifecycle!=='active')||(sender.frameId!==undefined&&sender.frameId!==0))throw Error('Untrusted signer page');
  const allowed=['popup.html','manager.html','approve.html'].map(p=>chrome.runtime.getURL(p));
  if(!allowed.includes(sender.url.split('#')[0]))throw Error('Untrusted signer page');
  // Chromium may omit documentId and frameId for toolbar messages without a tab.
  // Only the exact toolbar entry point may use the live POPUP context fallback.
  // Approval windows still require their document ID and request/window binding.
  if(sender.documentId===undefined){
    const origin=chrome.runtime.getURL('').replace(/\/$/,'');
    if(sender.url!==chrome.runtime.getURL('popup.html')||sender.tab!==undefined||sender.origin!==origin)throw Error('Untrusted signer page');
    const contexts=await chrome.runtime.getContexts({contextTypes:['POPUP'],documentUrls:[sender.url]});
    if(contexts.length!==1||!contexts.some(c=>c.contextType==='POPUP'&&c.documentUrl===sender.url&&c.documentOrigin===origin&&c.tabId===-1&&c.frameId===0&&typeof c.documentId==='string'&&!!c.documentId))throw Error('Signer page is closed');
    return;
  }
  if(typeof sender.documentId!=='string'||!sender.documentId)throw Error('Untrusted signer page');
  const contexts=await chrome.runtime.getContexts({documentIds:[sender.documentId]});
  if(!contexts.some(c=>c.documentId===sender.documentId&&c.documentUrl===sender.url&&c.frameId===0))throw Error('Signer page is closed');
}
async function handleKeyring(message,sender,receivedEpoch,receivedReview,reviewed){
  await trustedPage(sender);
  const {action,args={}}=message;
  if(action==='status')return signerStatus();
  if(action==='acceptLegal'){
    if(new URL(sender.url).pathname==='/approve.html')await approvalContext(message,sender);
    return acceptConsent(chrome.storage.local,args);
  }
  if(['setup','create','restartDraft','verifyRestore','saveRestore','import','migrate','rotationBackup'].includes(action)){
    if(!isCurrent(await readConsent(chrome.storage.local)))throw Error('Review and accept the current terms first.');
  }
  if(action==='focusRequest'){
    const p=approvals.current;if(!p||Date.now()>=p.expires)return false;
    if(args.owner&&p.request.args.owner!==args.owner)throw Error('Another account has an open request. Complete or cancel it first.');
    if(!Number.isInteger(p.windowId))throw Error('The request window is opening. Try again shortly.');
    const win = await chrome.windows.get(p.windowId);
    if (approvals.current !== p || Date.now() >= p.expires) return false;
    if (p.inTab) await chrome.tabs.update(p.uiTabId,{active:true});
    await chrome.windows.update(p.windowId, win.state === 'minimized' ? {state:'normal', focused:true} : {focused:true});
    return true;
  }
  if(action==='activity'){
    // Only a live extension document can renew an unlocked session. Website
    // messages and polling never renew it, and a signature deadline never moves.
    if(new URL(sender.url).pathname==='/approve.html'){
      const p=await approvalContext(message,sender);
      if(p.request.method==='connect'){p.expires=Math.min(Date.now()+SIGNER_IDLE_MS,p.maxExpires);scheduleExpiry(p);}
    }
    if((await keyring.status()).unlocked)keyring.touch();
    return signerStatus();
  }
  const isRequest=new URL(sender.url).pathname==='/approve.html';
  if(action==='setup'||action==='unlock'){
    const p=isRequest?await approvalContext(message,sender):null;
    const guard=()=>{
      if(receivedEpoch!==keyring.epoch)throw Error('Signer was locked. Start again.');
      if(p)approvals.take(p.id);
    };
    guard();
    return action==='setup'?keyring.create(args.password,args.confirm,guard):keyring.unlock(args.password,guard);
  }
  if(action==='lock'){
    if(isRequest)await approvalContext(message,sender);
    admittingTabs.clear();
    keyring.lock();
    fail('Signer locked. Start a new request.');
    return keyring.status();
  }
  if(action==='changePassword'){
    if(isRequest||approvals.current||passwordChanging)throw Error('Finish or cancel the open request before changing your password.');
    passwordChanging=true;
    try{return await keyring.changePassword(args.oldPassword,args.password,args.confirm);}finally{passwordChanging=false;}
  }
  const p=isRequest?await approvalContext(message,sender):null;
  const owner=p?p.request.args.owner:args.owner;
  if(typeof owner!=='string')throw Error('Account is required');
  if (action === 'removeAccount') {
    if (isRequest || args.confirm !== true) throw Error('Confirm removal in account settings.');
    if (approvals.current?.request.args.owner === owner)
      throw Error('Finish or cancel the open request for this account first.');
    if (removingAccounts.has(owner)) throw Error('Account removal is in progress.');
    removingAccounts.add(owner);
    try { return await keyring.removeAccount(owner, args.signingPublicKey); }
    finally { removingAccounts.delete(owner); }
  }
  if(action==='accountView')return keyring.accountView(owner);
  if(action==='reviewAccount'){
    if(!p)throw Error('Start this operation from Explorer.');
    delete p.preview;
    const started=performance.now();
    const check=async()=>{
      await approvalContext(message,sender);
      if(receivedReview!==reviewGeneration || receivedEpoch!==keyring.epoch)throw Error('Review was closed. Prepare again.');
    };
    const result=await readReviewAccount(chain,owner,check);
    if((await keyring.account(owner))?.rotation)await keyring.activateRotation(owner,result.keys);
    // Always refresh registration and rotation state after consent to fee estimation.
    await check();
    if(p.request.method==='sign'&&!['register','rotate'].includes(p.request.args.kind))
      p.preview={result,epoch:receivedEpoch,started};
    return result;
  }
  if(action==='discard'&&p){discard();return true;}
  if(action==='verifyRestore'){
    restoreSession.clear();
    if(!p||p.request.method!=='connect')throw Error('Connection request required');
    const check=async()=>{
      await approvalContext(message,sender);
      if(keyring.epoch!==receivedEpoch || receivedReview!==reviewGeneration)throw Error('Backup verification expired. Select the backup again.');
    };
    await check();
    if((await keyring.status()).recoveryRequired)throw Error('Signer keyring is missing. Restore from your backups.');
    const {keys}=await readReviewAccount(chain,owner,check);
    const existing=await keyring.account(owner);
    if(existing&&(!args.replaceMismatch||!keys||sameKeys(existing,keys)))throw Error('Keys already exist; overwrite refused');
    if(args.replaceMismatch&&!sameKeys(keys,args.expectedRegistered))throw Error('Registered keys changed. Verify the backup again.');
    if(args.replaceMismatch&&(!existing||existing.signingPublicKey!==args.expectedLocalSigning||existing.recoveryPublicKey!==args.expectedLocalRecovery))throw Error('Saved keys changed. Reopen the connection request.');
    if(existing&&keyring.recoveryDrafts.has(owner))throw Error('A temporary recovery key is still present. Restore the registered account in a separate browser profile.');
    return restoreSession.verify({id:p.id,owner,previous:existing,record:args.record,password:args.password,keys,expires:p.maxExpires,guard:check});
  }
  if(receivedEpoch!==keyring.epoch)throw Error('Signer was locked. Start again.');
  const sessionGuard=keyring.capture();
  const guard=async()=>{
    sessionGuard();
    if(p){
      await approvalContext(message,sender);sessionGuard();
      if(receivedReview!==reviewGeneration)throw Error('Review was closed. Prepare again.');
    }
  };
  await guard();
  if(['rotationBackup','verifyRotationBackup','discardRotation'].includes(action)){
    if(p?.request.method!=='sign'||p.request.args.kind!=='rotate')throw Error('Signing key rotation request required.');
    if(action==='verifyRotationBackup'){
      await keyring.verifyRotationBackup(owner,args.record,guard,args.password);
      return true;
    }
    const {state,keys}=await readReviewAccount(chain,owner,guard);
    if(!keys || BigInt(state.policy.policy.pending_effective_height??0)!==0n)throw Error('A registered account with no pending change is required.');
    if(action==='discardRotation'){
      if(args.confirm!==true || prepared || preparing.has(p.id) || activeSigning)throw Error('Cancel the transaction review before discarding this replacement.');
      await keyring.discardRotation(owner,args.publicKey,{state,keys},guard);
      delete p.preview;
      return true;
    }
    const vault=await keyring.account(owner);
    assertOperationAllowed(state,'rotate');
    const id=selectedAlgorithm(args.newSigningAlgorithm===undefined?
      (vault?.rotation?selectedAlgorithm(vault.rotation.algorithm):keys.signingAlgorithm):args.newSigningAlgorithm);
    requireEnabled(state,id);
    const rotationGuard=async()=>{
      await guard();
      const latest=await readReviewAccount(chain,owner,guard);
      if(!sameKeys(keys,latest.keys)||BigInt(latest.state.policy.policy.pending_effective_height??0)!==0n)
        throw Error('Registered keys changed. Prepare the rotation again.');
      assertOperationAllowed(latest.state,'rotate');
      requireEnabled(latest.state,id);
    };
    const record=await keyring.rotationBackup(owner,keys,rotationGuard,id,args);
    await guard();
    return record;
  }
  if(!p && action==='syncRotation'){
    const vault=await keyring.account(owner);
    if(!vault?.rotation)return !!vault;
    const {state,keys}=await readReviewAccount(chain,owner,guard);
    if(BigInt(state.policy?.policy.pending_effective_height??0)!==0n)
      throw Error('Protection is changing. Refresh after activation.');
    const current=await keyring.activateRotation(owner,keys);
    if(!sameKeys(current,keys))throw Error('Saved keys differ from the chain. Reconnect this account and restore its registered signing backup.');
    return !current.rotation;
  }
  if(action==='migrate'){
    await keyring.migrate(owner,args.password,args.recoveryPassword||args.password,guard);
    await guard();
    return keyring.accountView(owner);
  }
  if(action==='export'){
    const record=await keyring.exportBackup(owner,args.role,args.password,async()=>{
      const {keys,state}=await readReviewAccount(chain,owner,guard);
      if(BigInt(state.policy?.policy.pending_effective_height??0)!==0n)
        throw Error('Protection is changing. Refresh after activation.');
      return keys;
    },args);
    await guard();
    return record;
  }
  if(action==='verifyExport'){const result=await keyring.verifyExport(owner,args.record,args.password);await guard();return result;}
  if(!p)throw Error('Start this operation from Explorer.');
  if(action==='create'||action==='restartDraft'){
    if(p.request.method!=='connect')throw Error('Connection request required');
    if(action==='restartDraft'&&args.confirm!==true)throw Error('Confirm restarting this unfinished account first.');
    const previous=action==='restartDraft'?await keyring.account(owner):null;
    const algorithms={
      signingAlgorithm:selectedAlgorithm(args.signingAlgorithm===undefined&&previous?roleAlgorithm(previous,'signing'):args.signingAlgorithm),
      recoveryAlgorithm:selectedAlgorithm(args.recoveryAlgorithm===undefined&&previous?roleAlgorithm(previous,'recovery'):args.recoveryAlgorithm),
    };
    const check=async()=>{
      await guard();
      const state=await chain.snapshot(owner);
      if(state.policy!==null)throw Error('Account is already registered. Import its backup.');
      assertOperationAllowed(state,'register');
      requireEnabled(state,algorithms.signingAlgorithm,algorithms.recoveryAlgorithm);
      await guard();
    };
    await check();
    if(action==='create')await keyring.createAccount(owner,check,requiredAccountName(args.name),algorithms,guard);
    else await keyring.restartDraft(owner,args.signingPublicKey,check,algorithms,guard);
    await guard();return keyring.accountView(owner);
  }
  if(action==='abandonPartialImport'){
    if(p.request.method!=='connect'||args.confirm!==true)throw Error('Confirm abandoning this partial import.');
    const check=async()=>{await guard();if((await chain.snapshot(owner)).policy)throw Error('Account is already registered. Import its backup.');await guard();};
    await keyring.abandonPartialImport(owner,args.signingPublicKey,check);discard();return true;
  }
  const checkRegisteredKeys=async expected=>{
    const {keys}=await readReviewAccount(chain,owner,guard);
    if(expected===null?keys!==null:!sameKeys(expected,keys))throw Error('Registered keys changed. Verify the account again.');
    await guard();
  };
  if(action==='syncRecovery'){
    if(p.request.method!=='connect'||args.confirm!==true)throw Error('Confirm the new recovery public key first.');
    const {previous,registered,policyVersion,recoveryKeyId}=args;
    const check=async()=>{
      const {state,keys}=await readReviewAccount(chain,owner,guard);
      const policy=state.policy?.policy;
      if(!policy || policy.owner!==owner || !policyVersion || !recoveryKeyId ||
         !sameKeys(keys,registered) || policy.policy_version!==policyVersion ||
         policy.recovery_key_id!==recoveryKeyId ||
         (BigInt(policy.pending_effective_height??0)!==0n && policy.pending_change_kind!=='POLICY_CHANGE_KIND_RECOVER_SIGNING'))
        throw Error('Registered keys changed. Reopen the connection request.');
      requireEnabled(state,keys.signingAlgorithm,keys.recoveryAlgorithm);
      await guard();
    };
    await check();
    await keyring.syncRecovery(owner,previous,registered,check);
    await guard();
    return keyring.accountView(owner);
  }
  if(action==='saveRestore'){
    if(p.request.method!=='connect')throw Error('Connection request required');
    const {keys}=await readReviewAccount(chain,owner,guard);
    await restoreSession.save(p.id,owner,keyring,keys,()=>checkRegisteredKeys(keys),args.confirmReplacement===true,args.name);
    await guard();
    return keyring.accountView(owner);
  }
  if(action==='import'){
    if(p.request.method!=='connect')throw Error('Connection request required');
    if(!await keyring.account(owner))throw Error('Verify the backup again before saving.');
    const {keys}=await readReviewAccount(chain,owner,guard);
    await keyring.importBackup(owner,args.record,args.password,keys,()=>checkRegisteredKeys(keys),args.confirmLegacyPair===true);return keyring.accountView(owner);
  }
  if(action==='connect'){
    if(p.request.method!=='connect')throw Error('Connection request required');
    const v=await keyring.account(owner),{keys}=await readReviewAccount(chain,owner,guard);
    if(keys&&!sameKeys(keys,v))throw Error('Stored keys do not match the registered account');
    if(v?.records.recovery)throw Error('Verify your recovery backup to remove the older local recovery key.');
    if(!keys&&(!v?.verified.signing||!v?.verified.recovery))throw Error('Save and verify both backups first');
    const pair=await keyring.keys(v.records.signing,null,owner,'signing');
    try{if(b64(pair.publicKey)!==v.signingPublicKey)throw Error('Signing key mismatch');}finally{erase(pair);}
    await checkRegisteredKeys(keys);
    const next=await keyring.account(owner);
    if(!sameKeys(v,next)||next.records.recovery||(!keys&&(!next.verified.signing||!next.verified.recovery)))throw Error('Local keys changed. Reconnect this account.');
    await guard();keyring.clearRecovery(owner);
    const grant=grantKey(p.sender.origin,owner);await chrome.storage.local.set({[grant]:p.request.args.walletPublicKey});
    try{await guard();}catch(e){await chrome.storage.local.remove(grant);throw e;}
    keyring.touch();approvals.finish(p.id,publicAccount(next));clearTimeout(timer);return true;
  }
  if(action==='discard'){discard();return true;}
  const signingGuard=async()=>{
    await guard();
    const grant=grantKey(p.sender.origin,owner);
    if((await chrome.storage.local.get(grant))[grant]!==p.request.args.walletPublicKey)throw Error('Website permission was revoked');
    approvals.take(p.id);
    sessionGuard();
    if(receivedReview!==reviewGeneration)throw Error('Review was closed. Prepare again.');
  };
  if(action==='prepare'){
    if(p.request.method!=='sign')throw Error('Signature request required');
    if(['register','rotate'].includes(p.request.args.kind)&&args.allowFeeSimulation!==true)
      throw Error('Confirm fee estimation before sharing public keys with the node.');
    if(prepared||activeSigning||preparing.has(p.id))throw Error('An operation is already prepared');
    preparing.add(p.id);
    try {
    const v=await keyring.account(owner);
    const preview=p.preview;
    delete p.preview;
    const recent=preview&&preview.epoch===keyring.epoch&&performance.now()-preview.started<REVIEW_REUSE_MS;
    const result=await prepare(chain,p.request.args,v,null,()=>{},signingGuard,keyring.keys.bind(keyring),recent?preview.result:undefined);
    try{await signingGuard();if(prepared)throw Error('An operation is already prepared');prepared={...result,requestId:p.id,documentId:sender.documentId,sessionGuard};keyring.touch();return {plan:result.plan};}catch(e){erase(result.signing);throw e;}
    }finally{preparing.delete(p.id);}
  }
  if(action==='approve'){
    if(p.request.method!=='sign'||prepared!==reviewed||prepared?.requestId!==p.id||prepared.documentId!==sender.documentId)throw Error('Prepare and review the operation first');
    const current=prepared;prepared=null;activeSigning=current;
    const reviewGuard=async()=>{
      await signingGuard();current.sessionGuard();
      const vault=await keyring.account(owner),plan=current.plan;
      if(!sameKeys(vault,current.account) ||
         (plan.kind==='register' && (!vault.verified.signing||!vault.verified.recovery)) ||
         (plan.kind==='rotate' && (!vault.rotation?.verified || vault.rotation.publicKey!==plan.newSigningPublicKey ||
           selectedAlgorithm(vault.rotation.algorithm)!==selectedAlgorithm(plan.newSigningAlgorithm))))
        throw Error('Local keys changed. Prepare again.');
      await signingGuard();current.sessionGuard();
    };
    try{
      const result=await approve(chain,current,reviewGuard);
      await reviewGuard();
      if(current.plan.kind==='rotate')await keyring.recordRotationAuthorization(owner,current.plan,reviewGuard);
      await reviewGuard();
      keyring.touch();approvals.finish(p.id,result);clearTimeout(timer);return true;
    }finally{erase(current.signing);if(activeSigning===current)activeSigning=null;}
  }
  throw Error('Unknown keyring operation');
}
// Connection tickets carry only public approval results. Worker restart invalidates them.
const completedConnections = new Map();
function sameRequester(a,b) {
  return a.documentId === b.documentId && a.tab.id === b.tab.id && a.origin === b.origin;
}
function connectionStatus(id,sender) {
  const pending = approvals.current;
  if (pending?.id === id && pending.polled && sameRequester(pending.sender,sender)) {
    if (Date.now() < pending.expires) return {ok:true,result:{pending:true}};
    fail('Signer request expired');
  }
  const completed = completedConnections.get(id);
  if (!completed || !sameRequester(completed.sender,sender)) throw Error('Connection interrupted. Reconnect in Explorer.');
  return completed.response;
}
async function approvalBounds(windowId) {
  const size = {width:420, height:680};
  if (!Number.isInteger(windowId) || windowId < 0) return size;
  try {
    const {left, top, width, height, state} = await chrome.windows.get(windowId);
    if (state === 'minimized' || ![left, top, width, height].every(Number.isInteger)) return size;
    // Keep global coordinates signed for displays left of or above the primary one.
    return {
      ...size,
      left: left + Math.max(0, width - size.width - 16),
      top: top + Math.min(48, Math.max(0, height - size.height)),
    };
  } catch {
    return size;
  }
}

chrome.runtime.onMessageExternal.addListener((message,sender,reply)=>{
  (async()=>{
    validateExternal(message,sender);
    if(message.method==='ping'){
      await ready;
      reply({ok:true,result:{
        version:1,extensionVersion:chrome.runtime.getManifest().version,algorithms:[1,2],actions:[...ACTIONS],
        backupVersions:[2,4,5,6,7,8,9],encryptedBackupVersions:[7,9],
        cancelRecoveryDuringPause:true,exportRequiresPassword:true,
      }});
      return;}
    if(message.method==='connectionStatus'){await ready;reply(connectionStatus(message.args.requestId,sender));return;}
    const polled = message.method === 'startConnect';
    if (polled) message = {...message, method:'connect'};
    // Navigation must also cancel requests that are still waiting for storage.
    const tabId=sender.tab.id;
    const admission=admittingTabs.get(tabId)??{readers:0};
    admission.readers++;
    admittingTabs.set(tabId,admission);
    const grant=grantKey(sender.origin,message.args.owner);
    let saved;
    try{
      await ready;
      saved=await chrome.storage.local.get([grant,vaultKey(message.args.owner)]);
      if(admittingTabs.get(tabId)!==admission)throw Error('Requesting page navigated; request cancelled');
    }finally{
      if(--admission.readers===0&&admittingTabs.get(tabId)===admission)admittingTabs.delete(tabId);
    }
    if(removingAccounts.has(message.args.owner))throw Error('Account removal is in progress.');
    if(message.method!=='connect'&&saved[grant]!==message.args.walletPublicKey)throw Error('Connect and approve this account in PQC Signer first');
    if(message.method==='getAccount'){
      const vault=saved[vaultKey(message.args.owner)];
      if(!vault)throw Error('Account key is not saved');
      const account=publicAccount(vault);
      if(vault.rotation?.verified){account.replacementPublicKey=vault.rotation.publicKey;account.replacementAlgorithm=selectedAlgorithm(vault.rotation.algorithm);}
      reply({ok:true,result:account});return;
    }
    if(passwordChanging)throw Error('Password change is in progress. Try connecting again when it finishes.');
    if(approvals.current&&Date.now()>=approvals.current.expires)fail('Signer request expired');
    const p = approvals.begin(message, sender, polled ? response => {
      completedConnections.set(p.id, {sender, response: response.ok ? {ok:true,result:{account:response.result}} : response});
      setTimeout(() => completedConnections.delete(p.id), SIGNER_SETUP_MAX_MS).unref?.();
    } : reply);
    p.polled = polled;
    scheduleExpiry(p);
    if (polled) reply({ok:true,result:{requestId:p.id}});
    const url = chrome.runtime.getURL('approve.html#'+p.id);
    try {
      let win;
      try {
        const bounds = await approvalBounds(sender.tab.windowId);
        if (approvals.current !== p) return;
        win = await chrome.windows.create({url,type:'popup',...bounds,focused:true});
      } catch {
        if (approvals.current !== p) return;
        const tab = await chrome.tabs.create({url,active:true,windowId:sender.tab.windowId});
        if (approvals.current !== p) { await chrome.tabs.remove(tab.id).catch(()=>{}); return; }
        p.inTab = true;
        p.uiTabId = tab.id;
        p.windowId = tab.windowId;
        return;
      }
      if (approvals.current !== p) { await chrome.windows.remove(win.id).catch(()=>{}); return; }
      p.windowId = win.id;
      const tab = win.tabs?.[0] ?? (await chrome.tabs.query({windowId:win.id}))[0];
      if (!Number.isInteger(tab?.id)) throw Error('Could not open the signer approval window.');
      p.uiTabId = tab.id;
    }catch(e){if(approvals.current===p)fail(e.message);}
  })().catch(e=>reply({ok:false,error:e.message}));return true;
});
chrome.runtime.onMessage.addListener((message,sender,reply)=>{
  const receivedEpoch=keyring.epoch,receivedReview=reviewGeneration,reviewed=prepared;
  (async()=>{
    await ready;
    if(message?.op==='keyring'){reply({ok:true,result:await handleKeyring(message,sender,receivedEpoch,receivedReview,reviewed)});return;}
    if(!message||!['context','alive','reject'].includes(message.op))throw Error('Unknown internal operation');
    const p=await approvalContext(message,sender);
    if(message.op==='context'){reply({ok:true,result:{id:p.id,request:p.request,origin:p.sender.origin,expires:p.expires,maxExpires:p.maxExpires}});return;}
    if(message.op==='alive'){reply({ok:true,result:{expires:p.expires,maxExpires:p.maxExpires}});return;}
    fail('Request rejected');reply({ok:true,result:true});
  })().catch(e=>reply({ok:false,error:e.message}));return true;
});
chrome.tabs.onUpdated.addListener((id,change)=>{
  if(change.status!=='loading'&&!change.url)return;
  admittingTabs.delete(id);
  if(approvals.current?.uiTabId===id && (prepared||activeSigning||preparing.has(approvals.current.id)))discard();
  if(approvals.current?.sender.tab.id===id)fail('Requesting page navigated; request cancelled');
});
function tabGone(id){
  admittingTabs.delete(id);
  const p=approvals.current;
  if(p&&(p.sender.tab.id===id||p.uiTabId===id))fail('Signer or requesting page closed');
}
chrome.tabs.onRemoved.addListener(tabGone);
chrome.tabs.onReplaced.addListener((_added,removed)=>tabGone(removed));
chrome.windows.onRemoved.addListener(id=>{if(approvals.current?.windowId===id)fail('Signer window closed');});
