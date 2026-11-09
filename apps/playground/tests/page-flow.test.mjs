// Execute the actual page handlers with a synthetic wallet and a mocked chain.
// No real wallet, credentials, network requests, or testnet transactions.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
import * as core from '../client-core.js';
import * as pqc from '@dorafactory/pqcauth-core/protocol';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import { secp256k1 } from '@noble/curves/secp256k1.js';
import Long from 'long';

// Address derived from classicSeed, not a live wallet address.
const owner = 'dora1rnl0x4c644dlzct5a8fej29drft3va5njyvp52';
const classicSeed = new Uint8Array(32).fill(8), pubKey = secp256k1.getPublicKey(classicSeed);
const signSeed = new Uint8Array(32).fill(11), recoverySeed = new Uint8Array(32).fill(12);
const page = readFileSync(new URL('../browser-app.js', import.meta.url), 'utf8').replace(/^import[\s\S]*?;\n/gm, '');
const handlers = page.slice(0, page.lastIndexOf('(async () => {'));

function fields(bytes) {
  let i = 0; const result = {};
  const uint = () => { let value = 0n, shift = 0n; while (i < bytes.length) { const b = bytes[i++]; value |= BigInt(b & 127) << shift; if (b < 128) return value; shift += 7n; } throw Error('truncated'); };
  while (i < bytes.length) { const tag = uint(), field = Number(tag >> 3n), wire = Number(tag & 7n); let value;
    if (wire === 0) value = uint(); else if (wire === 2) { const len = Number(uint()); value = bytes.slice(i, i + len); i += len; } else throw Error('wire');
    (result[field] ||= []).push(value);
  } return result;
}
function fixture({ registered = false, mutation, switchAccount = false, missing = false, activationDelay = 0,
  accountNumber = '42', sequence = '7', walletKey = {}, checkCode = 0, executionCode = 0 } = {}) {
  const elements = new Map(), store = new Map(), events = new Map(), calls = { simulations: [], broadcasts: [], wallet: 0 };
  const signKeys = ml_dsa65.keygen(signSeed), recKeys = ml_dsa65.keygen(recoverySeed);
  let latestHash, accepted = false, acceptedReads = 0, timerId = 0;
  const timers = new Map();
  const chain = { disabled: false, closing: false, mode: 'ENFORCEMENT_MODE_OPTIONAL', pending: false, reject: false };
  const acct = () => {
    if (!registered && !accepted) return null;
    if (!registered && acceptedReads++ < activationDelay) return { policy: { self_enforced: false,
      current_signing_key_id: '0', pending_signing_key_id: '1', pending_effective_height: '101', recovery_key_id: '0', policy_version: '0' }, active_signing_key: null };
    return { policy: { self_enforced: !chain.disabled, current_signing_key_id: '1', recovery_key_id: '2', policy_version: chain.disabled ? '2' : '1',
      pending_effective_height: chain.closing || chain.pending ? '101' : '0' },
      active_signing_key: { key_id: '1', public_key: core.b64(signKeys.publicKey) } };
  };
  const element = id => { if (!elements.has(id)) elements.set(id, { textContent: '', value: '', disabled: false, close() {}, showModal() {} }); return elements.get(id); };
  const storage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) };
  const mockRest = async (path, body) => {
    if (path.includes('/account_info/')) return { info: { account_number: accountNumber, sequence, pub_key: { '@type': '/cosmos.crypto.secp256k1.PubKey', key: core.b64(pubKey) } } };
    if (path.endsWith('/simulate')) { calls.simulations.push(core.unb64(body.tx_bytes)); return { gas_info: { gas_used: '130000' } }; }
    if (path.endsWith('/txs')) {
      const raw = core.unb64(body.tx_bytes); calls.broadcasts.push(raw); latestHash = (await core.sha256(raw)).toUpperCase(); accepted = !missing && !chain.reject && checkCode === 0 && executionCode === 0;
      const type = new TextDecoder().decode(fields(fields(fields(raw)[1][0])[1][0])[1][0]);
      if (type === '/doravota.pqcauth.v1.MsgSetProtection' && accepted) chain.closing = true;
      return { tx_response: { code: chain.reject ? 11 : checkCode, txhash: latestHash } };
    }
    if (path.includes('/balances/')) return { balances: [{ denom: 'peaka', amount: '1000000000000000000' }] };
    if (path.endsWith('/keys/2')) return { key: { public_key: core.b64(recKeys.publicKey) } };
    throw new Error('Unexpected mock endpoint: ' + path);
  };
  const ctx = vm.createContext({ ...core, pqc, ml_dsa65, secp256k1, Long, Uint8Array, TextEncoder, TextDecoder,
    crypto: webcrypto, btoa, atob, console,
    setTimeout: (fn, ms) => { const id = ++timerId; timers.set(id, { fn, ms }); return id; },
    clearTimeout: id => timers.delete(id),
    document: { getElementById: element, addEventListener() {} }, localStorage: storage,
    navigator: { locks: { request: async (_n, _o, fn) => fn({}) } },
    window: { addEventListener: (type, fn) => events.set(type, fn), keplr: {
      experimentalSuggestChain: async () => {}, enable: async () => {},
      getKey: async () => ({ bech32Address: owner, pubKey, algo: 'secp256k1', ...walletKey }),
      signDirect: async (_chain, _owner, doc) => {
        calls.wallet++;
        if (switchAccount) events.get('keplr_keystorechange')();
        if (mutation) mutation(doc);
        return { signed: doc, signature: { pub_key: { type: 'tendermint/PubKeySecp256k1', value: core.b64(pubKey) },
          signature: core.b64(secp256k1.sign(pqc.directSignDoc(doc.bodyBytes, doc.authInfoBytes, doc.chainId, String(doc.accountNumber)), classicSeed)) } };
      },
    } },
    mockChain: chain, mockRest, mockPolicy: async () => acct(), mockQuery: async () => missing ? null : { code: executionCode, txhash: latestHash, height: '100' },
    mockKeys: { signKeys, recKeys, pubKey, owner },
    submitOnce: args => core.submitOnce({ ...args, attempts: 2, wait: async () => {} }),
  });
  vm.runInContext(handlers, ctx);
  const run = source => vm.runInContext(source, ctx);
  run(`globalThis.originalQueryTx = queryTx;
    config = {chain_id:'vota-testnet', network_id:b64(new Uint8Array(32)), gas_price:'10000000000', explorer:'https://example.invalid'};
    key = {bech32Address:mockKeys.owner,pubKey:mockKeys.pubKey};session.change(key.bech32Address);
    signing=mockKeys.signKeys;recovery=mockKeys.recKeys;signingVerified=true;recoveryVerified=true;
    healthy=true;rest=mockRest;getPolicy=mockPolicy;queryTx=mockQuery;enforcementMode=mockChain.mode;checkNetwork=async()=>({effective_enforcement_mode:mockChain.mode});preview=async()=>true;`);
  return { run, calls, elements, store, ctx, timers, chain };
}

