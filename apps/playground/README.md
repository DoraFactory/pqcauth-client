# Long-term testnet web prototype

Run `npm ci --ignore-scripts`, `npm run build`, and `npm start` from the repository root, then open http://127.0.0.1:8787/.

This page stores encrypted PQC signing keys, signs inside the page, and broadcasts testnet transactions. It differs from the extension experiment, which signs but does not broadcast.

1. Connect a dedicated Keplr testnet software single-signer account.
2. Choose a separate password of at least 12 characters and generate independent random signing/recovery ML-DSA-65 keys.
3. Download both encrypted backups and re-import them for verification. Store the password separately and keep the recovery backup offline.
4. Start registration, review the account, both public-key fingerprints, fees, and consequences, then confirm in Keplr.
5. Wait for inclusion and H+1 activation. The page checks both on-chain keys; then test a hybrid self-transfer and classical-only rejection.

Transfers send 0.001 test DORA to the same account and still incur on-chain fees. After registration, ordinary Keplr transfers from the protected account require additional PQC authorization. Existing Authz/Feegrant grants are not automatically revoked. Recovering a PQC factor still requires the classical account.

Only an explicit `pqcauth / 11` result counts as the expected rejection. Broadcast timeouts preserve a pending record; refresh queries rather than automatically resending.

After a reload, reconnect the same account and refresh to query the stored transaction hash. An explicit registration rejection or confirmed execution failure clears registration tracking, not key backups. A confirmed successful registration still requires both on-chain keys to match before tracking is cleared. Missing results, RPC errors, invalid inclusion heights, and mismatched hashes never authorize automatic resubmission or deletion of pending records. A transaction not found by an indexer is not proof that it failed; investigate the hash and chain state before any manual retry.

The page connects only to the pinned v1.1.0 long-term testnet and checks chain ID, network ID, node commit, and block freshness. After a chain upgrade, verify protocol compatibility and update configuration instead of removing the checks.

`client-core.js` is a compatibility re-export; implementations live in shared packages. Builds bundle workspace imports into `dist/`. The local server serves only allowlisted built assets and a fixed REST proxy. Old Python helpers and other experiments were not migrated.

## Emergency backup export

Run from the repository root:

```sh
node tools/backup-cli/backup-cli.mjs /path/to/encrypted-backup.json /path/to/new-output.key
```

The password is entered without echo in an interactive terminal. The tool does not access the network. Output is a plaintext expanded private key: never commit it, upload it, or leave it in a routine downloads folder. Existing files are never overwritten.

## Limitations

Only the current test flow is supported. There is no complete rotation/recovery UI, general transfer interface, hardware-wallet support, multisig support, or production distribution. Both keys initially share the web-page context; storing the recovery backup offline later does not protect against a compromised page during generation. Read the root SECURITY.md.
