# Verification records

## 2026-11-09: re-enable protection and bounded pending transactions

Planned validation: reuse registered signing keys for enable/disable; verify both signatures bind the timeout height and final fees; reject wallet mutations, account changes, invalid policy states, and expiry before broadcast. Reconcile only after the signed timeout at a fixed committed account/policy snapshot, retaining ambiguous or legacy records and backups. Cover reloads, late receipts, stale/missing query-height headers, advanced/backwards sequences, and network mismatches. Run the full offline checks and CI; real Keplr/on-chain acceptance is separate.

- Implemented `MsgSetProtection(true)` using the existing signing key, with PQC + Keplr signatures, policy-version overflow rejection, reload reconciliation, and H+1 state verification. No replacement keys are generated.
- New transactions carry a 120-block validity window in simulation, PQC sign documents (where applicable), and Keplr Direct bytes. Signing that outlives the window is rejected before broadcast. Pending metadata binds the account number, sequence, chain ID, and network ID.
- Expiry reconciliation first queries the original receipt, then checks account/policy at one committed height through the fixed proxy. It releases the pending guard only after expiry with the same account number and unchanged sequence. It retains the last expiry evidence and backups, and never signs or rebroadcasts. Legacy, inconsistent, unavailable, or advanced-sequence cases remain unresolved.
- Chain rule references: deployed Dora Vota commit `7cd976b85de27f43fc06cc434299567f30ef23ca`, `app/ante.go` and `x/pqcauth/keeper/msg_server.go`; Cosmos SDK v0.55.0 `x/auth/ante/basic.go` rejects when block height is strictly greater than the nonzero timeout.
- Local Node 24.14.0: the complete `npm run check` passed **70 tests** (5 protocol, 10 extension, 54 playground, 1 backup CLI), **7 Go vectors**, both builds, language checks, artifact boundaries, and mocked upstream proxy header checks. The initial existing-suite regression, expanded suite, and final full check all passed; there was no failing run to remediate.
- Live read-only verification: the restarted local service served the current built HTML/JS. Account and PQC-policy queries through the local proxy both returned HTTP 200 at requested block **15795017**, including matching `X-Cosmos-Block-Height`. Earlier direct upstream account queries also preserved requested block 15794945.
- Browser inspection in a fresh in-app browser showed both management buttons, a healthy v1.1.0 testnet at block 15795017, and locked/disconnected initial state. This browser did not have Keplr, so it is UI initialization evidence only.
- No real signatures or broadcasts were performed. The manual Keplr lifecycle (register, hybrid transfer, disable, ordinary transfer, re-enable, rejection/hybrid checks) remains outstanding; instructions are in `apps/playground/README.md`. CI for the pushed commit is tracked separately in GitHub Actions.

## 2026-11-09: integrate upstream hardening and local disable-protection flow

Plan: preserve the upstream integer/wallet-binding and registration-reconciliation checks; integrate the local `MsgSetProtection(false)` UI; run the full offline check, then verify the pushed commit in CI.

- Resolved overlap with the English-only UI/documentation update. Signed protocol data, backup formats, storage keys, and historical vectors remain unchanged.
- Added the optional-mode disable action, matching-key and pending-policy guards, fee preview, PQC + Keplr signing, H+1 policy verification, and retained backups. Account status distinguishes pending changes, enabled self-protection, and disabled self-protection.
- Preserve local operation metadata when reconciling disable receipts; RPC fields must not replace the expected policy version. Keep the verification marker if the final network check fails.
- Local validation on Node 24.14.0: `npm run check` passed all **57 tests** (5 protocol, 10 extension, 41 playground, 1 backup CLI), **7 Go-vector checks**, both builds, the English-language check, and packaged-artifact/loopback HTTP checks. The first integrated check passed; no failing test run was discarded. Tests use synthetic keys and mocked nodes/wallets; no real account protection was changed.
- Added regressions for reload-time disable reconciliation with untrusted RPC metadata, confirmed execution failure, and retrying final verification after a network error or changed global enforcement. CI for the pushed integration commit is tracked separately in GitHub Actions.