test('page connects only an address bound to the returned public key and snapshots the key', async () => {
  const f = fixture(); await f.run('connect()');
  assert.equal(f.run('key.bech32Address'), owner);
  assert.notEqual(f.run('key.pubKey'), pubKey);
  assert.deepEqual(f.run('key.pubKey'), pubKey);
  assert.equal(f.calls.wallet, 0); assert.equal(f.calls.broadcasts.length, 0);
});

test('page rejects mismatched addresses, bad checksums, malformed keys and unsupported backends on connect', async () => {
  for (const walletKey of [
    { bech32Address: 'dora1urh32mwj85y4xx6urqknps9zzcjhd8kvrm4254' },
    { bech32Address: owner.slice(0, -1) + 'q' },
    { pubKey: Uint8Array.from([2, ...Array(32).fill(255)]) },
    { pubKey: new Uint8Array(33) }, { algo: 'ed25519' }, { isNanoLedger: true },
  ]) {
    const f = fixture({ walletKey });
    await assert.rejects(f.run('connect()'));
    assert.equal(f.run('key'), null); assert.equal(f.run('session.owner'), null);
    assert.equal(f.calls.wallet, 0); assert.equal(f.calls.broadcasts.length, 0);
  }
});

test('page revalidates account/public-key binding before preparing a transaction', async () => {
  const f = fixture({ registered: true });
  f.run("key.bech32Address = 'dora1urh32mwj85y4xx6urqknps9zzcjhd8kvrm4254'; session.change(key.bech32Address)");
  await assert.rejects(f.run("transaction('hybrid')"), /mismatch/);
  assert.equal(f.calls.simulations.length, 0); assert.equal(f.calls.wallet, 0); assert.equal(f.calls.broadcasts.length, 0);
});

