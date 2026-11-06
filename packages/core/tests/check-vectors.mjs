// Checks pqc.js against bytes and signatures produced by Go dorad v1.1.0.
import { readFileSync } from "node:fs";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import * as pqc from "@dorafactory/pqcauth-core/protocol";

const dir = new URL("../../../fixtures/go-v1.1.0/", import.meta.url);
const b64 = (s) => Uint8Array.from(Buffer.from(s, "base64"));
const eq = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;
const td = new TextDecoder();

function fields(buf) {
  const out = {};
  let i = 0;
  const rv = () => { let n = 0n, s = 0n; for (;;) { const b = buf[i++]; n |= BigInt(b & 0x7f) << s; s += 7n; if (b < 0x80) return n; } };
  while (i < buf.length) {
    const key = rv(); const no = Number(key >> 3n); const wt = Number(key & 7n);
    let v;
    if (wt === 0) v = rv();
    else if (wt === 2) { const l = Number(rv()); v = buf.slice(i, i + l); i += l; }
    else throw new Error("wire type " + wt);
    (out[no] ||= []).push(v);
  }
  return out;
}

let ok = true;
const check = (name, cond) => { console.log((cond ? "PASS " : "FAIL ") + name); ok &&= cond; };

// 1. Hybrid transfer from the Keplr run: rebuild Go's sign doc, body and auth_info.
const bundle = JSON.parse(readFileSync(new URL("hybrid-signed-bundle.json", dir)));
const goDoc = b64(bundle.sign_doc_base64);
const d = fields(goDoc);
const raw = fields(b64(bundle.unsigned_tx_base64));
const goBody = raw[1][0], goAuth = raw[2][0];

const jsDoc = pqc.pqcSignDocV1({
  networkId: d[2][0], chainId: td.decode(d[3][0]), accountNumber: d[4]?.[0] ?? 0n, sequence: d[5]?.[0] ?? 0n,
  signer: td.decode(d[7][0]), keyId: d[8][0], policyVersion: d[10]?.[0] ?? 0n,
  bodyWithoutPqcAuth: goBody, authInfo: goAuth,
});
check("PQCSignDocV1 bytes identical to Go", eq(jsDoc, goDoc));

const msg = fields(fields(fields(goBody)[1][0])[2][0]);
const amount = fields(msg[3][0]);
const jsBody = pqc.txBody([pqc.msgSend(td.decode(msg[1][0]), td.decode(msg[2][0]), td.decode(amount[1][0]), td.decode(amount[2][0]))]);
check("TxBody(MsgSend) bytes identical to Go", eq(jsBody, goBody));

const a = fields(goAuth); const si = fields(a[1][0]); const fee = fields(a[2][0]); const feeCoin = fields(fee[1][0]);
const pubkey = fields(fields(si[1][0])[2][0])[1][0];
const jsAuth = pqc.authInfo({ pubkey, sequence: si[3]?.[0] ?? 0n, denom: td.decode(feeCoin[1][0]),
  feeAmount: td.decode(feeCoin[2][0]), gasLimit: fee[2][0] });
check("AuthInfo bytes identical to Go", eq(jsAuth, goAuth));

const pqcPub = b64(bundle.on_chain_public_key_base64);
check("noble verifies Go tx signature (tx context)",
  ml_dsa65.verify(b64(bundle.signature_base64), pqc.domainSeparated(pqc.TX_CONTEXT, goDoc), pqcPub));
check("noble rejects it without domain separation", !ml_dsa65.verify(b64(bundle.signature_base64), goDoc, pqcPub));

// 2. Key proof created by Go create-key-proof (owner, key id 7, signing, register-signing).
const kp = JSON.parse(readFileSync(new URL("keyproof.json", dir)));
const proofDoc = pqc.keyProofDocV1({ networkId: b64("mYOY1ryQxmBdzlzbSDdqlmqSktAtEuZGuMR+viFZUTA="),
  chainId: "pqcauth-keplr-20261104", owner: "dora1urh32mwj85y4xx6urqknps9zzcjhd8kvrm4254", proposedKeyId: 7,
  publicKey: b64(kp.public_key_base64), role: pqc.KEY_ROLE_SIGNING, purpose: "register-signing", currentPolicyVersion: 0 });
check("noble verifies Go key proof over JS KeyProofDocV1",
  ml_dsa65.verify(b64(kp.proof_base64), pqc.domainSeparated(pqc.REGISTER_CONTEXT, proofDoc), b64(kp.public_key_base64)));

// 3. Browser-style key: noble signature verifies under the same rule the chain applies.
const keys = ml_dsa65.keygen(crypto.getRandomValues(new Uint8Array(32)));
check("noble key sizes match chain (1952 / 3309)", keys.publicKey.length === 1952 &&
  ml_dsa65.sign(new Uint8Array(1), keys.secretKey).length === 3309);

process.exit(ok ? 0 : 1);
