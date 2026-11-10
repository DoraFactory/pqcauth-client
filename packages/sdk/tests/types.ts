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
