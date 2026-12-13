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
import {ExplorerCoordinator} from '@dorafactory/pqcauth-sdk/explorer';
const coordinator=new ExplorerCoordinator({capture:()=>()=>{}});
void coordinator;

const delegation:PqcIntent={owner:'dora1...',walletPublicKey:'base64',kind:'delegate',validator:'doravaloper1...',amount:'1000',memo:''};
// @ts-expect-error delegation requires validator and amount
client.sign({owner:'dora1...',walletPublicKey:'base64',kind:'delegate'});
void delegation;
const explorerIntent: import('../src/signer-client.js').PqcIntent = {owner:'address',walletPublicKey:'public',kind:'explorer',messages:[{typeUrl:'/cosmos.gov.v1.MsgVote',value:{proposalId:'1',voter:'address',option:1,metadata:''}}],memo:''};
void explorerIntent;
