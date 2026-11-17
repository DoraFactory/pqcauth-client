# PQC Signer UI release review - local build 0.1.37

Date: 2026-11-17. Branch: `feat/local-pqcauth-integration`; base commit: `905e5bc`. Local, uncommitted changes only; no GitHub push. Existing account, recovery isolation, language and password changes were preserved.

## Scope and evidence limits

Reviewed the existing page types in popup, standalone manager and approval: startup/setup/unlock; all six wallet screens; account, connection, backup and password management; new/registered/legacy accounts; four backup steps; interrupted/closed/error/loading states; every supported operation-review branch; English and Chinese; narrow and desktop windows.

The browser ran real production UI source with explicit synthetic Chrome storage/messages and chain responses. Creating credentials, real unlocking, signing and external connections were blocked in the preview adapter. Files contained `synthetic-no-key`. File selection, four-step backup progression and wrong-password retry used actual UI events. Real cryptography and authorization behavior were tested separately by automated tests.

Source UI and synthetic-state review passed. This is NOT installed Chrome + Keplr + on-chain end-to-end acceptance or a mainnet/security release certification. Earlier access to Chrome extension management was rejected by automatic approval; it was not retried or bypassed. The user's actual initial-account state and installed toolbar behavior remain release acceptance gates. No real key storage was read or modified.

## Acceptance plan recorded before validation

Stable intrinsic popup width; no horizontal overflow; readable help; one persistent language choice; reachable primary actions; a single main scroll region; 320/360/420px approval widths and 540/600px heights; centered responsive manager; keyboard focus; long addresses/memos; no automatic replacement or transaction submission. Run state regressions, builds, protocol vectors and packaging checks after visual corrections.

## Changes

- Shared `product-ui.css` across all entries: warm yellow surface, consistent brand, spacing, borders, typography and controls.
- Toolbar remains 360x600; manager uses window height with centered content up to 480px; approval supports 320px width.
- Existing offline Inter/NotoSansSC fonts; body/input 14px, explanatory copy 13px, most helpers 12px. Small decorative brand labels are exceptions.
- Standard controls at least 40px, inputs 44px, approval footer buttons 46px; compact language/lock controls; visible keyboard focus.
- White-on-orange primary text contrast improved from 2.94:1 to 5.07:1. Muted/yellow contrast 5.26:1; faint/yellow 4.66:1. These are color checks, not full WCAG certification.
- Backup download and verification are separate steps; file selection reveals its password field; verification action remains in the footer. Duplicate introductory copy removed so standard initial download action fits.
- Full origin/address preserved. Transaction cards separate operation, recipient/validator, amount, fee, memo and timing. Long memos use full rows; fingerprints use selectable blocks.
- Failed actions focus the error feedback so it is not hidden above the viewport; retry and file controls remain available, password clearing preserved.
- Language synchronizes between two simultaneously open synthetic windows. Real storage-notification logic is covered by language tests.

## Page matrix

Evidence filenames refer to the linked gallery.

| Surface/state | Result | Evidence |
|---|---|---|
| Setup, unlock, empty wallet | Visual pass; no real credentials created | 73, 53, 02, 15 |
| Home, accounts, search empty, add account | Pass; add action fits initial view | 75, 45-47, 04-05, 62 |
| Details, naming, signing export, fingerprints | Pass; recovery private export absent when not stored | 50-51, 11-12 |
| Website grants and disconnected empty state | Pass with isolated storage | 13-14, 52 |
| Settings, password change, auto-lock explanation | Pass; password rules unchanged | 48-49, 07-09 |
| New/registered/legacy accounts and connection permissions | Pass; registered restore has no replacement-key creation | 20-new/restore/legacy/connect, 60-61, 71 |
| Signing backup download/file/password/verification | EN and ZH synthetic flow pass | 22-25, 65-66, 28 |
| Recovery backup download/file/password/completion | EN and ZH synthetic flow pass | 25-27, 67-69 |
| Recovery interruption and old recovery-record cleanup | Pass; restart requires explicit confirmation, not executed | 30-32 |
| Loading/storage/account/keyring/network/expired errors | Pass; errors distinct from first use | 16-*, 35-*, 36-*, 72 |
| Register, enable, disable, self-transfer, direct send | Pass; fees and H+1 wording shown | 37-38, 44, 70 |
| Nine Explorer message types | Individually reviewed: send, delegate, undelegate, redelegate, rewards, commission, vote, deposit, IBC | 34, 39-42 |
| Long memo, fingerprints, long origin and name | Narrow-layout pass | 54-57 |
| Standalone manager and shared language | Pass | 58-61 |

