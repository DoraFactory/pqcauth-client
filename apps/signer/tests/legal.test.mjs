import test from 'node:test';
import assert from 'node:assert/strict';
import {acceptConsent,consentKey,isCurrent,readConsent,revision} from '../src/legal.js';

test('local acceptance binds both document versions and keeps the original times', async()=>{
  const data={[consentKey]:{revision:'old'},[consentKey+':old']:{revision:'old'}};
  const storage={get:async()=>data,set:async changes=>Object.assign(data,changes)};
  const args={agreed:true,checkedAt:100,revision};
  assert.equal(isCurrent(await readConsent(storage)),false);
  for(const invalid of [{agreed:1},{revision:'stale'},{checkedAt:201},{checkedAt:1.5}]){
    await assert.rejects(acceptConsent(storage,{...args,...invalid},200));
  }
  await assert.rejects(acceptConsent(storage,args,31*60*1000));
  assert.equal(data[consentKey].revision,'old');
  const record=await acceptConsent(storage,args,200);
  assert.equal(record.checkedAt,100);
  assert.equal(record.acceptedAt,200);
  assert.equal(isCurrent(record),true);
  assert.equal(isCurrent({...record,terms:'old'}),false);
  assert.equal(isCurrent({...record,privacy:'old'}),false);
  assert.deepEqual(await acceptConsent(storage,{...args,checkedAt:210},220),record);
  assert.deepEqual(data[consentKey+':'+revision],record);
  assert.deepEqual(data[consentKey+':old'],{revision:'old'});
  assert.deepEqual(Object.keys(record).sort(),['acceptedAt','checkedAt','privacy','revision','terms']);
});
test('failed storage write cannot create consent', async()=>{
  const storage={get:async()=>({}),set:async()=>{throw Error('storage error');}};
  await assert.rejects(acceptConsent(storage,{agreed:true,checkedAt:1,revision},2),/storage error/);
  assert.equal(isCurrent(await readConsent(storage)),false);
});