test('page rejects unsafe and overflowing account integers before simulation or wallet signing', async () => {
  for (const field of ['accountNumber', 'sequence']) {
    for (const value of [9007199254740992, '18446744073709551616', '01', null]) {
      const f = fixture({ registered: true, [field]: value });
      await assert.rejects(f.run("transaction('hybrid')"));
      assert.equal(f.calls.simulations.length, 0); assert.equal(f.calls.wallet, 0); assert.equal(f.calls.broadcasts.length, 0);
    }
  }
});

test('page normalizes safe numeric node fields before calling the wallet', async () => {
  const f = fixture({ registered: true, accountNumber: 42, sequence: 7 });
  await f.run("transaction('hybrid')");
  assert.equal(f.calls.wallet, 1); assert.equal(f.calls.broadcasts.length, 1);
});

test('page preserves large exact account integers through wallet signing and verification', async () => {
  const f = fixture({ registered: true, accountNumber: '18446744073709551615', sequence: '9007199254740993' });
  await f.run("transaction('hybrid')");
  assert.equal(f.calls.wallet, 1); assert.equal(f.calls.broadcasts.length, 1);
  const raw = fields(f.calls.broadcasts[0]), auth = fields(raw[2][0]);
  assert.equal(fields(auth[1][0])[3][0], 9007199254740993n);
  assert(secp256k1.verify(raw[3][0], pqc.directSignDoc(raw[1][0], raw[2][0], 'vota-testnet', '18446744073709551615'), pubKey));
});

test('page registration: simulate twice, verify wallet bytes, confirm inclusion and recheck both keys', async () => {
  const f = fixture(); await f.run("transaction('register')");
  assert.equal(f.calls.simulations.length, 2); assert.equal(f.calls.wallet, 1); assert.equal(f.calls.broadcasts.length, 1);
  assert.match(f.elements.get('notice').textContent, /both on-chain keys/);
  assert.equal(f.run('recovery'), null);
  assert.equal(f.store.get(core.storageKey('vota-testnet', owner, 'pending')), undefined);
});

test('page registration cannot proceed without re-imported backups', async () => {
  const f = fixture(); f.run('recoveryVerified=false');
  await assert.rejects(f.run("transaction('register')"), /backup verification/);
  assert.equal(f.calls.wallet, 0); assert.equal(f.calls.broadcasts.length, 0);
});

test('page hybrid transfer uses full-sized simulation and a valid PQC signature over final fees', async () => {
  const f = fixture({ registered: true }); await f.run("transaction('hybrid')");
  const raw = fields(f.calls.broadcasts[0]), simulation = fields(f.calls.simulations[1]);
  assert.equal(raw[1][0].length, simulation[1][0].length);
  assert(core.bytesEqual(raw[2][0], simulation[2][0]));
  const body = fields(raw[1][0]), extension = fields(fields(body[1023][0])[2][0]), entry = fields(extension[2][0]);
  const plain = pqc.txBody(body[1], new TextDecoder().decode(body[2][0]));
  const doc = pqc.pqcSignDocV1({ networkId: new Uint8Array(32), chainId: 'vota-testnet', accountNumber: 42, sequence: 7,
    signer: owner, keyId: 1, policyVersion: 1, bodyWithoutPqcAuth: plain, authInfo: raw[2][0] });
  assert(ml_dsa65.verify(entry[6][0], pqc.domainSeparated(pqc.TX_CONTEXT, doc), ml_dsa65.keygen(signSeed).publicKey));
  assert.equal(f.calls.broadcasts.length, 1);
});

