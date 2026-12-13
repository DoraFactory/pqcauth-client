# Existing-account key reuse

Date: 2026-11-14. Local signer build: 0.1.24. Not pushed or released.

## Problem and change

The approval window displayed generic signer-password creation before identifying saved account keys. This confused initialization of the shared encryption keyring with generation of new PQC account keys.

- Read the requested account's local vault before network queries. Explain that saved keys will be reused, even while network verification is pending.
- Existing unified keyring: offer unlock only. Existing legacy keys without a unified keyring: explain the one-time encryption update and explicitly preserve the keys and registered account. Setting the unified password remains necessary for this legacy upgrade; it does not generate replacement PQC keys.
- Registered account without a local key: explain matching-backup import. Only a fully checked, unregistered account without saved keys can reach key creation. The creation handler also rejects existing-account attempts; worker overwrite and chain-registration guards remain intact.
- Storage-read failure, unknown account state and missing root keyring with managed ciphertext never fall back to first-time setup. Missing root state locks any live session and shows recovery guidance. No destructive reset or automatic replacement is introduced.

## Planned and completed verification

Plan: existing-key setup and conversion must preserve secret bytes; registered/saved/unknown/error states must not offer replacement creation; run signer and full-client validation; inspect the rendered existing-key and recovery states with synthetic data.

Initial signer run: 63/64 passed. The worker status allowlist assertion needed the two new non-secret state flags (`hasSavedKeys`, `recoveryRequired`). Updated that assertion; no secret data was added to the response.

Final `npm run check`: passed all 223 tests, including 64 signer tests, type checks, workspace builds, Go/JS signing vectors and artifact checks. New coverage compares both original and converted signing/recovery seeds byte-for-byte and clears test buffers afterward. Navigation regression coverage from the wallet update remains passing.

Rendered popup checks used the built code with synthetic status, not the user's live extension storage. Verified the existing-key explanation and missing-keyring state without entering passwords or submitting transactions. Reload the unpacked extension to load the new build; actual account storage and live chain state were not inspected in this pass.

![Existing-key explanation with synthetic state](screenshots/2026-11-14-existing-keys-demo.jpg)
