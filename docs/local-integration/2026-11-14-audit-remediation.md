# Partial client audit remediation — 2026-11-14

Status: local fixes and regression validation. No GitHub push, production deployment, real wallet approval, or live chain transaction was performed for this remediation. This is not a full security audit of the signer.

## Scope and source baseline

- Widget: `DoraFactory/ping-widget`, baseline `2a30b325853186d722d8316344f5a4bbd36a19eb`.
- Client SDK: `DoraFactory/pqcauth-client`, baseline `a51a741e7123e8f7863a574aedf525c9e9d3b09b`.
- Explorer: `DoraFactory/maci-explorer`, baseline `064f4facc4456c18fc48c5e06e4bc7a5df673d1c`.
- The reviewed report was a partial source review. Its external reproduction tests were not rerun here; the regressions below exercise the actual local implementations with explicit synthetic wallet and transport boundaries.

## Planned checks

1. Strict local hash matching and code/inclusion-height validation, including malformed and out-of-range RPC data.
2. Transport failure after submission, reload/retry, and resolving an already included operation without signing a second transaction.
3. Closing a dialog during preparation, PQC approval, and Keplr signing; cancellation after reserving a hash but before broadcasting; cancellation after broadcast must preserve pending evidence.
4. Ordinary and protected routing, unchanged signing-byte checks, one progress dialog, and forwarding lifecycle callbacks through Explorer.
5. Client full checks, widget tests/build, Explorer tests/type check/build, and locally served asset checksums.

## Changes

| Finding | Fix | Source |
| --- | --- | --- |
| PW-01 | Bind broadcast and receipt rendering to the hash computed from a snapshot of signed bytes. Strictly validate result code and positive signed-64-bit inclusion height; reject absent, malformed, fractional, unsafe numeric and out-of-range values. Remove SDK code coercion that could turn null or false into success. | Widget `lib/utils/transactionResult.ts`, `lib/wallet/UniClient.ts`, `lib/components/TxDialog/index.vue`; SDK `packages/sdk/src/explorer.js` |
| PW-02 | Persist standalone classic hash/owner/chain before entering transport; use an account lock and a bounded POST wait. Unknown responses keep the record. Retry first reconciles the saved hash. A found receipt resolves the old operation and does not create a new payment. Explorer continues using its own pending journal and supplies its saved hash to the widget when resuming. | Widget `lib/wallet/UniClient.ts`, `lib/utils/http.ts`; SDK `packages/sdk/src/explorer.js` |
| PW-03 | Carry the dialog's synchronous lifecycle assertion through both routing paths; recheck after asynchronous preparation and wallet approval, before signing/broadcasting. Invalidation includes closing, unmounting, account, endpoint and action changes. Release a reserved hash only when the adapter explicitly reports that broadcast was not entered. Preserve it after any attempted broadcast. | Widget `TxDialog`, `TokenConvert`, `UniClient`; SDK `ExplorerCoordinator.withAccount/execute/hybrid` |

The standalone journal stores public transaction identifiers only, not raw transactions, private keys or passwords. Uncertain submissions never automatically retry. An unresolved hash remains blocking until an independently matched included receipt is available; lack of a receipt is not treated as proof of failure. Previously submitted transactions cannot be undone by closing a window. An already-open wallet or signer approval may remain visible, but a cancelled operation cannot advance to the next signature or broadcast after that approval returns.

## Validation record

- First regression pass: 31 widget tests and 214 client workspace tests passed; widget build passed.
- Review follow-up: added explicit resolution of a prior included transaction (no second signature), signed-byte snapshotting, and cancellation in the reservation-to-broadcast gap. Rechecked the affected suites and rebuilt integration assets.
- Final results are recorded below after completion. Logs are local `/tmp/*audit*.log`; they are not portable CI evidence.

## Remaining review boundary

The external reviewer still needs access to the complete pinned client and Explorer sources. Unified-password encryption, keyring migration, backup/password changes, extension permissions and message boundaries are not independently audited by this work. Live Chrome + PQC Signer + Keplr testnet acceptance remains a separate step. No private repository visibility was changed.

### Final automated results

- Client: `npm run check` passed, 215 workspace tests (SDK 39), language/type checks, all application builds, Go/JS vectors and packaged-artifact checks.
- Widget: `node --test tests/*.test.mjs` passed, 32 tests; `npm run build` passed.
- Explorer: `node --test tests/*.test.cjs` passed, 5 tests; `npm run type-check` and `npm run bundle` passed. Existing large-chunk warnings remain; no new build failure.
- Logs: `/tmp/pqc-audit-check.log`, `/tmp/widget-audit-tests.log`, `/tmp/widget-audit-build.log`, `/tmp/explorer-audit-tests.log`, `/tmp/explorer-audit-types.log`, `/tmp/explorer-audit-build.log`.
- The local Explorer manifests mark these as uncommitted remediation snapshots with baseline commit IDs, changed-source hashes and asset checksums. They must be repinned to final commits before the next published review snapshot.
- Local delivery verification: the first bare HTTP probe returned 404 because it omitted the HTML Accept header used for SPA navigation. Retest with `Accept: text/html` returned HTTP 200 at `http://127.0.0.1:5173/doravotatestnet/pqcauth`; all six served widget files matched the updated manifest hashes, and the served SDK contained the new lifecycle hooks. This verifies local asset delivery, not a browser-wallet transaction.
