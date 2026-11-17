# Signer flow review

Scope: all current signer entry points (`popup.html`, `manager.html`, `approve.html`) and their states. Keep existing wallet style, signer-level password, registered keys and transaction approval boundary. Local only; no GitHub push.

Validation plan (before changes):
1. Capture actual UI code using a synthetic browser adapter, with no real keys or chain writes, for first-use/setup, locked, missing keyring and storage failure.
2. Inspect home, account picker/search, account details/rename, backup export, connections/disconnect, settings/password change, add-account guidance and manager entry point.
3. Inspect approval account loading/error/expiry, new/import choices, legacy conversion, signing/recovery download/verify, registered restore, connection confirmation, transaction review and retry.
4. Exercise existing real-keyring regression tests and add focused tests for discovered state defects; run the full repository check after fixes.
5. Recheck English/Chinese layouts, narrow popup/approval dimensions, keyboard focus and primary/secondary actions. Record browser-adapter limits separately from actual cryptographic tests and real Chrome/Keplr/chain tests.

## Evidence

Current-run synthetic browser screenshots and notes will be recorded below. They establish UI behavior only. The synthetic adapter refuses credential creation, connection approval, signing and chain writes.

## Findings from current-run captures

- 01 home / 02 accounts: readable account separation; local key-readiness text must distinguish incomplete backups from a usable key. Search omits generated fallback names in code. Local readiness is not on-chain protection.
- 03 add: guidance is correct, but the large decorative block pushes Continue in Explorer below the 600px viewport.
- 04 settings: password-change fields lack inline rule/match validation and reveal control; errors currently clear every field. Unlike first setup, the screen gives no actionable field-level guidance.
- 05 details / 06 export / 07 connections: operations stay in the popup and are account-scoped; small caption/target sizes and inconsistent action treatment need common styling. Export roles must remain equally available; they are not sequential setup steps.
- 08 setup / 09 locked / 10 empty / 11 keyring-status error: distinct states correctly avoid creating replacement keys. Missing-keyring view (13) needs precise recovery guidance and a retry control rather than an unactionable instruction to restore in the blocked profile.
- 12 account-list error: confirmed failure incorrectly presents the empty signer success state and Add account, with only a small footer error. Must show an explicit blocking error with retry.
- 14 new-account choice / 15 registered restore / 16 legacy conversion: correct separate paths; restore copy repeats and file CTA differs from backup verification; legacy fields need consistent spacing.
- 17 connection confirmation: public sharing wording is present; add a compact permission summary to explain what connection permits.
- 18 account-check timeout / 19 expired: retry is present for timeout, but expiry still says Checking your account with Cancel. Expiry must become a final closed state with Close and no signing/setup actions.
- 20 transaction preparation / 21 valid delegation review: actual renderer shows validator, 11 DORA and 0.00289079 DORA fee. Initial synthetic input used an invalid address and was rejected; fixed the fixture to use the existing public test-vector address. The invalid preview is rejected as audit evidence. Non-Explorer review branches still use prose and repeat the fee for send/delegate; align them with structured review.
- 22 download / 23 file-password: verification logic is separated correctly; unify the four step headings and add password reveal/keyboard continuation. Capture 23 caught an in-flight style; recapture after fixes before accepting it as final visual evidence.

Screenshots above are under `/tmp/pqc-flow-audit/`; before files are current-run evidence, not production or chain verification.

## Applied fixes and verification

Local extension build: **0.1.32**. No GitHub push, extension storage migration, real account creation, wallet approval or chain transaction was performed in this review.

| Existing page / step | Final health in reviewed scope | Evidence |
| --- | --- | --- |
| First-use password setup | Preserved deterministic 15–128 character / letter / digit / symbol policy; no heuristic-score block | Setup and password tests; screenshot 45 |
| Unlock / lock / session expiry | Existing short original password accepted; private controls hidden on lock; verified restore state invalidated on lock | Keyring/UI tests; screenshot 44 |
| Home / local readiness | Key saved and incomplete backup states distinguished; no local-key claim presented as chain activation | Account tests; screenshot 24 |
| Account list / search / switch / empty | Fallback names searchable; stale selection recovered; account changes invalidate pending exports and clear password inputs | Account tests; screenshot 25; before 10 |
| Add account | Compact guidance and visible Continue in Explorer action; account creation still requires verified Keplr context | Screenshot 26 |
| Account details / name / fingerprints / manager entry | Direct manager entry now survives asynchronous account loading; rename remains local metadata; fingerprints are account-scoped | Account tests; screenshot 40 |
| Backup export from management | Both roles remain available; shortcut scrolls to the open export controls; no generated replacement key | Export guard tests; screenshots 42, 48 |
| Connected websites / disconnect / empty | Account-scoped permissions; explains disconnect does not delete keys or disable chain protection | Disconnect isolation test; screenshot 41; before 07 |
| Settings / change password | Inline deterministic rules and mismatch feedback; reveal control; duplicate submission blocked; correctable input retained on wrong current password and cleared on navigation | Account password test; screenshot 27 |
| Account-list / keyring read failure | Explicit blocking error and retry, never empty-account onboarding; missing root preserves saved keys and explains separate-profile recovery | Storage-error and keyring tests; screenshots 28, 43 |
| Approval account loading / timeout / retry | Saved key identified first; unknown chain status never treated as unregistered; timeout no longer says checking is still running | UI tests; screenshot 46; loading captured before changes |
| Request expiry / cancellation | Closed title, Close action, no setup or approval controls; pending sensitive UI cleared | Expiry test; screenshot 29 |
| New-account choice / legacy conversion | Create/import are separate paths; legacy conversion reuses existing keys | Real-keyring UI tests; screenshot 39; before 16 |
| Registered-key restore | File first, original password next, new device setup only after key matching; no replacement key creation | Short-password, mismatch and restore tests; screenshot 38 |
| Signing backup download / verification | Separate steps 1 and 2, selected filename, password field, show/hide, explicit verification, lightweight back action | UI backup tests; screenshots 32–35, 47 |
| Recovery backup download / verification | Same hierarchy in steps 3 and 4; role/account/network mismatch cannot advance | UI tests for both backups; screenshots 36–37 |
| Interrupted creation / restore / completion | Resumes existing key material, requires both unregistered-account backups, and exposes connection only when eligible | Real-keyring UI regression tests; no fresh browser credential setup |
| Connection confirmation | Explicit public-data and per-signature permission summary; does not sign a transaction | UI tests; screenshot 30 |
| Transaction preparation / review | Explorer batch fields remain explicit; native send, delegate, register, enable, disable and test-transfer use structured cards; fee displayed once; rendering must succeed before approval appears | All direct branches and batch UI tests; screenshot 31 |
| Explorer detection / connection / transaction progress | Detection stays inline without Keplr; connection explains wallet reading; widget transaction does not open a second progress/error dialog | 12 Explorer regression tests and current source inspection |
| English / Chinese / small-window layout | Filled missing translations; consistent primary/secondary actions; password clear on language change; 360px approval and wallet widths do not overflow | Screenshots 35–48; DOM width 360 = viewport 360 |

