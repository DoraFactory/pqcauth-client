import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {normalizeMessages,validateMessages,encodeMessages,reviewMessages,transactionText,EXPLORER_TYPES} from '../src/explorer-messages.js';
import {intentRequest,verifySignerResult} from '../src/signer-protocol.js';
import {wallet} from '../../../apps/signer/tests/fixtures.mjs';
const fixture=JSON.parse(readFileSync(new URL('./explorer-message-vectors.json',import.meta.url)));
const {owner,vectors}=fixture;
test('review text round-trips UTF-8 and recipient identifiers must remain visible',()=>{
  const visible='Payment '+String.fromCodePoint(0x5D0,0x5D1,0x1F642);
  assert.equal(transactionText(visible),new TextDecoder().decode(new TextEncoder().encode(visible)));
  for(const cp of [0x061C,0x200E,0x200F,0x2028,0x2029,0xD800])
    assert.throws(()=>transactionText('memo'+String.fromCharCode(cp)),/Invalid transaction text/);
  const ibc=vectors.find(v=>v.message.typeUrl.endsWith('MsgTransfer')).message;
  assert.throws(()=>normalizeMessages([{...ibc,value:{...ibc.value,receiver:'address'+String.fromCharCode(0x200B)}}],owner));
});
for(const {message,hex} of vectors)test('reference protobuf bytes and readable review: '+message.typeUrl+' '+(message.value.timeoutTimestamp||''),()=>{
 const messages=normalizeMessages([message],owner);assert.equal(Buffer.from(encodeMessages(messages,owner)[0]).toString('hex'),hex);
 const review=reviewMessages(messages,owner);assert.ok(review.length>30);assert.ok(!review.includes('[object Object]'));
});
test('all exposed message types have independent encoding vectors',()=>assert.deepEqual([...new Set(vectors.map(v=>v.message.typeUrl))].sort(),[...EXPLORER_TYPES].sort()));
test('unknown fields, hidden authority, malformed coins, IDs, channels, expiry and vote options fail closed',()=>{
 const invalid=[];
 for(const {message} of vectors){invalid.push({...message,value:{...message.value,hidden:'unreviewed'}});const m=structuredClone(message);for(const k of ['fromAddress','delegatorAddress','voter','depositor','sender'])if(k in m.value)m.value[k]='dora1invalid';if(JSON.stringify(m)!==JSON.stringify(message))invalid.push(m);}
 const vote=vectors[6].message;for(const patch of [{option:0},{option:5},{proposalId:9007199254740993},{proposalId:'01'},{metadata:'bad\u202etext'}])invalid.push({...vote,value:{...vote.value,...patch}});
 const ibc=vectors[8].message;for(const patch of [{sourceChannel:'channel-01'},{sourcePort:'evil'},{receiver:''},{timeoutTimestamp:'0'},{token:{denom:'peaka',amount:'1e18'}}])invalid.push({...ibc,value:{...ibc.value,...patch}});
 invalid.push({typeUrl:'/cosmos.authz.v1beta1.MsgExec',value:{}});
 invalid.push({...vectors[5].message,value:{validatorAddress:vectors[1].message.value.validatorAddress}});
 for(const m of invalid)assert.throws(()=>normalizeMessages([m],owner));
 assert.throws(()=>normalizeMessages([],owner));assert.throws(()=>normalizeMessages(Array(65).fill(vectors[4].message),owner));
 assert.throws(()=>normalizeMessages([{...vectors[0].message,value:{...vectors[0].message.value,amount:[{denom:'peaka',amount:'1'},{denom:'peaka',amount:'2'}]}}],owner));
});
test('claim-all review lists every validator and commission authority; native and IBC amounts are exact',()=>{
 const batch=normalizeMessages([vectors[4].message,vectors[5].message],owner);const review=reviewMessages(batch,owner);
 assert.match(review,/1 \/ 2/);assert.match(review,/2 \/ 2/);assert.ok(review.includes(fixture.operator));assert.match(review,/determined on chain/);
 const transfer=reviewMessages(normalizeMessages([vectors[0].message],owner),owner);
 assert.match(transfer,/1.000000000000000001 DORA/);assert.match(transfer,/99999999999999999999 ibc\//);
 assert.throws(()=>validateMessages([{...batch[0],value:{...batch[0].value,extra:1}}],owner));
});
test('new intent preserves decoded multi-message order and rejects opaque data',()=>{
 const messages=normalizeMessages([vectors[4].message,vectors[5].message],owner);
 assert.equal(intentRequest({...wallet,kind:'explorer',messages,memo:''}).messages.length,2);
 assert.throws(()=>intentRequest({...wallet,kind:'explorer',messages,memo:'',bodyBytes:'AAAA'}));
});
