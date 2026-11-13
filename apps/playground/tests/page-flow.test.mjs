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
import * as draftTools from '../setup-draft.js';
import { keyStage } from '../view-state.js';
import { translate } from '../i18n.js';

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
  const chain = { disabled: false, closing: false, mode: 'ENFORCEMENT_MODE_OPTIONAL', pending: false, reject: false, height: '99', version: undefined, stateSequence: sequence, stateAccountNumber: accountNumber };
  const acct = () => {
    if (!registered && !accepted) return null;
    if (!registered && acceptedReads++ < activationDelay) return { policy: { self_enforced: false,
      current_signing_key_id: '0', pending_signing_key_id: '1', pending_effective_height: '101', recovery_key_id: '0', policy_version: '0' }, active_signing_key: null };
    return { policy: { self_enforced: !chain.disabled, current_signing_key_id: '1', recovery_key_id: '2', policy_version: chain.version ?? (chain.disabled ? '2' : '1'),
      pending_effective_height: chain.closing || chain.pending ? '101' : '0' },
      active_signing_key: { key_id: '1', public_key: core.b64(signKeys.publicKey) } };
  };
  const element = id => { if (!elements.has(id)) elements.set(id, { textContent: '', value: '', disabled: false, open: false, close() { this.open = false; }, showModal() { this.open = true; } }); return elements.get(id); };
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
    crypto: webcrypto, btoa, atob, console, keyStage, translate, AbortController, ...draftTools,
    uiText: (id, source) => { element(id).textContent = source; },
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
  run(`globalThis.originalPreview = preview; globalThis.originalQueryTx = queryTx; globalThis.originalCheckNetwork = checkNetwork;
    config = {chain_id:'vota-testnet', network_id:b64(new Uint8Array(32)), gas_price:'10000000000', explorer:'https://example.invalid'};
    key = {bech32Address:mockKeys.owner,pubKey:mockKeys.pubKey};session.change(key.bech32Address);
    signing=mockKeys.signKeys;recovery=mockKeys.recKeys;signingVerified=true;recoveryVerified=true;
    globalThis.originalExpirySnapshot = expirySnapshot;
    expirySnapshot=async (_owner,height)=>({height, info:{account_number:mockChain.stateAccountNumber,sequence:mockChain.stateSequence},policy:await mockPolicy()});
    accountChecked=true;healthy=true;configReady=true;rest=mockRest;getPolicy=mockPolicy;queryTx=mockQuery;enforcementMode=mockChain.mode;checkNetwork=async()=>({effective_enforcement_mode:mockChain.mode,height:mockChain.height});preview=async()=>true;`);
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
  const plain = pqc.txBody(body[1], new TextDecoder().decode(body[2][0]), [], body[3][0]);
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
  assert.match(f.elements.get('transfer-status').textContent, /Unlock your signing key/);
  assert.equal(f.elements.get('registration-card').hidden, true);
  assert.equal(f.elements.get('generate').hidden, true);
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
    signer: owner, keyId: 1, policyVersion: 1, bodyWithoutPqcAuth: pqc.txBody(body[1], new TextDecoder().decode(body[2][0]), [], body[3][0]), authInfo: raw[2][0] });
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
    assert.equal(f.elements.get('disable-protection').disabled, scenario !== 'unknown', scenario);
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

test('re-enable uses existing keys, signs true and the timeout, then verifies H+1 activation', async () => {
  const f = fixture({ registered: true }); f.chain.disabled = true;
  const backupKey = core.storageKey('vota-testnet', owner);
  f.store.set(backupKey, JSON.stringify({ public_key_sha256: 'keep-existing-backup' }));
  await f.run('refresh()');
  assert.equal(f.elements.get('enable-protection').disabled, false);
  assert.equal(f.elements.get('disable-protection').disabled, true);
  await f.run("run(() => transaction('enable-protection'))");
  const raw = fields(f.calls.broadcasts[0]), body = fields(raw[1][0]), message = fields(body[1][0]);
  assert.equal(body[1].length, 1);
  assert.equal(new TextDecoder().decode(message[1][0]), '/doravota.pqcauth.v1.MsgSetProtection');
  assert.equal(fields(message[2][0])[2][0], 1n);
  assert.equal(body[3][0], 219n);
  const entry = fields(fields(fields(body[1023][0])[2][0])[2][0]);
  const makeDoc = timeout => pqc.pqcSignDocV1({ networkId: new Uint8Array(32), chainId: 'vota-testnet', accountNumber: 42, sequence: 7,
    signer: owner, keyId: 1, policyVersion: 2, bodyWithoutPqcAuth: pqc.txBody(body[1], new TextDecoder().decode(body[2][0]), [], timeout), authInfo: raw[2][0] });
  const publicKey = ml_dsa65.keygen(signSeed).publicKey;
  assert(ml_dsa65.verify(entry[6][0], pqc.domainSeparated(pqc.TX_CONTEXT, makeDoc(219)), publicKey));
  assert(!ml_dsa65.verify(entry[6][0], pqc.domainSeparated(pqc.TX_CONTEXT, makeDoc(220)), publicKey));
  assert(secp256k1.verify(raw[3][0], pqc.directSignDoc(raw[1][0], raw[2][0], 'vota-testnet', '42'), pubKey));
  assert.equal(fields(f.calls.simulations[1])[1][0].length, raw[1][0].length);
  assert.deepEqual(fields(f.calls.simulations[1])[2][0], raw[2][0]);
  assert.match(f.elements.get('notice').textContent, /not yet confirmed enabled/);
  const marker = core.storageKey('vota-testnet', owner, 'enable');
  assert.equal(JSON.parse(f.store.get(marker)).policyVersion, '3');
  f.chain.disabled = false; f.chain.closing = false; f.chain.version = '3';
  const poll = [...f.timers.values()].find(x => x.ms === 3000); assert(poll); await poll.fn();
  assert.match(f.elements.get('notice').textContent, /Verified: PQC self-protection is enabled/);
  assert.equal(f.store.get(marker), undefined); assert.equal(f.run('signing'), null);
  assert.equal(f.store.get(backupKey), JSON.stringify({ public_key_sha256: 'keep-existing-backup' }));
  assert.equal(f.calls.wallet, 1); assert.equal(f.calls.broadcasts.length, 1);
});

