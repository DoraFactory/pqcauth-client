import { bytesEqual } from './bytes.js';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import { slh_dsa_sha2_128s } from '@noble/post-quantum/slh-dsa.js';

export const ALGORITHM_ML_DSA_65 = 1;
export const ALGORITHM_SLH_DSA_SHA2_128S = 2;

function descriptor(id, name, implementation) {
  const { seed, publicKey, secretKey, signature } = implementation.lengths;
  return Object.freeze({ id, name, seedBytes: seed, publicKeyBytes: publicKey,
    secretKeyBytes: secretKey, signatureBytes: signature });
}

const ml = descriptor(ALGORITHM_ML_DSA_65, 'ML-DSA-65', ml_dsa65);
const slh = descriptor(ALGORITHM_SLH_DSA_SHA2_128S, 'SLH-DSA-SHA2-128s', slh_dsa_sha2_128s);

export function algorithmInfo(algorithm) {
  switch (algorithm) {
    case ALGORITHM_ML_DSA_65:
    case 'ALGORITHM_ML_DSA_65':
    case 'ML-DSA-65': return ml;
    case ALGORITHM_SLH_DSA_SHA2_128S:
    case 'ALGORITHM_SLH_DSA_SHA2_128S':
    case 'SLH-DSA-SHA2-128s': return slh;
    default: throw new Error('Unsupported PQCAuth algorithm');
  }
}

export function bytes(value, label, size) {
  if (!ArrayBuffer.isView(value) || Object.prototype.toString.call(value) !== '[object Uint8Array]') {
    throw new TypeError(`${label} must be a Uint8Array`);
  }
  if (size !== undefined && value.length !== size) throw new RangeError(`${label} must be ${size} bytes`);
  return value;
}

function implementation(info) {
  return info === ml ? ml_dsa65 : slh_dsa_sha2_128s;
}

export function generateKeyPair(algorithm, seed) {
  const info = algorithmInfo(algorithm);
  if (seed !== undefined) bytes(seed, 'seed', info.seedBytes);
  return implementation(info).keygen(seed);
}

// SDK keyring exports retain the FIPS 204 expanded private key, not its keygen seed.
export function expandedMLKeyPair(material) {
  bytes(material, 'ML-DSA-65 private key', ml.secretKeyBytes);
  const publicKey = ml_dsa65.getPublicKey(material);
  return { publicKey, secretKey: material.slice() };
}

// A reconstructed ML public key does not cover every byte of the expanded secret.
export function checkExpandedSigningKey(pair) {
  const challenge = crypto.getRandomValues(new Uint8Array(32));
  const domain = 'Dora PQC local import check';
  const proof = signProtocol(1, pair.secretKey, domain, challenge);
  if (!verifyProtocol(1, pair.publicKey, domain, challenge, proof)) throw Error('Invalid expanded signing key');
}

const encoder = new TextEncoder();

// The protocol envelope is inside the pure FIPS message. Noble's own context stays empty.
export function domainSeparated(context, message) {
  const c = typeof context === 'string' ? encoder.encode(context) : bytes(context, 'context');
  if (c.length > 255) throw new RangeError('context too large');
  bytes(message, 'message');
  const out = new Uint8Array(2 + c.length + message.length);
  out[1] = c.length;
  out.set(c, 2);
  out.set(message, 2 + c.length);
  return out;
}

export function signProtocol(algorithm, secretKey, context, doc) {
  const info = algorithmInfo(algorithm);
  bytes(secretKey, 'secretKey', info.secretKeyBytes);
  const envelope = domainSeparated(context, doc);
  if (info === ml) return ml_dsa65.sign(envelope, secretKey, { extraEntropy: false });
  // As in Go's decodeSLHPrivateKey, regenerate PK.root from SK.seed, SK.prf and PK.seed.
  // Noble's getPublicKey merely reads the public key embedded in the secret key.
  const regenerated = slh_dsa_sha2_128s.keygen(secretKey.subarray(0, info.seedBytes));
  regenerated.secretKey.fill(0);
  if (!bytesEqual(regenerated.publicKey, secretKey.subarray(info.secretKeyBytes - info.publicKeyBytes))) {
    throw new Error('Invalid SLH secret key root');
  }
  return slh_dsa_sha2_128s.sign(envelope, secretKey);
}

export function verifyProtocol(algorithm, publicKey, context, doc, signature) {
  const info = algorithmInfo(algorithm);
  bytes(publicKey, 'publicKey', info.publicKeyBytes);
  bytes(signature, 'signature', info.signatureBytes);
  return implementation(info).verify(signature, domainSeparated(context, doc), publicKey);
}
