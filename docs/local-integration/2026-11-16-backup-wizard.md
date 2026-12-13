# New-account backup wizard (0.1.30)

Scope: local signer UI; no user keys, passwords or chain state changed; no GitHub push.

The previous new-account backup screen offered download and verification together. Its file-change handler immediately imported the file without a password. The worker can decrypt a current-session export without a password, but requires the original password when the file uses another export salt (for example after a password change). The UI displayed that error with no password input because the input belonged only to the separate restoration branch.

Changes: four explicit views (download signing, verify signing, download recovery, verify recovery). Download dispatch advances to the verification view, which describes that the file must first be saved; it does not claim disk-save completion. File selection validates metadata and reveals the original-password input. Only an explicit Verify action decrypts and marks the backup verified. Wrong passwords keep the file selected and clear the password for retry. Back to download permits retry without creating new keys. Final connection stays unavailable until both backups verify. Completion feedback now says Next step instead of remaining Working on your request after an operation ends.

Validation plan: actual UI handlers plus real keyring/cryptography for both roles, missing/wrong password, changed export salt, wrong-role/malformed files, unfinished-registration resume, original-key preservation and registration gates; complete repository check; small-window visual inspection using synthetic data only.

Focused result: all 19 approval UI tests passed, including two new regressions. Reopened unfinished registration continues with the same keys and remaining backup.

Final validation: `npm run check` passed (246 tests, including 85 signer tests), along with language checks, types, builds, Go/JS vectors and packaged-artifact checks. `git diff --check` passed. Full-check output is in `/tmp/pqc-backup-0130-check.log` (temporary local evidence).

Browser verification: loaded the built approval UI with a synthetic extension adapter and no real keys, at a 420 x 640 viewport. Confirmed the download-only screen advances to the verify-only screen; selecting a synthetic file reveals its filename and the original-password field; Verify remains disabled with an empty password. Screenshot: `/tmp/pqc-backup-wizard-0130.jpg`. Real decryption, wrong-password retries and both backup roles are covered by the UI tests using the real keyring. This preview does not establish a real Chrome extension or on-chain test. The installed extension still needs a reload from `apps/signer/dist` to use version 0.1.30.

## Layout follow-up (0.1.31)

The initial verification view still used two unequal outlined buttons. Changed Choose backup file to a full-width primary action and Back to download to a centered, borderless secondary action. The step label now sits above the heading, with consistent spacing before the file action. After file selection, the file button becomes secondary so that Verify backup remains the main action. No keyring or verification logic changed.

Validation: signer build and language check passed; all 19 existing approval UI tests passed; diff whitespace check passed. Visually checked the unselected-file view at 420 x 680 and the selected-file/password view in Chinese at 360 x 640 using synthetic data. Screenshot: `/tmp/pqc-backup-layout-0131.jpg`. The first build reported an accidentally duplicated locale key; removed the duplicate and rebuilt without the warning. Local only; no push or installed-extension reload.
