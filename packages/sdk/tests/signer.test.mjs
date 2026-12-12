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
  const factory=(wrong,address=wallet.owner)=>new SignerChain(async(url,options)=>{
    requests.push(options.headers||{});
    let d={};if(url.endsWith('node_info'))d={default_node_info:{network:N.chainId},application_version:{app_name:'dorad',version:'v1.1.1',git_commit:'compatible-maintenance-build'}};
    else if(url.endsWith('/status'))d={result:{node_info:{network:N.chainId},sync_info:{latest_block_height:'100',latest_block_time:new Date().toISOString(),catching_up:false}}};
    else if(url.endsWith('params'))d={params:{network_id:N.networkId},effective_emergency_mode:'EMERGENCY_MODE_NORMAL',effective_enforcement_mode:'ENFORCEMENT_MODE_OPTIONAL'};
    else if(url.endsWith('/keys?pagination.limit=1'))d={keys:[],pagination:{next_key:null}};
    else if(url.includes('account_info'))d={info:{address,account_number:'12',sequence:'0'}};
    else return new Response(JSON.stringify({code:2,message:'codespace pqcauth code 5: PQC account policy not found'}),{status:500});
    return new Response(JSON.stringify(d),{headers:{'x-cosmos-block-height':wrong?'99':'100'}});
  });
  const snapshot=await factory(false).snapshot(wallet.owner);assert.equal(snapshot.height,'100');assert.equal(snapshot.slhEnabled,false);assert.ok(requests.slice(2).every(h=>h['X-Cosmos-Block-Height']==='100'));
  await assert.rejects(factory(true).snapshot(wallet.owner),/requested state height/);
  await assert.rejects(factory(false,'different account').snapshot(wallet.owner),/Invalid chain account/);
});
test('a registered policy and both active role records must identify the requested account and key',async()=>{
  const owner=wallet.owner,height='100',public_key=Buffer.alloc(1952,1).toString('base64');
  const signing={owner,key_id:'1',public_key,role:'KEY_ROLE_SIGNING',algorithm:'ALGORITHM_ML_DSA_65',status:'KEY_STATUS_LIVE'};
  const recovery={...signing,key_id:'2',role:'KEY_ROLE_RECOVERY'};
  const policy={owner,current_signing_key_id:'1',self_enforced:true,pending_effective_height:'0'};
  const chain=new SignerChain();
  let response={policy,active_signing_key:signing},key=recovery;
  chain.query=async(path,_body,_optional,pinned)=>{
    assert.equal(pinned,height);
    if(path.endsWith('/keys/2'))return {key};
    if(path.includes('pagination'))return {keys:[signing],pagination:{next_key:null}};
    return response;
  };
  assert.deepEqual(await chain.policyAtHeight(owner,height),response);
  assert.equal(await chain.recoveryKeyAtHeight(owner,'2',height),public_key);
  for(response of [null,false,{}, {policy:{...policy,owner:'different'},active_signing_key:signing},{policy,active_signing_key:recovery},{policy}])
    await assert.rejects(chain.policyAtHeight(owner,height));
  for(const change of [{owner:'different'},{role:signing.role},{key_id:'1'},{status:'KEY_STATUS_REVOKED'},{algorithm:'unknown'},{public_key:'AA=='}]){
    key={...recovery,...change};
    await assert.rejects(chain.recoveryKeyAtHeight(owner,'2',height));
  }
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

test('pinned empty keys avoid repeated expected HTTP 500 policy requests',async()=>{
  const calls=[];
  const chain=new SignerChain(async(url,options)=>{
    calls.push(url);assert.equal(options.headers['X-Cosmos-Block-Height'],'100');
    assert.ok(url.endsWith('/keys?pagination.limit=1'),'absent policy endpoint must not be queried');
    return new Response(JSON.stringify({keys:[],pagination:{next_key:null}}),{headers:{'x-cosmos-block-height':'100'}});
  });
  for(let i=0;i<20;i++)assert.equal(await chain.policyAtHeight(wallet.owner,'100'),null);
  assert.equal(calls.length,20,'no stale absence cache');
});

test('pinned key existence requires a readable same-height policy, including pending registration',async()=>{
  for(const status of [200,500]){
    const calls=[];const policy={policy:{owner:wallet.owner,self_enforced:false,pending_effective_height:'101'}};
    const chain=new SignerChain(async(url)=>{
      calls.push(url);const keys=url.endsWith('/keys?pagination.limit=1');
      return new Response(JSON.stringify(keys?{keys:[{owner:wallet.owner,key_id:'1'}],pagination:{next_key:'Ag=='}}:status===200?policy:{code:2,message:'codespace pqcauth code 5: PQC account policy not found'}),{status:keys?200:status,headers:{'x-cosmos-block-height':'100'}});
    });
    if(status===200)assert.deepEqual(await chain.policyAtHeight(wallet.owner,'100'),policy);
    else await assert.rejects(chain.policyAtHeight(wallet.owner,'100'),/query failed/);
    assert.equal(calls.length,2);
  }
});

test('failed, malformed, partial or wrong-height key lists never mean unregistered',async()=>{
  const cases=[
    [{keys:[],pagination:{next_key:null}},502,'100'],
    [{keys:[],pagination:{next_key:null}},200,null],
    [{keys:[],pagination:{next_key:null}},200,'99'],
    [{keys:null,pagination:{next_key:null}},200,'100'],
    [{keys:[]},200,'100'],
    [{keys:[],pagination:{}},200,'100'],
    [{keys:[],pagination:{next_key:'Ag=='}},200,'100'],
    [{keys:[{},{}],pagination:{next_key:null}},200,'100']
  ];
  for(const [body,status,height]of cases){
    const chain=new SignerChain(async()=>new Response(JSON.stringify(body),{status,headers:height?{'x-cosmos-block-height':height}:{}}));
    await assert.rejects(chain.policyAtHeight(wallet.owner,'100'));
  }
});
