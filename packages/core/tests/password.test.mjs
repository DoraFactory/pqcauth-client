import {acceptsBackup} from '../src/backup.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {assessPassword,generateStrongPassword} from '../src/password.js';
import {sealSeed,openSeed} from '../src/backup.js';
const binding={chain_id:'test-chain',network_id:'test-network',owner:'synthetic-owner',role:'signing',public_key_sha256:'0'.repeat(64)};

test('new backup encryption rejects passwords missing length or required character classes',async()=>{
  for(const password of ['old-password','a'.repeat(40),'123456789012345678901234567890','qwertyuiopasdfghjklzxcvbnm','dorafactory-dorafactory-dorafactory']){
    assert.equal(assessPassword(password,binding.owner).ok,false);
    await assert.rejects(sealSeed(new Uint8Array(32),password,binding));
  }
});
test('generated passwords preserve 32 random bytes and work with authenticated backups',async()=>{
  const password=generateStrongPassword(),other=generateStrongPassword();
  assert.match(password,/^[A-Za-z0-9_-]{43}A1!$/);assert.notEqual(password,other);
  assert.equal(Buffer.from(password.slice(0,-3),'base64url').length,32);
  assert.equal(assessPassword(password).ok,true);
  const seed=new Uint8Array(32).fill(9),record=await sealSeed(seed,password,binding);
  assert.deepEqual(await openSeed(record,password,binding),seed);
  assert.equal(JSON.stringify(record).includes(password),false);
  await assert.rejects(openSeed({...record,ct:record.ct.slice(0,-4)+'AAAA'},password,binding));
});
test('legacy weak-password backup still decrypts but cannot be newly encrypted with that password',async()=>{
  const record=JSON.parse(readFileSync(new URL('./legacy-backup.json',import.meta.url)));
  assert.deepEqual(await openSeed(record,'old-password',binding),new Uint8Array(32).fill(7));
  await assert.rejects(sealSeed(new Uint8Array(32).fill(7),'old-password',binding));
});
test('password policy does not silently trim, truncate or return password material',()=>{
  const password=generateStrongPassword();
  for(const invalid of [' '+password,password+' ',password+'\n','x'.repeat(129),null])assert.equal(assessPassword(invalid).ok,false);
  assert.deepEqual(Object.keys(assessPassword(password)).sort(),['ok','reason']);
  assert.equal(JSON.stringify(assessPassword(password)).includes(password),false);
});
test('15-character boundary requires English letter, digit and punctuation without requiring both cases',async()=>{
  const accepted=['q7!Rm2@Vx9#Lp4z','q7!rm2@vx9#lp4z','Q7!RM2@VX9#LP4Z'];
  for(const password of accepted){assert.equal([...password].length,15);assert.equal(assessPassword(password).ok,true);const seed=new Uint8Array(32).fill(4);assert.deepEqual(await openSeed(await sealSeed(seed,password,binding),password,binding),seed);}
  for(const [password,reason] of [['q7!Rm2@Vx9#Lp4','15 and 128'],['qm!Rmt@Vxz#Lpyz','number'],['q7ARm2BVx9CLp4z','symbol'],['17!342@569#80472','English letter']]){
    assert.equal(assessPassword(password).ok,false);assert.ok(assessPassword(password).reason.includes(reason));await assert.rejects(sealSeed(new Uint8Array(32),password,binding));
  }
});

test('common passwords are refused for creation but still decrypt existing portable backups',async()=>{
  const legacy={...binding,v:7,kdf:'PBKDF2-SHA256-600000',algorithm:1,peer_sha256:null,
    ct:'vZcgFhz/pDH8dUCDlKdxk3j8I23KmaoRraCjURyDqZwbFootoJYv/edQPtZN32Vd',salt:'tnidRGedOXCbpu443adZXg==',iv:'rwexyPxJ/+bTWiPB'};
  assert.deepEqual(await openSeed(legacy,'Password123456!',binding),new Uint8Array(32).fill(7));
  for(const password of ['Password123456!','!123456PASSWORD','Qwertyuiop12345!','DoraFactory2026!']){
    assert.match(assessPassword(password).reason,/too common/);
    await assert.rejects(sealSeed(new Uint8Array(32),password,binding),/too common/);
  }
});

test('allow unrelated passphrases and preserve 15-to-16 repeat completion',async()=>{
  for(const password of ['Password-lake-45!','k9!Rx2@Vk9!Rx2@','k9!Rx2@Vk9!Rx2@V']){
    assert.equal(assessPassword(password,binding.owner).ok,true);
    const seed=new Uint8Array(32).fill(6);
    assert.deepEqual(await openSeed(await sealSeed(seed,password,binding),password,binding),seed);
  }
});

test('legacy v2 backup selection rejects incompatible peer metadata before asking for a password', ()=>{
  const record=JSON.parse(readFileSync(new URL('./legacy-backup.json',import.meta.url)));
  assert.equal(acceptsBackup(record,{}),true);
  for(const peer of [null,'','f'.repeat(64)]){
    assert.equal(acceptsBackup({...record,peer_sha256:peer},{}),false);
  }
});

test('reject malformed, unknown and self-paired portable fields before prompting',()=>{
  const legacy=JSON.parse(readFileSync(new URL('./legacy-backup.json',import.meta.url)));
  const peer='b'.repeat(64), encoded=n=>Buffer.alloc(n).toString('base64');
  const ml={...legacy,v:7,algorithm:1,peer_sha256:null};
  const expanded={...ml,v:9,role:'signing',peer_sha256:peer,format:'ML-DSA-65-expanded',ct:encoded(4048)};
  const {iv,ct,salt,kdf,...plain}=expanded;
  const {algorithm,...v5}={...plain,v:5,format:'ML-DSA-65-plaintext-seed',seed:encoded(32)};
  for(const record of [legacy,{...legacy,v:4,peer_sha256:peer},v5,
    {...v5,v:6,algorithm:2,seed:encoded(48),format:'SLH-DSA-SHA2-128s-plaintext-seed'},
    ml,{...ml,algorithm:2,ct:encoded(64)},{...plain,v:8,private_key:encoded(4032)},expanded]){
    assert.equal(acceptsBackup(record,{}),true,'v'+record.v);
    for(const patch of [{extra:0},{peer_sha256:record.public_key_sha256},{public_key_sha256:'invalid'},
      {iv:encoded(11)},{salt:encoded(17)},{ct:encoded(47)},{ct:'!'.repeat(record.ct?.length||1)}])
      assert.equal(acceptsBackup({...record,...patch},{}),false);
  }
});