test('actual page rejects in-place Keplr mutation before broadcasting', async () => {
  const f = fixture({ registered: true, mutation: doc => { doc.authInfoBytes[0] ^= 1; } });
  await assert.rejects(f.run("transaction('hybrid')"), /broadcast stopped/);
  assert.equal(f.calls.wallet, 1); assert.equal(f.calls.broadcasts.length, 0);
});

test('actual page cancels a signed result after keplr_keystorechange', async () => {
  const f = fixture({ registered: true, switchAccount: true });
  await assert.rejects(f.run("transaction('hybrid')"), /cancelled/);
  assert.equal(f.calls.broadcasts.length, 0); assert.equal(f.run('signing'), null);
});

test('actual page timeout preserves recovery key and pending transaction across refresh', async () => {
  const f = fixture({ missing: true }); await f.run("transaction('register')");
  assert(f.run('recovery'));
  assert.match(f.elements.get('result').textContent, /pending/);
  assert(f.store.get(core.storageKey('vota-testnet', owner, 'pending')));
  assert.equal(f.calls.broadcasts.length, 1);
  await f.run('refresh()'); assert.equal(f.calls.broadcasts.length, 1);
});

test('definitive registration rejection or execution failure clears only registration tracking', async () => {
  for (const options of [{ checkCode: 5 }, { executionCode: 5 }]) {
    const f = fixture(options), backupKey = core.storageKey('vota-testnet', owner);
    f.store.set(backupKey, JSON.stringify({ public_key_sha256: 'test-backup-marker' }));
    await f.run("transaction('register')");
    assert.equal(f.store.get(core.storageKey('vota-testnet', owner, 'pending')), undefined);
    assert.equal(f.store.get(core.storageKey('vota-testnet', owner, 'registration')), undefined);
    assert.equal(f.store.get(backupKey), JSON.stringify({ public_key_sha256: 'test-backup-marker' }));
    assert(f.run('signing')); assert(f.run('recovery'));
    assert.match(f.elements.get('result').textContent, options.checkCode ? /rejected/ : /failed/);
    assert.equal(f.calls.wallet, 1); assert.equal(f.calls.broadcasts.length, 1);
    await f.run('refresh()'); assert.equal(f.calls.broadcasts.length, 1);
  }
});

test('reloaded page resolves stored registration by hash without signing or broadcasting again', async () => {
  for (const failed of [false, true]) {
    const initial = fixture({ missing: true }); await initial.run("transaction('register')");
    const pendingKey = core.storageKey('vota-testnet', owner, 'pending');
    const registrationKey = core.storageKey('vota-testnet', owner, 'registration');
    const resumed = fixture({ registered: !failed });
    for (const k of [pendingKey, registrationKey]) resumed.store.set(k, initial.store.get(k));
    resumed.run(`clearSecrets(); queryTx = async hash => ({code:${failed ? 5 : 0}, txhash:hash, height:'101', kind:'classic', owner:'untrusted-rpc-owner'})`);
    await resumed.run('refresh()');
    assert.equal(resumed.store.get(pendingKey), undefined);
    assert.equal(resumed.store.get(registrationKey), undefined);
    const result = JSON.parse(resumed.elements.get('result').textContent);
    assert.equal(result.kind, 'register'); assert.equal(result.owner, owner);
    assert.equal(result.state, failed ? 'failed' : 'confirmed');
    assert.equal(resumed.calls.wallet, 0); assert.equal(resumed.calls.broadcasts.length, 0);
    if (!failed) assert.match(resumed.elements.get('notice').textContent, /both on-chain keys/);
  }
});

