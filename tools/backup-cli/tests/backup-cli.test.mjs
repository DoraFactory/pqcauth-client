import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, stat, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import { sealSeed } from '@dorafactory/pqcauth-core/backup';
import { sha256 } from '@dorafactory/pqcauth-core/bytes';
import { owner } from '../../../apps/signer/tests/fixtures.mjs';
import { createReplacementBackup, exportFactorFromFile, exportFactorKey, exportLegacyKey } from '../backup-cli.mjs';

test('offline encrypted backup exports exact expanded key with 0600 permissions and refuses overwrite', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'pqc-synthetic-backup-'));
  try {
    const seed = new Uint8Array(32).fill(17), keys = ml_dsa65.keygen(seed);
    const record = await sealSeed(seed, 'synthetic-password-R8mQ2vK9xT4pN7zF6bW3jH5c', { chain_id: 'vota-testnet',
      network_id: '0XSwgkx4YtjVQ27PGAvvRNVehBUCpPYruAazPamiX0M=', owner: 'synthetic-owner', role: 'recovery', public_key_sha256: await sha256(keys.publicKey) });
    const destination = join(dir, 'recovery.key');
    await exportLegacyKey(record, 'synthetic-password-R8mQ2vK9xT4pN7zF6bW3jH5c', destination);
    assert.deepEqual(new Uint8Array(await readFile(destination)), keys.secretKey);
    assert.equal((await stat(destination)).mode & 0o777, 0o600);
    await assert.rejects(exportLegacyKey(record, 'synthetic-password-R8mQ2vK9xT4pN7zF6bW3jH5c', destination), { code: 'EEXIST' });
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('offline export reads a v5 recovery file without a password', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'pqc-synthetic-backup-'));
  try {
    const seed = new Uint8Array(32).fill(21), keys = ml_dsa65.keygen(seed);
    const record = { v: 5, format: 'ML-DSA-65-plaintext-seed', seed: Buffer.from(seed).toString('base64'),
      chain_id: 'vota-testnet', network_id: '0XSwgkx4YtjVQ27PGAvvRNVehBUCpPYruAazPamiX0M=',
      owner: 'synthetic-owner', role: 'recovery', public_key_sha256: await sha256(keys.publicKey), peer_sha256: 'a'.repeat(64) };
    const destination = join(dir, 'recovery.key');
    await exportLegacyKey(record, undefined, destination);
    assert.deepEqual(new Uint8Array(await readFile(destination)), keys.secretKey);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('offline replacement JSON imports as the same signing key used for the CLI proof',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'pqc-replacement-'));
  try{
    const json=join(dir,'signing.json'),binary=join(dir,'signing.key');
    const password='Local-fixture-Password-42!';
    await assert.rejects(createReplacementBackup(owner,json));
    const pub=await createReplacementBackup(owner,json,1,password);
    const record=JSON.parse(await readFile(json,'utf8'));
    assert.equal(record.owner,owner);assert.equal(record.role,'signing');assert.equal(record.v,7);assert.equal(record.seed,undefined);
    assert.equal((await stat(json)).mode & 0o777,0o600);
    await assert.rejects(createReplacementBackup(owner,json,1,password),{code:'EEXIST'});
    await exportLegacyKey(record,password,binary);
    const msg=Uint8Array.of(1,2,3);
    assert.ok(ml_dsa65.verify(ml_dsa65.sign(msg,await readFile(binary)),msg,Buffer.from(pub,'base64')));
  }finally{await rm(dir,{recursive:true,force:true});}
});

