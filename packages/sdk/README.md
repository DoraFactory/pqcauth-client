# @dorafactory/pqcauth-sdk

Keyless transaction safety utilities extracted from the web prototype; **not yet a complete CosmJS TypeScript SDK**. Source code is ESM JavaScript. The API is unstable and unpublished.

Current exports: `Session`, `assertSigned`, `txResult`, `isExpectedRejection`, `isMissingPolicy`, `parseDora`, `formatDora`, and `submitOnce`.

`assertSigned` checks the Direct document, public key, and signature format; **it does not verify signatures cryptographically**. Callers must perform verification. `submitOnce` takes injected broadcast/query/persistence callbacks; it does not select an RPC or manage private keys. `isMissingPolicy` currently matches the exact error response from the v1.1.0 target.

Future work includes a typed chain client, fee construction, a PQC provider, and Keplr coordination. Do not move web-page key-unlocking logic into this package.
