# Signer 0.1.25 review snapshot

This development snapshot combines wallet-style signer navigation, existing-key reuse, onboarding recovery and partial-audit transaction fixes. It is intended for code review and local testnet validation, not a production release or a completed security audit.

## Review map

| Area | Code | Expected behavior |
| --- | --- | --- |
| Wallet popup | `apps/signer/popup.html`, `manager.html`, `wallet-ui.css`, `src/accounts-ui.js` | Home, Accounts and Settings stay inside the extension; management selection never selects a signing account |
| Account setup | `apps/signer/src/approve.js`, `keyring-ui.js` | Distinguish new accounts, saved keys, registered accounts and unavailable state; existing keys are reused |
| Unified keyring | `apps/signer/src/keyring.js` | Preserve existing key bytes during encryption updates; do not initialize over managed keys with a missing root |
| Transaction lifecycle | `packages/sdk/src/explorer.js` | Bind outcomes to the locally computed hash, preserve unknown submissions, stop cancelled work before the next signature or broadcast |
| New-account queries | `packages/sdk/src/signer-chain.js` | Explain missing on-chain account records without treating network errors as absence of registration |
| Companion widget | [DoraFactory/ping-widget at f4be645](https://github.com/DoraFactory/ping-widget/commit/f4be6457b8e58d4a29cd272c30e2739d0e90471b) | Strict receipt validation, persistent pending hashes, cancellation propagation and no automatic duplicate submission |
| Explorer integration | `DoraFactory/vota-explorer`, branch `feat/local-pqcauth-integration` | Manifests pin the final client/widget source commits and generated asset checksums |

## Local validation before submission

- Node 24.14.0; client `npm run check`: 230 tests, type checks, application builds, Go/JS vectors and artifact checks passed.
- Widget `node --test tests/*.test.mjs`: 32 tests passed; `npm run build` passed.
- The companion Explorer snapshot is checked separately after repinning its manifests.
- No real user password, keyring migration, wallet approval or chain transaction was performed during this submission check.

Prior development records retain their historical local-only status. See [wallet navigation](2026-11-14-wallet-navigation.md), [existing-key handling](2026-11-14-existing-key-flow.md), [onboarding matrix](2026-11-14-onboarding-flow-review.md) and [partial-audit remediation](2026-11-14-audit-remediation.md) for the tests and limitations at each stage.

## Reproduction and remaining acceptance

In this repository, install the locked dependencies with `npm ci --ignore-scripts`, then run `npm run check`. Load the unpacked extension from `apps/signer/dist`. For Explorer, build the exact widget/client revisions named by its manifests and pass their dist directories through `VOTA_WIDGET_DIST` and `PQCAUTH_DIST` to the preparation scripts. Widget output currently contains the build directory; the manifest records the local build environment, so another directory can produce different hashes and must not be silently accepted.

Real Chrome + PQC Signer + Keplr testnet validation remains distinct from the synthetic tests. In particular, review new-account registration, existing-account reconnect, interrupted backup completion, cancellation and uncertain submission recovery before considering a production release.