test('re-enable rejects invalid state, locked or wrong keys and policy-version overflow before signing', async () => {
  for (const scenario of ['enabled', 'unregistered', 'locked', 'wrong', 'pending', 'overflow']) {
    const f = fixture({ registered: scenario !== 'unregistered' }); f.chain.disabled = scenario !== 'enabled';
    if (scenario === 'locked') f.run('signing=null');
    if (scenario === 'wrong') f.run('signing=ml_dsa65.keygen(new Uint8Array(32).fill(4))');
    if (scenario === 'pending') f.chain.pending = true;
    if (scenario === 'overflow') f.chain.version = '18446744073709551615';
    await assert.rejects(f.run("transaction('enable-protection')"));
    assert.equal(f.calls.simulations.length, 0, scenario);
    assert.equal(f.calls.wallet, 0, scenario); assert.equal(f.calls.broadcasts.length, 0, scenario);
  }
});

test('re-enable cannot broadcast after cancellation, wallet mutation or account switching', async () => {
  for (const scenario of ['cancel', 'mutation', 'switch']) {
    const f = fixture({ registered: true, switchAccount: scenario === 'switch',
      mutation: scenario === 'mutation' ? doc => { doc.bodyBytes[0] ^= 1; } : undefined });
    f.chain.disabled = true;
    if (scenario === 'cancel') f.run('preview=async()=>false');
    await assert.rejects(f.run("transaction('enable-protection')"));
    assert.equal(f.calls.broadcasts.length, 0);
    assert.equal(f.store.get(core.storageKey('vota-testnet', owner, 'enable')), undefined);
  }
});

test('reloaded re-enable reconciles the receipt using local policy metadata without another signature', async () => {
  const initial = fixture({ registered: true, missing: true }); initial.chain.disabled = true;
  await initial.run("transaction('enable-protection')");
  const pendingKey = core.storageKey('vota-testnet', owner, 'pending');
  const resumed = fixture({ registered: true }); resumed.chain.version = '3';
  resumed.store.set(pendingKey, initial.store.get(pendingKey));
  resumed.run('clearSecrets(); queryTx=async hash=>({code:0,txhash:hash,height:"100",targetPolicyVersion:"999",kind:"disable-protection"})');
  await resumed.run('refresh()');
  assert.match(resumed.elements.get('notice').textContent, /Verified: PQC self-protection is enabled/);
  assert.equal(resumed.store.get(pendingKey), undefined);
  assert.equal(resumed.store.get(core.storageKey('vota-testnet', owner, 'enable')), undefined);
  assert.equal(resumed.calls.wallet, 0); assert.equal(resumed.calls.broadcasts.length, 0);
});

test('re-enable rejection or execution failure never claims protection is enabled', async () => {
  for (const options of [{ checkCode: 5 }, { executionCode: 5 }]) {
    const f = fixture({ registered: true, ...options }); f.chain.disabled = true;
    await f.run("transaction('enable-protection')");
    assert.equal(f.store.get(core.storageKey('vota-testnet', owner, 'enable')), undefined);
    assert.doesNotMatch(f.elements.get('notice').textContent, /Verified:.*enabled/);
    assert.equal(f.calls.broadcasts.length, 1);
  }
});

test('all new transaction kinds bind and persist the validity limit, account sequence and network', async () => {
  for (const kind of ['register', 'hybrid', 'classic', 'disable-protection', 'enable-protection']) {
    const f = fixture({ registered: kind !== 'register', missing: true });
    f.chain.disabled = kind === 'enable-protection';
    await f.run(`transaction('${kind}')`);
    const pending = JSON.parse(f.store.get(core.storageKey('vota-testnet', owner, 'pending')));
    const body = fields(fields(f.calls.broadcasts[0])[1][0]);
    assert.equal(body[3][0].toString(), pending.timeoutHeight);
    assert.equal(pending.accountNumber, '42'); assert.equal(pending.sequence, '7');
    assert.equal(pending.chainId, 'vota-testnet'); assert.equal(pending.networkId, core.b64(new Uint8Array(32)));
    assert.equal(pending.timeoutHeight, '219');
  }
});

test('transaction expiring during wallet confirmation is never broadcast or recorded as pending', async () => {
  const f = fixture({ registered: true });
  f.run('let checks=0; checkNetwork=async()=>({height:++checks===1?"99":"220",effective_enforcement_mode:mockChain.mode})');
  await assert.rejects(f.run("transaction('hybrid')"), /expired while awaiting signatures/);
  assert.equal(f.calls.wallet, 1); assert.equal(f.calls.broadcasts.length, 0);
  assert.equal(f.store.get(core.storageKey('vota-testnet', owner, 'pending')), undefined);
});

test('expired unused transaction releases pending only after timeout and preserves its evidence and backups', async () => {
  for (const kind of ['register', 'hybrid', 'enable-protection']) {
    const f = fixture({ registered: kind !== 'register', missing: true }); f.chain.disabled = kind === 'enable-protection';
    const backupKey = core.storageKey('vota-testnet', owner); f.store.set(backupKey, 'null');
    await f.run(`transaction('${kind}')`);
    const pendingKey = core.storageKey('vota-testnet', owner, 'pending');
    f.chain.height = '219'; await f.run('refresh()'); assert(f.store.get(pendingKey));
    f.chain.height = '220'; await f.run('refresh()');
    assert.equal(f.store.get(pendingKey), undefined);
    assert.equal(f.store.get(core.storageKey('vota-testnet', owner, 'registration')), undefined);
    const archived = JSON.parse(f.store.get(core.storageKey('vota-testnet', owner, 'last-expired')));
    assert.equal(archived.state, 'expired'); assert.equal(archived.checkedHeight, '220'); assert.equal(archived.sequence, '7');
    assert.equal(f.store.get(backupKey), 'null'); assert(f.run('signing'));
    assert.match(f.elements.get('notice').textContent, /Expired without consuming/);
    assert.equal(f.calls.wallet, 1); assert.equal(f.calls.broadcasts.length, 1);
  }
});

test('advanced sequence, backwards sequence, changed account, RPC failure and account switch retain pending', async () => {
  for (const scenario of ['advanced', 'backwards', 'account', 'rpc', 'switch', 'network', 'legacy']) {
    const f = fixture({ registered: true, missing: true }); await f.run("transaction('hybrid')");
    const pendingKey = core.storageKey('vota-testnet', owner, 'pending'); f.chain.height = '220';
    if (scenario === 'advanced') f.chain.stateSequence = '8';
    if (scenario === 'backwards') f.chain.stateSequence = '6';
    if (scenario === 'account') f.chain.stateAccountNumber = '43';
    if (scenario === 'rpc') f.run('expirySnapshot=async()=>{throw new Error("RPC unavailable")}');
    if (scenario === 'switch') f.run('const snapshotBeforeSwitch=expirySnapshot; expirySnapshot=async(...args)=>{const r=await snapshotBeforeSwitch(...args); lock(true); return r}');
    if (scenario === 'network') { const p=JSON.parse(f.store.get(pendingKey)); p.networkId='wrong'; f.store.set(pendingKey, JSON.stringify(p)); }
    if (scenario === 'legacy') { const p=JSON.parse(f.store.get(pendingKey)); delete p.timeoutHeight; f.store.set(pendingKey, JSON.stringify(p)); }
    const before = f.store.get(pendingKey);
    if (['advanced','legacy'].includes(scenario)) await f.run('refresh()');
    else await assert.rejects(f.run('refresh()'));
    assert.equal(f.store.get(pendingKey), before, scenario);
    assert.equal(f.store.get(core.storageKey('vota-testnet', owner, 'last-expired')), undefined, scenario);
    assert.equal(f.calls.broadcasts.length, 1, scenario);
  }
});

