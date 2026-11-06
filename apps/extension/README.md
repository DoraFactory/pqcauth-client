# Dora PQC Auth Lab

Manifest V3 Chrome extension integration lab. Classical keys remain in Keplr; the PQC signing key is decrypted and used inside the extension. There are no broadcasting, registration, or on-chain account modification interfaces.

## Install and test

Run `npm ci --ignore-scripts` and `npm run build` from the repository root, then load this directory's `dist/` in Chrome. The toolbar opens a full extension tab: this is the current test interface, not the final signing popup.

1. Click **Probe direct connection** to inspect the extension-page provider and cross-extension messaging results. A response proves a message path, not signing API support.
2. Run `npm run bridge` from the root and click **Connect Keplr (local bridge)**. Keep the automatically opened bridge tab. Keplr sees the actual requesting origin as `http://127.0.0.1:8790`.
3. Run the offline PQC self-test, then click **Test Keplr Direct** and approve or cancel the wallet prompt.
4. For real PQC hybrid-signature testing, manually import the registered account's v2 encrypted **signing backup**, unlock it, and match its public key to the active on-chain key. Do not import a recovery backup or classical mnemonic.
5. Export diagnostics. Records contain public addresses, fingerprints, and results, not private keys, passwords, backups, or complete signatures.

The bridge allows only `probe/connect/getKey/signDirect` for a fixed chain. The worker checks its own UI sender; content scripts check origin, port, path, top-level frame, and method. The bridge never receives PQC private keys or passwords.

## Interpreting results

- `classicVerified: true`: the returned classical signature was verified locally.
- When `hybrid: false`, `pqcVerified: false` means PQC signing was not involved, not a failed PQC verification.
- `broadcast: false`: no transaction was submitted. A locally computed hash does not prove broadcasting.
- `timeoutHeight: 1`: an already expired self-transfer signing test. The amount is 0.001 test DORA and the fee field is 0.005 test DORA; no funds will be deducted.

Returned transaction bytes and public keys are checked, and signatures are verified. Wallet changes to fees or memo cause rejection.

## Keys and current boundaries

Only verified ciphertext is stored in `chrome.storage.local` (`TRUSTED_CONTEXTS`). Plaintext remains in extension-page memory and is cleared after five minutes, on disconnect, account switch, or page close. JavaScript cannot guarantee erasure of every underlying copy.

**This is not a fully offline extension**: it still queries the fixed testnet and includes local bridge code. It has no Explorer provider, site authorization flow, independent signing approval window, registration/rotation/recovery, real broadcasting, hardware-wallet support, or mobile support. Shared protocol and backup logic comes from `packages/core`, not a duplicated web encoder.

Migration may change the extension ID and storage. Keep the old version and backups until verification is complete. See the [verification records](../../docs/verification.md) for browser-testing scope.
