# @dorafactory/pqcauth-sdk

Keyless transaction safety utilities extracted from the web prototype; **not yet a complete CosmJS TypeScript SDK**. Source code is ESM JavaScript. The API is unstable and unpublished.

Current exports: `Session`, `assertWalletBinding`, `decodeAddress`, `assertSigned`, `txResult`, `isExpectedRejection`, `isMissingPolicy`, `parseDora`, `formatDora`, `submitOnce`, `transactionTimeout`, and `assessExpiredTransaction`.

`assertWalletBinding(address, publicKey)` validates a compressed secp256k1 Uint8Array, the lowercase DORA address checksum, and the address/public-key relationship. Both the web prototype and extension use it. It does not authenticate the wallet software, verify a transaction signature, or provide hardware-wallet support. `decodeAddress` accepts only 20-byte lowercase `dora` account addresses, not arbitrary Bech32 networks.

`assertSigned` checks the Direct document, public key, and signature format; **it does not verify signatures cryptographically**. Callers must perform verification. `submitOnce` takes injected broadcast/query/persistence callbacks; it does not select an RPC or manage private keys. `isMissingPolicy` currently matches the exact error response from the v1.1.0 target.

`txResult` requires a uint32 result code, a 32-byte hexadecimal transaction hash, and (for inclusion) an exact positive int64 height. Unsafe Number heights are rejected; use decimal strings for large heights. These are response-shape checks, not a light-client proof. Applications must also compare the returned hash with the locally computed hash. `submitOnce` performs that comparison before clearing pending state; RPC errors and invalid inclusion replies must not be interpreted as successful execution.

Future work includes a typed chain client, fee construction, a PQC provider, and Keplr coordination. Do not move web-page key-unlocking logic into this package.

`transactionTimeout` produces an exact bounded block-height deadline (120 blocks by default). `assessExpiredTransaction` is a pure classification helper for ordered transactions: after the timeout, an unchanged sequence yields `expired-unused`; an advanced sequence yields `review`. It does not fetch or authenticate chain state or clear records. Callers must first query the original receipt, bind the record to the account/network, and establish a committed account snapshot after expiry. Legacy records without a nonzero deadline remain unresolved.