test('unresolved or invalid refresh results retain pending registration and never resend', async () => {
  const initial = fixture({ missing: true }); await initial.run("transaction('register')");
  const pendingKey = core.storageKey('vota-testnet', owner, 'pending');
  const registrationKey = core.storageKey('vota-testnet', owner, 'registration');
  for (const query of [
    'async () => null', 'async () => { throw new Error("RPC unavailable") }',
    'async hash => ({code:0, txhash:hash, height:"0"})',
    'async hash => ({code:0, txhash:hash, height:9007199254740992})',
    'async () => ({code:0, txhash:"AB".repeat(32), height:"101"})',
  ]) {
    const resumed = fixture();
    for (const k of [pendingKey, registrationKey]) resumed.store.set(k, initial.store.get(k));
    resumed.run(`clearSecrets(); queryTx = ${query}`);
    if (query === 'async () => null') await resumed.run('refresh()');
    else await assert.rejects(resumed.run('refresh()'));
    assert.equal(resumed.store.get(pendingKey), initial.store.get(pendingKey));
    assert.equal(resumed.store.get(registrationKey), initial.store.get(registrationKey));
    assert.equal(resumed.calls.wallet, 0); assert.equal(resumed.calls.broadcasts.length, 0);
  }
});

test('query adapter distinguishes not-found from a malformed success response', async () => {
  const f = fixture();
  f.run('api = async () => ({status:404, ok:false, data:{code:5}})');
  assert.equal(await f.run('originalQueryTx("AB".repeat(32))'), null);
  f.run('api = async () => ({status:200, ok:true, data:{}})');
  await assert.rejects(f.run('originalQueryTx("AB".repeat(32))'), /valid transaction result/);
});

test('account changes during reconciliation cannot clear the previous account tracking', async () => {
  const f = fixture({ missing: true }); await f.run("transaction('register')");
  const pendingKey = core.storageKey('vota-testnet', owner, 'pending');
  const registrationKey = core.storageKey('vota-testnet', owner, 'registration');
  const pending = f.store.get(pendingKey), registration = f.store.get(registrationKey);
  f.run('queryTx = async hash => { lock(true); return {code:5, txhash:hash, height:"101"} }');
  await assert.rejects(f.run('refresh()'), /cancelled/);
  assert.equal(f.store.get(pendingKey), pending); assert.equal(f.store.get(registrationKey), registration);
  assert.equal(f.calls.wallet, 1); assert.equal(f.calls.broadcasts.length, 1);
});

test('registration at H automatically refreshes at H+1 and enables transfer after both keys match', async () => {
  const f = fixture({ activationDelay: 1 });
  await f.run("run(() => transaction('register'))");
  assert.equal(f.elements.get('hybrid').disabled, true);
  assert.equal(f.elements.get('classic').disabled, true);
  assert.match(f.elements.get('transfer-status').textContent, /target block 101/);
  assert(f.run('recovery'));
  const poll = [...f.timers.values()].find(timer => timer.ms === 3000);
  assert(poll, 'pending activation must schedule a refresh');
  const idleTimer = f.run('idleTimer');
  await poll.fn();
  assert.equal(f.elements.get('hybrid').disabled, false);
  assert.equal(f.elements.get('classic').disabled, false);
  assert.equal(f.run('recovery'), null);
  assert.equal(f.run('idleTimer'), idleTimer, 'background refresh must not extend secret unlock time');
  assert.equal(f.calls.wallet, 1); assert.equal(f.calls.broadcasts.length, 1);
  assert.match(f.elements.get('transfer-status').textContent, /ready to test hybrid/);
});

test('active protection with locked signing key explains how to unlock without registration', async () => {
  const f = fixture({ registered: true }); await f.run('refresh()'); f.run('lock()');
  assert.equal(f.elements.get('hybrid').disabled, true);
  assert.equal(f.elements.get('classic').disabled, false);
  assert.match(f.elements.get('transfer-status').textContent, /Unlock saved signing key/);
  assert.match(f.elements.get('transfer-status').textContent, /no need to register again/);
});

test('account switch cancels a scheduled H+1 refresh', async () => {
  const f = fixture({ activationDelay: 1 }); await f.run("run(() => transaction('register'))");
  const poll = [...f.timers.values()].find(timer => timer.ms === 3000); assert(poll);
  f.run('lock(true)'); await poll.fn();
  assert.equal(f.run('key'), null);
  assert.equal(f.run('policy'), null);
  assert.equal(f.elements.get('hybrid').disabled, true);
  assert.equal(f.calls.broadcasts.length, 1);
});