## 2026-11-08: original local disable-protection validation

Before integration, the local prototype passed 35 tests and 7 Go-vector checks, both builds, and artifact checks. A read-only testnet simulation of `MsgSetProtection(false)` with public account data and placeholder signatures returned `gas_used=118551`. Simulation did not validate real signatures, broadcast a transaction, or disable protection. This historical result does not replace validation of the integrated code.

## 2026-11-08: full validation and registration result tracking

- Reran the complete `npm run check` on `7af0e11` with Node 24.14.1. All 43 tests, 7 Go-vector checks, both builds, language checks, and artifact/loopback HTTP checks passed. This closes the local environment limitations recorded on November 6. The pushed commit also passed [GitHub Actions](https://github.com/DoraFactory/pqcauth-client/actions/runs/42472180288).
- Fixed stale registration tracking after explicit CheckTx rejection or confirmed execution failure. Backups and unlocked keys are not deleted. Successful registrations still verify both on-chain key fingerprints.
- Query success without a valid transaction result is now an error, not an implicit not-found response. Result codes and inclusion heights enforce protobuf-compatible ranges and exact integer representation. Local operation metadata takes precedence over unrelated RPC fields when processing page results.
- Added regressions for reload-time reconciliation, late success/failure, query errors, absent results, invalid heights, wrong hashes, account switches, and retention of backups. Unknown outcomes remain pending and never cause automatic signing or rebroadcast.
- The updated complete `npm run check` passed **50 tests**, **7 Go-vector checks**, both application builds, language checks, and artifact/loopback HTTP checks. Dependencies and chain signing formats are unchanged.

Page-flow tests execute actual page handlers with synthetic keys and mocked wallets/nodes. They do not establish real Keplr, live testnet, or production security acceptance. No user keys or public-chain transactions were used.

## 2026-11-06: integer and wallet-binding hardening

- Added uint64 range/type checks and uint32 signer-index bounds before encoding or signing. Both applications normalize validated account numbers and sequences to decimal strings before wallet handoff.
- Shared the extension's checksum/public-key binding check with the web prototype. The page validates on connect and before transaction preparation, and retains its own public-key byte copy.
- Corrected the simulated page fixture: its previous address did not correspond to its synthetic private key. No historical Go vectors were changed.
- On Node 24.14.1: **43 tests passed** (5 protocol, 10 extension, 27 web, 1 backup CLI), **7 Go-vector checks passed**, and both application builds passed. No dependency versions, signing domains, chain rules, or backup formats changed.
- The restricted local environment denied the language runner's synchronous Git subprocess and the artifact check's loopback listener (`EPERM`). The full `npm run check` therefore did not complete locally. Tests were run with `node --test --test-isolation=none` over all five test files; this changes process isolation only, not assertions. A separate Git-file scan checked language content. Full CI and real-browser acceptance remain separate requirements.

Negative cases cover unsafe Numbers, uint64 overflow, noncanonical integer strings, mismatched wallet addresses, invalid checksums/points, and unsupported wallet backends. Page tests assert that invalid input triggers no simulation, wallet signing, or broadcast. Exact integers above 2^53, including the uint64 maximum account number, retain valid signatures. These tests use synthetic keys and mocked node/wallet responses; they are not production wallet acceptance.

## 2026-11-06: English-only repository content

Local environment: Node 24.14.1 / npm 11.11.0.

- Translated documentation, UI labels, errors, comments, and matching test assertions into English.
- `npm run check` passed: both application builds, 31 tests, 7 Go-vector checks, and packaged-artifact/loopback HTTP checks.
- Added a repository language check to the same command used by CI. A temporary Chinese-text probe was rejected as expected and removed afterward.
- Signing protocol code, public vectors, storage keys, and backup formats were unchanged.

These are local automated results, not real-browser layout or wallet acceptance. Check this commit's GitHub Actions results separately.

## 2026-11-06: standalone repository migration

Local environment: Node 24.14.0 / npm 11.9.0.

- npm generated the root lockfile with `--ignore-scripts`. Installation reported zero vulnerabilities; this is not a security audit.
- `npm run check`: both applications built successfully.
- Node tests: **31/31 passed** (9 extension tests, 21 web safety/helper and simulated-flow tests, 1 offline backup CLI test).
- Existing Go v1.1.0 vector checks: **7/7 passed**, covering signing-document, TxBody, and AuthInfo byte equality, domain separation, proof verification, and signature length.
- Artifact checks passed: no unpackaged workspace references; both applications use the same protocol module; the SDK does not depend on backup utilities.
- The built web server ran on a temporary loopback port: static assets were accessible; non-allowlisted paths, cross-origin configuration requests, and broadcasts without a token were rejected. No chain requests were made.

The first migration test caught an accidentally removed TextEncoder reference during backup extraction. It was fixed before the successful checks above. Build outputs are not committed; CI rebuilds from the lockfile.

Automation uses synthetic keys and public vectors. Page-flow tests execute real page handlers with simulated wallets/nodes, not real browser signing or block inclusion.

CI runs the same `npm run check` on Linux with Node 22/24. Both jobs for migration commit `1dfe929` passed: [Actions record](https://github.com/DoraFactory/pqcauth-client/actions/runs/42185330678). Later changes pinned Actions to verified full commit SHAs using Node 24 runtimes and pinned Ubuntu 24.04. Consult each subsequent commit's Actions results separately.

## Manual Chrome/Keplr evidence before migration

User-provided screenshots dated 2026-11-06 show the original extension package, not acceptance of the reloaded migrated build:

- Direct extension probe: `injectedProvider=false`, `receivedResponse=false`, error `Could not establish connection. Receiving end does not exist.`.
- Local web bridge: detected Keplr **0.13.53**, used origin `http://127.0.0.1:8790`, and read account and chain state.
- Classical Direct signing: `classicVerified=true`, `broadcast=false`, `hybrid=false`, `pqcVerified=false`, `timeoutHeight=1`.
- Here, `pqcVerified=false` means PQC signing was not involved; it does not indicate a failed PQC signature verification.

The evidence establishes only that direct cross-extension messaging was not working in that local package, while the bridge obtained and locally verified a classical signature without broadcasting.

User screenshots, full addresses/diagnostic exports, and personal files were not uploaded. The summary above records screenshot observations, not an automated reproduction.

## Acceptance still outstanding

- Reloading the migrated package in real Chrome and rerunning wallet regression tests.
- Hybrid verification in the extension with a real registered key, or an on-chain hybrid transaction through the general SDK.
- Explorer integration, site permissions, independent approvals, a network-free extension, and rotation/recovery UI.
- Hardware wallets, multisig, multiple signers, mobile, Firefox, and a production security audit.

Historical web-prototype chain results are not automatically acceptance evidence for the new repository, SDK, or extension. The migration did not broadcast transactions, modify on-chain accounts, or read user key backups.

## 2026-11-09: adaptive bilingual playground (validation plan)

- Verify disconnected, new account, saved-key unlock, backup restore, sequential backup verification, registered account, pending activation and key mismatch presentation.
- Verify English/Chinese switching preserves transaction values and current inputs, with complete static-label translations.
- Run the complete existing safety/protocol suite, packaged asset/proxy checks, and inspect both languages in a real browser without connecting a user wallet.
- Preserve protocol bytes, backup formats, storage bindings and the registration requirement to re-import both backups. Download requests alone do not prove a saved backup.
- Real Keplr signing and on-chain acceptance remain separate; this UI task will not operate user keys or submit transactions.

First local UI check: 77/78 tests passed. One existing assertion still expected the old unlock-button wording. Updated it to assert the new instruction and that registration/generation stay hidden; safety behavior was unchanged. The corrected full rerun passed 78/78 tests. After adding account-query failure and actual encrypted-backup setup coverage, the final full check passed **80/80 tests** (5 protocol, 10 extension, 64 playground, 1 CLI), **7 Go-vector checks**, both builds, language checks and packaged-asset/proxy checks on Node 24.14.0.

Browser verification: inspected the rebuilt page at `http://127.0.0.1:8787/` in both languages, switched back and forth, and confirmed Chinese persisted after reload. The live network status reported `vota-testnet`, `v1.1.0`, block `15796017`; no browser console errors or warnings were observed. The screenshot covers the disconnected desktop page; conditional connected states are covered by synthetic page-handler tests, not a real wallet session. Local font/wordmark assets returned the expected MIME types under the same-origin CSP. Fixed low-contrast language-button hover styling during visual review. No user keys were read, no wallet was connected, and no transaction was broadcast.

## 2026-11-10: explain backup steps in user language

Plan: check the backup-step presentation and both language catalogs, then rebuild the local page. Keep the user's current page open because its unsaved recovery key exists only in memory. No automatic reload, key access, or transaction signing.

Replace cryptographic descriptions with file purpose, the exact next click, and recognizable filename markers (`signing` / `recovery`). Hide duplicate file-management controls during initial backup. Show the existing password field only when needed to check a selected file, without clearing it or changing encryption/verification. Keep a download retry and distinguish a lost in-memory recovery copy from a fresh download.

Result: `npm run check` passed all 80 tests, 7 Go-vector checks, both builds, language and artifact/proxy checks. Added assertions that initial backup hides duplicate controls and unnecessary password entry, then reuses the unchanged password when checking the downloaded file. Rebuilt assets are available on the existing localhost service (HTTP 200). The user's active page was deliberately not reloaded; no live-wallet or new browser visual acceptance is claimed for this copy change.

## 2026-11-10: missing recovery file, local verification and result dialogs

Plan: reproduce a lost in-memory recovery key, transient account-query failure while selecting a file, and off-screen operation feedback with synthetic accounts. Check that a replacement second key is possible only before registration and without pending local transactions, preserves the first file, requires its password, and must be downloaded/re-imported before registration. Verify account-switch cancellation, retrying the same file, no RPC dependency for checking a known local setup file, and fresh chain checks before transaction signing. Inspect a result dialog in an independent browser tab; do not touch or reload the user's setup page.

The previous UI inferred that a missing in-memory recovery record meant the user already saved a file. It now offers both explicit paths: select an existing file or create a new second key after chain checks. No private recovery key is persisted to browser storage. The historical 502 response is not available in the server log, so this change does not claim to diagnose or repair the upstream outage. It removes the unnecessary query for a known local setup file, presents other network errors clearly, and clears the file input after a failure so the same file can be retried. Foreground operation results appear in a dismissible dialog; progress is fixed to the viewport and raw network details are collapsed.

First expanded check: four new assertions exposed that re-import verification rewrote the stored signing record with different JSON whitespace. Local-only verification now leaves the stored record untouched; this also avoids unnecessary cross-tab storage events. The corrected 86-test rerun passed. Added HTTP status preservation for non-JSON gateway errors and same-account encrypted-backup retention on lock for the final rerun.

Locking now wipes decrypted private-key bytes but retains the already encrypted recovery file in this page for the same account. It is never written to browser storage; account disconnect/switch, page exit and successful registration still clear it. This avoids losing the download opportunity merely because of idle locking, while reloads still require an existing backup or the guarded pre-registration replacement path.

Final local result: **88/88 tests passed** (5 protocol, 10 extension, 72 playground, 1 CLI), **7 Go-vector checks**, both builds, language and packaged-artifact/proxy checks on Node 24.14.0. The built HTML and script are served at the existing localhost origin. Browser automation timed out twice, including surface discovery, so no visual/native-dialog acceptance is claimed. The user's tab was not reloaded or used to sign. No user backup or private key was read, and no real transaction was broadcast.

## 2026-11-10: resumable encrypted setup (plan)

Persist one bound draft containing both encrypted v2 backup envelopes, download progress, and public local-only backup-check receipts. Keep plaintext keys and passwords out of storage. Resume only after decrypting and checking both key fingerprints; persisted booleans alone must not mark a backup verified. Commit the pair before the legacy signing copy so a partial write can be recovered. Preserve drafts on RPC errors, rejected/pending registration and key mismatch; delete the recovery draft only after both backup checks and matching active on-chain keys are verified. Retain the daily signing record.

Planned tests: reload at each setup stage, wrong password, account/network mismatch, corrupt progress receipt, partial storage write, failed registration, delayed activation, cleanup on successful registration, and legacy pre-draft recovery. Use synthetic keys only. No user browser storage or backup is read.

Implemented in the webpage, without relying on the extension. Review caught two edge cases before delivery: legacy recovery import needed to preserve the already completed first-file check, and corrupt draft data needed a guarded UI instead of an exception during rendering. Both are covered by regression tests. Atomic-write tests cover failure before the draft commit and failure of the subsequent daily signing copy. Forged download/check progress never permits registration; matching chain state with a missing check receipt retains the draft.

Final verification: **96/96 tests passed** (5 protocol, 10 extension, 80 playground, 1 CLI), **7 Go-vector checks**, builds, language and packaged-artifact/proxy checks using Node 24.14.0. HTTP checks confirm the current built page and script, including resumable setup, are served at `http://127.0.0.1:8787/`. GitHub main was fetched and matched local HEAD before committing. No live wallet, browser storage, user backup or real transaction was used. The user's existing tab was not reloaded; no new browser visual acceptance is claimed. Existing old-page memory cannot be migrated by a server rebuild: export any available old recovery file before reloading.

## 2026-11-10: bounded startup network verification

Reported symptom: the initial network-verification label remained for more than 20 seconds. Read-only measurements through the existing local proxy returned node info in 3.26 seconds, PQC params in 2.10 seconds, and the full latest block in 14.41 seconds. The existing upstream/browser limits were 20/25 seconds. Initialization failure also left the original progress label in place and offered no dedicated retry. These samples explain a slow dependency but do not prove the exact timing of the user's earlier request.

Startup now queries the fixed RPC `/status` endpoint for chain identity, latest height/time and synchronization state alongside REST version/commit and PQC network checks. It does not download a full block at startup. Transaction-time network checks still use the original full-block path. The complete startup operation has an 8-second cancellation deadline, a slow-response message at 3 seconds, and a retry button on failure. No initialization retry connects the wallet, touches backups or broadcasts. The proxy permits only the fixed GET status route, with no arbitrary URL/query or POST forwarding.

Validation covers successful lightweight startup, unchanged transaction checks, wrong chain/stale block/syncing/invalid height rejection, deadline cancellation, retry without page reload, config failure, unchanged stored data and status-route boundaries. `npm run check` passed **99/99 tests** (5 protocol, 10 extension, 83 playground, 1 CLI), 7 Go vectors, builds, translation and artifact checks. Restarted only the verified local playground server. A fresh parallel HTTP probe of the new startup paths completed in **4.35 seconds** (params 2.31, status 3.93, node info 4.35); all returned 200, with matching chain/network and a recent block. This is one network sample, not a latency guarantee or browser-render measurement. No user tab was reloaded and no wallet/key access occurred.

## 2026-11-10: remove network checks from wallet connection

Follow-up: even a faster startup network check should not gate Keplr access. Plan: enable wallet connection immediately after trusted local configuration and browser prerequisites load; keep the bounded network check in the background and omit the duplicate network preflight in `connect`. Show the selected account before querying its state. Unknown account state must stay unknown; transaction-time checks must still block signing if the node fails. Test background timeout without a modal interrupting wallet use, connection while the check remains pending, and failing account queries without offering registration. No network-check cache or weakened transaction validation is introduced.

First test run exposed a test-harness assumption: a background failure now intentionally never opens the modal, so its lazily mocked element did not exist. Updated the assertion to read the mock element through the page helper and verify it stays closed. Production behavior was unchanged by this test correction.

Final result: **101/101 tests passed** (5 protocol, 10 extension, 85 playground, 1 CLI), 7 Go vectors, builds, language and artifact checks. The current localhost script contains the background startup and configuration-ready connection gate. The actual connection handler succeeds with a synthetic wallet while the background check is unresolved; a subsequent transaction still fails before signing when network verification fails. No claim of faster upstream latency is made: this change removes that latency from the wallet-access dependency. No user tab reload, user key access or real wallet transaction occurred.

## 2026-11-10: silent background connectivity check

Plan: remove the initial network-status row and slow-response/countdown text from the normal page. Keep Keplr connection available as soon as local configuration loads. Show only a short unavailable message and retry on actual failure, and hide the row after a successful retry. Reuse the timeout/retry/background-connection tests to check visibility and absence of the slow-message timer. Measure public endpoint DNS, TCP, TLS, first-byte and total time without wallet or account access; do not infer server processing time from a single client measurement.

Scope refinement: startup now makes exactly one remote request, RPC `/status`; version/commit and PQC parameter checks remain in the unchanged transaction path. It still rejects wrong chain, stale/invalid height and a syncing node, without blocking Keplr access. The test asserts the exact single-request startup path.

Read-only client samples: RPC status DNS 0.483s, TCP established 0.975s, TLS complete 2.084s, first byte 2.905s, total 2.905s; REST node-info total 5.546s; REST PQC params total 2.471s. These are cumulative curl timings. They show substantial connection/handshake latency and variable response/transfer time; they do not isolate server-side processing, prove a geographic cause or guarantee future latency.

Removing startup params means enforcement mode is initially unknown. The protection button now permits its read-only preflight in that state; the existing transaction guard still rejects non-optional mode before any signing. A regression test covers this case so the quieter startup cannot leave protection controls permanently disabled.

Regression run caught the previous test expectation that an unknown enforcement mode disables the button itself. Updated it to permit only the preflight for unknown mode, while retaining its rejection assertion when the subsequent parameter response is also unknown. Locked/wrong keys, pending policy, disabled protection and known mandatory modes still disable the control; no signing/broadcast guard was relaxed.

Final result: **102/102 tests passed** (5 protocol, 10 extension, 86 playground, 1 CLI), 7 Go vectors, builds, language and packaged-artifact checks. Local HTTP serves the updated page with the network row hidden by default; existing CSS enforces the hidden attribute. No service restart was necessary, no browser tab was reloaded, and no real wallet, backup or transaction was accessed. Browser visual acceptance is not claimed.

## 2026-11-10: distinguish setup from registered-key unlock

Presentation plan: an unregistered account with a stored signing key or encrypted setup draft must say setup is incomplete and offer Continue setup, not Welcome back or key locked. A new account with no local key still offers creation; a registered account offers unlock; failed chain queries remain unknown. Update both language catalogs and the title, account state, badge, explanation, password hint and button together. Preserve encryption, local records, registration guards and the existing resume handler. Add state-based presentation assertions for legacy saved keys, current drafts and registered accounts.

Result: **103/103 tests passed** (5 protocol, 10 extension, 87 playground, 1 CLI), 7 Go vectors, builds, language and artifact checks. HTTP confirms the current built script serves the state-aware copy. No user storage, backup or wallet was accessed; the active browser tab was not reloaded. Changes are presentation-only and do not regenerate or overwrite keys.

## 2026-11-10: visible transaction stages and readable approval

Plan: show a centered progress dialog immediately on transaction start, update it from actual network/account, fee, review, wallet and confirmation phases, and close it on every success/failure/cancellation path. Suppress the bottom transaction notices. Present operation effect, account, network, transfer amount and fee before Keplr; keep exact fingerprints/gas/expiry in collapsed details. Use a readable, localized transaction memo, committed before simulation and signing and checked unchanged in the returned SignDoc. Preserve all existing cancellation, byte equality, fee, session, timeout and pending-transaction guards. Test stalled preparation and wallet requests, review presentation, modal cleanup and no broadcast on errors. No real wallet interaction or broadcast is authorized by this UI change.

First regression run found two legacy tests inspecting the hidden notice text for chain outcomes. Kept that text updated for diagnostics while routing all active transaction display to the central dialog; the bottom banner remains hidden. This preserves result evidence without duplicate visible notifications.

Expanded tests passed the transaction phases, human review/cancellation and localized memo byte checks. The HTML contract check flagged a dynamically concatenated ID prefix as a missing literal ID. Changed those accesses to explicit template strings and added assertions for every generated step/review element. Browser automation timed out while opening a separate static synthetic preview, so no browser visual or real Keplr acceptance is claimed.

Keplr documentation checked: https://docs.keplr.app/api/guide/sign-a-message documents SignDoc bytes and memo options; https://docs.keplr.app/api/guide/suggest-chain lists chain configuration fields. These documented interfaces do not expose a custom message-card renderer. The screenshot shows the installed wallet treating MsgRegisterKey as Custom. This change provides a readable memo and application review, not independent wallet message decoding. The official wallet source URL returned 404 during this check, so no current source-level renderer integration was verified. Native message-card support remains a wallet integration task.

Final verification: **107/107 tests passed** (5 protocol, 10 extension, 91 playground, 1 CLI), 7 Go vectors, builds, translation and artifact checks. New tests cover immediate progress during a stalled network query, centered wallet waiting, modal cleanup on failure/rejection/cancel, readable review with exact fee and collapsed technical data, and identical localized memo bytes in simulation/review/signing/broadcast. Existing byte-mutation, account-switch, expiry, pending and lifecycle tests remain passing. Local HTTP serves the new markup and bundle. No real transaction or wallet approval was performed and no active user tab was reloaded.

## 2026-11-10: move wallet access to the header

Plan: move Connect Keplr to the top-right navigation beside the language switch. After connection show a shortened address in a native details menu containing the full address, balance, protection state, refresh and lock actions. Remove the sidebar account card and use a centered single-column setup area. Preserve existing element IDs and wallet/session behavior; collapse and clear the menu on disconnect/account change. Check visibility/address/state transitions, HTML ID uniqueness, language labels and the build. No wallet signing or user browser storage access.

Result: **108/108 tests passed** (5 protocol, 10 extension, 92 playground, 1 CLI), 7 Go vectors, builds, language and artifact checks. Local HTTP confirms connect/menu are inside navigation and the sidebar is absent. Existing wallet handlers and protection state queries remain unchanged. The menu uses a native keyboard-operable details/summary control and closes on outside click/Escape; narrow-screen CSS wraps navigation and constrains panel width. No live wallet action or browser visual acceptance was performed.

## 2026-11-10: isolated signer and Explorer integration foundation

Plan, failure/fix history and separate local/browser/chain evidence: [phase-two signer record](phase2-signer.md). Final local checks passed **136/136 tests**, 7 Go vectors, provider TypeScript checks, builds, language checks and artifact/local HTTP boundaries. The original laboratories remain available. The independent signer has not yet been installed/accepted with a real wallet; no real transaction was signed or broadcast.

Product follow-up: use an Explorer PQCAuth management tab, with account-aware routing of the existing transaction actions. Latest default Explorer source and its pinned widget were inspected read-only. See [routing requirements and exact source refs](explorer-integration.md). Ordinary accounts must retain their existing wallet path without PQC installation; required-PQC transactions never fall back to classical-only signing.
