# Long-term testnet web prototype

Run `npm ci --ignore-scripts`, `npm run build`, and `npm start` from the repository root, then open http://127.0.0.1:8787/.

This page stores encrypted PQC signing keys, signs inside the page, and broadcasts testnet transactions. It differs from the extension experiment, which signs but does not broadcast.

1. Connect a dedicated Keplr testnet software single-signer account.
2. Choose a separate password of 15 to 128 characters including an English letter, a number and a symbol that passes the local strength check and generate independent random signing/recovery ML-DSA-65 keys.
3. Download both encrypted backups and re-import them for verification. Store the password separately and keep the recovery backup offline.
4. Start registration, review the account, both public-key fingerprints, fees, and consequences, then confirm in Keplr.
5. Wait for inclusion and H+1 activation. The page checks both on-chain keys; then test a hybrid self-transfer and classical-only rejection.

Transfers send 0.001 test DORA to the same account and still incur on-chain fees. After registration, ordinary Keplr transfers from the protected account require additional PQC authorization. Existing Authz/Feegrant grants are not automatically revoked. Recovering a PQC factor still requires the classical account.

Only an explicit `pqcauth / 11` result counts as the expected rejection. Broadcast timeouts preserve a pending record; refresh queries rather than automatically resending.

After a reload, reconnect the same account and refresh to query the stored transaction hash. An explicit registration rejection or confirmed execution failure clears registration tracking, not key backups. A confirmed successful registration still requires both on-chain keys to match before tracking is cleared. Missing results, RPC errors, invalid inclusion heights, and mismatched hashes never authorize automatic resubmission or deletion of pending records. A transaction not found by an indexer is not proof that it failed; investigate the hash and chain state before any manual retry.

The page connects only to the pinned v1.1.0 long-term testnet and checks chain ID, network ID, node commit, and block freshness. After a chain upgrade, verify protocol compatibility and update configuration instead of removing the checks.

`client-core.js` is a compatibility re-export; implementations live in shared packages. Builds bundle workspace imports into `dist/`. The local server serves only allowlisted built assets and a fixed REST proxy. Old Python helpers and other experiments were not migrated.

## Manage self-protection

In step 05, connect the protected account, unlock the matching signing key, and select **Review and disable protection**. Review the consequences and simulated fee, then confirm in Keplr. This submits `MsgSetProtection(enabled=false)` with PQC and classical signatures; it transfers no funds apart from transaction fees.

This page allows disabling only in `ENFORCEMENT_MODE_OPTIONAL`, with active self-protection and no pending policy change. Inclusion is not activation: the page polls for the policy-version change at H+1 and verifies `self_enforced=false` before reporting success. It also rechecks global enforcement, locks page keys, and retains encrypted backups. Closing or reloading the page does not automatically resend the transaction.

Disabling is not deregistration: on-chain keys and registration remain. Global enforcement can still require PQC even when self-protection is off. To re-enable protection, unlock the same registered signing key and select **Review and re-enable protection**. It submits `MsgSetProtection(enabled=true)` with PQC + Keplr signatures, without generating new keys. Wait for H+1 and the policy-version/state check. Keep both backups.

## Transaction validity and pending recovery

Every new playground transaction is valid through the preparation block plus 120 blocks. This height is included in simulation and the actual signing bytes, displayed before confirmation, and checked again before broadcast. Block time varies; the limit is not a wall-clock deadline. An expired signature is never automatically replaced or resubmitted.

The local pending record stores the hash, network ID, account number, sequence, and timeout height. Refresh first queries the receipt. After the timeout, if the receipt is still not found, the page checks the account and PQC policy at a fixed committed height using `X-Cosmos-Block-Height`. It releases the pending guard only if the account number matches and the sequence is unchanged. It preserves the last expiry record and all encrypted backups; expired registration tracking is cleared only if the account is still unregistered.

An advanced sequence means the original outcome is unknown without a receipt, so the record remains blocked for investigation. Errors, missing/mismatched state-height headers, account/network changes, and legacy transactions without validity metadata never trigger automatic clearing. Receipt lookup remains available on every refresh. Automatic polling is bounded; when it pauses, use **Update protection status**. These checks trust the configured HTTPS node and are not light-client proofs.

For manual acceptance with a dedicated Keplr test account: register and verify both keys, test a hybrid self-transfer, disable and wait for verified activation, send a small ordinary transfer from Keplr, re-enable and wait, then confirm classical-only rejection and hybrid success. Record each receipt and resulting policy separately. Automated mocks do not establish this real-wallet lifecycle.

## Emergency backup export

Run from the repository root:

```sh
node tools/backup-cli/backup-cli.mjs /path/to/encrypted-backup.json /path/to/new-output.key
```

The password is entered without echo in an interactive terminal. The tool does not access the network. Output is a plaintext expanded private key: never commit it, upload it, or leave it in a routine downloads folder. Existing files are never overwritten.

## Limitations

Only the current test flow is supported. There is no complete rotation/recovery UI, general transfer interface, hardware-wallet support, multisig support, or production distribution. Both keys initially share the web-page context; storing the recovery backup offline later does not protect against a compromised page during generation. Read the root SECURITY.md.

## Adaptive setup and languages

Choose EN or Simplified Chinese in the header. The choice is remembered locally and updates labels, status messages, and transaction confirmations without changing signing bytes or backup files. Original technical receipts and unknown wallet/node errors remain verbatim.

The account view checks chain state and the current account's encrypted local key before choosing a step:

- No registration or saved key: create keys, download and re-import the signing backup, then the recovery backup. Registration appears only after both verifications pass.
- Saved key: unlock with its backup password. Registered accounts do not load recovery keys for daily signing.
- Registered account with no local key: import the matching signing backup.
- Wrong local key: explain the mismatch and offer export; never silently overwrite it.
- Pending activation or failed account query: show the waiting/retry state instead of offering new keys.

A browser download request cannot prove the user saved a usable file. Verification still requires selecting the downloaded file and successfully decrypting it with a matching public-key fingerprint. A retry download remains available.

If the second file was never saved and its temporary key was lost through a reload or account switch, the setup page offers to create a new second key. This requires the verified first file and its password, a fresh unregistered chain state, and no pending local transaction/registration. The first file remains unchanged; the new second file must be saved and verified before registration. This is pre-registration setup only, not recovery-key rotation for registered accounts.

Checking a known setup file is local; unlocking/importing an unfamiliar file and preparing any transaction still query chain state. A network failure does not prove a file is invalid. Results and errors appear in a dismissible dialog, progress stays visible at the bottom of the viewport, and technical network errors are expandable.

Unfinished setup now persists one browser-local record containing both **encrypted** backup files, download progress and public backup-check receipts. Refreshing or switching away clears plaintext keys; reconnecting to the same account and entering the original password restores the same pair and next step. Downloading a file alone does not mark it verified. Lost browser data still requires external backups.

The draft is bound to chain ID, network ID and account. Public verification receipts are signed over a separate local-only domain and the exact encrypted envelope; they are never transaction signatures. Resume decrypts both files, checks fingerprints and verifies these receipts before restoring verified status. Passwords and plaintext keys are not persisted.

Registration rejection, pending activation, node failure or mismatched on-chain keys retains the draft. Only verified backups plus matching active signing/recovery keys and enabled protection permit removing it. The daily encrypted signing copy remains. An interrupted signing-copy write can be repaired from the atomic draft. Old setups created before this change cannot recover a second key that was never saved; the guarded replacement path above remains available.