test('disable protection signs the correct lifecycle message and waits for H+1 verification', async () => {
  const f = fixture({ registered: true });
  f.store.set(core.storageKey('vota-testnet', owner), JSON.stringify({ encrypted: 'keep-backup' }));
  f.run('preview=async text=>{ document.getElementById("preview-text").textContent=text; return true; }');
  await f.run("run(() => transaction('disable-protection'))");
  assert.equal(f.calls.wallet, 1); assert.equal(f.calls.broadcasts.length, 1);
  assert.match(f.elements.get('preview-text').textContent, /Disable PQC self-protection/);
  assert.match(f.elements.get('preview-text').textContent, /No transfer/);
  assert.match(f.elements.get('notice').textContent, /Protection is not yet confirmed disabled/);
  assert(f.store.get(core.storageKey('vota-testnet', owner, 'disable')));
  assert(f.elements.get('disable-protection').disabled);
  const raw = fields(f.calls.broadcasts[0]), body = fields(raw[1][0]);
  assert.equal(body[1].length, 1);
  const msg = fields(body[1][0]);
  assert.equal(new TextDecoder().decode(msg[1][0]), '/doravota.pqcauth.v1.MsgSetProtection');
  const value = fields(msg[2][0]);
  assert.equal(new TextDecoder().decode(value[1][0]), owner);
  assert.equal(value[2], undefined, 'false is omitted, never encoded as true');
  const extension = fields(fields(body[1023][0])[2][0]), entry = fields(extension[2][0]);
  const doc = pqc.pqcSignDocV1({ networkId: new Uint8Array(32), chainId: 'vota-testnet', accountNumber: 42, sequence: 7,
    signer: owner, keyId: 1, policyVersion: 1, bodyWithoutPqcAuth: pqc.txBody(body[1], new TextDecoder().decode(body[2][0])), authInfo: raw[2][0] });
  assert(ml_dsa65.verify(entry[6][0], pqc.domainSeparated(pqc.TX_CONTEXT, doc), ml_dsa65.keygen(signSeed).publicKey));
  assert.deepEqual(fields(f.calls.simulations[1])[2][0], raw[2][0]);
  assert.equal(fields(f.calls.simulations[1])[1][0].length, raw[1][0].length);
  const poll = [...f.timers.values()].find(timer => timer.ms === 3000); assert(poll);
  f.chain.closing = false; f.chain.disabled = true;
  await poll.fn();
  assert.match(f.elements.get('notice').textContent, /Verified: PQC self-protection is disabled/);
  assert.match(f.elements.get('account').textContent, /Self-protection disabled/);
  assert.equal(f.run('signing'), null);
  assert.equal(f.store.get(core.storageKey('vota-testnet', owner, 'disable')), undefined);
  assert(f.store.get(core.storageKey('vota-testnet', owner)), 'encrypted backup must be retained');
  assert.equal(f.calls.broadcasts.length, 1);
});

test('disable refuses locked/wrong keys, pending changes, already disabled accounts and global enforcement', async () => {
  for (const scenario of ['locked', 'wrong', 'pending', 'disabled', 'required', 'registered-required', 'unknown']) {
    const f = fixture({ registered: true });
    if (scenario === 'locked') f.run('signing=null');
    if (scenario === 'wrong') f.run('signing=ml_dsa65.keygen(new Uint8Array(32).fill(3))');
    if (scenario === 'pending') f.chain.pending = true;
    if (scenario === 'disabled') f.chain.disabled = true;
    if (scenario === 'required') f.chain.mode = 'ENFORCEMENT_MODE_REQUIRED';
    if (scenario === 'registered-required') f.chain.mode = 'ENFORCEMENT_MODE_REQUIRED_FOR_REGISTERED';
    if (scenario === 'unknown') f.chain.mode = undefined;
    f.run('enforcementMode=mockChain.mode');
    await f.run('refresh()');
    assert(f.elements.get('disable-protection').disabled, scenario);
    await assert.rejects(f.run("transaction('disable-protection')"));
    assert.equal(f.calls.wallet, 0, scenario); assert.equal(f.calls.broadcasts.length, 0, scenario);
  }
});

