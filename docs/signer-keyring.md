# Signer password and portable backups

The extension has one password for local account access. Account PQC keys remain independent, and every website signature still requires approval for its request-bound owner. Choosing an account in the popup changes only the management view.

## User flow

1. Set a signer password once. The existing strength policy and random password generator apply.
2. Create another account without setting another password, or select a backup file. Use the password from the time of export for any encrypted backup. Older signer passwords still unlock existing accounts. If the password no longer qualifies for encryption, update it in Settings before creating a new pair or replacement key.
3. Existing per-account ciphertext requires an explicit conversion using that account's old password. A recovery draft with a different old password has a separate optional field. Failed conversion preserves the original account entry.
4. Unlock the signer once for the active session. Every private key export requires the current signer password again, including a one-time plaintext download. Each signature still has a separate review and approval, followed by Keplr.
5. Lock manually or let the session expire after five minutes of inactivity. Trusted clicks, key presses and input changes in a visible Signer page can renew an unlocked session, including while browsing accounts. The page reports activity at most once every ten seconds. Status polling, website activity and synthetic events do not renew it. Sign requests keep their original deadline. Browser restart or MV3 worker suspension also locks; Chrome can suspend the worker sooner than five minutes when no extension page is active.
6. Change the signer password in account management. Previously downloaded files are unaffected. Downloads are encrypted by default. A plaintext export requires a separate confirmation for each file.

All extension management stays in the small extension window. No website migration bridge is added. Local account removal and password changes are available in Settings. Signing-key rotation retains the encrypted old key and replacement until the registered public key matches the verified replacement. Emergency recovery uses the [offline CLI](offline-signing-key-recovery.md).

## Storage and cryptographic boundaries

- `signer:keyring:v1` stores a random 256-bit root key wrapped with PBKDF2-SHA256 (600,000 iterations, fresh 128-bit salt) and AES-256-GCM. Header metadata, including a separate export salt, is authenticated.
- `vault:<chain>:<owner>` stores the encrypted signing seed in a v3 record. New recovery drafts exist only in worker memory. Each encryption has a fresh 96-bit GCM IV. Authenticated metadata binds version, root ID, chain, network, owner, role and public-key hash.
- Only the service worker holds the non-extractable root CryptoKey. No password, root key or decrypted account key is persisted to local/session browser storage. Plain seed buffers and signing secret buffers are overwritten when their operation finishes. JavaScript garbage collection does not provide a formal memory-erasure guarantee.
- New ML-DSA-65 and SLH-DSA-SHA2-128s seed backups use encrypted v7, shared with dorad. The signer also reads encrypted v2/v4 files and plaintext v5/v6 files. Expanded native ML signing keys use encrypted v9 or explicitly selected plaintext v8. The same key can control its original native account. Verify its registered public key before import.
- Changing the signer password rewraps the same root. Earlier encrypted downloads still require the password used to create each file. Keep the offline backup matching the current registered recovery key fingerprint.
- A legacy conversion writes staged ciphertext, reads and decrypt-verifies it, then replaces the account entry. Wrong passwords, request cancellation, corrupt staging data and failed staging writes cannot overwrite the original entry.
- Local aliases, selection and public-key metadata remain non-secret preferences. Website grants remain scoped by origin and owner. An unlocked session does not grant websites access to additional accounts.

## Approval boundary

Internal keyring operations require a live top-level extension popup, manager or approval document. Request operations additionally bind the exact pending approval document/window and requesting website. The worker derives the account from the pending request, ignoring a supplied alternate owner. The old UI-driven `finish` path is removed.

Preparation returns only a public plan to the approval UI. Signing keys stay in the worker. Locking, cancellation or closing clears held signing buffers; approval rechecks session, original request, grant and chain state before returning any signature to the website. A legacy account cannot sign until explicitly converted.

## Validation boundary

Automated tests use synthetic keys and a simulated chain. They exercise actual encryption, v2 import/export compatibility and actual ML-DSA signing/verification, plus worker routing and UI state transitions. Small-window visual checks use bundled pages with a synthetic extension API adapter. These checks do not constitute a cryptographic audit, installed-extension acceptance, real Keplr byte-preservation test, mainnet readiness or a successful on-chain transaction.