test('late inclusion wins over expiry inference even after the timeout', async () => {
  for (const failed of [false, true]) {
    const f = fixture({ registered: true, missing: true }); await f.run("transaction('hybrid')");
    f.chain.height = '220';
    f.run(`queryTx=async hash=>({code:${failed ? 5 : 0},txhash:hash,height:'100'}); expirySnapshot=async()=>{throw new Error('must not infer expiry')}`);
    await f.run('refresh()');
    assert.equal(JSON.parse(f.elements.get('result').textContent).state, failed ? 'failed' : 'confirmed');
    assert.equal(f.store.get(core.storageKey('vota-testnet', owner, 'pending')), undefined);
    assert.equal(f.store.get(core.storageKey('vota-testnet', owner, 'last-expired')), undefined);
  }
});

test('fixed-height snapshot requests both states at one height and rejects missing or mismatched headers', async () => {
  for (const scenario of ['valid', 'missing-policy', 'missing-header', 'wrong-header', 'bad-policy-header', 'error']) {
    const f = fixture();
    f.ctx.mockApi = async (path, _body, height) => {
      assert.equal(height, '220');
      if (path.includes('/account_info/')) return { status:200, ok:true,
        height: scenario === 'missing-header' ? null : scenario === 'wrong-header' ? '219' : '220',
        data:{info:{account_number:'42',sequence:'7'}} };
      if (scenario === 'missing-policy') return { status:500, ok:false, data:{code:2,message:'codespace pqcauth code 5: PQC account policy not found'} };
      return { status:scenario==='error'?503:200, ok:scenario!=='error', height:scenario==='bad-policy-header'?'219':'220',data:{policy:{self_enforced:true}} };
    };
    f.run('api=mockApi');
    if (['valid','missing-policy'].includes(scenario)) {
      const result = await f.run(`originalExpirySnapshot('${owner}','220')`); assert.equal(result.height, '220');
    } else await assert.rejects(f.run(`originalExpirySnapshot('${owner}','220')`));
  }
});

test('reloaded expired registration reconciles without keys or another wallet request', async () => {
  const initial = fixture({ missing: true }); await initial.run("transaction('register')");
  const resumed = fixture({ missing: true });
  const pendingKey = core.storageKey('vota-testnet', owner, 'pending');
  const registrationKey = core.storageKey('vota-testnet', owner, 'registration');
  const backupKey = core.storageKey('vota-testnet', owner);
  for (const key of [pendingKey, registrationKey]) resumed.store.set(key, initial.store.get(key));
  resumed.store.set(backupKey, JSON.stringify({ public_key_sha256: 'retained-backup' }));
  resumed.run('clearSecrets()'); resumed.chain.height = '220';
  await resumed.run('refresh()');
  assert.equal(resumed.store.get(pendingKey), undefined);
  assert.equal(resumed.store.get(registrationKey), undefined);
  assert(resumed.store.get(backupKey));
  assert.equal(JSON.parse(resumed.store.get(core.storageKey('vota-testnet', owner, 'last-expired'))).state, 'expired');
  assert.equal(resumed.calls.wallet, 0); assert.equal(resumed.calls.broadcasts.length, 0);
});

test('adaptive page hides key setup until connected, then shows only the detected next action', async () => {
  const f = fixture();
  f.run('clearSecrets(); key = null; render()');
  assert.equal(f.elements.get('welcome').hidden, false); assert.equal(f.elements.get('vault').hidden, true);
  await f.run('connect()');
  assert.equal(f.elements.get('generate').hidden, false); assert.equal(f.elements.get('unlock').hidden, true);
  assert.equal(f.elements.get('backup-flow').hidden, true); assert.equal(f.elements.get('registration-card').hidden, true);
  f.run("signing = mockKeys.signKeys; recovery = mockKeys.recKeys; $('password').value = 'synthetic-test-password-R8mQ2vK9xT4pN7zF6bW3jH5c'; localStorage.setItem(localKey(key.bech32Address), JSON.stringify({public_key_sha256:'test'})); render()");
  assert.equal(f.elements.get('backup-tools').hidden, true, 'No duplicate download/import choices during setup');
  assert.equal(f.elements.get('password-panel').hidden, true, 'No password entry needed to download');
  assert.equal(f.elements.get('download-sign').hidden, false); assert.equal(f.elements.get('sign-choose').hidden, true);
  assert.equal(f.elements.get('recovery-backup').hidden, true);
  f.run('signDownloaded = true; render()');
  assert.equal(f.elements.get('password-panel').hidden, false);
  assert.equal(f.elements.get('password').value, 'synthetic-test-password-R8mQ2vK9xT4pN7zF6bW3jH5c', 'Hiding the field preserves the existing password');
  assert.equal(f.elements.get('browse-sign').textContent, 'Choose the file you just saved');
  assert.equal(f.elements.get('sign-choose').hidden, false); assert.equal(f.elements.get('register').disabled, true);
  assert.equal(f.run('signingVerified'), false, 'Requesting a download never verifies a backup');
  f.run('signingVerified = true; render()');
  assert.equal(f.elements.get('sign-backup').hidden, true); assert.equal(f.elements.get('recovery-backup').hidden, false);
  assert.equal(f.elements.get('register').disabled, true);
  f.run('recoveryVerified = true; render()');
  assert.equal(f.elements.get('registration-card').hidden, false); assert.equal(f.elements.get('register').disabled, false);
});

