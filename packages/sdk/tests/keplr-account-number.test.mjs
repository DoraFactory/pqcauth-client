import test from 'node:test';
import assert from 'node:assert/strict';
import Long from 'long';
import { assertSigned } from '../src/index.js';
import { b64 } from '@dorafactory/pqcauth-core/bytes';
import { directSignDoc } from '@dorafactory/pqcauth-core/protocol';
import { secp256k1 } from '@noble/curves/secp256k1.js';

const privateKey = new Uint8Array(32).fill(7); // Synthetic, test-only key.
const publicKey = secp256k1.getPublicKey(privateKey);
const signature = {pub_key: {type: 'tendermint/PubKeySecp256k1', value: b64(publicKey)}, signature: b64(new Uint8Array(64))};
const document = accountNumber => ({chainId: 'vota-testnet', accountNumber, bodyBytes: new Uint8Array([10, 0]), authInfoBytes: new Uint8Array([18, 0])});

test('Keplr signed Long representation preserves the full uint64 SignDoc account number', () => {
  for (const number of ['0', '12', '9223372036854775807', '9223372036854775808', '18446744073709551615']) {
    const expected = document(Long.fromString(number, true));
    const signed = {...expected, accountNumber: expected.accountNumber.toSigned()};
    assertSigned(expected, {signed, signature}, publicKey);
    // Both representations encode identical unsigned wire bits. A signature
    // remains bound to that exact document, not a coerced negative number.
    const wire = directSignDoc(expected.bodyBytes, expected.authInfoBytes, expected.chainId, number);
    const returnedWire = directSignDoc(signed.bodyBytes, signed.authInfoBytes, signed.chainId, signed.accountNumber.toUnsigned().toString());
    assert.deepEqual(returnedWire, wire);
    assert.equal(secp256k1.verify(secp256k1.sign(wire, privateKey), returnedWire, publicKey), true);
  }
});

test('normalizing Long signedness never permits different account bits or transaction bytes', () => {
  const expected = document(Long.fromString('18446744073709551614', true));
  const invalid = [Long.fromString('18446744073709551615', true).toSigned(), -2, '-2', -2n,
    Number.MAX_SAFE_INTEGER + 1, '18446744073709551616', {},
    {__isLong__: true, low: -2, high: -1},
    {__isLong__: true, low: 0.5, high: -1, unsigned: false},
    {__isLong__: true, low: -2, high: 4294967295, unsigned: false}];
  for (const accountNumber of invalid) assert.throws(() => assertSigned(expected, {signed: {...expected, accountNumber}, signature}, publicKey), /broadcast stopped/);
  for (const change of [{chainId: 'different-chain'}, {bodyBytes: new Uint8Array([1])}, {authInfoBytes: new Uint8Array([2])}, {bodyBytes:Array(expected.bodyBytes.length)}, {authInfoBytes:Array.from(expected.authInfoBytes)}]) {
    assert.throws(() => assertSigned(expected, {signed: {...expected, accountNumber: expected.accountNumber.toSigned(), ...change}, signature}, publicKey), /broadcast stopped/);
  }
});
