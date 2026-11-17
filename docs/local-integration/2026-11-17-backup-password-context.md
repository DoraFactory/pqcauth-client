# Backup password context - local signer 0.1.38

## Problem

An unregistered account's newly downloaded backup used the static label "Original backup password". This incorrectly suggested an older registered-account credential. Registration and file encryption are independent: managed exports are encrypted using the signer password active at download time. Verification intentionally decrypts the selected file to check recoverability.

## Change

New managed signing/recovery backup verification now says "Signer password used for this backup", explains that this is the signer unlock password at download time (not a separate account password), and distinguishes backup verification from on-chain registration. Generic restoration and legacy encrypted exports retain the original-backup-password wording. English/Chinese translations are updated. No cryptographic, password-policy, unlock or registration checks changed. Local build 0.1.38; no push.

## Planned checks and results

- Existing actual-crypto UI regressions plus real HTML target validation: 26 passed, zero failed. Added assertions for both newly generated signing/recovery steps and existing short-password restoration. Existing password-rotation regression still verifies an earlier export using its old password.
- Signer build, repository language check, artifact boundary/style checks and diff whitespace checks: passed.
- Actual source UI in an isolated browser preview: new-backup label/help and existing-restore label compared in Chinese after file selection. Synthetic data only; no real key/password/signing/storage access. Not installed Chrome or Keplr end-to-end verification.
- Housekeeping: previous UI-review report/gallery prose converted to English to satisfy repository authoring rules; screenshots and their evidence links unchanged.

## Evidence

- [New-backup wording](evidence/2026-11-17-backup-password-context/new-backup-zh.jpg)
- [Existing-backup wording](evidence/2026-11-17-backup-password-context/existing-backup-zh.jpg)
- [Focused tests](evidence/2026-11-17-backup-password-context/tests.log)

Source: `/Users/bun/DoraFactory/pqcauth-client/apps/signer`.
Loadable build: `/Users/bun/DoraFactory/pqcauth-client/apps/signer/dist`.
