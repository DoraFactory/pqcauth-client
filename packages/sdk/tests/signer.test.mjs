import test from 'node:test';import assert from 'node:assert/strict';
import {wallet} from '../../../apps/signer/tests/fixtures.mjs';
import {PqcSignerClient} from '../src/signer-client.js';
import {intentRequest,publicBytes} from '../src/signer-protocol.js';
import {SignerChain} from '../src/signer-chain.js';
import {SIGNER_NETWORK as N} from '../src/signer-config.js';
test('SDK accepts intent only, rejecting key material, recipient and opaque bytes',()=>{
  for(const extra of [{seed:'secret'},{bodyBytes:'AA=='},{recipient:wallet.owner},{origin:N.origin},{kind:'blind-sign'}])assert.throws(()=>intentRequest({...wallet,kind:'transfer',...extra}));
  assert.throws(()=>publicBytes('AAAA',33));assert.equal(intentRequest({...wallet,kind:'transfer'}).kind,'transfer');
});
test('client uses fixed extension identity and propagates explicit rejection',async()=>{
  let sent;const runtime={sendMessage(id,message,callback){sent={id,message};callback({ok:true,result:{version:1}});}};
  const client=new PqcSignerClient(runtime);assert.deepEqual(await client.request('ping'),{version:1});assert.match(sent.id,/^[a-p]{32}$/);assert.equal(sent.message.method,'ping');
  runtime.sendMessage=(id,m,cb)=>cb({ok:false,error:'Rejected'});await assert.rejects(client.connect(wallet),/Rejected/);
});
test('independent chain rejects identity mismatch and arbitrary HTTP policy failures',async()=>{
  const chain=new SignerChain(async url=>({ok:true,status:200,json:async()=>url.endsWith('node_info')?{default_node_info:{network:'wrong'}}:{}}));
  await assert.rejects(chain.snapshot(wallet.owner),/mismatch/);
  const failure=new SignerChain(async()=>({ok:false,status:502,json:async()=>({error:'bad gateway'})}));await assert.rejects(failure.policy(wallet.owner),/502/);
  const missing=new SignerChain(async()=>({ok:false,status:500,json:async()=>({code:2,message:'codespace pqcauth code 5: PQC account policy not found'})}));assert.equal(await missing.policy(wallet.owner),null);
});
test('snapshot pins account and policy to the observed block; mismatched height fails closed',async()=>{
  const requests=[];
  const factory=wrong=>new SignerChain(async(url,options)=>{
    requests.push(options.headers||{});
    let d={};if(url.endsWith('node_info'))d={default_node_info:{network:N.chainId},application_version:{app_name:'dorad',version:'v1.1.1',git_commit:'compatible-maintenance-build'}};
    else if(url.endsWith('/status'))d={result:{node_info:{network:N.chainId},sync_info:{latest_block_height:'100',latest_block_time:new Date().toISOString(),catching_up:false}}};
    else if(url.endsWith('params'))d={params:{network_id:N.networkId},effective_emergency_mode:'EMERGENCY_MODE_NORMAL',effective_enforcement_mode:'ENFORCEMENT_MODE_OPTIONAL'};
    else if(url.endsWith('/keys?pagination.limit=1'))d={keys:[],pagination:{next_key:null}};
    else if(url.includes('account_info'))d={info:{account_number:'12',sequence:'0'}};
    else return new Response(JSON.stringify({code:2,message:'codespace pqcauth code 5: PQC account policy not found'}),{status:500});
    return new Response(JSON.stringify(d),{headers:{'x-cosmos-block-height':wrong?'99':'100'}});
  });
  assert.equal((await factory(false).snapshot(wallet.owner)).height,'100');assert.ok(requests.slice(2).every(h=>h['X-Cosmos-Block-Height']==='100'));
  await assert.rejects(factory(true).snapshot(wallet.owner),/requested state height/);
});
test('default browser fetch keeps its Window receiver for REST and RPC',async()=>{
  const original=globalThis.fetch;
  globalThis.fetch=async function(url){
    assert.equal(this,globalThis,'native browser fetch must not receive a SignerChain instance as this');
    return new Response(JSON.stringify(url.endsWith('/status')?{result:{node_info:{network:N.chainId},sync_info:{latest_block_height:'100',latest_block_time:new Date().toISOString(),catching_up:false}}}:{ok:true}));
  };
  try{const chain=new SignerChain();assert.deepEqual(await chain.query('/fixture'),{ok:true});assert.equal((await chain.status()).height,'100');}
  finally{globalThis.fetch=original;}
});


test('unfunded account explains funding while arbitrary endpoint failures remain errors',async()=>{
  const missing=new SignerChain(async()=>new Response(JSON.stringify({code:5,message:'account not found'}),{status:404}));
  await assert.rejects(missing.query('/cosmos/auth/v1beta1/account_info/'+wallet.owner),/Receive test DORA/);
  await assert.rejects(missing.policy(wallet.owner),/query failed/);
  const server=new SignerChain(async()=>new Response(JSON.stringify({code:5}),{status:502}));
  await assert.rejects(server.query('/cosmos/auth/v1beta1/account_info/'+wallet.owner),/502/);
});
test('new connection protocol delivers the approved account and only falls back for older signers',async()=>{
  const account={owner:wallet.owner};
  const invoke=async(responses,expected)=>{
    const methods=[];
    const client=new PqcSignerClient({sendMessage(_id,m,cb){methods.push(m.method);cb(responses.shift());}});
    assert.deepEqual(await client.connect(wallet),account);
    assert.deepEqual(methods,expected);
  };
  await invoke([{ok:true,result:{requestId:'ticket'}},{ok:true,result:{account}}],['startConnect','connectionStatus']);
  await invoke([{ok:false,error:'Unsupported signer method'},{ok:true,result:account}],['startConnect','connect']);
});