test('registered account with matching saved key only needs unlock; lock/account changes reset the view', async () => {
  const f = fixture({ registered: true });
  await f.run("(async () => { localStorage.setItem(localKey(mockKeys.owner), JSON.stringify({public_key_sha256:await sha256(mockKeys.signKeys.publicKey)})); clearSecrets(); await refresh(); })()");
  assert.equal(f.elements.get('generate').hidden, true); assert.equal(f.elements.get('unlock').hidden, false);
  assert.equal(f.elements.get('backup-flow').hidden, true); assert.equal(f.elements.get('registration-card').hidden, true);
  f.run('signing = mockKeys.signKeys; render()');
  assert.equal(f.elements.get('password-panel').hidden, true); assert.equal(f.elements.get('hybrid').disabled, false);
  f.run('lock(true)');
  assert.equal(f.elements.get('vault').hidden, true); assert.equal(f.elements.get('tests-card').hidden, true);
  assert.equal(f.elements.get('balance').textContent, '— DORA');
});

test('wrong saved key and delayed activation never offer generation or imply readiness', async () => {
  const f = fixture({ registered: true });
  f.run("localStorage.setItem(localKey(mockKeys.owner), JSON.stringify({public_key_sha256:'different'})); clearSecrets()");
  await f.run('refresh()');
  assert.equal(f.elements.get('vault-title').textContent, 'This browser has a different key');
  assert.equal(f.elements.get('generate').hidden, true); assert.equal(f.elements.get('unlock').hidden, true);
  f.run("policy.active_signing_key = null; policy.policy.pending_effective_height = '101'; render()");
  assert.equal(f.elements.get('vault-title').textContent, 'Waiting for activation');
  assert.equal(f.elements.get('generate').hidden, true); assert.equal(f.elements.get('registration-card').hidden, true);
});

test('failed account detection hides setup and a successful retry restores the correct view', async () => {
  const f = fixture(); f.run("clearSecrets(); getPolicy = async () => { throw new Error('unreachable'); }");
  await f.run('run(refresh)');
  assert.equal(f.elements.get('vault-title').textContent, 'Checking your account');
  assert.equal(f.elements.get('generate').hidden, true); assert.equal(f.elements.get('refresh').disabled, false);
  f.run('getPolicy = mockPolicy'); await f.run('run(refresh)');
  assert.equal(f.elements.get('generate').hidden, false);
});

test('real encrypted backups must decrypt and match before sequential setup permits registration', async () => {
  const f = fixture(); f.run("clearSecrets(); $('password').value = 'synthetic-ui-password-R8mQ2vK9xT4pN7zF6bW3jH5c'");
  await f.run('generate()'); f.run('render()');
  assert.equal(f.elements.get('register').disabled, true);
  f.run("globalThis.testBackup = JSON.parse(localStorage.getItem(localKey(key.bech32Address))); $('password').value = 'incorrect-password'");
  await assert.rejects(f.run("loadKey(testBackup, 'signing', true)"), /Wrong backup password/);
  assert.equal(f.run('signingVerified'), false);
  f.run("$('password').value = 'synthetic-ui-password-R8mQ2vK9xT4pN7zF6bW3jH5c'");
  await f.run("loadKey(testBackup, 'signing', true)"); f.run('render()');
  assert.equal(f.elements.get('sign-backup').hidden, true); assert.equal(f.elements.get('recovery-backup').hidden, false);
  assert.equal(f.elements.get('register').disabled, true);
  await f.run("loadKey(recoveryRecord, 'recovery', true)"); f.run('render()');
  assert.equal(f.elements.get('registration-card').hidden, false); assert.equal(f.elements.get('register').disabled, false);
  assert.equal(f.calls.wallet, 0); assert.equal(f.calls.broadcasts.length, 0);
});

async function generatedSetup() {
  const f = fixture();
  f.run("clearSecrets(); $('password').value = 'synthetic-recovery-password-R8mQ2vK9xT4pN7zF6bW3jH5c'");
  await f.run('generate()');
  f.run('globalThis.firstFile = localStorage.getItem(localKey(key.bech32Address))');
  await f.run("loadKey(JSON.parse(firstFile), 'signing', true)");
  return f;
}

test('known setup files verify locally despite node failure; registration still requires the chain', async () => {
  const f = await generatedSetup();
  f.run("getPolicy = async () => { throw new Error('502 unavailable'); }; signingVerified = false");
  await f.run("loadKey(JSON.parse(firstFile), 'signing', true)");
  await f.run("loadKey(recoveryRecord, 'recovery', true)");
  assert.equal(f.run('signingVerified && recoveryVerified'), true);
  await assert.rejects(f.run("transaction('register')"), /502/);
  assert.equal(f.calls.wallet, 0); assert.equal(f.calls.broadcasts.length, 0);
});

test('a missing recovery file can be recreated before registration without changing the first file', async () => {
  const f = await generatedSetup();
  f.run("localStorage.removeItem(localKey(key.bech32Address, 'setup-draft-v1'))");
  f.run('globalThis.oldRecovery = b64(recovery.publicKey); recovery.secretKey.fill(0); recovery = recoveryRecord = null; render()');
  assert.equal(f.elements.get('create-recovery').hidden, false);
  assert.equal(f.elements.get('create-recovery').disabled, false);
  assert.equal(f.elements.get('vault-title').textContent, 'Prepare the second file');
  await f.run('createRecovery()'); f.run('render()');
  assert.equal(f.run('localStorage.getItem(localKey(key.bech32Address)) === firstFile'), true);
  assert.notEqual(f.run('b64(recovery.publicKey)'), f.run('oldRecovery'));
  assert.equal(f.run('recoveryVerified || recoveryDownloaded'), false);
  assert.equal(f.elements.get('download-recovery').hidden, false);
  assert.equal(f.elements.get('create-recovery').hidden, true);
  assert.equal(f.elements.get('register').disabled, true);
  await f.run("loadKey(recoveryRecord, 'recovery', true)"); f.run('render()');
  assert.equal(f.elements.get('register').disabled, false);
});

test('recovery creation refuses saved memory, wrong password, registered and pending accounts, and RPC failure', async () => {
  const f = await generatedSetup();
  await assert.rejects(f.run('createRecovery()'), /missing second file/);
  f.run("localStorage.removeItem(localKey(key.bech32Address, 'setup-draft-v1')); recovery.secretKey.fill(0); recovery = recoveryRecord = null");
  f.run("$('password').value = 'wrong-password-123'");
  await assert.rejects(f.run('createRecovery()'), /Wrong backup password/);
  f.run("$('password').value = 'synthetic-recovery-password-R8mQ2vK9xT4pN7zF6bW3jH5c'; getPolicy = async () => ({policy:{self_enforced:false}})");
  await assert.rejects(f.run('createRecovery()'), /already registered/);
  f.run("getPolicy = async () => { throw new Error('502 unavailable'); }");
  await assert.rejects(f.run('createRecovery()'), /502/);
  f.run('getPolicy = mockPolicy');
  for (const kind of ['pending', 'registration', 'enable', 'disable']) {
    f.run(`localStorage.setItem(localKey(key.bech32Address, '${kind}'), '{}')`);
    await assert.rejects(f.run('createRecovery()'), /awaiting verification/);
    f.run(`localStorage.removeItem(localKey(key.bech32Address, '${kind}'))`);
  }
  assert.equal(f.run('recoveryRecord'), null);
  assert.equal(f.run('localStorage.getItem(localKey(key.bech32Address)) === firstFile'), true);
});

