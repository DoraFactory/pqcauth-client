# Review guide: Explorer + PQC Signer, version 0.1.22

Status: testnet development snapshot for independent review. Publishing this branch is not a mainnet release, deployment or security-audit result. Review the commit containing this document; the branch may advance later.

## Product objective

Use Dora Vota Explorer as the user-facing entry point. Its PQCAuth tab registers/enables protection; existing transaction controls select the appropriate signing path from current account/chain policy:

- Ordinary account: existing Keplr signing path, without requiring the PQC extension.
- Protected account: explicit PQC extension review/approval, then Keplr confirmation of the same transaction. Unknown policy, state change or unsupported messages must fail closed rather than fall back to classical signing.
- The signer manages independent PQC keys for multiple accounts using one local signer password. The password unlocks a session; it never automatically approves website transactions.
- Keplr keeps its own mnemonic/private key. Explorer receives only public account data, proofs and transaction bytes. Password entry, backup import/export and management remain inside compact extension windows.

## Repositories and review scope

| Component | Snapshot | Purpose |
| --- | --- | --- |
| [pqcauth-client](https://github.com/DoraFactory/pqcauth-client/tree/feat/local-pqcauth-integration) | This document's commit; signer 0.1.22 | Signer, shared crypto/protocol, SDK, tests and review documentation |
| [vota-explorer](https://github.com/DoraFactory/vota-explorer/tree/064f4facc4456c18fc48c5e06e4bc7a5df673d1c) | `064f4facc4456c18fc48c5e06e4bc7a5df673d1c` | PQCAuth page, account-aware transaction routing and progress UI |
| [ping-widget](https://github.com/DoraFactory/ping-widget/tree/2a30b325853186d722d8316344f5a4bbd36a19eb) | `2a30b325853186d722d8316344f5a4bbd36a19eb` | Existing transaction forms, Delegate and transaction-progress integration |

The latter two repositories have no new local changes in this update. The focused client delta starts at `67fe5a65c7b1340c8e185cbfad5b180560f79531`; review that commit through the commit containing this guide for multi-account/keyring/password changes. A PR against main also includes the earlier transaction-support/UI commit; distinguish that broader integration scope.

## Suggested code-reading order

All relative paths below are in pqcauth-client.

| Area | Entry points | What to inspect |
| --- | --- | --- |
| System boundaries | [architecture](architecture.md), [keyring design](signer-keyring.md) | Website/extension/Keplr/chain responsibilities and stored data |
| Local key protection | [keyring.js](../apps/signer/src/keyring.js), [vault.js](../apps/signer/src/vault.js), [backup.js](../packages/core/src/backup.js) | Root wrapping, account encryption, role/owner/network binding, staged conversion, import/export and password changes |
| Password rules | [password.js](../packages/core/src/password.js), [policy](password-policy.md) | 15–128 code points, letter/digit/symbol, local heuristic checks, generator, compatibility |
| Message and approval boundary | [worker.js](../apps/signer/src/worker.js), [gateway.js](../apps/signer/src/gateway.js), [manifest](../apps/signer/manifest.json) | Sender/frame/document/origin checks, grants, pending request ownership, trusted page actions, cancellation and lock |
| Transaction construction | [engine.js](../apps/signer/src/engine.js), [signer-protocol.js](../packages/sdk/src/signer-protocol.js), [explorer-messages.js](../packages/sdk/src/explorer-messages.js) | Allowed messages, validator/recipient/amount/memo/fee, byte preservation, ML-DSA proof verification |
| Chain and wallet checks | [signer-chain.js](../packages/sdk/src/signer-chain.js), [explorer.js](../packages/sdk/src/explorer.js), [wallet.js](../packages/sdk/src/wallet.js) | Policy classification, sequence/height/timeout, fresh state, Keplr mutations and one-shot broadcast |
| Multi-account UI | [accounts.js](../apps/signer/src/accounts.js), [accounts-ui.js](../apps/signer/src/accounts-ui.js), [keyring-ui.js](../apps/signer/src/keyring-ui.js) | Selection versus signing authority, alias safety, scoped export/grants, setup/unlock/lock validation |
| Approval UI | [approve.js](../apps/signer/src/approve.js), [review-ui.js](../apps/signer/src/review-ui.js), [approve.html](../apps/signer/approve.html) | Correct request owner and action, readable review, original backup password versus new signer password |
| Tests | [signer tests](../apps/signer/tests), [core tests](../packages/core/tests), [SDK tests](../packages/sdk/tests) | Real crypto with synthetic secrets, simulated-chain tests, worker/UI fixtures and negative cases |

Companion code: Explorer `src/pqc/index.ts`, `src/pqc/messages.ts`, `src/modules/[chain]/pqcauth/index.vue`, `src/components/TxDialog.vue`, `src/components/PqcProgress.vue`, `src/stores/useTxDialog.ts`, `src/libs/delegateEndpoint.ts`; widget `lib/components/TxDialog/index.vue` and `lib/components/TxDialog/messages/`.

## Highest-priority review questions

1. **Cross-account authority:** Can a manager selection, alias, forged owner, stale Keplr account or grant from account A cause account B to be used? Include simultaneous windows and delayed replies.
2. **Approval bypass:** Can an external page invoke internal keyring actions, reuse a closed/expired request, submit an old prepared plan, or obtain a signature after locking/revocation/navigation? Verify live document/window binding and every asynchronous boundary. The old UI-supplied `finish` path has been removed.
3. **Encryption and storage integrity:** Review PBKDF2-SHA256/600,000 + AES-256-GCM, root/export key separation, fresh salts/nonces and authenticated metadata. Assess key substitution, corrupted/missing headers, extension-storage write failures and worker termination at every write boundary. Staging tests are not proof of crash consistency for every Chrome failure mode.
4. **Password model:** The shared password increases the impact of compromise to all managed accounts. Assess offline guessing and KDF cost independently; the 15-character minimum, required composition and zxcvbn score/log threshold are product heuristics, not a security certification or quantum-resistance proof. The 32-byte random generator retains its entropy and adds a fixed class-guaranteeing suffix. No online password-check service is used.
5. **Conversion and backup compatibility:** Verify that conversion retains the same public/private keys, wrong old passwords leave originals usable, different recovery passwords work, and previously exported v2 files still open with their original passwords after local password changes. Do not treat password rotation as revocation of copied old ciphertext.
6. **Session lifecycle:** Root/export CryptoKeys stay in worker memory and are non-extractable. Account secrets are opened only for the relevant operation. Check manual lock, five-minute idle deadline, polling not extending the deadline, early MV3 suspension and memory lifetime. JavaScript erasure is best effort.
7. **Transaction correctness:** Inspect normal/ protected routing, every supported message family and batch ordering; reject opaque/unsupported operations. Verify the exact account, validator, amount, denomination, memo, fee and expiry shown to the user against signed bytes. Recheck after Keplr and never silently rebroadcast an uncertain transaction.
8. **Recovery material:** Ensure recovery drafts are removed only after checked backups and matching active registration, never merely after downloading a file or submitting a transaction.
9. **Production boundary:** Review CSP, exact origin/port/network allowlists, extension update/distribution trust, dependencies, packaging and endpoints. Current manifest/configuration remains testnet/local-development scoped. The localhost REST workaround and path-sensitive widget build are not production readiness evidence.

## Reproduce local verification

Use Node 22.12+ or Node 24. The local final run uses Node 24.14.0. From a clean checkout of the reviewed client commit:

```sh
npm ci --ignore-scripts
npm run check
```

The check runs language policy, SDK type checking, workspace builds/tests, Go/JS protocol vectors and packaged-artifact checks. To focus on the signer:

```sh
npm run test -w @dorafactory/pqcauth-signer
npm run build -w @dorafactory/pqcauth-signer
```

Load `apps/signer/dist` as an unpacked Chrome extension (Chrome 120+). It is a build output, not committed source. Use a separate test browser profile and disposable testnet accounts. Do not share passwords, seeds, backup files or real extension storage with reviewers.

The companion Explorer pins its SDK assets to client `67fe5a6` via `pqcauth-manifest.json`, and widget assets via `widget-manifest.json`. The signer changes do not change the website protocol. For the exact existing Explorer setup, follow its README/build scripts with those pinned companion artifacts; do not silently replace hashes to make a different build pass. Widget build paths can affect artifact hashes, as documented in its manifest. An upgrade of the pinned website bundle is a separate reviewed change.

## Evidence and remaining gates

Fresh local verification for this publication passed `npm run check` on Node 24.14.0: 210 tests, type checks, builds, language policy, Go/JS vectors and packaged artifacts. GitHub CI results are separate evidence and should be checked on the reviewed commit.

See [the dated work log](local-integration/2026-11-13.md) for test history, failure/fix/retest notes and final verification. Automated tests exercise actual encryption and ML-DSA verification with synthetic keys and simulated chain responses. Small-window previews use actual UI bundles with mocked extension adapters. These are not live Chrome extension acceptance or real-chain receipt evidence.

Before production approval, require an independent security review plus real installed-extension/Keplr tests: convert two legacy accounts, unlock/restart/switch/lock, export and restore backups in an isolated profile, verify ordinary-account bypass, and verify protected transfer/staking and other supported message families through the real wallet. Retain account/intent/byte-preservation evidence and final chain receipts; do not infer inclusion from a UI success state. Mainnet rollout, store distribution and deployment are out of this publication's scope.

Please report findings with severity, exact commit/path/line, reproducible steps using synthetic/testnet data, expected versus actual behavior, security impact and suggested fix. Include negative tests where feasible; never attach secret material.
