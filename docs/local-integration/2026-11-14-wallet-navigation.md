# Wallet-style signer navigation

Date: 2026-11-14. Local build: 0.1.23. Not pushed or released.

## Objective

Replace the document-like extension landing page with familiar wallet navigation, while retaining the separate responsibilities of PQC Signer and Keplr.

## Changes

- A 360 by 600 popup with fixed Home, Accounts and Settings navigation, cream surfaces, an account card, and bundled fonts.
- Home shows the selected local account, a copy-address action, key readiness, and shortcuts to backups, website connections and details. It does not imply that local key storage proves on-chain protection.
- Accounts supports search, selection, local names and a clearly labelled add-account flow. Viewing another account does not change the transaction account selected in Keplr.
- Details, backup export, website disconnection and signer password settings stay inside the popup. The old manager entry uses the same shell rather than a separate layout.
- Setup introduces the single signer password; locked state hides account controls. Password policy, cryptography, worker approval checks and auto-lock policy are unchanged.
- Adding an account still starts through the local Explorer to obtain the Keplr-bound account request. The explicit Continue in Explorer button focuses an existing local Explorer tab or opens the local PQCAuth route. This is not yet a standalone account-creation flow.

## Verification record

Planned checks: full client validation; navigation and stale-export regression tests; rendered home, account switching, details, settings, setup and locked states at popup size.

- `npm run check`: passed, including 218 tests (59 signer tests), type checks, all workspace builds, cross-language signing vectors and packaged-artifact checks.
- Added regression coverage for internal navigation, selected-account backup export, discarding an export after navigation or lock, and empty-account onboarding.
- Visual inspection initially found a clipped home caption, a missing setup icon, a misleading green locked indicator and untranslated backup actions. Corrected the spacing, icon visibility, locked indicator and translations, then reran full validation and inspected the final home/setup/locked screens.
- Rendered checks used the actual built popup with synthetic accounts and mocked extension APIs. No real passwords, keys, account storage, signatures or chain transactions were used.
- Chrome extension reload and live wallet integration were not performed in this pass. Reload `apps/signer/dist` to use 0.1.23 in Chrome.

![Wallet home with synthetic demonstration account](screenshots/2026-11-14-wallet-home-demo.jpg)