test('account switch during recovery generation discards new material and preserves the first file', async () => {
  const f = await generatedSetup();
  f.run("localStorage.removeItem(localKey(key.bech32Address, 'setup-draft-v1')); recovery.secretKey.fill(0); recovery = recoveryRecord = null; getPolicy = async () => { session.change('different'); return null; }");
  await assert.rejects(f.run('createRecovery()'), /state changed/);
  assert.equal(f.run('recoveryRecord'), null);
  assert.equal(f.run('localStorage.getItem(localKey(key.bech32Address)) === firstFile'), true);
});

test('failed file import can select the same file again; RPC failure does not replace keys', async () => {
  const f = await generatedSetup();
  f.run("globalThis.originalSigning = signing; globalThis.importInput = { value:'selected.json', files:[{size:1000,text:async()=>firstFile}] }; getPolicy = async () => { throw new Error('502 unavailable'); }; accountChecked = false");
  await assert.rejects(f.run("importFile(importInput, 'signing')"), /502/);
  assert.equal(f.run('importInput.value'), '');
  assert.equal(f.run('signing === originalSigning'), true);
  assert.equal(f.run('localStorage.getItem(localKey(key.bech32Address)) === firstFile'), true);
  f.run('getPolicy = mockPolicy');
  await f.run("importFile(importInput, 'signing')");
});

test('foreground results and network errors open a dismissible modal; background refresh does not interrupt', async () => {
  const f = fixture();
  await f.run("run(async () => notice('Signing key unlocked.'))");
  assert.equal(f.elements.get('operation-result').open, true);
  assert.equal(f.elements.get('operation-result-text').textContent, 'Signing key unlocked.');
  assert.equal(f.elements.get('notice').hidden, true);
  f.elements.get('operation-result-close').onclick();
  assert.equal(f.run("$('operation-result').open"), false);
  await f.run("run(async () => { throw new Error('502 Bad Gateway'); })");
  assert.equal(f.elements.get('operation-result').open, true);
  assert.equal(f.elements.get('operation-result-title').textContent, 'Operation did not complete');
  assert.match(f.elements.get('operation-result-text').textContent, /saved files have not been deleted/);
  assert.equal(f.elements.get('operation-error-text').textContent, '502 Bad Gateway');
  f.elements.get('operation-result-close').onclick();
  await f.run("run(async () => notice('background status'), {background:true})");
  assert.equal(f.run("$('operation-result').open"), false);
});


test('HTML gateway failures retain their HTTP status for the error dialog', async () => {
  const f = fixture();
  f.run("globalThis.AbortSignal = { timeout: () => undefined }; globalThis.fetch = async () => ({ status:502, json:async()=>{throw new Error('HTML response')} })");
  await assert.rejects(f.run("api('/rest/test')"), /unreadable response \(502\)/);
});


test('locking clears secret bytes but retains the encrypted second file only for the same account', async () => {
  const f = await generatedSetup();
  f.run('globalThis.encryptedSecond = recoveryRecord; globalThis.oldSecretBytes = recovery.secretKey; lock()');
  assert.equal(f.run('signing'), null); assert.equal(f.run('recovery'), null);
  assert.equal(f.run('oldSecretBytes.every(byte => byte === 0)'), true);
  assert.equal(f.run('recoveryRecord === encryptedSecond'), true);
  f.run("$('password').value = 'synthetic-recovery-password-R8mQ2vK9xT4pN7zF6bW3jH5c'");
  await f.run("loadKey(JSON.parse(firstFile), 'signing', true)"); f.run('render()');
  assert.equal(f.elements.get('download-recovery').hidden, false);
  assert.equal(f.elements.get('create-recovery').hidden, true);
  f.run('lock(true)'); assert.equal(f.run('recoveryRecord'), null);
});

function reloadSetup(initial) {
  const next = fixture(); next.run('clearSecrets()');
  for (const [k, v] of initial.store) next.store.set(k, v);
  return next;
}

test('encrypted setup survives reload before and after each backup check with the same keys', async () => {
  const first = fixture(); first.run("clearSecrets(); $('password').value='synthetic-recovery-password-R8mQ2vK9xT4pN7zF6bW3jH5c'");
  await first.run('generate()');
  let current = first;
  const hashes = first.run('JSON.stringify([setupFor(key.bech32Address).signing.public_key_sha256,setupFor(key.bech32Address).recovery.public_key_sha256])');
  for (let stage = 0; stage < 3; stage++) {
    const next = reloadSetup(current); await next.run('refresh()');
    assert.equal(next.run('signing === null && recovery === null'), true);
    next.run("$('password').value='synthetic-recovery-password-R8mQ2vK9xT4pN7zF6bW3jH5c'");
    await next.run('resumeSetup()'); next.run('render()');
    assert.equal(next.run('JSON.stringify([setupFor(key.bech32Address).signing.public_key_sha256,setupFor(key.bech32Address).recovery.public_key_sha256])'), hashes);
    assert.equal(next.run('signingVerified'), stage >= 1); assert.equal(next.run('recoveryVerified'), stage >= 2);
    assert.equal(next.elements.get('register').disabled, stage < 2);
    assert.equal(next.calls.wallet, 0); assert.equal(next.calls.broadcasts.length, 0);
    if (stage < 2) await next.run(stage === 0 ? "loadKey(savedSigning(key.bech32Address),'signing',true)" : "loadKey(recoveryRecord,'recovery',true)");
    else assert.equal(next.elements.get('password').value, '');
    current = next;
  }
  const stored = [...current.store.values()].join('');
  assert.equal(stored.includes('synthetic-recovery-password-R8mQ2vK9xT4pN7zF6bW3jH5c'), false);
  assert.equal(/"(?:secretKey|seed|password)"/.test(stored), false);
});