test('SLH replacement converts to an encrypted dorad factor with its account and key bindings',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'pqc-slh-replacement-'));
  const password='Local-fixture-Password-42!';
  try{
    const json=join(dir,'signing.json'),raw=join(dir,'signing.key');
    await assert.rejects(createReplacementBackup(owner,json,2));
    const pub=await createReplacementBackup(owner,json,2,password);
    const record=JSON.parse(await readFile(json,'utf8'));
    assert.equal(record.v,7);assert.equal(record.algorithm,2);assert.equal(record.seed,undefined);
    assert.equal((await stat(json)).mode & 0o777,0o600);
    await assert.rejects(exportLegacyKey(record,password,raw),/export-factor/);
    await assert.rejects(exportFactorKey(record,'incorrect',raw,password));
    await exportFactorKey(record,password,raw,password);
    const factor=JSON.parse(await readFile(raw,'utf8'));
    assert.equal(factor.identity.algorithm,'SLH-DSA-SHA2-128s');
    assert.equal(factor.identity.public_key_base64,pub);
    assert.equal(factor.identity.owner,owner);
    assert.equal(factor.identity.role,'signing');
    assert.equal(Buffer.from(factor.ciphertext,'base64').length,64);
    assert.equal((await stat(raw)).mode & 0o777,0o600);
    await assert.rejects(exportFactorKey(record,password,raw,password),{code:'EEXIST'});
  }finally{await rm(dir,{recursive:true,force:true});}
});

test('factor CLI checks metadata and output before prompting, and password strength before confirmation',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'factor-preflight-'));
  const source=join(dir,'source.json'),output=join(dir,'new.json');
  try{
    await createReplacementBackup(owner,source,1,'Local-fixture-Password-42!');
    const record=JSON.parse(await readFile(source,'utf8'));
    const never=()=>assert.fail('unexpected password prompt');
    await assert.rejects(exportFactorFromFile(source,source,never),/already exists/);
    await writeFile(source,JSON.stringify({...record,chain_id:'different'}));
    await assert.rejects(exportFactorFromFile(source,output,never),/metadata/);
    await writeFile(source,JSON.stringify(record));
    const prompts=[];
    await assert.rejects(exportFactorFromFile(source,output,label=>{prompts.push(label);return 'weak';}));
    assert.deepEqual(prompts,['Existing backup password (hidden): ','New dorad factor password (hidden): ']);
    await assert.rejects(stat(output),{code:'ENOENT'});
  }finally{await rm(dir,{recursive:true,force:true});}
});

test('raw prompt ignores split terminal keys, deletes a Unicode code point and restores the terminal', async()=>{
  const {PassThrough}=await import('node:stream');
  const {hiddenPassword}=await import('../backup-cli.mjs');
  const input=new PassThrough(), output=new PassThrough();
  input.isTTY=true;input.setRawMode=value=>{input.isRaw=value;};
  const password=hiddenPassword('test',input,output);
  assert.equal(input.isRaw,true);
  for(const part of ['ab','\x1b','[','D','\x1b[1;5C','\x1bO','A','🥝','\x7f','\u4e2d','\r'])input.write(part);
  assert.equal(await password,'ab\u4e2d');
  assert.equal(input.isRaw,false);
  assert.equal(input.listenerCount('data'),0);
  assert.equal(output.read().toString(),'test\n');
  const cancelled=hiddenPassword('test',input,output);
  input.write('\x03');
  await assert.rejects(cancelled,/cancelled/);
  assert.equal(input.isRaw,false);
  assert.equal(input.listenerCount('data'),0);
});

test('raw export rejects untrusted metadata before terminal output or password prompt',async()=>{
  const {spawnSync}=await import('node:child_process');
  const {fileURLToPath}=await import('node:url');
  const dir=await mkdtemp(join(tmpdir(),'invalid-cli-'));
  try{
    const source=join(dir,'backup.json'),destination=join(dir,'output.key');
    const record={v:5,role:'signing',owner,chain_id:'vota-testnet',network_id:'0XSwgkx4YtjVQ27PGAvvRNVehBUCpPYruAazPamiX0M=',
      format:'ML-DSA-65-plaintext-seed',seed:Buffer.alloc(32).toString('base64'),peer_sha256:null,public_key_sha256:'a'.repeat(64)};
    for(const field of ['role','owner','public_key_sha256']){
      await writeFile(source,JSON.stringify({...record,[field]:'\x1b[2Jmalformed'}));
      const r=spawnSync(process.execPath,[fileURLToPath(new URL('../backup-cli.mjs',import.meta.url)),source,destination],{encoding:'utf8'});
      assert.equal(r.status,1);
      assert.equal(r.stdout,'');
      assert.doesNotMatch(r.stderr,/malformed|\x1b|password/i);
      assert.match(r.stderr,/Invalid/);
    }
    await assert.rejects(stat(destination),{code:'ENOENT'});
  }finally{await rm(dir,{recursive:true,force:true});}
});
