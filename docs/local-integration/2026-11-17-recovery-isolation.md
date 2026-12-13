# Recovery private-key isolation

Local implementation; no GitHub push or chain transaction. Preserve existing signing keys and password rules.

## Validation plan

- New account writes contain signing ciphertext, public keys and a bound recovery registration proof, never recovery private material (including ciphertext).
- Backup verification decrypts and matches owner/network/role/key; successful recovery verification drops transient recovery material.
- Registration succeeds after worker restart without recovery private material, using a verified proof. Tampered proofs and cross-account/network/role substitutions fail closed.
- Lock, expiry, cancellation, requester navigation and approval-window closure discard transient recovery state.
- Interrupted setup imports the existing recovery file, or explicitly restarts an unregistered, unconnected unfinished draft after fresh chain checks. Registered or completed accounts cannot restart.
- Legacy recovery records are retained until backup verification (or prior verified migration), then removed; conversion creates no additional persistent recovery copy.
- UI keeps four backup steps, original-password input, clear interruption/restart choices, and localized recovery-custody information.
- Run focused keyring/worker/UI tests and the full repository check. Distinguish automated fixtures from installed-browser, Keplr and chain verification.

## Execution

Implemented locally in signer version **0.1.34**. No GitHub push, installed Chrome extension reload, Keplr approval, or chain transaction was performed in this change.

### Result and storage boundary

- `apps/signer/src/keyring.js`: new accounts persist only signing-key ciphertext, both public keys, backup-verification flags and a recovery registration proof. The recovery ciphertext exists only in the service worker's in-memory map. Neither local nor session storage receives a new recovery private-key record.
- Recovery seeds and expanded secret keys exist temporarily while generating, exporting or verifying. Mutable buffers are cleared on exit; JavaScript garbage collection and browser copies prevent a guarantee of complete memory erasure.
- Successful recovery-file verification removes transient recovery material. Lock/expiry and request cancellation, requester navigation, approval-tab/window closure discard it. Worker suspension also loses all transient state.
- `apps/signer/src/engine.js`: registration verifies and uses the precomputed recovery proof. It still generates the signing proof and preserves transaction review, fresh chain checks and Keplr approval. This is an ownership proof for registration, not authorization to execute arbitrary recovery operations.
- The proof binds the configured network, chain, owner, recovery public key, key ID, role, registration purpose and policy version. Source compatibility was checked against `doravota/x/pqcauth/keeper/msg_server.go` and `x/pqcauth/ante/lifecycle.go`; actual post-change chain acceptance remains unverified.
- `apps/signer/src/worker.js`: a restart is allowed only with explicit confirmation, the expected current signing public key, an incomplete new isolated draft, no website grant, no remaining transient recovery record and fresh checks that the account is unregistered. A cancellation during the storage write cannot repopulate transient recovery state afterward.
- `approve.html`, `src/approve.js`, `src/accounts-ui.js`, `popup.html`, `manager.html`, locale catalog and CSS: preserve four backup steps; show the original-password input after file selection; explain interruption and recovery custody; keep restart behind a collapsed secondary choice and explicit checkbox. Old recovery exports clearly retain the original password.

### User flow

1. Set up or unlock the device signer password; existing password rules are unchanged.
2. Create independent signing and recovery keys for an unregistered account. Only signing ciphertext is persisted; generate the bound recovery registration proof while the recovery key is available.
3. Download the signing backup, then select it and enter its backup password to verify it.
4. Download the recovery backup, then select it and enter its backup password to verify it. These are the third and fourth backup-wizard steps. Keep the recovery file offline or on another device.
5. After recovery verification, remove transient recovery material and allow account connection. Register protection through the existing reviewed PQC + Keplr flow. Registration retries and worker restarts use the saved proof, without a recovery secret.
6. Daily transactions use the signing key. Account management no longer offers recovery-key export after isolation; keep the recovery file already downloaded.

If setup closes or locks before recovery verification, select the previously saved recovery file to continue. If no file was saved, only an eligible unregistered unfinished draft offers an explicitly confirmed restart, which replaces its draft key pair and requires both new backups. Registered accounts never follow this replacement path.

### Existing-account transition

Existing persisted recovery records are an explicit migration exception. Never silently remove an unverified user's only recovery copy. An unverified legacy record remains byte-for-byte unchanged until file/password verification succeeds; conversion staging writes only the signing record, not a second recovery copy. A legacy account already marked recovery-backup-verified can drop its recovery record during migration. Already-managed old accounts with a recovery record must verify that backup before connection, then remove the record and conversion staging entry.

Deletion means removal from current extension storage. It cannot retroactively erase browser/OS backups or prior disk snapshots. Downloading a recovery file to the same compromised device does not provide physical isolation; separate custody is still required. This change does not implement an offline recovery device or a new on-chain recovery workflow.

### Validation results

| Check | Actual result | Evidence |
| --- | --- | --- |
| Initial focused keyring tests | 34/37; three old expectations assumed persisted/rewrapped recovery | `evidence/2026-11-17-recovery-isolation/recovery-first.log` |
| Expanded focused pass | 54/56; corrected legacy verified-record removal and initial backup-step expectations | `recovery-second.log` |
| Focused rerun | 61/61 passed after corrections | `recovery-third.log` |
| Worker lifecycle and race checks | 15/15 passed; includes close-during-write regression | `recovery-worker.log` |
| Full repository check | 271/271 tests passed; types, builds, language, Go/JS protocol vectors and packaged artifacts passed | `recovery-full.log` |
| Final wizard/copy/focus checks | 32/32 passed | `recovery-final-ui.log` |
| Final proof-binding, account UI and locale checks | 36/36 passed, including changed network/chain/purpose/policy proof rejection | `recovery-final-focused.log` |
| Final signer build and artifact/language validation | Passed; `apps/signer/dist`, version 0.1.34 | `recovery-final-build.log` |
| Explorer account feedback/progress regression | 12/12 passed; no Explorer edits | `recovery-explorer.log` |

The storage-write test asserts no recovery record is written for new accounts, verifies both backups with actual ML-DSA/backup cryptography, reconstructs the Keyring to simulate worker restart, and completes registration proof preparation without a recovery secret. Corrupted/missing proofs, incorrect file role/key/password and forbidden draft restarts are rejected. UI tests use controlled Chrome/chain adapters, not live chain transactions.

### Browser evidence and remaining verification

Rendered the real approval UI in the in-app browser at 420 × 680 with synthetic Chrome/chain adapters and dummy data. Verified recovery download → file selection → password input → both-backups-verified connection screen; inspected interruption, collapsed restart choice, legacy cleanup and Chinese language presentation. The browser fixture does not substitute for cryptographic tests above or installed-extension integration.

- [Recovery password verification](evidence/2026-11-17-recovery-isolation/recovery-isolation-verify-zh.jpg)
- [Both backups verified](evidence/2026-11-17-recovery-isolation/recovery-isolation-complete-zh.jpg)
- [Interrupted setup](evidence/2026-11-17-recovery-isolation/recovery-isolation-interrupted-zh.jpg)
- [Legacy recovery cleanup](evidence/2026-11-17-recovery-isolation/recovery-isolation-legacy-zh.jpg)

Remaining: reload the built extension in the installed Chrome profile and exercise a separate testnet account through actual backup download, extension restart, Keplr registration and final chain receipt. The earlier Chrome extension-management action was rejected by automatic approval review; it was not retried through another route. No real wallet password or private key was used in the synthetic browser checks.