test('wrong password, node failure and account switch retain encrypted setup without unlocking', async () => {
  const source = await generatedSetup();
  for (const scenario of ['password', 'node', 'switch']) {
    const f = reloadSetup(source), before = [...f.store];
    f.run(`$('password').value='${scenario === 'password' ? 'wrong-password' : 'synthetic-recovery-password-R8mQ2vK9xT4pN7zF6bW3jH5c'}'`);
    if (scenario === 'node') f.run("getPolicy=async()=>{throw Error('502 unavailable')}");
    if (scenario === 'switch') f.run("getPolicy=async()=>{session.change('other-account');return null}");
    await assert.rejects(f.run('resumeSetup()'));
    assert.equal(f.run('signing === null && recovery === null'), true);
    assert.deepEqual([...f.store], before);
  }
});

test('download flags and forged check receipts never bypass backup verification after reload', async () => {
  const source = await generatedSetup();
  source.run("const d=setupFor(key.bech32Address);d.downloaded.signing=d.downloaded.recovery=true;d.receipts.signing.signature='AAAA';d.receipts.recovery=d.receipts.signing;localStorage.setItem(localKey(key.bech32Address,'setup-draft-v1'),json(d))");
  const f = reloadSetup(source); f.run("$('password').value='synthetic-recovery-password-R8mQ2vK9xT4pN7zF6bW3jH5c'"); await f.run('resumeSetup()'); f.run('render()');
  assert.equal(f.run('signingVerified || recoveryVerified'), false);
  assert.equal(f.elements.get('register').disabled, true);
});

test('partial signing-copy write recovers both keys from the committed encrypted draft', async () => {
  const f = fixture();
  f.run("clearSecrets();$('password').value='synthetic-recovery-password-R8mQ2vK9xT4pN7zF6bW3jH5c';globalThis.saveItem=localStorage.setItem;localStorage.setItem=(k,v)=>{if(k===localKey(key.bech32Address))throw Error('storage full');return saveItem(k,v)}");
  await assert.rejects(f.run('generate()'), /storage full/);
  assert.equal(f.run('signing === null && recovery === null'), true);
  assert.equal(f.run('!!setupFor(key.bech32Address)'), true);
  const next = reloadSetup(f); await next.run('refresh()');
  next.run("$('password').value='synthetic-recovery-password-R8mQ2vK9xT4pN7zF6bW3jH5c'"); await next.run('resumeSetup()');
  assert.equal(next.run('!!signing && !!recovery && !!localStorage.getItem(localKey(key.bech32Address))'), true);
});

test('invalid account/network drafts fail closed without overwriting or breaking the error dialog', async () => {
  const source = await generatedSetup();
  for (const field of ['owner', 'network_id']) {
    const f = reloadSetup(source);
    f.run(`const d=setupFor(key.bech32Address);d.${field}='wrong';localStorage.setItem(localKey(key.bech32Address,'setup-draft-v1'),json(d))`);
    const before = [...f.store];
    await f.run('run(refresh)');
    assert.equal(f.elements.get('operation-result').open, true);
    assert.equal(f.elements.get('generate').disabled, true);
    assert.equal(f.elements.get('register').disabled, true);
    assert.deepEqual([...f.store], before);
  }
});

test('recovery draft remains on rejection, pending activation or mismatched chain keys and clears only on verified activation', async () => {
  const source = await generatedSetup(); await source.run("loadKey(recoveryRecord,'recovery',true)");
  const rejected = reloadSetup(source); rejected.run("$('password').value='synthetic-recovery-password-R8mQ2vK9xT4pN7zF6bW3jH5c'");
  await rejected.run('resumeSetup()'); rejected.chain.reject = true;
  await rejected.run("transaction('register')");
  assert.equal(rejected.run('!!setupFor(key.bech32Address)'), true);
  for (const state of ['waiting', 'mismatch', 'active']) {
    const f = reloadSetup(source);
    f.run(`const d=setupFor(key.bech32Address); getPolicy=async()=>({policy:{self_enforced:true,pending_effective_height:'${state === 'waiting' ? '101' : '0'}',recovery_key_id:'2',policy_version:'1'},active_signing_key:{public_key:d.receipts.signing.publicKey}});rest=async(path,...args)=>path.endsWith('/keys/2')?{key:{public_key:${state === 'mismatch' ? 'b64(mockKeys.recKeys.publicKey)' : 'd.receipts.recovery.publicKey'}}}:mockRest(path,...args)`);
    if (state === 'mismatch') await assert.rejects(f.run('refresh()'), /differ from registration/);
    else await f.run('refresh()');
    assert.equal(f.run('!!setupFor(key.bech32Address)'), state !== 'active');
    assert.equal(f.run('!!savedSigning(key.bech32Address)'), true);
    if (state === 'active') assert.equal(f.run('recovery === null && recoveryRecord === null'), true);
  }
});

test('legacy recovery import carries forward the already verified first backup', async () => {
  const f = await generatedSetup();
  f.run("localStorage.removeItem(localKey(key.bech32Address,'setup-draft-v1'))");
  await f.run("loadKey(recoveryRecord,'recovery',true)");
  assert.equal(await f.run("hasSetupCheck(setupFor(key.bech32Address),'signing',ml_dsa65)"), true);
  assert.equal(await f.run("hasSetupCheck(setupFor(key.bech32Address),'recovery',ml_dsa65)"), true);
});

test('draft write failure publishes no keys and matching chain state cannot clear invalid check receipts', async () => {
  const failed = fixture();
  failed.run("clearSecrets();$('password').value='synthetic-recovery-password-R8mQ2vK9xT4pN7zF6bW3jH5c';localStorage.setItem=()=>{throw Error('storage full')}");
  await assert.rejects(failed.run('generate()'), /storage full/);
  assert.equal(failed.store.size, 0); assert.equal(failed.run('signing === null && recovery === null'), true);
  const f = await generatedSetup(); await f.run("loadKey(recoveryRecord,'recovery',true)");
  f.run("const d=setupFor(key.bech32Address);const signPub=d.receipts.signing.publicKey,recPub=d.receipts.recovery.publicKey;delete d.receipts.recovery;localStorage.setItem(localKey(key.bech32Address,'setup-draft-v1'),json(d));getPolicy=async()=>({policy:{self_enforced:true,pending_effective_height:'0',recovery_key_id:'2'},active_signing_key:{public_key:signPub}});rest=async(path,...args)=>path.endsWith('/keys/2')?{key:{public_key:recPub}}:mockRest(path,...args)");
  await assert.rejects(f.run('refresh()'), /backup checks could not be verified/);
  assert.equal(f.run('!!setupFor(key.bech32Address)'), true);
});