Long forms and IBC details intentionally scroll vertically rather than truncating security-relevant fields. Approval primary actions remain reachable in the footer. No synthetic approval substitutes for an on-chain receipt.

## Failure -> fix -> retest

1. Tiny helpers/settings controls, inconsistent branding and fixed-size manager: shared rules; retested in 45-53, 58-62, 73, 75.
2. An intermediate recovery-note move accidentally removed a required DOM node, causing null/hidden errors (17-19). Mock DOM tests manufactured nodes and missed it. Restored markup and added `markup.test.mjs` to validate controller targets against actual HTML and detect duplicate IDs. Subsequent 20-* and later browser checks passed. Failed screenshots retained as process evidence.
3. Wrong-password feedback was above the visible viewport (24). Added focusable feedback and failure focus. Screenshot 28 shows the error and retry fields; behavior regression checks focus.
4. Add-account action below the first fold (06): removed redundant ornament and reduced spacing; 47/62 retest.
5. Narrow memo squeezed into right column (56): full-width memo and block fingerprints; 57 retest.
6. Repeated backup intro pushed primary action down (21/63): removed duplicate intro while preserving purpose in step card; 65 retest.
7. `before-backup` and 74 are transition frames, rejected as final evidence; final home is 75. Earlier same-layout state captures remain useful but explicitly superseded/failed images are separated in the gallery.

## Validation

- `npm run check`: 272 tests, zero failures; language, strict types, workspace builds, protocol/signature vectors and packaging passed at execution time.
- Final CSS-only correction: rebuilt signer and reran artifact checks successfully.
- Added actual HTML target contract, failed-feedback focus regression, stylesheet packaging checks and exclusion of synthetic adapters from production scripts.
- 91 recorded viewport measurements, zero body/header/main horizontal-overflow results. This includes intermediate versions, not 91 independent functions.
- Browser computed font stack: `Inter, NotoSansSC, sans-serif`.
- `git diff --check` passed; no real transaction signed/broadcast, no GitHub push.
- Follow-up housekeeping: converted this report and gallery prose to English to comply with the repository authoring check; localized product text remains in the explicit locale catalog.

## Evidence and reproduction

- [Screenshot gallery](evidence/2026-11-17-ui-release/index.html)
- [Viewport measurements](evidence/2026-11-17-ui-release/viewport-metrics.json)
- [Full check log](evidence/2026-11-17-ui-release/full-check.log)
- [Final artifact check](evidence/2026-11-17-ui-release/artifacts-final.log)

Source: `/Users/bun/DoraFactory/pqcauth-client/apps/signer`.
Build: `/Users/bun/DoraFactory/pqcauth-client/apps/signer/dist` (0.1.37 at this review; later changes may bump it).

Reproduce isolated preview: `npm run build -w @dorafactory/pqcauth-signer`, then `node apps/signer/scripts/build-ui-preview.mjs`. Serve the printed temporary directory on loopback only. Never ship this synthetic preview as an extension; production dist excludes its adapter.

This round touched shared styles, three HTML entries, build assets, failed-action focus, memo layout, markup/focus/artifact checks, isolated preview and this evidence record. The whole dirty worktree also includes earlier business/security work and must not be attributed entirely to this UI round.