### Failure -> fix -> retest record

1. Account storage failure appeared as an empty ready signer -> blocking retry state -> regression and screenshot 28 passed.
2. Missing-keyring screen offered unclear recovery advice -> preserve profile and use a separate working/recovery profile; retry added -> screenshot 43 and keyring tests passed.
3. Settings lacked inline validation and discarded all fields on an error -> local validation, reveal control, scoped clearing and busy state -> password-change regression passed.
4. Expired request retained a checking title -> final closed state -> expiry regression and screenshot 29 passed.
5. Native review branches repeated the fee and used prose -> shared structured renderer with approval exposed only after successful rendering -> all six direct branches plus Explorer review passed.
6. Manager entry was reset by rendering before storage finished -> defer empty fallback until load succeeds -> regression and recaptured screenshot 40 passed.
7. Chinese recovery download button remained English -> completed all missing static signer labels -> Chinese screenshot 36 passed; language check passed.
8. Backup export shortcut opened controls below the viewport -> scroll the selected panel into view -> screenshot 48; both role buttons lie at y=330–422 in a 600px window.
9. Account-query failure still described an ongoing check -> explicit failed-check/no-transaction copy -> regression and recaptured screenshot 46 passed.

### Executed checks

- `npm run check`: **252 tests passed**, plus language/type checks, all workspace builds, Go/JS byte and signature vectors, and packaged-artifact boundary checks. Full log: [check-final.log](evidence/2026-11-16-signer-flow-review/check-final.log).
- After the final failure-copy and locale edits: language check, signer suite **91/91 passed**, signer build succeeded. [signer-final.log](evidence/2026-11-16-signer-flow-review/signer-final.log).
- Focused state regression suite: **42/42 passed**. [focused.log](evidence/2026-11-16-signer-flow-review/focused.log).
- Explorer: `node --test tests/pqc-account-feedback.test.cjs tests/pqc-progress.test.cjs`: **12/12 passed**. No Explorer code edits in this review.
- `git diff --check`: passed. Existing unrelated/uncommitted changes preserved.

### Evidence limits and remaining integration check

The browser rendered the real UI source with synthetic storage, worker and chain adapters. These screenshots verify layout, displayed fields and UI transitions; they do not verify an installed Chrome extension, Keplr authorization, browser download completion or an on-chain receipt. The adapter refuses credential creation, unlock, connection approval and signing. Automated signer tests separately exercise actual encrypted keyring and backup code with disposable test material.

No actual Chrome extension reload was completed: earlier browser security review blocked the extension-management surface, and this review did not bypass that restriction. The local built directory is `/Users/bun/DoraFactory/pqcauth-client/apps/signer/dist` (manifest 0.1.32). Reload that existing installation to receive the changes. A real Keplr registration/transaction and final chain receipt remain an explicit integration gate, not a passed result here.

## Selected visual evidence

All images below use public synthetic account data, not a user's vault. Additional accepted screenshots are in [the evidence folder](evidence/2026-11-16-signer-flow-review/).

### Backup verification in a 360px window

![Backup verification with original-password field and fixed primary action](evidence/2026-11-16-signer-flow-review/47-backup-small-after.jpg)

### Connection permissions

![Explicit account connection permissions](evidence/2026-11-16-signer-flow-review/30-connect-after.jpg)

### Delegation review

![Validator, amount, memo and one network fee](evidence/2026-11-16-signer-flow-review/31-transaction-after.jpg)

### Read failure and expired request

![Blocking account read failure with retry](evidence/2026-11-16-signer-flow-review/28-accounts-error-after.jpg)

![Closed request with no approval controls](evidence/2026-11-16-signer-flow-review/29-expired-after.jpg)