test('startup uses lightweight status but transaction network checks still fetch and validate a full latest block', async () => {
  const f = fixture();
  f.run(`config.commit='expected';config.network_id='expected-network';globalThis.requests=[];
    globalThis.statusResult={node_info:{network:config.chain_id},sync_info:{latest_block_height:'123',latest_block_time:new Date().toISOString(),catching_up:false}};
    api=async(path,_body,_height,signal)=>{requests.push(path);return {ok:true,data:{result:statusResult}}};
    rest=async(path)=>{requests.push(path);if(path.endsWith('node_info'))return {default_node_info:{network:config.chain_id},application_version:{git_commit:config.commit,version:'v1.1.0'}};
      if(path.endsWith('params'))return {params:{network_id:config.network_id},effective_emergency_mode:'EMERGENCY_MODE_NORMAL'};
      return {block:{header:{chain_id:config.chain_id,height:'124',time:new Date().toISOString()}}};};`);
  assert.equal((await f.run('originalCheckNetwork({startup:true})')).height, '123');
  assert.equal(f.run("requests.length === 1 && requests[0] === '/api/network-status'"), true);
  f.run('requests=[]'); assert.equal((await f.run('originalCheckNetwork()')).height, '124');
  assert.equal(f.run("requests.some(p=>p.endsWith('blocks/latest')) && !requests.includes('/api/network-status')"), true);
  for (const mutation of ["statusResult.sync_info.catching_up=true", "statusResult.node_info.network='wrong'", "statusResult.sync_info.latest_block_time='2000-01-01T00:00:00Z'", "statusResult.sync_info.latest_block_height='0'"]) {
    f.run("statusResult.node_info.network=config.chain_id;statusResult.sync_info={latest_block_height:'123',latest_block_time:new Date().toISOString(),catching_up:false}");
    f.run(mutation); await assert.rejects(f.run('originalCheckNetwork({startup:true})'));
  }
});

test('slow background checks do not block wallet access; deadline and manual retry preserve backups', async () => {
  const f = fixture(); f.run("clearSecrets();key=null;window.isSecureContext=true;localStorage.setItem('synthetic-backup','unchanged');api=async()=>({ok:true,data:config});checkNetwork=({signal})=>new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true}))");
  const pending = f.run('initializeNetwork({background:true})');
  await Promise.resolve(); await Promise.resolve();
  assert.equal(f.elements.get('connect').disabled, false);
  assert.equal(f.elements.get('network-status').hidden, true);
  assert.equal([...f.timers.values()].some(t => t.ms === 3000), false);
  [...f.timers.values()].find(t => t.ms === 8000).fn();
  await pending;
  assert.equal(f.elements.get('connect').disabled, false);
  assert.equal(f.elements.get('retry-network').hidden, false);
  assert.equal(f.elements.get('retry-network').disabled, false);
  assert.equal(f.run("$('operation-result').open"), false);
  assert.match(f.elements.get('network').textContent, /unavailable/);
  assert.equal(f.elements.get('network-status').hidden, false);
  f.run("checkNetwork=async()=>{uiText('network','vota-testnet healthy');return {height:'123'}}");
  await f.elements.get('retry-network').onclick();
  assert.equal(f.elements.get('retry-network').hidden, true);
  assert.equal(f.elements.get('network-status').hidden, true);
  assert.equal(f.elements.get('connect').disabled, false);
  assert.equal(f.store.get('synthetic-backup'), 'unchanged');
  assert.equal(f.calls.wallet, 0);assert.equal(f.calls.broadcasts.length, 0);
});

test('configuration failure also offers retry and never leaves the page claiming verification is in progress', async () => {
  const f = fixture(); f.run("clearSecrets();key=null;config=undefined;configReady=false;api=async()=>{throw Error('local connection failed')}");
  await f.run('initializeNetwork()');
  assert.equal(f.elements.get('retry-network').hidden, false);
  assert.equal(f.elements.get('connect').disabled, true);
  assert.match(f.elements.get('network').textContent, /unavailable/);
  assert.equal(f.elements.get('network-status').hidden, false);
});

test('wallet connects without a node preflight; account-query failure does not become an unregistered account', async () => {
  const f = fixture();
  f.run("checkNetwork=async()=>{throw Error('unreachable node')};getPolicy=async()=>{throw Error('account query unavailable')}");
  await assert.rejects(f.run('connect()'), /account query unavailable/);
  assert.equal(f.run('key.bech32Address'), owner);
  assert.equal(f.run('accountChecked'), false);
  f.run('render()');
  assert.equal(f.elements.get('generate').hidden, true);
  assert.equal(f.elements.get('registration-card').hidden, true);
  assert.equal(f.calls.wallet, 0); assert.equal(f.calls.broadcasts.length, 0);
  await assert.rejects(f.run("transaction('register')"), /unreachable node/);
  assert.equal(f.calls.wallet, 0); assert.equal(f.calls.broadcasts.length, 0);
});

test('wallet access can finish while the background network check is still pending', async () => {
  const f = fixture();
  f.run("clearSecrets();key=null;configReady=false;window.isSecureContext=true;api=async()=>({ok:true,data:config});checkNetwork=()=>new Promise(resolve=>{globalThis.finishNetwork=resolve})");
  const pending = f.run('initializeNetwork({background:true})');
  await Promise.resolve(); await Promise.resolve();
  assert.equal(f.elements.get('connect').disabled, false);
  await f.run('connect()');
  assert.equal(f.run('key.bech32Address'), owner);
  assert.equal(f.run('initializing'), true);
  assert.equal(f.run('accountChecked'), true);
  f.run("finishNetwork({height:'123'})"); await pending;
  assert.equal(f.run('healthy'), true);
  assert.equal(f.calls.wallet, 0); assert.equal(f.calls.broadcasts.length, 0);
});

test('unknown enforcement mode allows a protection preflight but never bypasses its signing guard', async () => {
  const f = fixture({ registered: true }); await f.run('refresh()');
  f.run('enforcementMode=undefined;render()');
  assert.equal(f.elements.get('disable-protection').disabled, false);
  f.chain.mode = 'ENFORCEMENT_MODE_REQUIRED';
  await assert.rejects(f.run("transaction('disable-protection')"), /not in optional protection mode/);
  assert.equal(f.calls.wallet, 0); assert.equal(f.calls.broadcasts.length, 0);
});

