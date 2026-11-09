# Verification records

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