test('disable aborts on cancellation, wallet modification or account switch without broadcast', async () => {
  for (const scenario of ['cancel', 'mutation', 'switch']) {
    const f = fixture({ registered: true, switchAccount: scenario === 'switch',
      mutation: scenario === 'mutation' ? doc => { doc.bodyBytes[0] ^= 1; } : undefined });
    if (scenario === 'cancel') f.run('preview=async()=>false');
    await assert.rejects(f.run("transaction('disable-protection')"));
    assert.equal(f.calls.broadcasts.length, 0);
    assert.equal(f.store.get(core.storageKey('vota-testnet', owner, 'disable')), undefined);
  }
});

test('disable rejection and broadcast timeout never report protection disabled or automatically resend', async () => {
  for (const rejected of [true, false]) {
    const f = fixture({ registered: true, missing: !rejected }); f.chain.reject = rejected;
    await f.run("run(() => transaction('disable-protection'))");
    assert.equal(f.store.get(core.storageKey('vota-testnet', owner, 'disable')), undefined);
    assert.doesNotMatch(f.elements.get('notice').textContent, /Verified:.*disabled/);
    await f.run('refresh()'); assert.equal(f.calls.broadcasts.length, 1);
    assert.equal(!!f.store.get(core.storageKey('vota-testnet', owner, 'pending')), !rejected);
  }
});

test('disable receipt reconciliation preserves local policy version and survives a reload', async () => {
  const initial = fixture({ registered: true, missing: true });
  await initial.run("transaction('disable-protection')");
  const pendingKey = core.storageKey('vota-testnet', owner, 'pending');
  const disableKey = core.storageKey('vota-testnet', owner, 'disable');
  const resumed = fixture({ registered: true });
  resumed.store.set(pendingKey, initial.store.get(pendingKey));
  resumed.run('clearSecrets(); queryTx = async hash => ({code:0, txhash:hash, height:"100", kind:"register", owner:"untrusted", targetPolicyVersion:"999"})');
  resumed.chain.closing = true;
  await resumed.run('refresh()');
  assert.equal(resumed.store.get(pendingKey), undefined);
  assert.equal(JSON.parse(resumed.store.get(disableKey)).policyVersion, '2');
  assert.equal(JSON.parse(resumed.elements.get('result').textContent).kind, 'disable-protection');
  resumed.chain.closing = false; resumed.chain.disabled = true;
  await resumed.run('refresh()');
  assert.equal(resumed.store.get(disableKey), undefined);
  assert.match(resumed.elements.get('notice').textContent, /Verified: PQC self-protection is disabled/);
  assert.equal(resumed.calls.wallet, 0); assert.equal(resumed.calls.broadcasts.length, 0);
});

test('disable execution failure never creates an activation marker or claims success', async () => {
  const f = fixture({ registered: true, executionCode: 5 });
  await f.run("transaction('disable-protection')");
  assert.equal(f.store.get(core.storageKey('vota-testnet', owner, 'pending')), undefined);
  assert.equal(f.store.get(core.storageKey('vota-testnet', owner, 'disable')), undefined);
  assert.match(f.elements.get('result').textContent, /failed/);
  assert.doesNotMatch(f.elements.get('notice').textContent, /Verified:.*disabled/);
  assert(f.run('signing'));
});

test('disable verification retains its marker on network error and rechecks changed global enforcement', async () => {
  const f = fixture({ registered: true });
  await f.run("transaction('disable-protection')");
  const disableKey = core.storageKey('vota-testnet', owner, 'disable');
  f.chain.closing = false; f.chain.disabled = true;
  f.run('checkNetwork = async () => { throw new Error("RPC unavailable") }');
  await assert.rejects(f.run('refresh()'), /RPC unavailable/);
  assert(f.store.get(disableKey));
  assert.equal(f.run('signing'), null);
  f.chain.mode = 'ENFORCEMENT_MODE_REQUIRED_FOR_REGISTERED';
  f.run('checkNetwork = async () => ({effective_enforcement_mode:mockChain.mode})');
  await f.run('refresh()');
  assert.equal(f.store.get(disableKey), undefined);
  assert.match(f.elements.get('notice').textContent, /ordinary transfers may still require PQC/);
  assert.equal(f.calls.broadcasts.length, 1);
});