test('unregistered local setup has resume copy while registered accounts have unlock copy', async () => {
  for (const registered of [false, true]) {
    const f = fixture({ registered });
    await f.run("(async()=>{localStorage.setItem(localKey(key.bech32Address),json({public_key_sha256:await sha256(signing.publicKey)}));clearSecrets();await refresh()})()");
    assert.equal(f.elements.get('vault-title').textContent, registered ? 'Unlock your PQC key' : 'Continue setting up PQC protection');
    assert.equal(f.elements.get('vault-badge').textContent, registered ? 'PQC KEY LOCKED' : 'SETUP INCOMPLETE');
    assert.equal(f.elements.get('unlock').textContent, registered ? 'Unlock signing key' : 'Continue setup');
    assert.equal(f.elements.get('unlock').hidden, false);
    assert.equal(f.elements.get('password-panel').hidden, false);
    if (!registered) {
      assert.equal(f.elements.get('account-state').textContent, 'PQC protection not registered');
      assert.match(f.elements.get('vault-hint').textContent, /not registered yet/);
      assert.equal(f.elements.get('generate').hidden, true);
    }
  }
  const draft = await generatedSetup(); draft.run('lock()'); await draft.run('refresh()');
  assert.equal(draft.elements.get('vault-title').textContent, 'Continue setting up PQC protection');
  assert.match(draft.elements.get('vault-hint').textContent, /unfinished setup/);
  assert.equal(draft.elements.get('unlock').textContent, 'Continue setup');
});

async function waitForPage(f, expression) {
  for (let i = 0; i < 200; i++) {
    if (f.run(expression)) return;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  assert.fail('Page did not reach expected state: ' + expression);
}

test('transaction progress is immediately visible during slow preparation and closes on error', async () => {
  const f = fixture();
  f.run("checkNetwork=()=>new Promise((_resolve,reject)=>{globalThis.failNetwork=reject})");
  const pending = f.run("run(()=>transaction('register'))");
  await waitForPage(f, "typeof failNetwork === 'function'");
  assert.equal(f.run("$('transaction-progress').open"), true);
  assert.equal(f.elements.get('transaction-progress-title').textContent, 'Preparing your transaction');
  assert.equal(f.elements.get('transaction-step-1').className, 'current');
  assert.equal(f.elements.get('notice').hidden, true);
  f.run("failNetwork(Error('502 unavailable'))"); await pending;
  assert.equal(f.run("$('transaction-progress').open"), false);
  assert.equal(f.run("$('operation-result').open"), true);
  assert.equal(f.calls.wallet, 0); assert.equal(f.calls.broadcasts.length, 0);
});

test('waiting for Keplr uses the central progress dialog and rejection never broadcasts', async () => {
  const f = fixture();
  f.run("window.keplr.signDirect=()=>new Promise((_resolve,reject)=>{globalThis.rejectWallet=reject})");
  const pending = f.run("run(()=>transaction('register'))");
  await waitForPage(f, "typeof rejectWallet === 'function'");
  assert.equal(f.run("$('transaction-progress').open"), true);
  assert.equal(f.elements.get('transaction-progress-title').textContent, 'Confirm in Keplr');
  assert.equal(f.elements.get('transaction-step-4').className, 'current');
  assert.equal(f.elements.get('notice').hidden, true);
  f.run("rejectWallet(Error('User rejected signature'))"); await pending;
  assert.equal(f.run("$('transaction-progress').open"), false);
  assert.equal(f.run("$('operation-result').open"), true);
  assert.match(f.elements.get('operation-result-text').textContent, /rejected/);
  assert.equal(f.calls.broadcasts.length, 0);
});

test('human review shows account effect and exact fee, collapses technical data, and cancellation stops signing', async () => {
  const f = fixture(); f.run('preview=originalPreview');
  const pending = f.run("run(()=>transaction('register'))");
  await waitForPage(f, "$('preview').open");
  assert.equal(f.run("$('transaction-progress').open"), false);
  assert.equal(f.elements.get('review-title').textContent, 'Enable PQC protection');
  assert.match(f.elements.get('review-effect').textContent, /No DORA is transferred/);
  assert.equal(f.elements.get('review-owner').textContent, owner);
  assert.equal(f.elements.get('review-network').textContent, 'vota-testnet');
  assert.equal(f.elements.get('review-amount').textContent, 'No transfer');
  assert.equal(f.elements.get('review-fee').textContent, '0.00212 test DORA');
  assert.equal(f.elements.get('preview-details').open, false);
  assert.match(f.elements.get('preview-text').textContent, /Signing key SHA-256/);
  assert.match(f.elements.get('review-memo').textContent, /Enable PQC protection/);
  assert.equal(f.elements.get('approve').disabled, true);
  f.elements.get('cancel').onclick(); await pending;
  assert.equal(f.run("$('transaction-progress').open || $('preview').open"), false);
  assert.equal(f.calls.wallet, 0); assert.equal(f.calls.broadcasts.length, 0);
});

test('localized memo is committed identically in simulations, review, wallet request and broadcast', async () => {
  const f = fixture();
  f.run("document.documentElement={lang:'zh-CN'};preview=async(_summary,review)=>{globalThis.reviewedMemo=review.memo;return true}");
  await f.run("transaction('register')");
  const expectedMemo = translate('Enable PQC protection; no transfer; network fee only', 'zh-CN');
  assert.equal(f.run('reviewedMemo'), expectedMemo);
  for (const raw of [...f.calls.simulations, ...f.calls.broadcasts]) {
    const body = fields(raw)[1][0];
    assert.equal(new TextDecoder().decode(fields(body)[2][0]), expectedMemo);
  }
  assert.equal(f.calls.wallet, 1); assert.equal(f.calls.broadcasts.length, 1);
  assert.equal(f.run("$('transaction-progress').open"), false);
});

test('header wallet menu shows the selected account and clears on disconnect without losing refresh or lock controls', async () => {
  const f = fixture(); f.run('clearSecrets();key=null;render()');
  assert.equal(f.elements.get('connect').hidden, false);
  assert.equal(f.elements.get('wallet-menu').hidden, true);
  await f.run('connect()');
  assert.equal(f.elements.get('connect').hidden, true);
  assert.equal(f.elements.get('wallet-menu').hidden, false);
  assert.equal(f.elements.get('wallet-short-address').textContent, `${owner.slice(0,9)}…${owner.slice(-6)}`);
  assert.equal(f.elements.get('wallet-short-address').title, owner);
  assert.equal(f.elements.get('address').textContent, owner);
  assert.equal(f.elements.get('refresh').hidden, false);
  f.run("$('wallet-menu').open=true;signing=mockKeys.signKeys;render()");
  assert.equal(f.elements.get('lock').hidden, false);
  f.run('lock(true)');
  assert.equal(f.elements.get('wallet-menu').hidden, true);
  assert.equal(f.elements.get('wallet-menu').open, false);
  assert.equal(f.elements.get('wallet-short-address').textContent, '');
  assert.equal(f.elements.get('connect').hidden, false);
});
