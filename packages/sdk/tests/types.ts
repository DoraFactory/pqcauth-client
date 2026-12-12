import {PqcSignerClient,type PqcIntent,type PqcResult,type PqcAccount} from '@dorafactory/pqcauth-sdk/signer-client';
import {verifySignerResult} from '@dorafactory/pqcauth-sdk/signer-protocol';
const client=new PqcSignerClient();
const intent:PqcIntent={owner:'dora1...',walletPublicKey:'base64',kind:'register'};
async function example(){
  const account:PqcAccount=await client.connect({owner:intent.owner,walletPublicKey:intent.walletPublicKey});
  const result:PqcResult=await client.sign(intent);
  const parts=verifySignerResult(intent,account,result,{verify:()=>true});
  return parts.body;
}
// @ts-expect-error arbitrary byte signing is not exposed
client.sign({bodyBytes:'anything'});
// @ts-expect-error unrecognized intent
client.sign({...intent,kind:'send-arbitrary'});
void example;
const payment:PqcIntent={owner:'dora1...',walletPublicKey:'base64',kind:'send',recipient:'dora1...',amount:'1000',memo:''};
// @ts-expect-error native send requires recipient, amount and memo
const incompletePayment:PqcIntent={owner:'dora1...',walletPublicKey:'base64',kind:'send'};
void payment;void incompletePayment;
import {ExplorerCoordinator, supportsCurrentSigner, type SignerCapabilities, type UnresolvedTransaction} from '@dorafactory/pqcauth-sdk/explorer';
const coordinator=new ExplorerCoordinator({capture:()=>()=>{}});

// Exercise the public package declarations as an SDK consumer, without casts.
async function checkSignerAndHistory(owner: string) {
  const ping = await client.request('ping');
  const version: number = ping.version;
  const exportAuth: boolean | undefined = ping.exportRequiresPassword;
  const canCancel: boolean | undefined = ping.cancelRecoveryDuringPause;
  const versions: number[] | undefined = ping.backupVersions;
  const encrypted: number[] | undefined = ping.encryptedBackupVersions;
  const legacy: typeof ping = {version: 1};
  const capabilities: SignerCapabilities = ping;
  // @ts-expect-error legacy signers may omit the authentication flag
  const alwaysPresent: boolean = ping.exportRequiresPassword;
  const history = coordinator.unresolved(owner).map(record => {
    const address: string = record.owner;
    const status: 'pending' = record.state;
    const metadata: (string | undefined)[] = [record.kind, record.accountNumber, record.sequence, record.timeoutHeight];
    // @ts-expect-error archived entries have no execution code until settled
    void record.code;
    return [address, record.chainId, record.networkId, record.txhash, status, ...metadata];
  });
  const olderRecord: UnresolvedTransaction = {owner, chainId: 'chain', networkId: 'network', txhash: 'A'.repeat(64), state: 'pending'};
  return {version, exportAuth, canCancel, versions, encrypted, history, olderRecord, legacy, current: supportsCurrentSigner(capabilities)};
}
void checkSignerAndHistory;

const delegation:PqcIntent={owner:'dora1...',walletPublicKey:'base64',kind:'delegate',validator:'doravaloper1...',amount:'1000',memo:''};
// @ts-expect-error delegation requires validator and amount
client.sign({owner:'dora1...',walletPublicKey:'base64',kind:'delegate'});
void delegation;
const explorerIntent:PqcIntent = {owner:'address',walletPublicKey:'public',kind:'explorer',messages:[{typeUrl:'/cosmos.gov.v1.MsgVote',value:{proposalId:'1',voter:'address',option:1,metadata:''}}],memo:''};
void explorerIntent;
